"""Black-box observer shared byte-for-byte by reference recording and replay."""
import json
import math
import struct
import sys
import warnings
import numpy as np
import pandas as pd


def value(v):
    if isinstance(v, pd.Series):
        # Selections keep their dtype, name and index labels: comparing values alone
        # would let a wrong label or dtype pass.
        return {'series': str(v.dtype), 'name': value(v.name),
                'index': value(v.index.tolist()), 'values': value(v.tolist())}
    if isinstance(v, np.dtype):
        return {'dtype': str(v)}
    if isinstance(v, np.ndarray):
        return {'array': str(v.dtype), 'shape': list(v.shape), 'values': value(v.tolist())}
    if isinstance(v, np.generic):
        return {'scalar': str(v.dtype), 'value': value(v.item())}
    if v is None:
        return {'none': True}
    if isinstance(v, bool):
        return {'bool': v}
    if isinstance(v, int):
        return {'int': str(v)}
    if isinstance(v, float):
        return {'float64': 'nan' if math.isnan(v) else struct.pack('>d', v).hex()}
    if isinstance(v, complex):
        return {'complex': [value(float(v.real)), value(float(v.imag))]}
    if isinstance(v, str):
        return {'str': v}
    if isinstance(v, dict):
        return {'dict': [[value(k), value(v[k])] for k in v]}
    if isinstance(v, (list, tuple)):
        return {'sequence': type(v).__name__, 'items': [value(x) for x in v]}
    raise TypeError('observer does not encode ' + type(v).__name__)


def observe(case):
    # seterr is process state; each case starts from the same NumPy defaults.
    np.seterr(divide='warn', over='warn', under='ignore', invalid='warn')
    scope = {'np': np, 'pd': pd}
    result = {'id': case['id']}
    phase = 'setup'
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter('always')
        try:
            exec(case['setup'], scope)
            phase = 'expression'
            actual = eval(case['expr'], scope)
        except Exception as error:
            result['error'] = {'class': type(error).__name__, 'message': str(error), 'phase': phase}
        else:
            # Encoding failures are harness failures, never product xfails.
            result['value'] = value(actual)
        result['warnings'] = [{'class': type(w.message).__name__, 'message': str(w.message)} for w in caught]
    return result


if __name__ == '__main__':
    with open(sys.argv[1]) as stream:
        cases = json.load(stream)
    for case in cases:
        print(json.dumps(observe(case), sort_keys=True), flush=True)
