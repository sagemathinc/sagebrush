"""Observe public symbolic results; use no restricted reference source or mathematical equivalence checker."""
import json
import platform
import sys

try:
    import sympy as sp
    capability = {'module': 'sympy', 'available': True}
except Exception as error:
    capability = {'module': 'sympy', 'available': False,
                  'exception': {'type': type(error).__name__, 'message': str(error)}}


def encode(value):
    if isinstance(value, dict):
        pairs = [[encode(k), encode(v)] for k, v in value.items()]
        return {'mapping': sorted(pairs, key=lambda pair: json.dumps(pair[0], sort_keys=True))}
    if isinstance(value, (list, tuple)):
        return {'sequence': [encode(x) for x in value]}
    if value is None or isinstance(value, (str, bool)):
        return value
    if isinstance(value, int):
        return {'integer': str(value)}
    # Public serialization of the original scalar result, with no simplify/equality/solve verification step.
    return {'sympy_srepr': sp.srepr(value)}


def observe(cases):
    results = []
    if capability['available']:
        u, v = sp.symbols('u v')
    for case in cases:
        if not capability['available']:
            results.append({'id': case['id'], 'unavailable': 'sympy'})
            continue
        try:
            value = eval(case['expression'], {'sp': sp, 'u': u, 'v': v})
            if case['ordering'] == 'solution-set':
                # Finite solution sets are unordered; sort serialized entries and retain every entry, including duplicates.
                value = {'container_type': type(value).__name__, 'solutions': sorted([encode(x) for x in value], key=lambda x: json.dumps(x, sort_keys=True))}
            else:
                value = encode(value)
            row = {'id': case['id'], 'value': value}
        except Exception as error:
            row = {'id': case['id'], 'exception': {'type': type(error).__name__, 'message': str(error)}}
        results.append(row)
    return results


inputs = json.load(open(sys.argv[1]))
result = {'format': 1, 'capability': capability, 'cases': observe(inputs['cases'])}
if '--oracle' in sys.argv:
    import mpmath
    assert platform.python_implementation() == 'CPython'
    assert platform.python_version() == '3.14.10'
    assert capability['available'] and sp.__version__ == '1.14.0'
    assert mpmath.__version__ == '1.3.0'
    result['oracle'] = {'system': 'sympy', 'version': sp.__version__, 'mpmath': mpmath.__version__,
                        'python': platform.python_version(), 'implementation': platform.python_implementation(),
                        'python_build': sys.version, 'machine': platform.machine(), 'system_platform': platform.system()}
print(json.dumps(result, sort_keys=True, allow_nan=False))
