"""Public odeint observations; reference implementations are never read."""
import json
import math
import struct
import sys
import warnings
import numpy as np
from scipy.integrate import odeint


def encode(v):
    if isinstance(v, np.dtype):
        return {'kind': 'dtype', 'name': str(v)}
    if isinstance(v, np.ndarray):
        return {'kind': 'array', 'dtype': str(v.dtype), 'shape': list(v.shape), 'values': encode(v.tolist())}
    if isinstance(v, np.generic):
        return {'kind': 'scalar', 'dtype': str(v.dtype), 'values': encode(v.item())}
    if v is None:
        return {'kind': 'none'}
    if isinstance(v, bool):
        return {'kind': 'bool', 'value': v}
    if isinstance(v, int):
        return {'kind': 'int', 'value': str(v)}
    if isinstance(v, float):
        return {'kind': 'float', 'bits': 'nan' if math.isnan(v) else struct.pack('>d', v).hex()}
    if isinstance(v, complex):
        return {'kind': 'complex', 'real': encode(float(v.real)), 'imag': encode(float(v.imag))}
    if isinstance(v, str):
        return {'kind': 'str', 'value': v}
    if isinstance(v, (list, tuple)):
        return {'kind': type(v).__name__, 'items': [encode(x) for x in v]}
    if isinstance(v, dict):
        return {k: encode(v[k]) for k in v}
    raise TypeError('observer cannot encode ' + type(v).__name__)


def constant_rhs(state, time, slope):
    return slope

def rate_rhs(state, time, rate):
    return rate * state[0]

def diagonal_rhs(state, time, first_rate, second_rate):
    return [first_rate * state[0], second_rate * state[1]]

def oscillator_rhs(state, time, frequency):
    return [frequency * state[1], -frequency * state[0]]

def forcing_rhs(state, time, slope):
    return slope * time

def rate_first(time, state, rate):
    return rate_rhs(state, time, rate)

def diagonal_first(time, state, first_rate, second_rate):
    return diagonal_rhs(state, time, first_rate, second_rate)

def forcing_first(time, state, slope):
    return forcing_rhs(state, time, slope)

def wrong_size_rhs(state, time):
    return [0.0, 0.0]


def public_result(result, full):
    if full and isinstance(result, tuple) and len(result) == 2 and isinstance(result[1], dict):
        solution, info = result
        # Documented structure/status only; never read internal counter values,
        # work arrays, timings, step sizes or uninitialized zero-work arrays.
        return {'kind': 'full-output', 'solution': encode(solution),
                'info_keys': sorted(info.keys()),
                'message': encode(info['message']) if 'message' in info else {'kind': 'missing'}}
    return encode(result)


def observe(case):
    scope = dict(globals())
    phase = 'setup'
    result = {'id': case['id']}
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter('always')
        try:
            exec(case['setup'], scope)
            phase = 'expression'
            actual = eval(case['expr'], scope)
        except Exception as error:
            result['error'] = {'class': type(error).__name__, 'message': str(error), 'phase': phase}
        else:
            # Observer encoding errors abort the whole program.
            result['value'] = public_result(actual, case['full_output'])
        result['warnings'] = [{'class': type(w.message).__name__, 'message': str(w.message)} for w in caught]
    return result


if __name__ == '__main__':
    with open(sys.argv[1]) as stream:
        cases = json.load(stream)
    for case in cases:
        print(json.dumps(observe(case), sort_keys=True), flush=True)
