# Audit B2084 against NumPy: in-place a @= b is matmul(a, b, out=a) (a itself the result, its dtype and its aliases
# kept, the product cast into it under same_kind casting, NumPy's errors in its order), and complex contractions sum
# each term's complex product, so a finite real part that cancels between the real and imaginary products (2**53 + 1
# against 2**53) is kept, through matmul, @, dot, inner, tensordot and complex64
import numpy as np


def show(x):
    a = np.asarray(x)
    vals = [repr(complex(v)) if a.dtype.kind == "c" else repr(float(v)) if a.dtype.kind == "f" else repr(v)
            for v in a.ravel().tolist()]
    return "%s %s %s" % (a.dtype, a.shape, vals)


def inplace(label, a, b):
    alias = a
    try:
        a @= b
        print(label, a is alias, show(a), show(alias))
    except Exception as e:
        print(label, "%s: %s" % (type(e).__name__, e))


# ---- @= modifies a in place
a = np.array([[2]], dtype=np.int8)
alias = a
a @= np.array([[3]], dtype=np.int64)
print("witness", (a is alias, a.dtype.name, a.tolist(), alias.tolist()))
inplace("i32 @= i64", np.ones((2, 2), np.int32), np.arange(4, dtype=np.int64).reshape(2, 2))
inplace("f32 @= f64", np.ones((2, 2), np.float32), np.full((2, 2), 1 / 3))
inplace("f64 @= f64", np.arange(6.).reshape(3, 2), np.array([[1., -2.], [0.5, 3.]]))
inplace("c128 @= c128", np.array([[1 + 2j, 3j]]), np.array([[1j, 2], [1, 1 - 1j]]))
inplace("c128 @= f64", np.array([[1 + 2j, 3j]]), np.array([[1., 2.], [3., 4.]]))
inplace("c64 @= c128", np.array([[1 + 2j, 3j]], np.complex64), np.array([[1j, 2], [1, 1 - 1j]]))
inplace("bool @= bool", np.array([[True, False], [False, False]]), np.ones((2, 2), bool))
inplace("i64 @= bool", np.ones((2, 2), int), np.ones((2, 2), bool))
inplace("i8 wraps", np.full((2, 2), 100, np.int8), np.full((2, 2), 2, np.int8))
inplace("list", np.ones((2, 2)), [[1, 2], [3, 4]])
inplace("tuple", np.ones((2, 2)), ((1, 2), (3, 4)))
inplace("1-D a", np.array([1., 2.]), np.array([[1., 2.], [3., 4.]]))
inplace("1-D a, batch 1", np.ones(2), np.ones((1, 2, 2)))
inplace("2-D a, batch 1", np.ones((2, 2)), np.ones((1, 1, 2, 2)))
inplace("batched a", np.arange(12.).reshape(3, 2, 2), np.array([[0., 1.], [1., 0.]]))
inplace("batched both", np.ones((4, 3, 2, 2)), np.arange(12.).reshape(3, 2, 2))
inplace("empty rows", np.ones((0, 2)), np.ones((2, 2)))
inplace("empty k", np.ones((2, 0)), np.ones((0, 0)))
x = np.arange(4.).reshape(2, 2)
inplace("a @= a", x, x)
x = np.arange(4.).reshape(2, 2)
inplace("a @= a.T", x, x.T)
v = np.arange(8.).reshape(2, 4)
inplace("strided view", v[:, ::2], np.array([[1., 2.], [3., 4.]]))
print("its base", v.tolist())
x = np.arange(4.).reshape(2, 2)
y = x[::-1]
x @= np.array([[0., 1.], [1., 0.]])
print("view of the target", x.tolist(), y.tolist())

# ---- @='s errors, in NumPy's order and words
inplace("i8 @= f64", np.ones((2, 2), np.int8), np.ones((2, 2)))
inplace("i8 @= f64, bad shape", np.ones((2, 2), np.int8), np.ones((2, 3)))
inplace("i8 @= f64, 1-D b", np.ones((2, 2), np.int8), np.ones(2))
inplace("0-d i8 @= f64", np.array(2, np.int8), np.ones((2, 2)))
inplace("i8 @= float", np.ones((2, 2), np.int8), 2.5)
inplace("f32 @= c128", np.ones((2, 2), np.float32), np.ones((2, 2), complex))
inplace("u8 @= i8", np.ones((2, 2), np.uint8), np.ones((2, 2), np.int8))
inplace("u8 @= i64", np.full((1, 1), 3, np.uint8), np.array([[-1]]))
inplace("bool @= i64", np.ones((2, 2), bool), np.ones((2, 2), int))
r = np.ones((2, 2))
r.flags.writeable = False
inplace("read-only", r, np.ones((2, 2)))
inplace("read-only, bad shape", r, np.ones((2, 3)))
inplace("read-only, scalar", r, 2)
r = np.ones((2, 2), np.int8)
r.flags.writeable = False
inplace("read-only, bad cast", r, np.ones((2, 2)))
inplace("scalar b", np.ones((2, 2)), 2)
inplace("0-d a", np.array(2.), np.ones((2, 2)))
inplace("1-D b", np.ones((2, 2)), np.ones(2))
inplace("1-D a, 1-D b", np.ones(2), np.ones(2))
inplace("inputs' core", np.ones((2, 3)), np.ones((2, 2)))
inplace("inputs' core, 1-D a", np.ones(3), np.ones((2, 3)))
inplace("output's core", np.ones((2, 2)), np.ones((2, 3)))
inplace("output's core, 1-D a", np.ones(2), np.ones((2, 3)))
inplace("output's core first", np.ones((2, 2, 3)), np.ones((3, 3, 2)))
inplace("batch, inputs", np.ones((2, 2, 2)), np.ones((3, 2, 2)))
inplace("batch, inputs 4-D", np.ones((5, 2, 2, 2)), np.ones((3, 2, 2)))
inplace("batch, inputs 2", np.ones((2, 4, 3)), np.ones((4, 3, 3, 3)))
inplace("batch, a missing it", np.ones((2, 2)), np.ones((3, 2, 2)))
inplace("batch, a missing one", np.ones((3, 2, 2)), np.ones((4, 3, 2, 2)))
inplace("batch, 1-D a", np.ones(2), np.ones((4, 2, 2)))
inplace("batch, a's 1", np.ones((1, 2, 2)), np.ones((3, 2, 2)))
inplace("batch, a's inner 1", np.ones((2, 1, 2, 2)), np.ones((3, 2, 2)))
inplace("batch, a's 1s", np.ones((1, 1, 3, 2)), np.ones((4, 1, 2, 2)))

# ---- complex contractions: each term's complex product, then the sum
s = 2 ** 53
a = np.array([[complex(s, s), 1]])
b = np.array([[1 + 1j, 1 + 1j], [1, 1]])
print("witness", (a @ b).real.tolist(), (a @ b).imag.tolist())
print("matmul", show(np.matmul(a, b)))
print("dot", show(np.dot(a, b)))
print("inner", show(np.inner(a, b.T)))
print("tensordot", show(np.tensordot(a, b, 1)))
print("tensordot axes", show(np.tensordot(a, b, axes=([1], [0]))))
print("vector @ matrix", show(a[0] @ b))
print("matrix @ vector", show(b.T @ a[0]))
print("batched", show(np.stack([a, 2 * a]) @ b))
print("float64 @ complex", show(np.array([[float(s), 1.]]) @ np.array([[1 + 1j, 1j], [1, 1]])))
print("strided", show(np.array([[complex(s, s), 9j, 1, 9]])[:, ::2] @ b))
ac = np.ascontiguousarray(a)
inplace("c128 @= at 2**53", ac, b)
t = 2 ** 24
a32 = np.array([[complex(t, t), 1]], np.complex64)
b32 = np.array([[1 + 1j, 1 + 1j], [1, 1]], np.complex64)
print("complex64 witness", (a32 @ b32).real.tolist())
print("complex64 matmul", show(a32 @ b32))
print("complex64 inner", show(np.inner(a32, b32.T)))
print("complex64 tensordot", show(np.tensordot(a32, b32, 1)))
print("complex64 @ complex128", show(a32 @ b))
# (small exact products: every summation order agrees)
rng = np.arange(24).reshape(2, 3, 4)
za = (rng % 5 - 2) + 1j * (rng % 3 - 1)
zb = ((rng.transpose(0, 2, 1) % 4) - 1) - 1j * (rng.transpose(0, 2, 1) % 2)
print("batched exact", show(za @ zb))
print("exact dot", show(np.dot(za[0], zb[0])))
print("exact inner", show(np.inner(za[0], za[1])))
print("exact tensordot", show(np.tensordot(za, zb, axes=([1, 2], [2, 1]))))
print("exact vdot", show(np.vdot(za[0], za[1])))
print("empty k", show(np.ones((2, 0), complex) @ np.ones((0, 3), complex)))
print("complex nan", show(np.array([[complex(np.nan, 0), 1]]) @ np.array([[1.], [1j]])))

# ---- the terms in any order: each term's complex product formed, then added (not the real products in one sum,
# where (1 + s) - s loses the 1 that 1 + (s - s) keeps)
for dt, u in ((np.complex128, 2 ** 53), (np.complex64, 2 ** 24)):
    ra = np.array([[complex(u, u), 1]], dt)
    rb = np.array([[1 + 1j, 1 + 1j], [1, 1]], dt)
    print(np.dtype(dt).name, "reversed", (ra[:, ::-1] @ rb[::-1]).real.tolist(), show(ra[:, ::-1] @ rb[::-1]),
          show(np.inner(ra[:, ::-1], rb[::-1].T)), show(np.tensordot(ra[:, ::-1], rb[::-1], 1)))
import itertools
for dt, u in ((np.complex128, 2 ** 53), (np.complex64, 2 ** 24)):
    # (each term's product exact: (u+ui)(1+i) = 2ui, 1, (u-ui)(1-i) = -2ui, 2; the sum 3 in every order)
    ta = np.array([[complex(u, u), 1, complex(u, -u), 2]], dt)
    tb = np.array([[1 + 1j, -1 - 1j], [1, -1], [1 - 1j, -1 + 1j], [1, -1]], dt)
    seen = set()
    for perm in itertools.permutations(range(4)):
        p = list(perm)
        seen.add((show(ta[:, p] @ tb[p]), show(np.inner(ta[:, p], tb[p].T)), show(np.tensordot(ta[:, p], tb[p], 1)),
                  show(np.dot(ta[0, p], tb[p]))))
    print(np.dtype(dt).name, "every order of the terms", len(seen), sorted(seen))
