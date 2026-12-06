"""Original scalar/0-d metadata before value coercion; public APIs only."""
import json
import math
import struct
import sys
import warnings
import numpy as np


def number(v):
    if v is None:
        return {'kind': 'none'}
    if isinstance(v, bool):
        return {'kind': 'bool', 'value': v}
    if isinstance(v, int):
        return {'kind': 'int', 'value': str(v)}
    if isinstance(v, float):
        return {'kind': 'float64', 'bits': 'nan' if math.isnan(v) else struct.pack('>d', v).hex()}
    if isinstance(v, complex):
        return {'kind': 'complex', 'real': number(float(v.real)), 'imag': number(float(v.imag))}
    if isinstance(v, list):
        return {'kind': 'list', 'items': [number(x) for x in v]}
    raise TypeError('value encoder cannot observe ' + type(v).__name__)


def describe(v):
    # Read original type, dtype, shape and ndim before tolist/int/float/complex.
    original = {'module': type(v).__module__, 'name': type(v).__name__}
    if isinstance(v, np.ndarray):
        d = {'kind': 'ndarray', 'type': original, 'dtype': str(v.dtype), 'shape': list(v.shape), 'ndim': v.ndim}
        d['value'] = number(v.tolist())
        return d
    if isinstance(v, np.generic):
        d = {'kind': 'numpy-scalar', 'type': original, 'dtype': str(v.dtype), 'shape': list(v.shape), 'ndim': v.ndim}
        kind = v.dtype.kind
        # Do not rely on .item() while testing that method's availability/boxing.
        if kind in 'iu':
            plain = int(v)
        elif kind == 'f':
            plain = float(v)
        elif kind == 'b':
            plain = bool(v)
        elif kind == 'c':
            plain = complex(v)
        else:
            raise TypeError('unsupported scalar dtype ' + str(v.dtype))
        d['value'] = number(plain)
        return d
    if isinstance(v, (list, tuple)):
        return {'kind': type(v).__name__, 'type': original, 'items': [describe(x) for x in v]}
    return {'kind': 'python-scalar', 'type': original, 'dtype': None, 'shape': None, 'ndim': None, 'value': number(v)}


def observe(case, mutant=None):
    scope = {'np': np}
    row = {'id': case['id']}
    phase = 'setup'
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter('always')
        try:
            exec(case['setup'], scope)
            phase = 'expression'
            expr = case['argument_control'] if mutant == 'ignore-arguments' and 'argument_control' in case else case['expr']
            value = eval(expr, scope)
            if mutant == 'python-int' and isinstance(value, np.integer):
                value = int(value)
            if mutant == 'unwrap-zero-d' and isinstance(value, np.ndarray) and value.ndim == 0:
                value = value[()]
            if mutant == 'wrong-result' and case['feature'] == 'bare integer scalar boxing':
                value = np.int64(18)
        except Exception as error:
            row['error'] = {'class': type(error).__name__, 'message': str(error), 'phase': phase}
        else:
            # Observation failures abort instead of being hidden by a KNOWN.
            row['value'] = describe(value)
            if mutant == 'missing-observation' and row['value']['kind'] in ('ndarray', 'numpy-scalar'):
                del row['value']['shape']
        row['warnings'] = [{'class': type(w.message).__name__, 'message': str(w.message)} for w in caught]
    return row


if __name__ == '__main__':
    if '--oracle' in sys.argv:
        import platform
        if platform.python_version() != '3.14.10':
            raise ValueError('Python version must be 3.14.10')
        if np.__version__ != '2.5.1':
            raise ValueError('NumPy version must be 2.5.1')
    mutant = sys.argv[sys.argv.index('--mutant') + 1] if '--mutant' in sys.argv else None
    with open(sys.argv[1]) as f:
        cases = json.load(f)
    print(json.dumps({'format': 1, 'cases': [observe(c, mutant) for c in cases]}, sort_keys=True, indent=2))
