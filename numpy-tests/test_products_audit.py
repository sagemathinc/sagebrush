# Products against NumPy: einsum's dtype over three or more operands (result_type of the whole sequence), dot's
# scaling by a lone element (inner, tensordot, dot: an axpy that a zero scale skips), matmul's batched layout, the
# positional-only operands of inner and matmul, einsum's fresh results and its order of summation
import numpy as np


def show(x):
    a = np.asarray(x)
    vals = [repr(complex(v)) if a.dtype.kind == "c" else repr(float(v)) if a.dtype.kind == "f" else repr(v)
            for v in a.ravel().tolist()]
    return "%s %s %s" % (a.dtype, a.shape, vals)


def attempt(f):
    try:
        return show(f())
    except Exception as e:
        return "%s: %s" % (type(e).__name__, e)


# ---- result_type over a sequence: the dtype NumPy numbers last, promoted with each of the others
ts = [np.bool_, np.int8, np.uint8, np.int16, np.uint16, np.int32, np.uint32, np.int64, np.uint64,
      np.float32, np.float64, np.complex64, np.complex128]
for seq in [(np.int8, np.uint16, np.float32), (np.float32, np.int8, np.uint16), (np.uint16, np.float32, np.int8),
            (np.int16, np.uint32, np.complex64), (np.int8, np.uint16, np.uint32, np.float32),
            (np.int8, np.uint64, np.float32), (np.int8, np.uint8, np.uint16), (np.bool_, np.int8, np.uint8),
            (np.int16, np.uint16, np.complex64), (np.int32, np.int8, np.uint8, np.uint16, np.float32),
            (np.int8, np.uint16), (np.int8, np.uint16, np.float32, 1.0), (np.int8, np.uint16, np.float32, 1j)]:
    print([np.dtype(t).name if not isinstance(t, (float, complex)) else t for t in seq], np.result_type(*seq))
n = 0
for i in ts:
    for j in ts:
        for k in ts:
            n += hash(str(np.result_type(i, j, k))) % 7 if False else 0
            if np.result_type(i, j, k) != np.result_type(k, i, j):
                print("order matters", i, j, k)
print("three-way table", [str(np.result_type(ts[a], ts[b], ts[c])) for a, b, c in
                          [(1, 4, 9), (2, 3, 9), (8, 1, 9), (6, 3, 11), (4, 1, 11), (0, 8, 9), (7, 8, 10)]])

# ---- einsum's dtype and value over three operands
i8, u16, f32 = np.array([3], np.int8), np.array([1], np.uint16), np.array([0.1], np.float32)
for ops in [(i8, u16, f32), (f32, i8, u16), (u16, f32, i8)]:
    print(show(np.einsum('i,i,i->i', *ops)))
print(show(np.einsum('i,i->i', i8, f32)), show(np.einsum('i,i->i', i8, u16)))
print(show(np.einsum('i,i,i->', np.array([1, 2], np.int16), np.array([3, 4], np.uint16), np.array([0.5, 0.25], np.float32))))
print(show(np.einsum('i,j,k->ijk', np.array([2], np.int8), np.array([3], np.uint8), np.array([1.5], np.complex64))))
print(show(np.einsum('i,i,i->i', np.array([7], np.int8), np.array([9], np.uint16), np.array([5], np.uint32))))

# ---- dot, inner and tensordot: one operand a lone element scales the other (OpenBLAS's axpy; a zero scale leaves
# zeros); one output element is the product itself; matmul is not this
a, b = [[np.inf], [np.inf]], [[0.]]
print(show(np.inner(a, b)), show(np.tensordot(a, b, 1)), show(np.dot(a, b)), show(np.matmul(a, b)))
cases = [
    ([[np.inf], [np.nan]], [[0.]]), ([[1.], [np.inf], [-0.]], [[-0.]]), ([[0.]], [[np.inf, -np.inf, 2.]]),
    ([[np.inf], [3.]], [0.]), ([0.], [[np.nan, 1., -np.inf]]), ([[2.]], [[-0.]]), ([-0.], [[3.]]), ([[-0.]], [[0.]]),
    ([[np.inf]], [[0.]]), ([[1.], [-1.]], [[-0.]]), ([[-1.], [2.]], [[3.]]), ([[0.], [-0.]], [[-2.]]),
    ([[np.nan], [1.]], [[np.inf]]), ([[np.inf, 0.], [1., 2.]], [[0.], [1.]]), ([np.inf, 0.], [0., 1.]),
]
for x, y in cases:
    for dt in (np.float64, np.float32, np.complex128):
        X, Y = np.array(x, dt), np.array(y, dt)
        print(dt.__name__, x, y, attempt(lambda: np.dot(X, Y)), attempt(lambda: np.tensordot(X, Y, 1)),
              attempt(lambda: np.inner(X, Y.T)), attempt(lambda: np.matmul(X, Y)))
# (complex scales: a zero scale skips; a product of one element; complex64's each step rounded in float32)
for x, y in [([[0j]], [[np.inf + 0j, 1 + 2j]]), ([[np.nan + 1j], [2 + 0j]], [[0j]]), ([[2 + 2j]], [[-0. + 0j]]),
             ([[1.2 - 0.7j]], [[-1.3 + 0.4j]]), ([[-0.03 + 1.47j]], [-0.97 - 0.19j])]:
    for dt in (np.complex128, np.complex64):
        X, Y = np.array(x, dt), np.array(y, dt)
        print(dt.__name__, attempt(lambda: np.dot(X, Y)), attempt(lambda: np.tensordot(X, Y, 1)), attempt(lambda: np.inner(X, Y.T)))
# (more than two dimensions: NumPy's dot sums, not the scaling; tensordot reshapes to two)
big = np.full((2, 1, 1), np.inf)
print(show(np.dot(big, [[0.]])), show(np.inner(big, [[0.]])), show(np.tensordot(big, [[0.]], 1)))
print(show(np.tensordot(np.full((2, 1, 1), np.inf), np.zeros((1, 1, 3)), 1)))
print(show(np.dot(np.full((2, 1), np.inf), np.zeros((1, 1)), out=np.empty((2, 1)))))
# (mixed dtypes: the product's dtype first)
print(show(np.dot(np.array([[np.inf], [1.0]]), np.array([[0]]))), show(np.dot(np.array([[0]], np.int8), np.array([[np.inf, 1.0]], np.float32))))
print(show(np.inner(np.array([[-0.0], [3]]), np.array([[2]]))), show(np.dot(np.array([[5], [6]]), np.array([[0]]))))
# (empty contractions and an empty lone element)
print(show(np.dot(np.ones((1, 0)), np.ones((0, 1)))), show(np.inner(np.ones((1, 0)), np.ones((1, 0)))))
print(show(np.tensordot(np.ones((1, 0)), np.ones((0, 3)), 1)), show(np.tensordot(np.ones((2, 0)), np.ones((0, 1)), 1)))
# (vdot is a dot of the flattened operands, not the scaling)
print(show(np.vdot([-0.0], [2.0])), show(np.vdot([[np.inf]], [[0.0]])), show(np.vdot([1, 2], [3, 4])), show(np.vdot([[1j]], [[2]])))
# (errors, NumPy's words)
for f in (lambda: np.inner([1, 2], [1, 2, 3]), lambda: np.inner([[1, 2]], [[1, 2, 3]]), lambda: np.inner([[1, 2]], [1, 2, 3]),
          lambda: np.inner(np.ones((2, 2, 2)), [1, 2, 3]), lambda: np.inner(np.ones((2, 2)), np.ones((4, 3, 3))),
          lambda: np.tensordot(np.ones((2, 3)), np.ones((4, 2)), 1), lambda: np.tensordot(np.ones((2, 3)), np.ones((3, 2)), ([0], [0])),
          lambda: np.tensordot(np.ones((2, 3)), np.ones((2, 3)), ([0, 1], [1, 0]))):
    print(attempt(f))

# ---- batched matmul: the result laid out in the operands' order of their batch axes, the core axes innermost
x = np.arange(4).reshape(2, 2, 1, 1).swapaxes(0, 1)
print((x @ x).strides, (x @ x).tolist())
b5 = np.arange(24.).reshape(2, 3, 4, 1, 1)
for p, q in [(b5.transpose(2, 0, 1, 3, 4), b5.transpose(2, 0, 1, 3, 4)), (b5.transpose(2, 0, 1, 3, 4), np.ones((1, 1))),
             (b5[::-1], b5[::-1]), (b5[:, ::-1], b5), (b5.transpose(2, 1, 0, 3, 4)[::-1], np.ones((4, 1, 2, 1, 1))),
             (np.ones((3, 1, 2, 2)).transpose(1, 0, 2, 3), np.ones((3, 4, 2, 2)).transpose(1, 0, 2, 3)),
             (np.ones((2, 3, 2, 2)).transpose(1, 0, 2, 3), np.ones((2, 2, 3))),
             (np.ones((2, 3, 2)), np.ones((2, 3, 2, 2)).transpose(1, 0, 2, 3)),
             (np.ones((2, 3, 2, 4)).transpose(1, 0, 2, 3), np.ones(4)), (np.ones(2), np.ones((2, 3, 2, 4)).transpose(1, 0, 2, 3)),
             (np.ones((2, 3, 1, 2)).transpose(1, 0, 2, 3)[:, :, :, ::-1], np.ones((2, 2)))]:
    r = p @ q
    print(r.shape, r.strides, r.flags.c_contiguous, r.flags.owndata, r.base is None)
for dt in (np.int64, np.float32, np.complex128, np.complex64, np.bool_, np.int8):
    m = (np.arange(24).reshape(2, 3, 2, 2) % 3).astype(dt)
    if dt in (np.complex128, np.complex64):
        m = (m + 1j * m[::-1]).astype(dt)
    m = m.transpose(1, 0, 2, 3)
    r = m @ m
    print(dt.__name__, r.dtype, r.strides, show(r), np.matmul(m, m[0, 0]).strides, np.matmul(m, m[0, 0, 0]).strides)

# ---- positional-only operands
for f in (lambda: np.inner(a=[2], b=[3]), lambda: np.inner([2], b=[3]), lambda: np.inner([2]),
          lambda: np.matmul(a=[2], b=[3]), lambda: np.matmul([2], b=[3]), lambda: np.matmul([2]),
          lambda: np.matmul(x1=[2], x2=[3]), lambda: np.matmul([2], [3], None, out=None), lambda: np.matmul([2], [3], foo=1),
          lambda: np.inner([2], [3]), lambda: np.matmul([2], [3]), lambda: np.matmul([1., 2.], [3., 4.], np.empty(())),
          lambda: np.matmul([[1., 2.]], [[3.], [4.]], out=np.empty((1, 1)))):
    print(attempt(f))

# ---- einsum: a computed result owns its data; a lone operand only viewed stays a view
A = np.arange(6.).reshape(2, 3)
B = np.arange(6.).reshape(3, 2)
C = np.arange(24.).reshape(2, 3, 4)
for s, ops in [("ij->j", ([[2]],)), ("ij->j", (A,)), ("ij,ij->ji", (A, A)), ("ij,jk->ki", (A, B)), ("ij->ji", (A,)),
               ("ijk->kji", (C,)), ("ijk,ijk->kj", (C, C)), ("ij,j->ji", (A, np.ones(3))), ("i,j->ji", (np.ones(2), np.ones(3))),
               ("ii->i", (np.eye(3),)), ("ij->ij", (A,)), ("ij,ij->ij", (A.T, A.T)), ("ijk->ki", (C,)), ("ij", ([[2]],)),
               ("ji", (A,)), ("ij->ij", (np.int8([[1]]),)), ("ij->i", (np.int8([[1, 2]]),)), ("ij,jk", (A.T[::-1], A))]:
    r = np.einsum(s, *ops)
    print(s, r.strides, r.flags.owndata, r.base is None, r.flags.writeable, show(r))

# ---- einsum's order of summation, NumPy's unoptimized one: its iterator's axes and chunks, its kernels' SIMD lanes
M = np.array([[1e16, 1, -1e16, 1]])
print(show(np.einsum('ij,jk->ik', M, np.ones((4, 1)))), show(np.einsum('i,i->', M[0], np.ones(4))), show(np.einsum('ij->i', M)))
z = np.zeros((2, 2, 3))
z[0, 0] = [1e20, -1e20, 1]
z[1, 1] = 1
print(show(np.einsum('iij->i', z)), show(np.einsum('iij,j->', z, np.ones(3))), show(np.einsum('iij->', z)))
rng = np.random.default_rng(8081)
for n in (3, 4, 7, 8, 9, 16, 17, 33, 100, 8191, 8192, 8193, 20000):
    v = rng.choice([1e16, -1e16, 1.0, -1.0, 3.0, 0.5], size=n)
    w = rng.choice([1.0, -1.0, 2.0], size=n)
    for dt in (np.float64, np.float32):
        V, Wt = v.astype(dt), w.astype(dt)
        print(n, dt.__name__, show(np.einsum('i->', V)), show(np.einsum('i,i->', V, Wt)), show(np.einsum('i,i,i->', V, Wt, Wt)),
              show(np.einsum('i,->', V, dt(3))), show(np.einsum(',i->', dt(3), V)), show(np.einsum('i,i->', V[::-1], Wt)),
              show(np.einsum('i,i->', V, Wt.astype(np.int8))))
    cv = (v + 1j * w[::-1]).astype(np.complex128)
    print(n, show(np.einsum('i->', cv)), show(np.einsum('i,i->', cv, cv)), show(np.einsum('i,i->', cv.astype(np.complex64), w.astype(np.float32))))
for shape, spec in [((5, 9), 'ij->i'), ((5, 9), 'ij->j'), ((9, 5), 'ij->'), ((3, 4, 5), 'ijk->ik'), ((3, 4, 5), 'ijk->'),
                    ((4, 4), 'ii->'), ((6, 7), 'ji->j')]:
    X = rng.choice([1e16, -1e16, 1.0, -1.0, 3.0], size=shape)
    print(spec, show(np.einsum(spec, X)), show(np.einsum(spec, X.astype(np.float32))), show(np.einsum(spec, X.T.copy().T)))
for sa, sb, spec in [((3, 9), (9, 4), 'ij,jk->ik'), ((3, 9), (4, 9), 'ij,kj->ik'), ((9, 3), (9, 4), 'ji,jk->ik'),
                     ((2, 3, 9), (9, 3), 'bij,jk->bik'), ((5, 17), (17,), 'ij,j->i'), ((17, 5), (17,), 'ji,j->i'),
                     ((3, 8), (3, 8), 'ij,ij->'), ((3, 8), (3, 8), 'ij,ij->j'), ((4, 3), (3, 5), 'ij,jk->ki')]:
    X = rng.choice([1e16, -1e16, 1.0, -1.0, 3.0, 0.25], size=sa)
    Y = rng.choice([1.0, -1.0, 2.0, 1e-3], size=sb)
    print(spec, show(np.einsum(spec, X, Y)), show(np.einsum(spec, X.astype(np.float32), Y.astype(np.float32))),
          show(np.einsum(spec, X, Y.astype(np.int32))), show(np.einsum(spec, X.astype(np.complex128), Y)))
# (three operands and more; transposed and strided views)
X = rng.choice([1e16, -1e16, 1.0, -1.0, 3.0], size=(6, 10))
print(show(np.einsum('ij,ij,ij->i', X, X[::-1], np.ones((6, 10)))), show(np.einsum('ij,j,i->', X, np.ones(10), np.ones(6))),
      show(np.einsum('ij,ij,ij,ij->j', X, X, X[:, ::-1], np.ones((6, 10)))), show(np.einsum('ij->i', X[:, ::2])), show(np.einsum('ji->i', X.T)))


# ---- review witnesses: an optimized einsum of two operands is NumPy's bmm_einsum (a matmul), not the unoptimized sums
def kind(f):
    try:
        r = f()
        return "%s %s %s" % (type(r).__name__, show(r), np.asarray(r).strides)
    except Exception as e:
        return "%s: %s" % (type(e).__name__, e)


M4 = [[1e16, 1., -1e16, 1.]]
for opt in (True, 'greedy', 'optimal', False):
    for s, ops in [('ij,jk->ik', (M4, np.ones((4, 1)))), ('ij,jk', (M4, np.ones((4, 1)))), ('i,i->', (M4[0], np.ones(4))),
                   ('ij->', (np.array(M4),)), ('i,j->ij', ([1e16, 1.], [1., 3.])), ('ij,ij->i', (M4, M4)),
                   ('ij,jk->ki', (np.arange(6.).reshape(2, 3), np.arange(12.).reshape(3, 4))),
                   ('ij,kj->ik', (np.arange(6.).reshape(2, 3), np.arange(12.).reshape(4, 3))),
                   ('bij,bjk->bik', (np.arange(12.).reshape(2, 2, 3), np.arange(24.).reshape(2, 3, 4))),
                   ('ij,jk->ik', (np.arange(6).reshape(2, 3), np.arange(12).reshape(3, 4))),
                   ('ii,i->i', (np.arange(9.).reshape(3, 3), [1., 2., 3.])), ('ij,j->', (np.arange(6.).reshape(2, 3), [1e16, 1., -1e16])),
                   ('i,j->', (np.ones(2), np.ones(3))), ('ijk,jk->i', (np.arange(24.).reshape(2, 3, 4), np.arange(12.).reshape(3, 4))),
                   ('ij,jk->ik', (np.ones((2, 0)), np.ones((0, 3)))),
                   ('ij,jk->ik', (np.array([[1 + 2j, 3 - 1j]], np.complex64), np.array([[2.], [-1.5]], np.float32))),
                   ('i,i,i->i', ([1., 2.], [3., 4.], [5., 6.]))]:
        print(opt, s, kind(lambda: np.einsum(s, *ops, optimize=opt)))
# (the output's letters checked, NumPy's words on either path, with the operands' checks in NumPy's order)
for s, ops in [('i,i->ii', ([2.], [3.])), ('i->j', ([2.],)), ('i->ii', ([2.],)), ('ij->jj', (np.ones((2, 2)),)), ('i->j', ([2],)),
               ('i,j->k', ([1.], [2.])), ('i,i', ([1.],)), ('i', ([1.], [2.])), ('ij', ([1.],)), ('i', ([[1.]],)), ('i,i->ii', ([1.],)),
               ('ij->jj', ([1.],)), ('i,j->j', ([1., 2], [[1.]])), ('ii->i', (np.ones((2, 3)),)), ('i,i->i', ([1., 2], [1., 2, 3])),
               ('ii,j->j', (np.ones((2, 3)), [1.])), ('i->ii', (np.array(['a']),)), ('ij,jk->ikk', (np.ones((2, 2)), np.ones((2, 2)))),
               ('ii->ij', (np.ones((2, 2)),)), ('i,i->j', ([1.], [2.]))]:
    for opt in (False, True):
        print(s, opt, kind(lambda: np.einsum(s, *ops, optimize=opt)))
# (a 0-d operand of another dtype is cast once, not buffered: the unbuffered loops run, a chunk per inner run)
for dt, base in [(np.float64, [[1e16, 1], [1e16, 2]]), (np.complex128, [[1e16, 2], [1e16, 2]]), (np.float32, [[1e8, 1], [1e8, 3]])]:
    a = np.array(base, dtype=dt).T[:, ::-1]
    for sc in (np.float32(-1), np.float64(-1), -1., np.int8(-1), np.array(-1, np.float32)):
        print(dt.__name__, type(sc).__name__, kind(lambda: np.einsum(',ij->', sc, a)), kind(lambda: np.einsum('ij,->', a, sc)),
              kind(lambda: np.einsum(',ij->i', sc, a)), kind(lambda: np.einsum(',ij->j', sc, a)))
for t in range(20):
    m, n = rng.integers(1, 7, 2)
    a = (rng.standard_normal((n, m)) * 10.0 ** rng.integers(-8, 9, (n, m))).T[:, ::-1]
    print(t, kind(lambda: np.einsum(',ij->', np.float32(-1.5), a)), kind(lambda: np.einsum('ij,->j', a, np.float32(3))),
          kind(lambda: np.einsum(',ij,j->', np.float32(-1.5), a, np.ones(n))))
# (dot of more than two dimensions is C-contiguous, not matmul's batched layout)
a = np.arange(6.).reshape(2, 3, 1, 1).swapaxes(0, 1)
s3 = np.arange(12.).reshape(2, 3, 2)
for f in [lambda: np.dot(a, [[2.]]), lambda: np.matmul(a, [[2.]]), lambda: np.dot(a, [2.]), lambda: a @ np.ones((1, 1)),
          lambda: np.dot(s3.swapaxes(0, 1), np.ones((2, 2))), lambda: np.dot(s3[:, ::-1], np.ones((2, 2))),
          lambda: np.dot(s3.transpose(2, 1, 0), np.ones((2, 2))), lambda: np.dot(s3.astype(int).swapaxes(0, 1), np.ones((2, 2), int)),
          lambda: np.dot(s3.swapaxes(0, 1) * (1 + 1j), np.ones((2, 2))), lambda: np.matmul(s3.swapaxes(0, 1) * (1 + 1j), np.ones((2, 2))),
          lambda: np.matmul(s3.swapaxes(0, 1), np.ones(2)), lambda: np.matmul(np.ones(2), np.arange(12.).reshape(3, 2, 2).swapaxes(0, 1)),
          lambda: np.matmul(np.arange(24.).reshape(2, 3, 2, 2).transpose(1, 0, 2, 3), np.arange(24.).reshape(2, 3, 2, 2).transpose(1, 0, 3, 2)),
          lambda: np.matmul(np.arange(24).reshape(2, 3, 2, 2).transpose(1, 0, 2, 3), np.ones((2, 2), np.int64)),
          lambda: np.matmul((np.arange(24.).reshape(2, 3, 2, 2) + 0j).transpose(1, 0, 2, 3), np.ones((2, 2), complex))]:
    print(kind(f))
# (positional-only parameters passed as keywords: all of them named, in the parameters' order, whatever the call's)
def po(a, b, /): pass
def po2(a, /, b): pass
for kw in [dict(b=1, a=2), dict(z=3, b=1, a=2), dict(a=1), dict(b=1), dict(a=1, z=2), dict(z=2, a=1), dict(z=1, y=2)]:
    for g in (po, np.inner):
        print(attempt(lambda: g(**kw)))
for f in [lambda: po(1, b=1, a=2), lambda: po(1, 2, b=1, a=2), lambda: po(1, 2, 3, b=1), lambda: po2(1, b=2, a=3),
          lambda: po2(b=2, a=3), lambda: po2(z=1, a=2)]:
    print(attempt(f))
# (an einsum whose summed letters are empty: zeros laid out as NumPy allocates its output)
e = np.arange(24.).reshape(2, 3, 4).transpose(2, 1, 0)[:, 0:0, :]
for f in [lambda: np.einsum('ijk->ik', e), lambda: np.einsum('ijk->ki', e), lambda: np.einsum('ijk,ijk->ik', e, e),
          lambda: np.einsum('ijk,->ik', e, 2), lambda: np.einsum('ijk->', e), lambda: np.einsum('ijk->ik', e, optimize=True),
          lambda: np.einsum('ij,jk->ik', np.ones((3, 0)), np.ones((0, 4))), lambda: np.einsum('ij,jk->ki', np.ones((3, 0)), np.ones((0, 4))),
          lambda: np.einsum('ji,jk->ik', np.ones((0, 3)), np.ones((0, 4))), lambda: np.einsum('ijk->i', e)]:
    print(kind(f))


# ---- review witness: a matrix times a vector is OpenBLAS's gemv, as NumPy's matmul and dot call it (its Haswell
# kernels: gemv_t where the summed axis is unit-strided, gemv_n where the outputs are; each output's sum in the
# kernels' lanes and fused multiply-adds), so an optimized einsum (bmm_einsum's matmul) too
M2 = np.array([[1e16, 1., -1e16, 1.], [1e16, 1., -1e16, 1.]])
for dt in (np.float64, np.float32):
    A2, v4 = M2.astype(dt), np.ones(4, dt)
    for opt in (True, 'greedy', 'optimal', False):
        print(dt.__name__, opt, kind(lambda: np.einsum('ij,j->i', A2, v4, optimize=opt)),
              kind(lambda: np.einsum('j,ij->i', v4, A2, optimize=opt)), kind(lambda: np.einsum('ij,kj->ki', A2, v4[None], optimize=opt)),
              kind(lambda: np.einsum('ji,j->i', A2.T, v4, optimize=opt)), kind(lambda: np.einsum('ji,j->i', np.ascontiguousarray(A2.T), v4, optimize=opt)))
    print(dt.__name__, kind(lambda: A2 @ v4), kind(lambda: np.dot(A2, v4)), kind(lambda: np.inner(A2, v4)), kind(lambda: np.tensordot(A2, v4, 1)),
          kind(lambda: v4 @ A2.T), kind(lambda: np.dot(v4, A2.T)), kind(lambda: v4 @ np.ascontiguousarray(A2.T)),
          kind(lambda: np.dot(v4, np.ascontiguousarray(A2.T))), kind(lambda: A2 @ v4[:, None]), kind(lambda: v4[None] @ A2.T),
          kind(lambda: np.asfortranarray(A2) @ v4), kind(lambda: np.dot(np.asfortranarray(A2), v4)), kind(lambda: A2[0] @ v4),
          kind(lambda: A2 @ np.ones((4, 2), dt)), kind(lambda: np.stack([A2, A2[::-1]]) @ v4))

# (every layout and length the kernels tell apart: blocks of the summed axis, four, two and one outputs, the last
# terms, strided and reversed operands, float32 and float64, matmul, dot, inner, tensordot and optimized einsum)
grng = np.random.default_rng(9311)
gv = [1e16, -1e16, 1.0, -1.0, 3.0, 0.1, 1 / 3, 1 + 2.0 ** -30]
for dt in (np.float64, np.float32):
    vals = [1e8, -1e8, 1.0, -1.0, 3.0, 0.1, 1 / 3, 1 + 2.0 ** -12] if dt == np.float32 else gv
    for n, k in [(2, 4), (3, 4), (2, 5), (3, 6), (5, 7), (6, 9), (7, 13), (2, 2), (3, 3), (4, 17), (9, 16), (13, 33), (11, 8)]:
        B = grng.choice(vals, size=(2 * n, 2 * k)).astype(dt)
        x = grng.choice([1.0, -1.0, 0.7, 3.0, 1 + 2.0 ** -11], size=2 * k).astype(dt)
        lay = {'C': B[:n, :k], 'F': np.asfortranarray(B[:n, :k]), 'rows2': B[::2, :k], 'cols2': B[:n, ::2], 'rev': B[:n, :k][::-1],
               'T': B[:k, :n].T if k <= 2 * n else B[:n, :k]}
        for name, A in lay.items():
            xs = (x[:k], x[::2], x[:k][::-1])
            print(dt.__name__, n, k, name, [show(A @ v) for v in xs], [show(np.dot(A, v)) for v in xs], show(xs[0] @ A.T),
                  show(np.dot(xs[0], A.T)), show(np.inner(A, xs[1])), show(np.tensordot(xs[2], A.T, 1)),
                  show(np.einsum('ij,j->i', A, xs[0], optimize=True)), show(np.einsum('j,ji->i', xs[1], A.T, optimize='greedy')),
                  show(A @ xs[0].astype(np.float64)), show(np.dot(A, xs[1].astype(np.float64))), show(xs[2].astype(np.float64) @ A.T),
                  show(np.dot(xs[0].astype(np.float64), A.T)))
# (blocks of the summed axis (2048 doubles, 4096 floats) and of the outputs, float32's leading rows of 4 and 8)
for dt, n, k in [(np.float64, 3, 4100), (np.float64, 6, 2051), (np.float32, 5, 8199), (np.float32, 2, 4100), (np.float64, 2061, 5),
                 (np.float32, 4111, 9), (np.float32, 29, 11), (np.float32, 13, 6)]:
    B = grng.choice(gv if dt == np.float64 else [1e8, -1e8, 1.0, -1.0, 3.0, 0.1], size=(n, k)).astype(dt)
    x = grng.choice([1.0, -1.0, 0.7, 3.0], size=k).astype(dt)
    for A in (B, np.asfortranarray(B)):
        r1, r3 = A @ x, x @ A.T
        print(dt.__name__, n, k, show(r1[:6]), float(np.sum(r1, dtype=np.float64)), show(r3[-6:]), float(np.sum(r3, dtype=np.float64)),
              float(np.sum(np.einsum('ij,j->i', A, x, optimize=True), dtype=np.float64)))
# (a vector times a vector, a dot of more than two dimensions, integers: not gemv)
print(kind(lambda: np.vdot(M2[0], np.ones(4))), kind(lambda: np.dot(M2[0], np.ones(4))), kind(lambda: np.ones((1, 4)) @ M2.T @ np.ones((2, 1))),
      kind(lambda: np.dot(np.stack([M2, M2]), np.ones(4))), kind(lambda: np.array([[3, 1, -3, 1]] * 2) @ np.ones(4, np.int64)))
# (complex: NumPy's optimized einsum of two is zgemv's or cgemv's matmul, not followed here; Sagebrush keeps its earlier
# products and sums for it. Pinned: the cases where those agree with NumPy, and every unoptimized one)
crng = np.random.default_rng(31)
for di, dt in enumerate((np.complex128, np.complex64)):
    A = (M2 + 1j * M2[:, ::-1]).astype(dt)
    X = (crng.choice([1e16, -1e16, 1., -1., 3., .5], size=(3, 6)) + 1j * crng.choice([1e16, -1e16, 1., -1., 2.], size=(3, 6))).astype(dt)
    Y = (crng.choice([1., -1., 2., .5], size=(6, 4)) + 1j * crng.choice([1., -1., 0.], size=(6, 4))).astype(dt)
    v6 = (np.ones(6) + 1j * np.arange(6)).astype(dt)
    cases = [('ij,j->i', A, np.ones(4, dt)), ('j,ij->i', np.ones(4, dt), A), ('ji,j->i', A.T, np.ones(4, dt)),
             ('ij,j->i', X, v6), ('j,jk->k', v6, Y), ('ij,jk->ik', X, Y), ('ji,j->i', np.ascontiguousarray(X.T), v6),
             ('ij,j->i', X[:, ::-1], v6), ('bij,j->bi', np.stack([X, X[::-1]]), v6), ('ij,j->i', X, v6.real.astype(np.float64))]
    agree = {3, 4, 7, 8} | ({6} if di else set())
    for c, (spec, a, b) in enumerate(cases):
        for opt in ((True, 'greedy', 'optimal', False) if c in agree else (False,)):
            print(dt.__name__, spec, opt, kind(lambda: np.einsum(spec, a, b, optimize=opt)))

# ---- review witness: the kernels' fused multiply-adds are exact at the extremes, as the hardware's (a product that
# overflows alone but not with the sum, a sum that cancels to far below its terms, near-overflow and subnormal sums,
# signed zeros, infinities and NaN): a row of 12 with its terms 0, 4 and 8 in one lane, through matmul, dot and an
# optimized einsum, the matrix in C and Fortran order
row = [-2.**511, 0., 0., 0., -2.**511, 0., 0., 0., 2.**512, 0., 0., 0.]
v = np.array([2.**511, 1., 1., 1., 2.**511, 1., 1., 1., 2.**512, 1., 1., 1.])
a = np.array([row] * 4)
print(show(np.matmul(a, v)), show(np.dot(a, v)), show(np.einsum('ij,j->i', a, v, optimize=True)))
a = np.array([[-2.**1000, 0., 0., 0., (1. + 2.**-52) * 2.**1000, 0., 0., 0.]] * 4)
v = np.array([1., 1., 1., 1., 1. - 2.**-52, 1., 1., 1.])
print(show(np.matmul(a, v)), show(np.dot(a, v)), show(np.einsum('ij,j->i', a, v, optimize=True)))
a = np.array([[-1., 0., 0., 0., 1. + 2.**-52, 0., 0., 0.]] * 4)
print(show(np.matmul(a, v)), show(np.dot(a, v)), show(np.einsum('ij,j->i', a, v, optimize=True)))
inf, nan, big = np.inf, np.nan, np.finfo(np.float64).max
tiny = 2.**-1074
fcases = [  # (first factor pair, second factor pair, third factor pair): row terms 0, 4, 8 and their vector entries
    ((-2.**1000, 2.**23), (2.**600, 2.**424), (0., 1.)), ((2.**1000, 2.**23), (-2.**600, 2.**424), (0., 1.)),
    ((-2.**1000, 2.**23), (2.**600, 2.**424), (2.**1000, 2.**23)), ((2.**600, 2.**600), (-1., 1.), (0., 1.)),
    ((-2.**600, 2.**600), (1., 1.), (0., 1.)), ((big, 1.), (2.**970, 1.), (0., 1.)), ((big, 1.), (2.**969, 1.), (0., 1.)),
    ((big, 1.), (2.**485, 2.**485), (0., 1.)), ((-big, 1.), (-2.**485, 2.**485), (0., 1.)), ((big, 1.), (3 * 2.**484, 2.**485), (-big, 1.)),
    ((big, -1.), (2.**970, -1.), (2.**970, 1.)), ((2.**-537, 2.**-537), (2.**-538, 2.**-537), (0., 1.)),
    ((2.**-537, 2.**-537), (3 * 2.**-539, 2.**-537), (0., 1.)), ((2.**-500, 2.**-522), (-(1. + 2.**-52) * 2.**-500, 2.**-522), (0., 1.)),
    ((2.**-1022, 1.), (-2.**-600, 2.**-422 + 2.**-474), (0., 1.)), ((tiny, 1.), (-2.**-600, 2.**-475), (0., 1.)),
    ((-0., 1.), (-2.**-600, 2.**-600), (0., 1.)), ((-0., 1.), (-0., 5.), (-0., 1.)), ((-0., 1.), (2.**-600, -2.**-600), (-0., 1.)),
    ((0., -1.), (-0., -1.), (0., 1.)), ((2.**-600, 2.**-600), (-2.**-600, 2.**-600), (0., 1.)),
    ((2.**600, 2.**600), (-2.**600, 2.**600), (1., 1.)), ((inf, 1.), (-2.**600, 2.**600), (0., 1.)),
    ((inf, 1.), (-inf, 1.), (0., 1.)), ((1., 1.), (inf, 0.), (0., 1.)), ((1., 1.), (nan, 1.), (2.**600, 2.**600)),
    ((-inf, 1.), (2.**600, 2.**600), (-1., 1.)), ((2.**-1074, 2.**-1), (2.**-1074, 2.**-1), (2.**-1074, 2.**-1)),
    ((3., 1. / 3), (-1., 1.), (0., 1.)), ((0.1, 0.1), (-0.01, 1.), (0., 1.)), ((1e308, 10.), (-1e308, 10.), (1e300, 1e8)),
]
for (a0, x0), (a4, x4), (a8, x8) in fcases:
    r = [a0, 0., 0., 0., a4, 0., 0., 0., a8, 0., 0., 0.]
    v = np.array([x0, 1., 1., 1., x4, 1., 1., 1., x8, 1., 1., 1.])
    with np.errstate(all='ignore'):
        for A in (np.array([r] * 4), np.array([r] * 5), np.asfortranarray(np.array([r] * 4)), np.array([r[:8]] * 4)):
            vv = v[:A.shape[1]]
            print(show(A @ vv), show(np.dot(A, vv)), show(np.einsum('ij,j->i', A, vv, optimize=True)), show(vv @ A.T))
# (float32: the exact product in a double, rounded once to float32: overflow, subnormals, signed zeros, inf and NaN)
big32, tiny32 = float(np.finfo(np.float32).max), 2.**-149
f32cases = [
    ((-2.**120, 2.**7), (2.**64, 2.**64), (0., 1.)), ((big32, 1.), (2.**103, 1.), (0., 1.)), ((big32, 1.), (2.**102, 1.), (0., 1.)),
    ((big32, 1.), (2.**52, 2.**51), (-big32, 1.)), ((2.**-75, 2.**-74), (2.**-75, 2.**-75), (0., 1.)),
    ((2.**-75, 2.**-74), (3 * 2.**-77, 2.**-74), (0., 1.)), ((2.**-63, 2.**-63), (-(1. + 2.**-23) * 2.**-63, 2.**-63), (0., 1.)),
    ((-0., 1.), (-2.**-80, 2.**-80), (0., 1.)), ((-0., 1.), (-0., 5.), (-0., 1.)), ((inf, 1.), (-2.**64, 2.**64), (0., 1.)),
    ((inf, 1.), (-inf, 1.), (0., 1.)), ((1., 1.), (nan, 1.), (2.**64, 2.**64)), ((tiny32, 0.5), (tiny32, 0.5), (tiny32, 0.5)),
    ((-1., 1.), ((1. + 2.**-23), 1. - 2.**-24), (0., 1.)), ((3., 1. / 3), (-1., 1.), (0., 1.)),
]
for (a0, x0), (a4, x4), (a8, x8) in f32cases:
    r = [a0, 0., 0., 0., a4, 0., 0., 0., a8, 0., 0., 0.]
    v = np.array([x0, 1., 1., 1., x4, 1., 1., 1., x8, 1., 1., 1.], np.float32)
    with np.errstate(all='ignore'):
        for A in (np.array([r] * 4, np.float32), np.array([r] * 9, np.float32), np.asfortranarray(np.array([r] * 4, np.float32)), np.array([r[:8]] * 4, np.float32)):
            vv = v[:A.shape[1]]
            print(show(A @ vv), show(np.dot(A, vv)), show(np.einsum('ij,j->i', A, vv, optimize=True)), show(vv @ A.T))
# (an optimized einsum of two operands with no letter contracted: NumPy's bmm_einsum multiplies them, the product laid
# out as multiply's order 'K' allocates it, over the prepared operands' strides; the Codex review's witness first)
lay_a = np.arange(6.).reshape(2, 3)
lay_b = np.arange(6.).reshape(3, 2)
lay_ops = [
    ('ij,jk->kij', lay_a[::-1], lay_b), ('ij,jk->kij', lay_a, lay_b), ('ij,jk->ijk', lay_a.T.copy().T, lay_b[::-1]),
    ('ij,jk->jik', np.asfortranarray(lay_a), np.asfortranarray(lay_b)), ('ij,kl->ljki', lay_a, lay_b[:, ::-1]),
    ('ij,kl->ikjl', lay_a[:, ::-2], lay_b.T), ('i,j->ji', np.arange(3.)[::-1], np.arange(4.)),
    ('ij,ij->ji', lay_a[::-1], lay_a.T.copy().T), ('ijk,ik->kji', np.arange(24.).reshape(2, 3, 4).transpose(0, 2, 1)
                                                   .swapaxes(1, 2), np.ones((2, 4))[::-1]),
    ('ij,jk->kij', lay_a.astype(np.int64)[::-1], lay_b.astype(np.int64)), ('ij,jk->kij', lay_a[::-1] > 1, lay_b > 2),
    ('ij,jk->kij', lay_a.astype(np.float32)[::-1], lay_b.astype(np.float32)), ('ij,j->ji', lay_a[::-1], np.arange(3.)),
    ('ij,jk->kji', np.ones((1, 3)), lay_b[::-1]), ('ijk,jk->kij', np.ones((2, 3, 1)), np.ones((3, 1))),
]
for s, x, y in lay_ops:
    for opt in (True, 'greedy', 'optimal'):
        r = np.einsum(s, x, y, optimize=opt)
        print(s, opt, r.dtype, r.shape, r.strides, r.flags.owndata, r.base is None, show(r))
def chain_show(r):
    return [str(float(v)) for v in np.asarray(r, float).ravel()]
# (optimized chains of two to four operands: each intermediate and the result laid out as NumPy's path makes them;
# the numeric review's witness first)
def chain_lay(x, how):
    if how == 'T':
        return x.T.copy().T
    if how == 'F':
        return np.asfortranarray(x)
    if how == 'R':
        return x[::-1]
    if how == 'RC':
        return x[:, ::-1] if x.ndim > 1 else x[::-1]
    return x
ch_a = np.asfortranarray(np.arange(6.).reshape(2, 3)); ch_b = np.arange(6.).reshape(3, 2)
ch_c = np.asfortranarray(np.arange(4.).reshape(2, 2))
for opt in (False, True, 'greedy', 'optimal'):
    r = np.einsum("ij,jk,kl->il", ch_a, ch_b, ch_c, optimize=opt)
    print(opt, r.strides, r.flags.c_contiguous, r.flags.f_contiguous, chain_show(r))
chains = [
    ('ij,jk->ik', [(2, 3), (3, 4)]), ('ij,jk->ki', [(2, 3), (3, 4)]), ('ij,kl->lijk', [(2, 3), (2, 2)]),
    ('ij,jk,kl->il', [(2, 3), (3, 2), (2, 2)]), ('ij,jk,kl->li', [(2, 3), (3, 4), (4, 5)]),
    ('ij,jk,kl->ijkl', [(2, 3), (3, 2), (2, 2)]), ('ij,jk,kl->lkj', [(2, 3), (3, 4), (4, 2)]),
    ('ij,jk,ki->i', [(3, 4), (4, 2), (2, 3)]), ('ij,jk,kl->', [(2, 3), (3, 4), (4, 2)]),
    ('ijk,jl,kl->il', [(2, 3, 4), (3, 5), (4, 5)]), ('ab,bc,cd,de->ae', [(2, 3), (3, 4), (4, 5), (5, 2)]),
    ('ab,bc,cd,de->ea', [(5, 3), (3, 4), (4, 2), (2, 6)]), ('ab,bc,cd,de->bd', [(2, 3), (3, 4), (4, 5), (5, 2)]),
    ('ab,ac,ad,ae->bcde', [(2, 2), (2, 3), (2, 2), (2, 3)]), ('ia,ib,ic,id->abcd', [(3, 2), (3, 2), (3, 2), (3, 2)]),
    ('ij,j,jk->ik', [(3, 4), (4,), (4, 2)]), ('i,ij,j->', [(3,), (3, 4), (4,)]), ('bij,bjk,bkl->bil', [(2, 3, 4), (2, 4, 3), (2, 3, 2)]),
    ('ij,ik,il->jkl', [(4, 2), (4, 3), (4, 2)]), ('ij,jk,kl,lm->mi', [(2, 3), (3, 2), (2, 4), (4, 3)]),
]
hows = ['C', 'T', 'F', 'R', 'RC']
k = 0
for s, shapes in chains:
    for opt in (True, 'greedy', 'optimal'):
        for h in range(len(hows)):
            ops = [chain_lay(np.arange(1., 1. + np.prod(sh)).reshape(sh) % 7 - 3, hows[(h + i) % len(hows)])
                   for i, sh in enumerate(shapes)]
            r = np.einsum(s, *ops, optimize=opt)
            kind = type(r).__name__
            r = np.asarray(r)
            print(s, opt, hows[h], kind, r.dtype, r.shape, r.strides, r.flags.c_contiguous, r.flags.f_contiguous,
                  r.flags.owndata, chain_show(r))
for dt in (np.int64, np.float32, np.bool_):
    for s, shapes in chains[3:9]:
        ops = [chain_lay((np.arange(1., 1. + np.prod(sh)).reshape(sh) % 5).astype(dt), hows[(i + 2) % 5])
               for i, sh in enumerate(shapes)]
        for opt in (True, 'optimal'):
            r = np.asarray(np.einsum(s, *ops, optimize=opt))
            print(s, opt, dt.__name__, r.dtype, r.shape, r.strides, r.flags.c_contiguous, r.flags.f_contiguous, chain_show(r))
# (a memory limit and an explicit path, as einsum_path takes them)
ops = [np.ones((2, 3)), np.ones((3, 4)).T.copy().T, np.asfortranarray(np.ones((4, 2)))]
for opt in (('greedy', 8), ('optimal', 1), ['einsum_path', (1, 2), (0, 1)], ['einsum_path', (0, 1, 2)]):
    r = np.einsum('ij,jk,kl->il', *ops, optimize=opt)
    print(opt, r.strides, r.flags.c_contiguous, r.flags.f_contiguous, chain_show(r))
