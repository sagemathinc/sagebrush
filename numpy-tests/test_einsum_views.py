# einsum of a lone operand with no letter summed is a view, as NumPy's: a repeated index's diagonal, a transpose,
# writes going through to the operand; read-only where the operand is, empty operands included
import numpy as np

a = np.arange(9).reshape(3, 3)
d = np.einsum('ii->i', a)
d[1] = 99
print(a[1, 1], d.flags.writeable, d.base is not None)
x = np.arange(27.0).reshape(3, 3, 3)
v = np.einsum('iij->ji', x)
v[0, 1] = -1.0
print(x[1, 1, 0], v.shape, np.einsum('iii->i', x).tolist(), np.einsum('iji->ij', x).shape)
t = np.einsum('ij->ji', a)
t[0, 2] = -5
print(a[2, 0], t.flags.writeable)
for shape, spec in (((0, 3), 'ij->ji'), ((3, 0), 'ij->ji'), ((0, 0), 'ii->i'), ((2, 3), 'ij->ji'), ((3, 3), 'ii->i'),
                    ((0, 2, 2), 'kii->ik')):
    r = np.zeros(shape)
    r.flags.writeable = False
    e = np.einsum(spec, r)
    print(spec, shape, e.shape, e.flags.writeable)
    try:
        e[...] = 1
        print("written")
    except ValueError as err:
        print("ValueError", err)
# summed or several operands: a new array, writeable
r = np.arange(9.0).reshape(3, 3)
r.flags.writeable = False
for e in (np.einsum('ii->', r), np.einsum('ij->i', r), np.einsum('ij,jk->ik', r, r), np.einsum('ii,ii->i', r, r),
          np.einsum('ij->ji', np.zeros((0, 3)), optimize=True)):
    print(np.asarray(e).tolist(), np.asarray(e).flags.writeable if np.ndim(e) else "scalar")
e = np.einsum('ij,jk->ik', np.zeros((0, 2)), np.zeros((2, 3)))
print(e.shape, e.flags.writeable)
# strings and objects: the same views
for a in (np.array([["a", "b"], ["c", "d"]]), np.array([[1, "x"], [None, 2.5]], dtype=object)):
    e = np.einsum('ii->i', a)
    e[1] = "z"
    print(a.tolist(), e.tolist(), e.flags.writeable, np.einsum('ij->ji', a).tolist())
    a.flags.writeable = False
    r = np.einsum('ii->i', a)
    print(r.flags.writeable, np.einsum('ij->ji', a).flags.writeable)
    try:
        r[0] = "q"
        print("written")
    except ValueError as err:
        print("ValueError", err)
# summed over a repeated index: the diagonal summed in the order it was before views (a cancellation shows it)
a = np.zeros((2, 2, 3))
a[0, 0] = [1e20, -1e20, 1]
a[1, 1] = 1
print(np.einsum('iij->', a), np.einsum('iij->j', a), np.einsum('ii->', a[:, :, 0]))
