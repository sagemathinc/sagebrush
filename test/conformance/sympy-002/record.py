"""Observe synthetic public tutorial APIs; never inspect implementation source."""
import json
import platform
import sys

try:
    import sympy as sp
    capability = {'module': 'sympy', 'available': True}
except Exception as error:
    capability = {'module': 'sympy', 'available': False,
                  'exception': {'type': type(error).__name__, 'message': str(error)}}


def metadata(value):
    original = type(value)
    result = {'type': {'module': original.__module__, 'name': original.__name__}}
    # Read original public attributes before any scalar/container conversion.
    if hasattr(value, 'dtype'):
        result['dtype'] = str(value.dtype)
    if hasattr(value, 'shape'):
        result['shape'] = encode(value.shape)
    return result


def encode(value, unordered=False):
    result = metadata(value)
    if isinstance(value, dict):
        result['bindings'] = sorted([[encode(k), encode(v)] for k, v in value.items()],
                                    key=lambda pair: json.dumps(pair[0], sort_keys=True))
    elif isinstance(value, (list, tuple, set, frozenset)):
        result['items'] = [encode(item) for item in value]
        if unordered or isinstance(value, (set, frozenset)):
            result['items'] = sorted(result['items'], key=lambda item: json.dumps(item, sort_keys=True))
    elif value is None or isinstance(value, (str, bool, int)):
        result['value'] = value
    elif isinstance(value, float):
        result['float64'] = value.hex()
    else:
        # Public original scalar text, without simplify/equality/numerical checking.
        result['text'] = str(value)
    return result


def observe(cases):
    rows = []
    for case in cases:
        if not capability['available']:
            rows.append({'id': case['id'], 'unavailable': 'sympy'})
            continue
        scope = {'sp': sp}
        phase = 'execute'
        try:
            exec(case['program'], scope)
            value = eval(case['expression'], scope)
            phase = 'observe'
            value = encode(value, unordered=case['ordering'] == 'solutions')
            row = {'id': case['id'], 'value': value}
        except Exception as error:
            row = {'id': case['id'], 'exception': {'phase': phase,
                   'type': type(error).__name__, 'message': str(error)}}
        rows.append(row)
    return rows


inputs = json.load(open(sys.argv[1]))
if '--oracle' in sys.argv:
    import mpmath
    assert platform.python_implementation() == 'CPython'
    assert platform.python_version() == '3.14.10'
    assert capability['available'] and sp.__version__ == '1.14.0'
    assert mpmath.__version__ == '1.3.0'
result = {'format': 1, 'capability': capability, 'cases': observe(inputs['cases'])}
if '--oracle' in sys.argv:
    result['oracle'] = {'system': 'sympy', 'version': sp.__version__, 'mpmath': mpmath.__version__,
                        'python': platform.python_version(), 'implementation': platform.python_implementation(),
                        'python_build': sys.version, 'machine': platform.machine(), 'platform': platform.system()}
print(json.dumps(result, sort_keys=True, allow_nan=False))
