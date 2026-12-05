# Independent synthetic observations for the public fill_diagonal contract.
# The checked-in output is recorded with CPython 3.14.10 / NumPy 2.5.1.
import json
import numpy as np


def observe(name, a, val, wrap=False, base=None):
    try:
        result = np.fill_diagonal(a, val, wrap=wrap)
        status = [type(result).__name__, result]
    except Exception as e:
        # Invalid cast wording comes from the existing dtype converter; require the
        # exact exception class and unchanged data, not its scalar repr in the message.
        status = [type(e).__name__] if name == 'invalid cast' else [type(e).__name__, str(e)]
    row = [name, status]
    for value in (a, base):
        if isinstance(value, np.ndarray):
            row.append([list(value.shape), str(value.dtype), repr(value.tolist())])
    print(json.dumps(row))


# The issue's square array, plus independent rectangular and degenerate shapes.
for shape in ((3, 3), (5, 3), (3, 5), (1, 4), (4, 1), (0, 3), (3, 0), (0, 0)):
    for wrap in (False, True):
        for label, val in (('scalar', 1), ('cycle', [7, 9]), ('empty', [])):
            observe('%s %s %s' % (shape, wrap, label), np.zeros(shape, dtype='int32'), val, wrap)

# Array-like values flatten in C order, then repeat or truncate.
observe('nested values', np.zeros((5, 5), dtype='int64'), [[2, 4], [6, 8]])
observe('truncate', np.zeros((2, 2), dtype='int32'), [3, 5, 7, 9])
observe('array scalar', np.zeros((2, 2)), np.array(1.25))
observe('empty nested values', np.zeros((2, 2)), np.empty((2, 0)))
for shape in ((2, 2, 2), (3, 3, 3, 3), (1, 1, 1), (0, 0, 0)):
    observe('nd %s' % (shape,), np.zeros(shape, dtype='int16'), [3, 6], True)

# Each view's base is observed: writing a flattened copy cannot pass these rows.
base = np.arange(20).reshape(4, 5)
observe('transpose', base.T, [40, 50], True, base)
base = np.arange(30).reshape(5, 6)
observe('strided offset', base[1::2, ::2], [60, 70], False, base)
base = np.arange(24).reshape(6, 4)
observe('negative rows wrapped', base[::-1, :], [80, 90], True, base)
base = np.arange(16).reshape(4, 4)
observe('negative columns', base[:, ::-1], [20, 30], False, base)
base = np.arange(64).reshape(4, 4, 4)
observe('nd strided', base[::2, ::2, ::2], [70, 80], False, base)
base = np.arange(16).reshape(4, 4)
observe('aliased values', base, base[0, :], False, base)
val = np.arange(6).reshape(2, 3).T
observe('noncontiguous values', np.zeros((5, 5), dtype='int32'), val)

for dtype, val in (('bool', [0, -2]), ('int8', [2.75, -3.25]), ('uint16', [2, 400]),
                   ('float32', [1.25, -2.5]), ('complex128', [1+2j, -3j]),
                   ('U3', ['longer', 'a']), ('object', [None, 'item'])):
    observe('dtype '+dtype, np.zeros((3, 3), dtype=dtype), val)

observe('nonfinite and signed zero', np.zeros((4, 4)), [-0.0, np.inf, np.nan])

# Invalid dimension/shape and writeability; observe preserved contents on errors.
observe('one dimension', np.arange(3), 1)
observe('zero dimensions', np.array(3), 1)
observe('unequal dimensions', np.zeros((2, 3, 2)), 1)
observe('unequal empty dimensions', np.zeros((0, 1, 0)), 1)
observe('list destination', [[0, 0], [0, 0]], 1)
for shape, val in (((2, 2), 1), ((2, 2), []), ((0, 0), 1)):
    a = np.zeros(shape)
    a.flags.writeable = False
    observe('readonly %s %s' % (shape, repr(val)), a, val)
observe('invalid cast', np.zeros((2, 2), dtype='int32'), ['bad'])
