"""Public scalar-root and small linear-algebra observations; no reference source read."""
import json
import math
import struct
import sys
import warnings
import numpy as np


def type_name(value):
    cls = type(value)
    return cls.__module__ + '.' + cls.__name__


def encode(value):
    # Type/dtype/shape are observed on the original object before any extraction.
    if isinstance(value, np.ndarray):
        descriptor = {'kind': 'array', 'type': type_name(value),
                      'dtype': str(value.dtype), 'shape': list(value.shape)}
        descriptor['values'] = encode(value.tolist())
        return descriptor
    if isinstance(value, np.generic):
        descriptor = {'kind': 'scalar', 'type': type_name(value), 'dtype': str(value.dtype)}
        descriptor['value'] = encode(value.item())
        return descriptor
    if value is None:
        return {'kind': 'none', 'type': type_name(value)}
    if isinstance(value, bool):
        return {'kind': 'bool', 'type': type_name(value), 'value': value}
    if isinstance(value, int):
        return {'kind': 'int', 'type': type_name(value), 'value': str(value)}
    if isinstance(value, float):
        return {'kind': 'float', 'type': type_name(value),
                'bits': 'nan' if math.isnan(value) else struct.pack('>d', value).hex()}
    if isinstance(value, complex):
        return {'kind': 'complex', 'type': type_name(value),
                'real': encode(value.real), 'imag': encode(value.imag)}
    if isinstance(value, str):
        return {'kind': 'str', 'type': type_name(value), 'value': value}
    if isinstance(value, (list, tuple)):
        return {'kind': 'sequence', 'type': type_name(value), 'items': [encode(x) for x in value]}
    if isinstance(value, dict):
        return {'kind': 'mapping', 'type': type_name(value),
                'items': {key: encode(item) for key, item in value.items()}}
    raise TypeError('observer cannot encode ' + type_name(value))


def root_result(result, scope):
    root_class = getattr(scope['opt'], 'RootResults', None)
    return {'kind': 'RootResults', 'type': type_name(result),
            'public_isinstance': isinstance(result, root_class) if isinstance(root_class, type) else False,
            'keys': sorted(result.keys()),
            'fields': {name: encode(getattr(result, name)) for name in
                       ['root', 'iterations', 'function_calls', 'converged', 'flag', 'method']}}


def array_contract(value):
    if not isinstance(value, np.ndarray):
        raise TypeError('eigensystem field is not an ndarray: ' + type_name(value))
    return {'type': type_name(value), 'dtype': str(value.dtype), 'shape': list(value.shape)}


def eigen_result(result, both):
    # Keep original tuple/array contracts and column norms; never divide by a norm.
    if not isinstance(result, tuple) or len(result) != (3 if both else 2):
        raise TypeError('eigensystem result must have its documented tuple arity')
    values = result[0]
    contracts = [array_contract(value) for value in result]
    order = sorted(range(len(values)), key=lambda i: (values[i].real, values[i].imag))
    output = {'kind': 'eigensystem', 'type': type_name(result), 'arity': len(result),
              'original_contracts': contracts, 'eigenvalues': encode(values[order])}
    for name, vectors in zip(['left', 'right'] if both else ['right'], result[1:]):
        norms = np.sqrt(np.sum(np.abs(vectors)**2, axis=0))
        output[name + '_norms'] = encode(norms[order])
        canonical = vectors[:, order].copy()
        for column in range(canonical.shape[1]):
            anchor = canonical[np.argmax(np.abs(canonical[:, column])), column]
            if anchor != 0:
                canonical[:, column] *= np.conj(anchor) / abs(anchor)
        output[name] = encode(canonical)
    return output


def observe(case):
    scope = {'np': np}
    row = {'id': case['id']}
    phase = 'setup'
    with warnings.catch_warnings(record=True) as caught:
        warnings.simplefilter('always')
        try:
            exec(case['setup'], scope)
            phase = 'expression'
            result = eval(case['expr'], scope)
        except Exception as error:
            row['error'] = {'type': type_name(error), 'message': str(error), 'phase': phase}
        else:
            # Encoding failures abort the recorder/replay, never become KNOWN API gaps.
            mode = case['observe']
            if mode == 'root':
                row['value'] = root_result(result, scope)
            elif mode == 'root-counted':
                # The case's callbacks count their own invocations in `calls`, so the
                # real number of calls is pinned beside the reported function_calls.
                row['value'] = root_result(result, scope)
                row['value']['callback_calls'] = encode(list(scope['calls']))
            elif mode == 'root-pair':
                if not isinstance(result, tuple) or len(result) != 2:
                    raise TypeError('brentq full_output must return a pair')
                row['value'] = {'kind': 'sequence', 'type': type_name(result),
                                'items': [encode(result[0]), root_result(result[1], scope)]}
            elif mode in ['eig', 'eig-both']:
                row['value'] = eigen_result(result, mode == 'eig-both')
            elif mode == 'plain':
                row['value'] = encode(result)
            else:
                raise ValueError('unknown observation mode')
        row['warnings'] = [{'type': type_name(item.message), 'message': str(item.message)} for item in caught]
    return row


if __name__ == '__main__':
    with open(sys.argv[1]) as stream:
        cases = json.load(stream)
    for case in cases:
        print(json.dumps(observe(case), sort_keys=True), flush=True)
