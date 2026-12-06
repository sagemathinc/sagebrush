"""Record independent qcut contracts through public APIs, with source-free diagnostics."""
import sys
import json
import hashlib
import os
import platform
import warnings

IMPORT_WARNINGS = []
def warning_record(message, category):
    return {'category': {'module': category.__module__, 'name': category.__name__}, 'message': str(message)}
def source_free_warning(message, category, filename, lineno, file=None, line=None):
    IMPORT_WARNINGS.append(warning_record(message, category))
def source_free_format(message, category, filename, lineno, line=None):
    return category.__name__ + ': ' + str(message) + '\n'
warnings.showwarning = source_free_warning
warnings.formatwarning = source_free_format
warnings.simplefilter('always')

def require(ok, message):
    if not ok:
        raise ValueError(message)

PINS = {'implementation': 'CPython', 'python': '3.14.10', 'pandas': '3.1.0', 'numpy': '2.5.1'}
import math
import warnings


def original_type(value):
    cls = type(value)
    return {'module': cls.__module__, 'name': cls.__name__}


class ObserverFailure(ValueError):
    """Missing observation machinery is never a qcut capability exemption."""


class DraftObserver:
    def __init__(self, pd, np):
        self.pd, self.np = pd, np

    def scalar(self, value):
        result = {'type': original_type(value)}
        if hasattr(value, 'dtype'):
            result['dtype'] = self.dtype(value.dtype)
        if type(value).__name__ == 'Interval' and hasattr(value, 'left'):
            result.update(left=self.scalar(value.left), right=self.scalar(value.right),
                          closed=self.scalar(value.closed))
        elif type(value).__module__.split('.')[0] == 'numpy' and hasattr(value, 'item'):
            # Capture original type/dtype FIRST; payload unboxing stays explicit.
            result['payload'] = self.scalar(value.item())
        elif type(value) is int:
            # Decimal payloads preserve every original integer across JSON/Node.
            # The original type/dtype was captured before any payload encoding.
            result['integer'] = str(value)
        elif value is None or type(value) in (str, bool):
            result['value'] = value
        elif type(value) is float:
            result['float64'] = ('nan' if math.isnan(value) else
                                 '+inf' if value == math.inf else
                                 '-inf' if value == -math.inf else value.hex())
        else:
            raise ObserverFailure('unsupported original scalar type: ' + str(result['type']))
        return result

    def dtype(self, value):
        result = {'type': original_type(value), 'text': str(value)}
        for field in ('name', 'kind', 'str'):
            if hasattr(value, field):
                result[field] = self.scalar(getattr(value, field))
        if hasattr(value, 'categories'):
            result['categories'] = self.axis(value.categories)
            result['ordered'] = self.scalar(value.ordered)
        return result

    def shape(self, value):
        return {'type': original_type(value), 'dimensions': [self.scalar(x) for x in value]}

    def meta(self, value):
        result = {'type': original_type(value)}
        if hasattr(value, 'dtype'):
            result['dtype'] = self.dtype(value.dtype)
        if hasattr(value, 'shape'):
            result['shape'] = self.shape(value.shape)
        return result

    def axis(self, value):
        result = self.meta(value)
        result.update(name=self.scalar(value.name), values=[self.scalar(value[i]) for i in range(len(value))])
        # A RangeIndex is not reduced to the same list as another Index class.
        if type(value).__name__ == 'RangeIndex':
            result['range'] = {k: self.scalar(getattr(value, k)) for k in ('start', 'stop', 'step')}
        return result

    def ndarray(self, value):
        result = self.meta(value)
        def elements(prefix):
            if len(prefix) == len(value.shape):
                return self.scalar(value[prefix])
            return [elements(prefix + (i,)) for i in range(value.shape[len(prefix)])]
        result['values'] = elements(())
        return result

    def mask(self, value):
        # Do not recursively construct another missing mask for this mask.
        if isinstance(value, self.pd.Series):
            result = self.meta(value)
            result.update(index=self.axis(value.index), name=self.scalar(value.name),
                          values=[self.scalar(value.iloc[i]) for i in range(len(value))])
            return result
        return self.ndarray(value)

    def series(self, value):
        result = self.meta(value)
        result.update(name=self.scalar(value.name), index=self.axis(value.index),
                      values=[self.scalar(value.iloc[i]) for i in range(len(value))],
                      missing=self.mask(value.isna()))
        if hasattr(value.dtype, 'categories'):
            result['categorical'] = {
                'accessor_type': original_type(value.cat),
                'categories': self.axis(value.cat.categories),
                'ordered': self.scalar(value.cat.ordered),
                'codes': self.mask(value.cat.codes),
            }
        return result

    def categorical(self, value):
        result = self.meta(value)
        result.update(categories=self.axis(value.categories), ordered=self.scalar(value.ordered),
                      codes=self.ndarray(value.codes), missing=self.mask(value.isna()),
                      values=[self.scalar(value[i]) for i in range(len(value))])
        return result

    def value(self, value):
        # Never sort rows, bins, categories, codes, masks or duplicate entries.
        if isinstance(value, self.pd.Series):
            return self.series(value)
        if isinstance(value, self.pd.Categorical):
            return self.categorical(value)
        if isinstance(value, self.pd.Index):
            result = self.axis(value)
            result['missing'] = self.mask(value.isna())
            return result
        if isinstance(value, self.np.ndarray):
            result = self.ndarray(value)
            result['missing'] = self.mask(self.np.isnan(value)) if value.dtype.kind in 'biufc' else None
            return result
        if type(value) in (list, tuple):
            return {'type': original_type(value), 'length': len(value),
                    'items': [self.value(item) for item in value]}
        return self.scalar(value)

    def exception(self, error):
        return {'type': original_type(error), 'args': self.value(error.args), 'message': str(error)}

    def case_after_release(self, case):
        """Draft only; never called by the Stage 1 validator or CLI."""
        scope = {'pd': self.pd, 'np': self.np}
        with warnings.catch_warnings(record=True) as captured:
            warnings.simplefilter('always')
            # Setup/observation exceptions escape as observer failures. Only the
            # qcut call has a reference product-error observation contract.
            exec(case['program'], scope)
            before = self.value(scope['data'])
            try:
                value = eval(case['expression'], scope)
            except Exception as error:
                answer = {'call_exception': self.exception(error)}
            else:
                answer = {'result': self.value(value)}
            after = self.value(scope['data'])
        warning_records = [{'category': {'module': w.category.__module__, 'name': w.category.__name__},
                            'message': str(w.message)} for w in captured]
        return {'id': case['id'], 'input_before': before, 'input_after': after,
                **answer, 'warnings': warning_records}




def execute(args):
    with open(args.input, 'rb') as stream:
        raw = stream.read()
    require(hashlib.sha256(raw).hexdigest() == args.input_sha256, 'input hash mismatch')
    inputs = json.loads(raw)
    require(type(inputs.get('format')) is int and inputs['format'] == 1, 'input format mismatch')
    cases = inputs.get('cases')
    require(type(cases) is list and len(cases) == 36, 'input case count mismatch')
    require([c['id'] for c in cases] == ['PD310Q-%03d' % n for n in range(1, 37)], 'input ids mismatch')
    require(len(set(c['feature'] for c in cases)) == 36, 'duplicate feature')
    try:
        import pandas as pd
        import numpy as np
    except Exception as error:
        require(not args.oracle, 'reference imports unavailable: ' + type(error).__name__ + ': ' + str(error))
        capability = {'module': 'pandas', 'available': False,
                      'exception': {'type': type(error).__name__, 'message': str(error)}}
        return {'format': 1, 'capability': capability, 'cases': [{'id': c['id'], 'unavailable': 'pandas'} for c in cases], 'import_warnings': IMPORT_WARNINGS}
    if args.oracle:
        actual = {'implementation': platform.python_implementation(), 'python': platform.python_version(),
                  'pandas': pd.__version__, 'numpy': np.__version__}
        require(json.dumps(actual, sort_keys=True) == json.dumps(PINS, sort_keys=True), 'reference release pin mismatch')
    lookup_error = None
    try:
        available = callable(getattr(pd, 'qcut', None))
    except Exception as error:
        require(not args.oracle, 'reference qcut lookup failed: ' + type(error).__name__ + ': ' + str(error))
        available = False
        lookup_error = {'phase': 'lookup', 'type': type(error).__name__, 'message': str(error)}
    capability = {'module': 'pandas', 'available': True, 'qcut': available}
    if lookup_error is not None:
        capability['exception'] = lookup_error
    observer = DraftObserver(pd, np)
    rows = []
    for case in cases:
        if not available:
            rows.append({'id': case['id'], 'unavailable': 'pandas.qcut'})
            continue
        try:
            row = observer.case_after_release(case)
        except Exception as error:
            require(not args.oracle, 'reference setup/observer failure: ' + case['id'] + ': ' + type(error).__name__ + ': ' + str(error))
            row = {'id': case['id'], 'prerequisite_exception': {'type': type(error).__name__, 'message': str(error)}}
        rows.append(row)
    result = {'format': 1, 'capability': capability, 'cases': rows, 'import_warnings': IMPORT_WARNINGS}
    if args.oracle:
        with open(__file__, 'rb') as stream:
            generating_hash = hashlib.sha256(stream.read()).hexdigest()
        result['oracle'] = dict(PINS, python_build=sys.version, machine=platform.machine(), system=platform.system(), recorder_sha256=generating_hash)
    return result

def main():
    class Arguments:
        pass
    require(len(sys.argv) >= 2, 'input path required')
    args = Arguments()
    args.input = sys.argv[1]
    args.input_sha256, args.output, args.oracle = None, None, False
    index = 2
    while index < len(sys.argv):
        flag = sys.argv[index]
        if flag == '--oracle':
            require(not args.oracle, 'duplicate oracle flag')
            args.oracle = True
            index += 1
        else:
            require(flag in ['--input-sha256', '--output'] and index + 1 < len(sys.argv), 'unknown or incomplete argument')
            field = 'input_sha256' if flag == '--input-sha256' else 'output'
            require(getattr(args, field) is None, 'duplicate option')
            setattr(args, field, sys.argv[index + 1])
            index += 2
    require(type(args.input_sha256) is str and len(args.input_sha256) == 64, 'input hash required')
    result = execute(args)
    text = json.dumps(result, sort_keys=True, allow_nan=False) + '\n'
    if args.output:
        # Exclusive create is a before-write guard: never truncate/overwrite a golden.
        fd = os.open(args.output, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o644)
        with os.fdopen(fd, 'w') as stream:
            stream.write(text)
    else:
        print(text, end='')

if __name__ == '__main__':
    try:
        main()
    except Exception as error:
        sys.stderr.write(json.dumps({'fatal': type(error).__name__, 'message': str(error)}) + '\n')
        sys.exit(1)
