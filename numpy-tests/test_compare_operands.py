# Comparisons of arrays and NumPy scalars with every kind of operand, on either side, by operator and by ufunc:
# values, dtype, shape, memory layout and exception types; where=, casting= and the order objects are visited in.
import warnings; warnings.simplefilter("ignore")
import numpy as np, operator as O, fractions
n = 2**53 + 1
class Num:
    def __init__(s, v): s.v = v
    def __eq__(s, o): return s.v == (o.v if isinstance(o, Num) else o)
    def __lt__(s, o): return s.v < o
    def __gt__(s, o): return s.v > o
    def __repr__(s): return "Num"
class Arr:
    def __array__(s, dtype=None, copy=None): return np.array([1, 2])
class Bad:
    def __eq__(s, o): raise RuntimeError("bad")
A = {"a": np.array([1, 2]), "f": np.array([1., np.nan]), "b": np.array([True, False]), "z": np.array([1, 2j]), "u8": np.array([1, 2], np.uint8), "a0": np.array(1), "e": np.array([], int),
 "o": np.array([1, None], object), "on": np.array([n], object), "o0": np.array(n, object), "s": np.array(["1", "2"]), "s0": np.array("1"), "t": np.array([[1, 2], [3, 4]]).T, "to": np.array([[1, None], [3, 4]], object).T,
 "i1": np.int64(1), "in": np.int64(n), "un": np.uint64(2**64 - 1), "f1": np.float64(1), "f32": np.float32(1), "z1": np.complex128(1), "b1": np.True_, "i8": np.int8(1), "st": np.str_("1")}
B = {"None": None, "ba": bytearray([1, 2]), "mv": memoryview(bytes([1, 2])), "by": b"1", "by2": b"12", "lb": [b"1", b"2"], "l1b": [1, b"2"], "l1s": [1, "2"], "ls": ["1", "2"], "l12": [1, 2], "lN": [1, None], "ln": [n], "ln2": [n, 1], "lnf": [n, 1.5], "lbig": [2**70, 1], "lu": [2**64 - 1, 1],
 "tn": (n,), "r": range(1, 3), "cls": np.int64, "int": int, "d": {1: 2}, "set": {1, 2}, "fs": frozenset([1]),
 "Num": Num(1), "lNum": [Num(1), 2], "Arr": Arr(), "lArr": [Arr(), Arr()], "Bad": Bad(), "fr": fractions.Fraction(1, 2), "lfr": [fractions.Fraction(1, 2), 1], "n": n, "2**64": 2**64, "1": 1, "1.0": 1.0, "nan": float("nan"), "1j": 1j, "x": "x", "1s": "1", "empty": [], "rag": [[1], [1, 2]], "l2": [[1], [2]], "ell": ..., "NI": NotImplemented, "obj": object, "gen": iter([1]), "True": True, "lT": [True, False], "l0a": [np.array(1), np.array(2)], "lan": [np.int64(n)], "lal": [np.array([1, 2]), np.array([1, 3])], "emp2": [[]]}
def show(f):
    try: r = f()
    except Exception as e: return type(e).__name__
    if isinstance(r, np.ndarray): return "%s %s %s %s" % (r.tolist(), r.dtype, r.shape, tuple(s if k > 1 else 0 for s, k in zip(r.strides, r.shape)))
    return "%s %s" % (type(r).__name__, r)
def run(AA, BB, ops=("eq", "ne", "lt", "ge")):
    U = {"eq": np.equal, "ne": np.not_equal, "lt": np.less, "ge": np.greater_equal}
    for i in AA:
        for j in BB:
            x, y = AA[i], BB[j]
            if i == j and x is y: pass
            if j == "ba" and i in ("o", "on", "o0", "s", "s0", "st", "to", "un", "in"):
                continue  # (the order of addresses, or of the bytes of strings and wide integers)
            for op in ops:
                print(i, op, j, "|", show(lambda: getattr(O, op)(x, y))); print(j, op, i, "|", show(lambda: getattr(O, op)(y, x)))
                if op in ("eq", "lt"): print(i, "u" + op, j, "|", show(lambda: U[op](x, y))); print(j, "u" + op, i, "|", show(lambda: U[op](y, x)))
run(A, B); run(A, A)
a = A["a"]
for c in ("no", "equiv", "safe", "same_kind", "unsafe"):
    for i in ("a", "f", "o", "s", "i1", "on"):
        for j in ("None", "lN", "l12", "Num", "by", "1.0", "ls"): print("casting", c, i, j, "|", show(lambda: np.equal(A[i], B[j], casting=c)), "|", show(lambda: np.less(A[i], B[j], casting=c)))
for w in ([True, False], [False, True], [False, False], [[True], [False]]):
    for j in ("lN", "None", "lNum", "l12", "Bad", "Num"):
        print("where", w, j, "|", show(lambda: np.less(a, B[j], where=w, out=np.zeros(np.broadcast_shapes(np.shape(w), (2,)), bool))), "|", show(lambda: np.equal(B[j], a, where=w, out=np.ones(np.broadcast_shapes(np.shape(w), (2,)), bool))))
lb = np.array([Bad(), 1], object)
print(show(lambda: np.equal(lb, 1, where=[False, True], out=np.zeros(2, bool))), show(lambda: np.not_equal(a, None, where=[False, True], out=np.zeros(2, bool))))
class Rec:
    def __init__(s): s.l = []
    def __eq__(s, o): s.l.append(o); return len(s.l) % 3 == 0
m = np.arange(24).reshape(2, 3, 4)
for nm, q in (("T", m.T), ("sw", m.swapaxes(0, 1)), ("rev", m[::-1, :, ::-1]), ("F", np.asfortranarray(m)), ("st", m[:, ::2]), ("mv", np.moveaxis(m, 0, 1)), ("o", m.T.astype(object)), ("sq", m[:, :1].T), ("neg", m[0].T[::-1])):
    r = Rec(); k = q == r; print(nm, r.l, k.tolist(), k.strides); r = Rec(); k = np.equal(r, q); print(nm, r.l, k.strides, (q == None).strides, (q == [1] * q.shape[-1]).strides)
