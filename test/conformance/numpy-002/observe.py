"""Execute public APIs and encode public observations; no reference source access."""
import json
import math
import struct
import sys
import warnings
import numpy as np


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


def canonical_eig(a):
    # Canonicalize only eigenpair representation; never recompute target math
    # with target NumPy. Both oracles run the same Python scalar operations.
    result = np.linalg.eig(a)
    result_type = type(result).__name__
    # Read the actual named fields: a plain tuple must not satisfy this API.
    w = result.eigenvalues
    v = result.eigenvectors
    # EigResult is a namedtuple: `w, v = eig(a)` and indexing must give the
    # same objects as the named fields, so a non-tuple class with only these
    # attributes must not satisfy this API either.
    w2, v2 = result
    tuple_api = {'is_tuple': isinstance(result, tuple), 'length': len(result),
                 'unpacks_to_fields': w2 is w and v2 is v,
                 'indexes_to_fields': result[0] is w and result[1] is v}
    values = w.tolist()
    vectors = v.tolist()
    order = sorted(range(len(values)), key=lambda j: (float(complex(values[j]).real), float(complex(values[j]).imag)))
    columns = []
    raw_column_norms = []
    for j in order:
        column = [complex(row[j]) for row in vectors]
        norm = math.sqrt(sum(abs(x)**2 for x in column))
        # Capture the returned length before legacy phase/unit normalization.
        raw_column_norms.append(norm)
        pivot = next(x for x in column if abs(x) > 1e-12)
        phase = pivot.conjugate() / abs(pivot)
        columns.append([x * phase / norm for x in column])
    return {'kind': 'eigensystem', 'result_type': result_type, 'tuple_api': tuple_api,
            'raw_column_norms': raw_column_norms,
            'values_dtype': str(w.dtype), 'vectors_dtype': str(v.dtype),
            'values_shape': list(w.shape), 'vectors_shape': list(v.shape),
            'eigenvalues': [complex(values[j]) for j in order], 'eigenvectors': columns}


def observe(case):
    scope = {'np': np, 'canonical_eig': canonical_eig}
    result = {'id': case['id']}
    phase = 'setup'
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter('always')
        try:
            exec(case['setup'], scope)
            phase = 'expression'
            v = eval(case['expr'], scope)
        except Exception as error:
            result['error'] = {'class': type(error).__name__, 'message': str(error), 'phase': phase}
        else:
            # Encoder errors must abort, not become KNOWN target mismatches.
            result['value'] = encode(v)
        result['warnings'] = [{'class': type(w.message).__name__, 'message': str(w.message)} for w in caught]
    return result


if __name__ == '__main__':
    with open(sys.argv[1]) as stream:
        cases = json.load(stream)
    for case in cases:
        print(json.dumps(observe(case), sort_keys=True), flush=True)
