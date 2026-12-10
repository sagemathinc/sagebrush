# Reductions' where=, initial=, out= and dtype= (B74): a where mask of any/all and of the logical, bitwise and
# identity-less ufuncs' reduce; initial converted to the result's dtype as NumPy packs it (int() into an integer
# dtype, its errors), not promoting it; add/multiply reduce of bools and small ints in the default integer; the
# ufuncs' identities (hypot's, bitwise_and's, logaddexp's) as a reduction's start; out= checked for its shape before
# anything is computed, the loop resolved from out's dtype (a float32 sum into a float64 out adds in float64), an
# identity-less reduction into an out of another dtype in NumPy's two steps (the first element cast into out, the
# rest folded from it); var/std computing in their dtype; and the signed zero a tie of maximum/minimum/fmax/fmin
# leaves in short contiguous runs (longer runs depend on NumPy's SIMD dispatch, not printed here).
import numpy as np
import sys
import warnings

A = np.array


def fmt(r):
    if isinstance(r, np.ndarray):
        if r.dtype.kind == "f":
            return "array(%s, %s, signs=%s)" % (r.tolist(), r.dtype, np.signbit(r).astype(int).tolist())
        return "array(%s, %s)" % (r.tolist(), r.dtype)
    if isinstance(r, np.floating):
        return "%s(%r, sign=%d)" % (type(r).__name__, float(r), np.signbit(r))
    return "%s(%r)" % (type(r).__name__, r)


def show(label, f, out=None):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f()
            s = fmt(r) + ("" if out is None else " is out: %s" % (r is out))
        except Exception as e:
            s = "%s: %s" % (type(e).__name__, e)
    if out is not None:
        s += " | out " + fmt(out)
    print(label, "->", s, [str(m.message) for m in w])


def with_out(label, f, out):
    show(label, lambda: f(out), out)


print("== any/all and the logical reductions take where=")
show("any([True], where=False)", lambda: np.any([True], where=False))
show("all([False], where=False)", lambda: np.all([False], where=False))
show("any 2d axis 0 where", lambda: np.any([[True, False], [False, False]], axis=0, where=[[False, True], [True, True]]))
show("any keepdims where", lambda: np.any([[1, 0], [0, 0]], axis=1, keepdims=True, where=[True, False]))
show("all float where", lambda: np.all(A([0.0, np.nan]), where=[False, True]))
show("any complex where", lambda: np.any(A([1j, 0]), where=[False, True]))
show("any where None", lambda: np.any([1, 0], where=None))
show("any 0-d where False", lambda: np.any(A(1), where=False))
show("any where wrong shape", lambda: np.any([1, 0], where=[True] * 3))
show("any where int array", lambda: np.any([1, 0], where=A([1, 0])))
with_out("any out where", lambda o: np.any([[1, 0], [0, 0]], axis=1, out=o, where=[False, True]), A([7, 7]))
show("logical_or.reduce where", lambda: np.logical_or.reduce([True], where=False))
show("logical_or.reduce ints where", lambda: np.logical_or.reduce(A([0, 3]), where=[True, False]))
show("logical_and.reduce where", lambda: np.logical_and.reduce([False], where=[False]))
show("logical_and.reduce where initial", lambda: np.logical_and.reduce(A([0, 3]), where=[False, True], initial=0))
show("logical_or.reduce where initial", lambda: np.logical_or.reduce(A([0, 3]), where=[True, False], initial=True))
show("logical_or.reduce floats where", lambda: np.logical_or.reduce(A([0.0, 3.0]), where=[True, False]))
show("logical_xor.reduce where", lambda: np.logical_xor.reduce(A([1, 1, 1]), where=[True, False, True]))
show("logical_or.reduce where initial=None", lambda: np.logical_or.reduce([0, 0], where=[False, False], initial=None))
show("logical_xor.reduce complex", lambda: np.logical_xor.reduce(A([1.5 + 0j, 0j, 2j])))

print("== a where mask in the other ufuncs' reduce")
show("subtract where initial", lambda: np.subtract.reduce([2, 1], where=[False, True], initial=0))
show("subtract where no initial", lambda: np.subtract.reduce([2, 1], where=[False, True]))
show("subtract where axis 1", lambda: np.subtract.reduce([[2, 1], [5, 7]], axis=1, where=[[False, True], [True, True]], initial=10))
show("subtract where axis 0 float initial", lambda: np.subtract.reduce([[2, 1], [5, 7]], axis=0, where=[[False, True], [True, True]], initial=10.5))
show("bitwise_or where", lambda: np.bitwise_or.reduce(A([1, 2, 4]), where=[True, False, True]))
show("bitwise_and where none kept", lambda: np.bitwise_and.reduce(A([1, 3, 5], np.uint8), where=[False, False, False]))
show("bitwise_and where none kept int8", lambda: np.bitwise_and.reduce(A([1, 3, 5], np.int8), where=[False, False, False]))
show("hypot where", lambda: np.hypot.reduce(A([[3.0, 4.0], [1, 1]]), axis=1, where=[[True, False], [True, True]]))
show("true_divide where initial", lambda: np.true_divide.reduce([2, 4], where=[True, True], initial=1))
show("add where initial int8", lambda: np.add.reduce(A([1, 2], np.int8), where=[False, True], initial=5))
show("maximum where no initial", lambda: np.maximum.reduce([3.0, 4.0, 5.0], where=[False, False, True]))

print("== initial is converted to the result's dtype, not promoting it")
show("sum([1], initial=0.5)", lambda: np.sum([1], initial=0.5))
show("sum uint8 initial 1.5", lambda: np.sum(A([1], np.uint8), initial=1.5))
show("sum bool initial 2.5", lambda: np.sum(A([True]), initial=2.5))
show("sum complex initial 2.5", lambda: np.sum(A([1j]), initial=2.5))
show("sum 2d initial", lambda: np.sum(A([[1.0, 2], [3, 4]]), axis=0, initial=0.5))
show("sum int8 axis 1 initial 300", lambda: np.sum(A([[1, 2], [3, 4]], np.int8), axis=1, initial=300))
show("sum where initial", lambda: np.sum(A([1, 2, 3]), where=[True, False, True], initial=0.5))
show("sum dtype float32 initial", lambda: np.sum(A([1, 2, 3]), dtype=np.float32, initial=0.5))
show("prod dtype int8 initial", lambda: np.prod(A([1, 2, 3]), dtype=np.int8, initial=0.5))
show("prod bool initial", lambda: np.prod(A([True]), initial=2.5))
for ini in [0.5, -1, 2 ** 70, 1.5, True, None, 1j, "a", "12", [1], np.float64(2.5), np.int64(3)]:
    show("sum uint8 initial %r" % (ini,), lambda: np.sum(A([1], np.uint8), initial=ini))
    show("sum int initial %r" % (ini,), lambda: np.sum([1], initial=ini))
    show("max int initial %r" % (ini,), lambda: np.max([2], initial=ini))
    show("add.reduce int8 initial %r" % (ini,), lambda: np.add.reduce(A([1], np.int8), initial=ini))
    show("subtract.reduce int8 initial %r" % (ini,), lambda: np.subtract.reduce(A([1], np.int8), initial=ini))
    show("sum float initial %r" % (ini,), lambda: np.sum(A([1.0]), initial=ini))
for z in [0.0, -0.0]:
    for arr in [[-0.0], [0.0], [-0.0, -0.0], [-0.0] * 9, [-0.0] * 20, []]:
        show("sum %r initial %r" % (arr[:2], z), lambda: np.sum(A(arr), initial=z))
        show("sum float32 %r initial %r" % (arr[:2], z), lambda: np.sum(A(arr, np.float32), initial=z))
show("sum [-0.0]", lambda: np.sum(A([-0.0])))
show("sum axis 0 initial -0.0", lambda: np.sum(A([[-0.0, -0.0]]), axis=0, initial=-0.0))
show("sum axis 1 initial -0.0", lambda: np.sum(A([[-0.0, -0.0]]), axis=1, initial=-0.0))
show("sum where initial -0.0", lambda: np.sum(A([-0.0, 1.0]), where=[True, False], initial=-0.0))

print("== add and multiply reduce bools and small ints in the default integer")
show("add.reduce int8 initial", lambda: np.add.reduce(A([127, 127], np.int8), initial=1))
for d in ["bool", "int8", "uint8", "int16", "uint16", "int32", "uint32", "int64", "uint64", "float32"]:
    a = A([1, 1], dtype=d)
    for op in ["add", "multiply", "maximum", "minimum", "bitwise_or", "logical_or", "floor_divide"]:
        show("%s.reduce %s" % (op, d), lambda: getattr(np, op).reduce(a))
        show("%s.reduce %s initial 1" % (op, d), lambda: getattr(np, op).reduce(a, initial=1))
show("bitwise_or.reduce float32", lambda: np.bitwise_or.reduce(A([1.0, 2.0], np.float32)))
show("floor_divide bool initial 300", lambda: np.floor_divide.reduce(A([True, True]), initial=300))
show("subtract bool initial", lambda: np.subtract.reduce(A([True, True]), initial=1))
show("equal.reduce ints", lambda: np.equal.reduce(A([1, 1])))
show("equal.reduce bools initial", lambda: np.equal.reduce(A([True, True, False]), initial=False))
show("power initial", lambda: np.power.reduce(A([2, 3]), initial=2.5))
show("add.reduce axis=() int8", lambda: np.add.reduce(A([5, 3], np.int8), axis=()))
show("add.reduce axis=() initial", lambda: np.add.reduce(A([5, 3], np.int8), axis=(), initial=1))

print("== the ufuncs' identities")
for u in [np.add, np.multiply, np.subtract, np.maximum, np.fmax, np.logical_or, np.logical_and, np.logical_xor,
          np.bitwise_or, np.bitwise_and, np.bitwise_xor, np.hypot, np.logaddexp, np.power, np.true_divide]:
    print(u.__name__, "identity", repr(u.identity))
show("hypot.reduce([-3.])", lambda: np.hypot.reduce([-3.0]))
show("hypot.reduce empty", lambda: np.hypot.reduce(A([])))
show("hypot.reduce empty 2d", lambda: np.hypot.reduce(np.zeros((0, 2)), axis=0))
show("hypot.reduce axis=()", lambda: np.hypot.reduce(A([-3.0]), axis=()))
show("logaddexp.reduce empty", lambda: np.logaddexp.reduce(A([])))
show("bitwise_and.reduce empty uint8", lambda: np.bitwise_and.reduce(A([], np.uint8)))
show("bitwise_and.reduce initial -1 uint8", lambda: np.bitwise_and.reduce(A([7, 3], np.uint8), initial=-1))

print("== several axes, 0-d operands")
show("subtract axis=None 2d", lambda: np.subtract.reduce(A([[1.25, -2.75], [0.5, 0.5]])), )
show("subtract axis None 2d", lambda: np.subtract.reduce(A([[1.25, -2.75], [0.5, 0.5]]), axis=None))
show("subtract axis (0, 1)", lambda: np.subtract.reduce(A([[1.25, -2.75], [0.5, 0.5]]), axis=(0, 1)))
show("equal axis None 2d", lambda: np.equal.reduce(np.ones((2, 2), bool), axis=None))
show("bitwise_or axis (0, 1)", lambda: np.bitwise_or.reduce(A([[5, 3], [8, 16]], np.int8), axis=(0, 1)))
show("subtract 0-d", lambda: np.subtract.reduce(A(5.0)))
show("subtract 0-d initial", lambda: np.subtract.reduce(A(5.0), initial=1))
show("subtract 0-d keepdims", lambda: np.subtract.reduce(A(5.0), keepdims=True))
show("subtract 0-d where False", lambda: np.subtract.reduce(A(5.0), where=False, initial=1))
show("subtract axis=()", lambda: np.subtract.reduce(A([5.0, 3]), axis=()))
show("subtract axis=() initial", lambda: np.subtract.reduce(A([5.0, 3]), axis=(), initial=1))
# (the loop resolved before the axes are: a bool subtract's TypeError, not "not reorderable", over several axes, #3726)
B23 = np.ones((2, 3), bool)
show("bool subtract axis None", lambda: np.subtract.reduce(B23, axis=None))
show("bool subtract axis (0, 1)", lambda: np.subtract.reduce(B23, axis=(0, 1)))
show("bool subtract 3-d axis (0, 2)", lambda: np.subtract.reduce(np.ones((2, 3, 2), bool), axis=(0, 2)))
show("bool subtract axis None list", lambda: np.subtract.reduce([[True, False], [True, True]], axis=None))
show("bool subtract axis None empty", lambda: np.subtract.reduce(np.ones((0, 3), bool), axis=None))
show("bool subtract axis None keepdims", lambda: np.subtract.reduce(B23, axis=None, keepdims=True))
show("bool subtract axis None initial", lambda: np.subtract.reduce(B23, axis=None, initial=True))
show("bool subtract axis None where", lambda: np.subtract.reduce(B23, axis=None, where=False))
show("bool subtract axis None dtype bool", lambda: np.subtract.reduce(B23, axis=None, dtype=bool))
show("bool subtract axis None dtype int", lambda: np.subtract.reduce(B23, axis=None, dtype=int))
show("bool subtract axis None into bool out", lambda: np.subtract.reduce(B23, axis=None, out=A(False)))
show("bool subtract axis None into int out", lambda: np.subtract.reduce(B23, axis=None, out=A(0)))
show("bool subtract axis None dtype bool into int out", lambda: np.subtract.reduce(B23, axis=None, dtype=bool, out=A(0)))
show("bool subtract axis None dtype int into bool out", lambda: np.subtract.reduce(B23, axis=None, dtype=int, out=A(False)))
show("bool divide axis None", lambda: np.divide.reduce(B23, axis=None))
show("bool power axis None", lambda: np.power.reduce(B23, axis=None))
show("bool floor_divide axis None", lambda: np.floor_divide.reduce(B23, axis=None))
show("bool left_shift axis None", lambda: np.left_shift.reduce(B23, axis=None))
for u, x in [(np.floor_divide, np.ones((2, 2), complex)), (np.remainder, np.ones((2, 2), complex)),
             (np.arctan2, np.ones((2, 2), complex)), (np.copysign, np.ones((2, 2), complex)), (np.left_shift, np.ones((2, 2)))]:
    try:
        u.reduce(x, axis=None)
        print(u.__name__, x.dtype, "axis None: no error")
    except Exception as e:
        print(u.__name__, x.dtype, "axis None:", type(e).__name__)  # (the type only: the messages differ, KNOWN)
# (a unary ufunc's reduce refused before anything else; initial=None's missing identity only after the loop and the
# axes, NumPy's order: Codex review of #8403)
for u, x in [(np.negative, B23), (np.positive, B23), (np.negative, np.ones((2, 2))), (np.ceil, np.ones((2, 2), complex)),
             (np.sqrt, np.ones(3)), (np.logical_not, B23), (np.invert, np.ones((2, 2), np.int8))]:
    show("%s.reduce %s axis None" % (u.__name__, x.dtype), lambda: u.reduce(x, axis=None))
    show("%s.reduce %s axis 0" % (u.__name__, x.dtype), lambda: u.reduce(x, axis=0))
show("sin.reduce into out", lambda: np.sin.reduce(np.ones((2, 2)), axis=None, out=A(0.)))
E02 = np.empty((0, 2), bool)
show("bool subtract empty axis None initial None", lambda: np.subtract.reduce(E02, axis=None, initial=None))
show("bool subtract empty axis 0 initial None", lambda: np.subtract.reduce(E02, axis=0, initial=None))
show("bool subtract axis None initial None where", lambda: np.subtract.reduce(np.ones((2, 2), bool), axis=None, initial=None, where=False))
show("bool subtract axis 0 initial None where", lambda: np.subtract.reduce(np.ones((2, 2), bool), axis=0, initial=None, where=False))
show("bool subtract list initial None where", lambda: np.subtract.reduce([[True]], axis=None, initial=None, where=False))
show("bool subtract empty initial None dtype int", lambda: np.subtract.reduce(E02, axis=None, initial=None, dtype=int))
show("bool subtract empty axis 0 initial None dtype bool", lambda: np.subtract.reduce(E02, axis=0, initial=None, dtype=bool))
show("bool subtract empty initial None into bool out", lambda: np.subtract.reduce(E02, axis=None, initial=None, out=A(False)))
show("int equal empty initial None", lambda: np.equal.reduce(np.empty((0, 2), int), axis=0, initial=None))
show("bool less empty initial None", lambda: np.less.reduce(E02, axis=0, initial=None))
show("float bitwise_and empty initial None", lambda: np.bitwise_and.reduce(np.empty((0, 2)), axis=0, initial=None))
show("bool left_shift empty initial None dtype bool", lambda: np.left_shift.reduce(E02, axis=0, initial=None, dtype=bool))
show("float maximum empty initial None", lambda: np.maximum.reduce(np.empty((0, 2)), axis=0, initial=None))
show("float subtract empty axis None initial None", lambda: np.subtract.reduce(np.empty((0, 2)), axis=None, initial=None))
for u in [np.floor_divide, np.arctan2]:
    try:
        u.reduce(np.empty((0, 2), complex), axis=0, initial=None)
        print(u.__name__, "complex empty initial None: no error")
    except Exception as e:
        print(u.__name__, "complex empty initial None:", type(e).__name__)  # (the type only: the messages differ, KNOWN)
show("fmax 0-d", lambda: np.fmax.reduce(A(5.0)))
show("fmax ints", lambda: np.fmax.reduce(A([3, 5, 1])))
show("fmax ints initial", lambda: np.fmax.reduce(A([3, 5, 1]), initial=7))
show("fmin int8", lambda: np.fmin.reduce(A([1, -2], np.int8)))
show("fmax bools", lambda: np.fmax.reduce(A([True, False])))
show("fmax empty", lambda: np.fmax.reduce(A([])))
show("fmax empty initial", lambda: np.fmax.reduce(A([]), initial=3))
show("fmax all NaN", lambda: np.fmax.reduce(A([np.nan, np.nan])))
show("fmax initial NaN", lambda: np.fmax.reduce(A([3.0, 5, 1]), initial=np.nan))

print("== out= is checked first, and resolves the loop")
with_out("sum float32 into float64 out", lambda o: np.sum(A([1e8, 1, -1e8], np.float32), out=o), A(9.0))
with_out("prod float32 into float64 out", lambda o: np.prod(A([1e30, 1e30, 1e-30], np.float32), out=o), A(9.0))
with_out("sum wrong ndim out", lambda o: np.sum([1, 2], out=o), A([8, 9]))
with_out("sum keepdims wrong out", lambda o: np.sum(A([[1, 2]]), axis=1, keepdims=True, out=o), A([8, 9]))
with_out("prod wrong out", lambda o: np.prod([1, 2], out=o), A([8, 9]))
with_out("sum int8 into int8 out", lambda o: np.sum(A([100, 100], np.int8), out=o), A(9, np.int8))
with_out("sum float32 into int16 out", lambda o: np.sum(A([1.5, 1.5], np.float32), out=o), A(9, np.int16))
with_out("prod float32 into int16 out", lambda o: np.prod(A([1.5, 1.5], np.float32), out=o), A(9, np.int16))
with_out("max wrong out", lambda o: np.max(A([1.0, 2.0]), out=o), A([8.0, 9.0]))
with_out("min keepdims scalar out", lambda o: np.min(A([[1.0, 2.0]]), keepdims=True, out=o), A(9.0))
with_out("nanmax wrong out", lambda o: np.nanmax(A([1.0, 2.0]), out=o), A([8.0, 9.0]))
with_out("nanmin wrong out", lambda o: np.nanmin(A([0, 127]), out=o), A([[9]]))
with_out("any wrong out", lambda o: np.any(A([0, -1, 2], np.int16), out=o), np.full((2, 3), 9, np.int16))
with_out("all wrong out", lambda o: np.all(np.ones((2, 2, 2)), out=o), A([9, 9], np.int16))
with_out("var wrong out", lambda o: np.var(A([1.0, 2.0]), keepdims=True, out=o), np.full((2, 3), 9.0))
with_out("mean where out wrong", lambda o: np.mean(A([3, 2], np.int16), keepdims=True, where=[True, False], out=o), A([9, 9, 9], np.int8))
with_out("maximum.reduce where out wrong", lambda o: np.maximum.reduce(A([[1.0, 2.0]]), initial=0, where=A([[True, False]]), out=o), A([9, 9, 9]))
with_out("subtract into int16 out", lambda o: np.subtract.reduce(A([1.25, -2.75], np.float32), out=o), A(9, np.int16))
with_out("subtract 3 into int16 out", lambda o: np.subtract.reduce(A([1.25, -2.75, 0.5], np.float32), out=o), A(9, np.int16))
with_out("divide into int16 out", lambda o: np.true_divide.reduce(A([7.5, 2.0], np.float32), out=o), A(9, np.int16))
with_out("subtract axis 0 into int16 out", lambda o: np.subtract.reduce(A([[1.25, -2.75], [0.5, 0.5]], np.float32), out=o), A([9, 9], np.int16))
with_out("subtract axis 1 into int16 out", lambda o: np.subtract.reduce(A([[1.25, -2.75], [0.5, 0.5]], np.float32), axis=1, out=o), A([9, 9], np.int16))
with_out("subtract keepdims into int16 out", lambda o: np.subtract.reduce(A([[1.25, 2.5]], np.float32), axis=1, keepdims=True, out=o), np.zeros((1, 1), np.int16))
with_out("subtract one element into int16 out", lambda o: np.subtract.reduce(A([2.5], np.float32), out=o), A(3, np.int16))
with_out("subtract empty into out", lambda o: np.subtract.reduce(np.zeros(0, np.float32), out=o), A(3, np.int16))
with_out("power into int64 out", lambda o: np.power.reduce(A([1.5, 2.0, 2.0]), out=o), A(3))
with_out("subtract int16 into int8 out", lambda o: np.subtract.reduce(A([100, -100], np.int16), out=o), A(9, np.int8))
with_out("add int8 into int16 out", lambda o: np.add.reduce(A([100, 100], np.int8), out=o), A(9, np.int16))
with_out("add float32 into int16 out", lambda o: np.add.reduce(A([1.5, 1.5], np.float32), out=o), A(0, np.int16))
with_out("multiply float32 into int16 out", lambda o: np.multiply.reduce(A([1.5, 1.5], np.float32), out=o), A(0, np.int16))
with_out("add int8 into int8 out initial", lambda o: np.add.reduce(A([100, 100], np.int8), out=o, initial=1), A(0, np.int8))
with_out("add float32 into int16 out initial", lambda o: np.add.reduce(A([1.5, 1.5], np.float32), out=o, initial=1.5), A(0, np.int16))
with_out("subtract float32 into int16 out initial", lambda o: np.subtract.reduce(A([1.5, 1.5], np.float32), out=o, initial=1.5), A(0, np.int16))
with_out("subtract into int16 out where", lambda o: np.subtract.reduce(A([1.5, 1.5], np.float32), out=o, where=[False, True], initial=4.5), A(0, np.int16))
with_out("true_divide ints into int out", lambda o: np.true_divide.reduce(A([8, 2]), out=o), A(0))
with_out("logical_or into float64 out", lambda o: np.logical_or.reduce(A([[100, 3], [0, 0]], np.uint8), axis=0, out=o), A([9.0, 9.0]))
with_out("logical_and into bool out", lambda o: np.logical_and.reduce(np.ones((2, 2), np.uint8), axis=None, out=o), A(True))
with_out("bitwise_or into float out", lambda o: np.bitwise_or.reduce(A([3, 100, 2], np.int16), out=o), A([9.0, 9.0]))
with_out("bitwise_and float dtype", lambda o: np.bitwise_and.reduce(A([1.0, 2.0]), dtype=np.float64, out=o), A([[True]]))
with_out("subtract axis None 2d into out", lambda o: np.subtract.reduce(np.ones((2, 2)), axis=None, dtype=np.float32, out=o), np.full((2, 3), 9, np.int16))
with_out("fmin keepdims out of 1", lambda o: np.fmin.reduce(A([3], np.int8), axis=-1, keepdims=True, out=o), A([9, 9]))
with_out("max (0, 2) keepdims out", lambda o: np.max(np.zeros((0, 2), np.int16), axis=(0, 1), keepdims=True, initial=-1, out=o), A(True))
with_out("fmin (0, 2) axis 0 out", lambda o: np.fmin.reduce(np.zeros((0, 2), bool), axis=0, dtype=np.float32, out=o), A([9, 9, 9], np.int8))
with_out("add axis None keepdims out", lambda o: np.add.reduce(A([3, 3, 3, 3, 0], np.int32), axis=None, keepdims=True, initial=2, out=o), A([9, 9, 9]))

print("== var and std compute in their dtype")
show("var int16", lambda: np.var([0, 2, 3], dtype="int16"))
show("var int16 axis", lambda: np.var([[0, 2, 3], [1, 1, 7]], axis=1, dtype="int16"))
show("var int32 ddof", lambda: np.var([0, 2, 3, 9], dtype="int32", ddof=1))
show("var float32 of float64", lambda: np.var(A([0.1, 0.2, 0.7]), dtype=np.float32))
show("var float64 of float32", lambda: np.var(A([0.1, 0.2, 0.7], np.float32), dtype=np.float64))
show("std int16", lambda: np.std([0, 2, 3], dtype="int16"))
show("std int16 axis", lambda: np.std([[0, 2, 3], [1, 1, 7]], axis=1, dtype="int16"))
show("std float32", lambda: np.std(A([0.1, 0.2, 0.7]), dtype=np.float32))
show("mean int16", lambda: np.mean([0, 2, 3], dtype="int16"))

print("== signed zeros of a tie in short runs")
for d in ["float64", "float32"]:
    for arr in [[0.0, -0.0], [-0.0, 0.0], [0.0, 0.0, -0.0], [-0.0, 0.0, 0.0], [0.0, -0.0, 0.0], [0.0, -0.0, 1.0], [-0.0, 1.0, 0.0],
                [np.nan, 0.0, -0.0], [0.0, np.nan, -0.0], [-0.0, np.nan, 0.0]]:
        a = A(arr, d)
        line = []
        for name, f in [("fmin.reduce", np.fmin.reduce), ("fmax.reduce", np.fmax.reduce), ("minimum.reduce", np.minimum.reduce),
                        ("maximum.reduce", np.maximum.reduce), ("min", np.min), ("max", np.max), ("nanmin", np.nanmin),
                        ("nanmax", np.nanmax)]:
            r = f(a)
            line.append("%s=%s" % (name, "nan" if np.isnan(r) else ("-" if np.signbit(r) else "+") + repr(abs(float(r)))))
        print(d, arr, " ".join(line))
    for ini in [0.0, -0.0]:
        for arr in [[0.0], [-0.0], [0.0, -0.0], [-0.0, 0.0]]:
            a = A(arr, d)
            print(d, "initial", ini, arr, [int(np.signbit(f(a, initial=ini))) for f in (np.fmin.reduce, np.fmax.reduce, np.minimum.reduce, np.maximum.reduce)])
    print(d, "rows", np.signbit(np.fmax.reduce(A([[0.0, -0.0, 0.0], [-0.0, 0.0, -0.0]], d), axis=0)).tolist(),
          np.signbit(np.fmin.reduce(A([[0.0, -0.0], [-0.0, 0.0]], d), axis=1)).tolist(),
          np.signbit(np.maximum.reduce(A([[0.0, -0.0], [-0.0, 0.0]], d), axis=0)).tolist())
print(np.signbit(np.fmin.reduce(A([0.0, -0.0], dtype="float32"))))

print("== review follow-ups")
with_out("0-d sum, axis 0, out of 1 dim", lambda o: np.sum(A(5.0), axis=0, out=o), A([9.0, 8.0]))
with_out("0-d sum, axis 0, 0-d out", lambda o: np.sum(A(5.0), axis=0, out=o), A(0.0))
with_out("0-d sum keepdims, out of 1 dim", lambda o: np.sum(A(5.0), axis=0, keepdims=True, out=o), A([0.0]))
with_out("subtract dtype int16 into float out", lambda o: np.subtract.reduce([1000.0, 1.9], dtype=np.int16, out=o), A(123.0))
with_out("subtract dtype int16, 3 elements", lambda o: np.subtract.reduce(A([1000.0, 1.9, 3.7]), dtype=np.int16, out=o), A(0.0))
show("power where excludes a negative exponent", lambda: np.power.reduce([2, -1], initial=1, where=[True, False]))
show("true_divide where excludes a zero", lambda: np.true_divide.reduce(A([8, 0, 2]), initial=64, where=[True, False, True]))
show("sum outer axis from initial", lambda: np.sum([[1e16, 0.0], [-1e16, 0.0]], axis=0, initial=1.0))
show("sum outer axis keepdims from initial", lambda: np.sum(A([[1e16, 0.0], [-1e16, 0.0]]), axis=0, initial=1.0, keepdims=True))
show("sum outer axis where from initial", lambda: np.sum(A([[1e16, 0.0], [-1e16, 0.0]], np.float32), axis=0, initial=1.0, where=[[True, False], [True, True]]))
show("sum inner axis initial", lambda: np.sum(A([[1e16, -1e16], [0.0, 0.0]]), axis=1, initial=1.0))
show("sum transposed axis 1 initial", lambda: np.sum(A([[1e16, 0.0], [-1e16, 0.0]]).T, axis=1, initial=1.0))
show("sum two axes initial", lambda: np.sum(np.ones((3, 2, 2)), axis=(0, 1), initial=0.5))
with_out("sum dtype int64 initial -300 into int8 out", lambda o: np.sum([100], dtype=np.int64, initial=-300, out=o), A(9, np.int8))
with_out("sum dtype int64 initial -3000 into int8 out", lambda o: np.sum(A([100]), dtype=np.int64, initial=-3000, out=o), A(0, np.int8))
with_out("max from 300.7 into int8 out", lambda o: np.max(A([100.0, 2]), initial=300.7, out=o), A(0, np.int8))
with_out("subtract from 2.5 into int16 out", lambda o: np.subtract.reduce(A([0.25], np.float32), initial=2.5, out=o), A(0, np.int16))
with_out("sum initial 2**70 into int8 out", lambda o: np.sum(A([1]), initial=2 ** 70, out=o), A(0, np.int8))
with_out("add initial 'a' into int8 out", lambda o: np.add.reduce(A([1.5]), initial="a", out=o), A(0, np.int8))
with_out("add initial -1 into uint8 out", lambda o: np.add.reduce(A([1]), initial=-1, out=o), A(0, np.uint8))
with_out("max int from 0.5 into float out", lambda o: np.max([0], initial=0.5, out=o), A(9.0))
with_out("nanmin int from 0.5 into float out", lambda o: np.nanmin([1], initial=0.5, out=o), A(9.0))
with_out("maximum.reduce from 0.5 into float out", lambda o: np.maximum.reduce([0], initial=0.5, out=o), A(9.0))
with_out("min axis 0 from 0.5 into float out", lambda o: np.min(A([[1, 2], [3, 0]]), axis=0, initial=0.5, out=o), np.zeros(2))
# (an int out first: NumPy's error for it is the bool loop's once a bool out has filled its dispatch cache)
with_out("equal.reduce ints into int out", lambda o: np.equal.reduce([2, 3], out=o), A(0))
with_out("equal.reduce ints into bool out", lambda o: np.equal.reduce([2, 3], out=o), A(False))
with_out("equal.reduce bools into bool out", lambda o: np.equal.reduce(A([True, False]), out=o), A(False))
show("any object where", lambda: np.any(A([""], dtype=object), where=[True]))
show("all object where", lambda: np.all(A([""], dtype=object), where=[True]))
show("any object where 3", lambda: np.any(A([0, "x", None], dtype=object), where=[False, True, True]))
with_out("var with a broadcasting mean", lambda o: np.var([1.0], axis=0, mean=A([[1.0], [2.0]]), out=o), A([9.0]))
with_out("nanmin float32 strided into float64 out", lambda o: np.nanmin(A([0.0, 0.0, -0.0, -0.0], np.float32)[::2], out=o), A(9.0))
show("fmax.reduce broadcast", lambda: np.fmax.reduce(np.broadcast_to(A([[-0.0], [0.0]], np.float32), (2, 2)), axis=0))
for name, f in [("sum", np.sum), ("prod", np.prod), ("max", np.max), ("min", np.min), ("any", np.any), ("all", np.all),
                ("mean", np.mean), ("var", np.var), ("std", np.std), ("nanmax", np.nanmax), ("nanmin", np.nanmin),
                ("nansum", np.nansum), ("nanprod", np.nanprod), ("add.reduce", np.add.reduce),
                ("maximum.reduce", np.maximum.reduce)]:
    with_out("%s tuple out" % name, lambda o: f(A([1.0, 2.0]), out=(o,)), A(9.0))
    with_out("%s list input tuple out" % name, lambda o: f([1.0, 2.0], out=(o,)), A(9.0))
with_out("cumsum tuple out", lambda o: np.cumsum(A([1.0, 2.0]), out=(o,)), np.zeros(2))

print("== second review follow-ups")
a32 = A([10.0, 2.0, 5.0], np.float32)
show("subtract into an out over the operand", lambda: (np.subtract.reduce(a32, dtype=np.float64, out=a32[-1:].reshape(())), a32)[1])
show("power axis=() where", lambda: np.power.reduce([2, -1], axis=(), initial=1, where=[True, False]))
show("power 0-d where False", lambda: np.power.reduce(A(-1), initial=1, where=False))
with_out("equal.reduce tuple bool out", lambda o: np.equal.reduce([2, 3], out=(o,)), A(False))
show("var bool dtype", lambda: np.var([True, False, True], dtype=np.bool_))
show("std bool dtype", lambda: np.std([True, False, True], dtype=np.bool_))
show("var ints bool dtype", lambda: np.var([2, 0, 1], dtype=np.bool_))
for d in ["int8", "uint8", "int16"]:
    show("std dtype %s" % d, lambda: np.std([0, 2, 3], dtype=d))
show("sum masked gap initial", lambda: np.sum(A([1e8, 0.0, -1e8], np.float32), initial=1.0, where=[True, False, True]))
show("add.reduce masked gap initial", lambda: np.add.reduce(A([1e8, 0.0, -1e8], np.float32), initial=1.0, where=[True, False, True]))
show("sum masked initial -0.0", lambda: np.sum(A([-0.0, 1.0, -0.0]), initial=-0.0, where=[True, False, True]))
show("fmin.reduce strided masked", lambda: np.fmin.reduce(A([0.0, 0.0, -0.0, 0.0])[::2], initial=0.0, where=[True, True]))
show("fmin.reduce broadcast rows", lambda: np.fmin.reduce(np.broadcast_to(A([[0.0], [-0.0]]), (2, 5)), axis=0))
for u in [np.maximum, np.minimum, np.fmax, np.fmin]:
    with_out("%s.reduce one element dtype int16" % u.__name__, lambda o: u.reduce([1.75], dtype=np.int16, out=o), A(9.0))
with_out("nanmin strided out initial", lambda o: np.nanmin(A([[0, 1], [2, 3]]), axis=0, initial=0.5, out=o), np.zeros(4)[::2])
show("logical_or.reduce object where", lambda: np.logical_or.reduce(A([0, 7], dtype=object), where=[False, True]))
with_out("var into int8 out", lambda o: np.var([0.0, 20.0], out=o), A(9, np.int8))
with_out("std into int8 out", lambda o: np.std([0.0, 20.0], out=o), A(9, np.int8))

print("== bitwise_and of uint64 from its first element (its identity, 2**64 - 1, is beyond the runtime's uint64s)")
U = A([[7, 3, 5], [6, 2, 12]], np.uint64)
show("bitwise_and.reduce uint64", lambda: np.bitwise_and.reduce(A([7, 3], np.uint64)))
show("bitwise_and.reduce uint64 where", lambda: np.bitwise_and.reduce(A([7, 3], np.uint64), where=[True, True]))
show("bitwise_and.reduce uint64 axis 1 where", lambda: np.bitwise_and.reduce(U, axis=1, where=[[True, False, True], [False, True, True]]))
show("bitwise_and.reduce uint64 axis 1 keepdims", lambda: np.bitwise_and.reduce(U, axis=1, keepdims=True))
show("bitwise_and.reduce uint64 2**63", lambda: np.bitwise_and.reduce(A([2 ** 63, 2 ** 63 + 2 ** 40], np.uint64)))
with_out("bitwise_and.reduce uint64 out", lambda o: np.bitwise_and.reduce(U, axis=1, out=o), np.zeros(2, np.uint64))
print("== extrema narrowed to dtype before comparing")
for u in [np.maximum, np.minimum, np.fmax, np.fmin]:
    with_out("%s.reduce int16 dtype int8" % u.__name__, lambda o: u.reduce(A([0, 127, 128], np.int16), dtype=np.int8, out=o), A(9.0))
    with_out("%s.reduce int16 axis 0 dtype uint8" % u.__name__, lambda o: u.reduce(A([[0, 127, 300], [-1, 5, 2]], np.int16), axis=0, dtype=np.uint8, out=o), np.full(3, 9, np.float32))
print("== a masked complex sum from initial, run by run")
C = A([1e8, 0, -1e8], np.complex64)
show("sum complex64 masked initial", lambda: np.sum(C, initial=1, where=[True, False, True]))
show("add.reduce complex64 masked initial", lambda: np.add.reduce(C, initial=1, where=[True, False, True]))
show("sum complex64 masked initial 2+3j", lambda: np.sum(C, initial=2 + 3j, where=[True, False, True]))
with_out("add.reduce complex64 masked initial out", lambda o: np.add.reduce(C, initial=1, where=[True, False, True], out=o), np.zeros((), np.complex64))
show("sum float32 into complex64 masked initial", lambda: np.sum(C.real, initial=2 + 3j, where=[True, False, True], dtype=np.complex64))
print("== axis=() in the loop's dtype")
show("floor_divide.reduce bool axis ()", lambda: np.floor_divide.reduce(A([True, False]), axis=()))
show("logical_xor.reduce float axis ()", lambda: np.logical_xor.reduce([0.0, 2.0], axis=(), initial=None))
print("== masked logical reductions of strings")
S = A(["", "x", "0"])
show("any str where", lambda: np.any(S, where=[True, False, True]))
show("all str where", lambda: np.all(S, where=[True, False, False]))
show("logical_or.reduce str where", lambda: np.logical_or.reduce(S, where=[True, False, False]))
print("== a whole reduction NumPy buffers")
Z = A([[0.0, 0.0, -0.0], [-0.0, 0.0, 0.0]], np.float32)[:, ::2]
show("fmin.reduce strided whole initial -0.0", lambda: np.fmin.reduce(Z, axis=None, initial=-0.0))
show("fmin.reduce strided whole", lambda: np.fmin.reduce(Z, axis=None))
show("maximum.reduce transposed whole", lambda: np.maximum.reduce(A([[0.0, -0.0, 0.0], [-0.0, 0.0, -0.0]]).T[::2], axis=None))
print("== validation order with out")
with_out("var 0-d axis 0 out", lambda o: np.var(A(5.0), axis=0, out=o), A([9.0, 8.0]))
with_out("add.reduce bad mask initial str out", lambda o: np.add.reduce([2, 3], out=o, where=[True, True, True], initial="x"), A(7, np.int16))
with_out("add.reduce bad mask out", lambda o: np.add.reduce(np.ones((3, 2)), axis=0, out=o, where=[[True], [False]]), np.zeros(2))
print("== a masked complex sum in another complex dtype, each element converted as read")
C2 = A([1e8 + 1e8j, 0, -1e8 - 1e8j], np.complex64)
show("sum complex64 dtype complex128 masked initial", lambda: np.sum(C2, dtype=np.complex128, where=[True, False, True], initial=1 + 1j))
show("sum complex128 dtype complex64 masked initial", lambda: np.sum(C2.astype(np.complex128), dtype=np.complex64, where=[True, False, True], initial=1 + 1j))
show("sum complex64 dtype complex128", lambda: np.sum(A([1e8 + 1e8j, 1 + 1j, -1e8 - 1e8j], np.complex64), dtype=np.complex128))
show("mean complex64 dtype complex128 axis 0", lambda: np.mean(A([[1e8 + 1e8j, 1 + 1j], [-1e8 - 1e8j, 0.5j]], np.complex64), axis=0, dtype=np.complex128))
print("== a sum from initial in the iterator's order for the input and the mask")
T2 = A([[1e8, 0.0], [-1e8, 0.0]], np.float32).T
show("sum transposed C mask initial axis 1", lambda: np.sum(T2, axis=1, where=np.ones((2, 2), bool), initial=1))
show("sum transposed F mask initial axis 1", lambda: np.sum(T2, axis=1, where=np.asfortranarray(np.ones((2, 2), bool)), initial=1))
show("sum transposed initial axis 1", lambda: np.sum(T2, axis=1, initial=1))
show("sum transposed initial axis 0", lambda: np.sum(T2, axis=0, initial=1))
show("sum -0.0s initial -0.0", lambda: np.sum(A([[-0.0, -0.0], [-0.0, 0.0]]), axis=1, initial=-0.0))
print("== an all-true mask of a buffered whole extremum")
for u in [np.fmin, np.fmax, np.minimum, np.maximum]:
    show("%s.reduce strided whole initial -0.0 where 0-d True" % u.__name__, lambda: u.reduce(Z, axis=None, initial=-0.0, where=A(True)))
    show("%s.reduce strided whole initial -0.0 where ones" % u.__name__, lambda: u.reduce(Z, axis=None, initial=-0.0, where=np.ones((2, 2), bool)))
show("nanmin strided whole initial -0.0 where 0-d True", lambda: np.nanmin(Z, initial=-0.0, where=A(True)))
print("== a 0-d reduction's mask checked before initial is converted")
with_out("sum 0-d axis 0 bad mask initial str out", lambda o: np.sum(A(5.0), axis=0, out=o, where=[True, False], initial="x"), A(9.0))
with_out("add.reduce 0-d axis 0 float mask initial str out", lambda o: np.add.reduce(A(5.0), axis=0, out=o, where=A([1.5]), initial="x"), A(9.0))
with_out("max 0-d axis 0 bad mask initial str out", lambda o: np.max(A(5.0), axis=0, out=o, where=[[True]], initial="x"), A(9.0))
with_out("sum 0-d axis 0 bad mask 1-d out", lambda o: np.sum(A(5.0), axis=0, out=o, where=[True, False], initial="x"), np.zeros(1))
print("== the logical reductions of strings")
for u in [np.logical_and, np.logical_or, np.logical_xor]:
    show("%s.reduce str" % u.__name__, lambda: u.reduce(S))
    show("%s.reduce str where" % u.__name__, lambda: u.reduce(S, where=[True, False, True]))
    show("%s.reduce str where initial True" % u.__name__, lambda: u.reduce(S, where=[True, False, False], initial=True))
    show("%s.reduce str 2d axis 0" % u.__name__, lambda: u.reduce(A([["a", ""], ["b", "c"]]), axis=0))
print("== a sum from initial in another dtype, converted through NumPy's buffer 8192 elements at a time")
B8 = np.zeros(8193)
B8[0], B8[-1] = 1e8, -1e8
for src in [np.float32, np.float64, np.complex64, np.complex128]:
    for dt in [np.float32, np.complex64]:
        if src != dt:
            show("add.reduce 8193 %s dtype %s initial 1" % (np.dtype(src).name, np.dtype(dt).name),
                 lambda: np.add.reduce(B8.astype(src), dtype=dt, initial=1))
B17 = np.zeros(8193, np.float32)
B17[0], B17[-1] = 1e17, -1e17
show("add.reduce 8193 float32 dtype float64 initial 1", lambda: np.add.reduce(B17, dtype=np.float64, initial=1))
show("add.reduce 8193 float64 dtype float32 initial 1 masked", lambda: np.add.reduce(B8, dtype=np.float32, initial=1, where=np.arange(8193) != 5))
show("sum 8193 float64 dtype float32 initial 1", lambda: np.sum(B8, dtype=np.float32, initial=1))
show("sum 8193 complex64 dtype float32", lambda: np.sum(B8.astype(np.complex64), dtype=np.float32))
print("== an extremum over no axis (axis=()) from initial: the operand NumPy buffers when its axes don't chain")
Z3 = A([[0.0, 0.0, -0.0], [-0.0, 0.0, 0.0]], np.float32)[:, ::2]
for u in [np.fmin, np.fmax, np.minimum, np.maximum]:
    show("%s.reduce axis () initial -0.0 where 0-d True" % u.__name__, lambda: u.reduce(Z3, axis=(), initial=-0.0, where=A(True)))
show("nanmin axis () initial -0.0 where 0-d True", lambda: np.nanmin(Z3, axis=(), initial=-0.0, where=A(True)))
show("nanmax axis () initial -0.0", lambda: np.nanmax(Z3, axis=(), initial=-0.0))
for m in [3, 4, 5]:
    for dt in [np.float32, np.float64]:
        Zm = np.zeros((2, m), dt)[:, ::2]
        show("fmin.reduce zeros (2, %d)[:, ::2] %s axis () initial -0.0" % (m, np.dtype(dt).name), lambda: np.fmin.reduce(Zm, axis=(), initial=-0.0))
print("== a mask's dtype checked first, its shape before initial is converted")
with_out("sum int mask initial str out", lambda o: np.sum([2, 3], out=o, where=A([1, 0]), initial="x"), A(99))
show("multiply.reduce int mask initial list", lambda: np.multiply.reduce([2, 3], where=A([1, 0]), initial=[1, 2]))
show("maximum.reduce bad mask initial str", lambda: np.maximum.reduce([2, 3], where=A([True, False, True]), initial="x"))
show("prod int mask initial str", lambda: np.prod([2, 3], where=A([1, 0]), initial="x"))
with_out("amax int mask 2-d mask out", lambda o: np.amax([2, 3], out=o, where=A([[1, 0]])), A(99))
with_out("nanmin int mask out wrong ndim", lambda o: np.nanmin([[2, 3], [4, 5]], out=o, where=A([1, 0])), A([99, 99]))
show("bitwise_or.reduce float bad mask initial list", lambda: np.bitwise_or.reduce([2.0, 3.0], where=A([True, False, True]), initial=[1, 2]))
print("== a where= list's truth values taken once (a Flag is true on its first call only)")


class Flag:
    def __init__(self):
        self.n = 0

    def __bool__(self):
        self.n += 1
        return self.n == 1


show("add.reduce initial 1 where [Flag, True]", lambda: np.add.reduce([2, 3], initial=1, where=[Flag(), True]))
show("maximum.reduce initial 1 where [True, Flag]", lambda: np.maximum.reduce([2.0, 3.0], initial=1, where=[True, Flag()]))
with_out("subtract.reduce initial 1 where [Flag, True] out", lambda o: np.subtract.reduce([2, 3], initial=1, where=[Flag(), True], out=o), A(99))
with_out("sum where [Flag, True] out", lambda o: np.sum([2, 3], where=[Flag(), True], out=o), A(99))
with_out("prod initial 1 where [Flag, True] out", lambda o: np.prod([2, 3], initial=1, where=[Flag(), True], out=o), A(99))
with_out("amin initial 9 where [Flag, True] out", lambda o: np.amin([2.0, 3.0], initial=9, where=[Flag(), True], out=o), A(99.0))
show("nanmin initial 9 where [Flag, True]", lambda: np.nanmin(A([2.0, 3.0]), initial=9, where=[Flag(), True]))
with_out("all where [Flag, True] out", lambda o: np.all([0, 1], where=[Flag(), True], out=o), A(True))
with_out("any where [Flag, False] out", lambda o: np.any([1, 0], where=[Flag(), False], out=o), A(False))


class FailOnce:  # (bool() raises on its first call only: the error stands, the mask isn't converted again)
    n = 0

    def __bool__(self):
        self.n += 1
        if self.n == 1:
            raise RuntimeError("mask conversion failed")
        return True


with_out("add.reduce initial 1 where [FailOnce, True] out", lambda o: np.add.reduce([2, 3], initial=1, where=[FailOnce(), True], out=o), A(99))
print("== an extremum over axis=() from -0.0: NumPy's iterator buffers whole inner rows, up to 8192 elements, when that")
print("   costs no more, and walks the operand row by row otherwise (the positions of -0.0 in the iterator's order)")
for shape, n in [((171, 99), 99), ((3, 8198), 8196), ((3, 200, 102), 100), ((3, 29), 29)]:
    Zb = np.zeros(shape)[..., :n:2]
    Zb = Zb.transpose(tuple(range(Zb.ndim))[::-1])
    for u in [np.nanmin, np.nanmax, np.fmin.reduce]:
        for w in [True, A(True)]:
            r = u(Zb, axis=(), initial=-0.0, where=w)
            print("%s zeros %s[..., :%d:2].T axis () initial -0.0%s ->" % (u.__name__, shape, n, "" if w is True else " where 0-d True"),
                  np.flatnonzero(np.signbit(r).transpose(tuple(range(r.ndim))[::-1])).tolist())
print("== a mask that can't be converted is refused after out's checks, as NumPy's (out not an array, read-only, a tuple)")
RO = np.zeros(())
RO.flags.writeable = False
for lab, o in [("7", 7), ("read-only", RO), ("(read-only,)", (RO,)), ("(read-only, read-only)", (RO, RO))]:
    show("add.reduce ragged where out %s" % lab, lambda: np.add.reduce([2, 3], out=o, where=[[True, False], [True]]))
    show("sum ragged where out %s" % lab, lambda: np.sum([2, 3], out=o, where=[[True, False], [True]]))
    show("amin ragged where initial 9 out %s" % lab, lambda: np.amin([2, 3], out=o, where=[[True, False], [True]], initial=9))
    show("nanmax ragged where initial 0 out %s" % lab, lambda: np.nanmax(A([2.0, 3.0]), out=o, where=[[True, False], [True]], initial=0))
    show("all ragged where out %s" % lab, lambda: np.all([2, 3], out=o, where=[[True, False], [True]]))
print("== an extremum over axis=() of a broadcast operand from -0.0, a full mask laid out in C order (the positions of -0.0)")
Zx = np.zeros((1, 29, 1027))[..., :1026:2].transpose(2, 0, 1)
Zx = np.broadcast_to(Zx[..., :1], Zx.shape)
for u in [np.nanmin, np.nanmax, np.fmin.reduce, np.fmax.reduce]:
    r = u(Zx, axis=(), initial=-0.0, where=np.ones(Zx.shape, dtype=bool))
    print("%s broadcast operand (513, 1, 29) where C-order ones ->" % u.__name__, np.flatnonzero(np.signbit(r)).tolist())
# (KNOWN: np.ones_like(x, dtype=bool) is laid out in x's memory order by NumPy, in C order by Sagebrush, and the iterator
# follows the mask's layout here, so the -0.0 positions differ; each side's own asserted)
r = np.nanmin(Zx, axis=(), initial=-0.0, where=np.ones_like(np.zeros((1, 29, 1027))[..., :1026:2].transpose(2, 0, 1), dtype=bool))
got = np.flatnonzero(np.signbit(r)).tolist()
want = [8176, 8177, 14874, 14875] if sys.implementation.name != "cpython" else [14804, 14833, 14847, 14876]
print("nanmin broadcast operand where ones_like (KNOWN): each side's recorded -0.0 positions:", got == want)
if got != want:
    sys.exit("the ones_like-mask KNOWN row of test_b74_reduce.py changed (%s): it needs re-review" % got)

# Wide integer initial= and dtype= (Codex review of c3d6c88f): initial packed as the scalar itself and a scalar result of
# dtype kept, so values past 2**53 are exact; and a comparison's where= mask converted before its missing-loop refusal
def show(label, f):
    try:
        print(label, repr(f()))
    except Exception as e:
        print(label, type(e).__name__, e)
show("wide initial sum", lambda: np.sum(np.array([-2**53]), initial=2**53 + 1))
show("wide initial add.reduce", lambda: np.add.reduce(np.array([-2**53]), initial=2**53 + 1))
show("wide initial uint64", lambda: np.sum(np.array([1], dtype=np.uint64), initial=2**63 + 1))
show("dtype initial add.reduce", lambda: np.add.reduce(np.array([2**53]), dtype=np.int64, initial=1))
show("dtype initial sum", lambda: np.sum(np.array([2**53]), dtype=np.int64, initial=1))
o = np.array(91.)
show("cmp mask int", lambda: np.equal.reduce(np.array([2, 3]), initial=None, where=np.array([1, 0]), out=o))
class _Bad:
    def __bool__(self):
        raise RuntimeError("mask conversion failed")
show("cmp mask bool error", lambda: np.equal.reduce(np.array([2, 3]), initial=None, where=[_Bad(), False], out=o))
print("out kept", o)
# .reduce from an integer initial past 2**53, or partial results past it: NumPy's loop from initial, exact (NUMERIC
# review of 1621be43)
show("add.reduce partial past 2**53", lambda: np.add.reduce(np.array([2**53, 1, -3]), initial=1))
show("minimum.reduce wide initial", lambda: np.minimum.reduce(np.array([-2**53]), initial=2**53 + 1))
show("maximum.reduce wide initial", lambda: np.maximum.reduce(np.array([2**53]), initial=-(2**53 + 1)))
show("multiply.reduce wide initial", lambda: np.multiply.reduce(np.array([-2**53]), initial=2**53 + 1))
show("uint64 add.reduce wide initial", lambda: np.add.reduce(np.array([1], dtype=np.uint64), initial=2**63))
# Wide initials through every path (TESTS review of 1621be43): a NumPy integer scalar initial into uint64 or float64,
# extrema and products from initial past 2**53, a bool sum, a 2-D operand, keepdims; a comparison into a non-bool out
show("uint64 scalar initial, dtype uint64", lambda: np.sum(np.array([-2**53]), initial=np.uint64(2**63 + 5), dtype=np.uint64))
show("uint64 scalar initial, dtype float64", lambda: np.prod(np.array([2**53, 3]), initial=np.uint64(2**63 + 5), dtype=np.float64))
show("uint64 minimum.reduce wide initial", lambda: np.minimum.reduce(np.array([1, 2**63], dtype=np.uint64), initial=2**63 - 1, axis=0))
show("bool minimum.reduce dtype uint64", lambda: np.minimum.reduce(np.array([True, False]), initial=2**53 + 1, dtype=np.uint64))
show("bool add.reduce wide initial keepdims", lambda: np.add.reduce(np.array([True, False]), initial=2**53 + 1, keepdims=True))
show("bool multiply.reduce wide initial", lambda: np.multiply.reduce(np.array([True, False]), initial=2**63 - 1))
show("2-D maximum.reduce wide initial", lambda: np.maximum.reduce(np.array([[2**53, 1], [3, 2**60]]), initial=-2**53 - 1))
show("2-D minimum.reduce wide initial keepdims", lambda: np.minimum.reduce(np.array([[2**53, 1], [3, 2**60]]), initial=2**53 + 1, keepdims=True))
show("uint64 add.reduce keepdims", lambda: np.add.reduce(np.array([-2**53]), initial=2**63, dtype=np.uint64, keepdims=True))
show("prod wide initial", lambda: np.prod(np.array([1]), initial=2**53 + 1))
show("prod 2-D wide initial", lambda: np.prod(np.array([[1, 2], [3, 4]]), initial=2**53 + 1))
show("max wide initial", lambda: np.max(np.array([1]), initial=2**53 + 1))
show("min 2-D wide initial", lambda: np.min(np.array([[1, 2], [3, 4]]), initial=-2**60))
show("max empty wide initial", lambda: np.max(np.array([], dtype=np.int64), initial=2**60))
show("bitwise_or.reduce wide initial", lambda: np.bitwise_or.reduce(np.array([1, 2]), initial=2**62 + 1))
show("cmp no mask float out", lambda: np.less.reduce(np.array([2, 3]), initial=0, out=np.array(91.)))
show("cmp list mask int out", lambda: np.less.reduce(np.array([2, 3]), initial=0, where=[True, False], out=np.array(91)))
# Wide initials into out= and on 2-D operands (NUMERIC and TESTS reviews of c538a84b): initial converted into out's
# dtype as a scalar; a product past 2**53 the runtime refuses taken by the loop; a sum's partial results in NumPy's order
z = lambda: np.zeros((), dtype=np.int64)
show("add.reduce wide initial into 0-d out", lambda: np.add.reduce(np.array([3, 2**21, 2**21]), initial=2**53 + 1, out=z()))
show("multiply.reduce wide initial into 0-d out", lambda: np.multiply.reduce(np.array([2**62, 2**62, -2**62]), initial=2**63 - 1, out=z()))
show("minimum.reduce wide initial into 0-d out", lambda: np.minimum.reduce(np.array([2**62, 2**62, -2**62]), initial=2**63 - 1, out=z()))
show("maximum.reduce 2-D wide initial into out", lambda: np.maximum.reduce(np.array([[3, -4], [5, 6]]), axis=0, initial=-2**53 - 1, out=np.zeros(2, np.int64)))
show("minimum.reduce 2-D wide initial into out", lambda: np.minimum.reduce(np.array([[2**53, 1], [-3, 2**52]]), axis=1, initial=2**53 + 1, out=np.zeros(2, np.int64)))
show("sum 2-D initial 1 into out", lambda: np.sum(np.array([[2**53, 1], [-3, 2**52]]), axis=0, initial=1, out=np.zeros(2, np.int64)))
show("sum 2-D initial 1 into out, 2**62", lambda: np.sum(np.array([[2**62, -2**62], [1, 1]]), axis=1, initial=1, out=np.zeros(2, np.int64)))
show("add.reduce 2-D initial -1 axis 0", lambda: np.add.reduce(np.array([[2**53, 1], [3, 2**60]]), initial=-1, axis=0))
show("prod uint64 from 2**62", lambda: np.prod(np.array([[2, 3], [4, 5]]), initial=2**62, dtype=np.uint64))
show("prod uint64 from 2**62 axis 0", lambda: np.prod(np.array([[-2**53, 5], [7, -1]]), axis=0, initial=2**62, dtype=np.uint64))
show("prod uint64 scalar initial", lambda: np.prod(np.array([2, 3]), initial=np.uint64(2**63), dtype=np.uint64))
# Initial= into an out= of another dtype than the loop (TESTS and NUMERIC reviews of 503ac4d3): initial packed into the
# loop's dtype, cast into out and back as C casts (wrapping), as scalars; a sum's or product's partial results kept
# within what the runtime holds by a representative of initial congruent modulo out's width
big, neg = np.array([[2**52, 2**52], [2**52, 2**52]]), np.array([[-2**52, -2**52], [-2**52, -2**52]])
show("sum big initial -1 into uint8 out", lambda: np.sum(big, axis=0, initial=-1, out=np.zeros(2, np.uint8)))
show("sum big initial -129 into int8 out", lambda: np.sum(big, axis=0, initial=-129, out=np.zeros(2, np.int8)))
show("sum neg initial -1 into uint32 out", lambda: np.sum(neg, axis=0, initial=-1, out=np.zeros(2, np.uint32)))
show("multiply.reduce neg wide initial into int8 out", lambda: np.multiply.reduce(neg, axis=0, initial=2**53 + 1, out=np.zeros(2, np.int8)))
show("add.reduce neg initial -1 into uint64 out", lambda: np.add.reduce(neg, axis=0, initial=-1, out=np.zeros(2, np.uint64)))
show("minimum.reduce neg initial -1 into uint64 out", lambda: np.minimum.reduce(neg, axis=None, initial=-1, out=np.zeros((), np.uint64)))
show("maximum.reduce dtype int64 into uint64 out", lambda: np.maximum.reduce(np.array([1, 2**63], dtype=np.uint64), initial=-2**53 - 1, out=np.zeros((), np.uint64), dtype=np.int64))
show("minimum.reduce dtype uint64 into float64 out", lambda: np.minimum.reduce(np.array([1, 2**63], dtype=np.uint64), initial=2**63 - 1, out=np.zeros((), np.float64), dtype=np.uint64))
show("add.reduce uint64 scalar initial into int32 out", lambda: np.add.reduce(np.array([1, 2**63], dtype=np.uint64), initial=np.uint64(2**63), out=np.zeros((), np.int32), dtype=np.uint64))
show("add.reduce wide initial into int32 out", lambda: np.add.reduce(np.array([-2**63, -1]), initial=2**63 - 1, out=np.zeros((), np.int32)))
show("prod dtype uint64 into int64 out", lambda: np.prod(np.array([-2**63, -1]), initial=7, out=np.zeros((), np.int64), dtype=np.uint64))
show("add.reduce bool initial past 2**53", lambda: np.add.reduce(np.array([[2**53 - 1, 1], [1, 1]]), axis=None, initial=False))
# Into an out= of any dtype (TESTS review of e5ae7879: bool and float32 outs): an integer cast into bool, or into a float
# or complex of any width correctly rounded from the exact integer; partial results past 2**53 an array can't hold
# reduced lane by lane in Python ints, each result cast into out
g = np.array([[2**53, 1], [1, 2**53]])
for o in (np.bool_, np.float32, np.complex64, np.int8, np.uint16, np.float64):
    shp = (2,)
    show("add.reduce partials past 2**53 from -1 into %s out" % np.dtype(o).name, lambda: np.add.reduce(g, axis=0, initial=-1, out=np.zeros(shp, o)))
    show("multiply.reduce from 2**53+1 into %s out" % np.dtype(o).name, lambda: np.multiply.reduce(g, axis=0, initial=2**53 + 1, out=np.zeros(shp, o)))
    show("maximum.reduce bool from uint64 2**63+5 into %s out, where" % np.dtype(o).name,
         lambda: np.maximum.reduce(np.array([[True, False], [True, True]]), initial=np.uint64(2**63 + 5), out=np.zeros(shp, o), axis=0,
                                   where=np.array([[True, False], [True, True]])))
show("add.reduce from int8 -5 into bool out, uint64 loop", lambda: np.add.reduce(g, axis=0, initial=np.int8(-5), out=np.zeros(2, np.bool_), dtype=np.uint64))
show("add.reduce from 2**63-1 into uint64 out, float64 loop", lambda: np.add.reduce(g, axis=0, initial=2**63 - 1, out=np.zeros(2, np.uint64)))
# (the Codex review of 4665afa9: a reduction that can't complete leaves out untouched, never partly written (NumPy
# writes the whole result, which Sagebrush refuses past 2**53 where no double holds it: either is untouched-or-whole);
# an axis given as a 0-d integer array or a NumPy integer; initial's __int__ called once by an integer extremum)
for odt in (np.int64, np.uint64):
    o = np.array([91, 92], dtype=odt)
    try:
        np.add.reduce(np.array([[1, 2**53], [1, 1]], dtype=odt), axis=0, initial=0, out=o)
    except NotImplementedError:
        pass
    print("out after a wide %s reduction: untouched or whole" % np.dtype(odt).name, o.tolist() in ([91, 92], [2, 2**53 + 1]))
# (the Codex and TESTS reviews of 50efa756: an extremum's final cast into a wide out that Sagebrush refuses part way
# (a value no double holds) leaves out untouched, as master's did; NumPy writes the whole result)
_wa = np.array([[4, -4], [1, 1]], dtype=np.int64)
_wb = np.array([[2**62, 2**62], [2**62, -1]], dtype=np.int64)
for lab, f, whole in [
        ("fmin dtype=int64 initial=1", lambda o: np.fmin.reduce(_wa, axis=0, dtype=np.int64, initial=1, out=o), [1, 2**64 - 4]),
        ("minimum initial=0", lambda o: np.minimum.reduce(_wb, axis=0, initial=0, out=o), [0, 2**64 - 1]),
        ("maximum dtype=int64", lambda o: np.maximum.reduce(-_wb, axis=0, dtype=np.int64, out=o), [2**64 - 2**62, 1]),
        ("fmin dtype=int64 initial=1, keepdims", lambda o: np.fmin.reduce(_wa, axis=0, dtype=np.int64, initial=1, out=o, keepdims=True), [[1, 2**64 - 4]])]:
    for rev in (False, True):
        o = np.array([[91, 92]] if "keepdims" in lab else [91, 92], dtype=np.uint64)
        before = o.copy()
        t = o[..., ::-1] if rev else o
        try:
            f(t)
        except NotImplementedError:
            pass
        print("out after a refused wide %s into uint64%s: untouched or whole" % (lab, " (reversed)" if rev else ""),
              o.tobytes() == before.tobytes() or t.tolist() == whole)
# (the Codex review of ca024845: where out's private copy can't be allocated, a refused store still leaves out, and a
# broadcast out's backing, untouched; ndarray.copy made to fail where it can be replaced, NumPy's C type can't)
_copy = np.ndarray.copy
def _no_room(self, *a, **k):
    raise MemoryError("no room for the copy")
for n in (2, 8):
    backing = np.array(91, dtype=np.uint64)
    o = np.broadcast_to(backing, (n,))
    o.flags.writeable = True
    try:
        np.ndarray.copy = _no_room
    except TypeError:
        pass
    try:
        np.fmin.reduce(np.array([[4, -4, 1, 2, 3, 5, 6, -7][:n]], dtype=np.float32), axis=0, dtype=np.float32, initial=-1, out=o)
    except NotImplementedError:
        pass
    finally:
        try:
            np.ndarray.copy = _copy
        except TypeError:
            pass
    print("broadcast uint64 out of %d after a refused fmin with no room for a copy: untouched or whole" % n,
          backing.tolist() in (91, 2**64 + min(-1, [4, -4, 1, 2, 3, 5, 6, -7][n - 1])))
# (and a store that isn't refused completes with no room for the copy: every value non-negative, no scan; Codex
# review of bc26fb2d)
backing = np.array(91, dtype=np.uint64)
o = np.broadcast_to(backing, (64,))
o.flags.writeable = True
try:
    np.ndarray.copy = _no_room
except TypeError:
    pass
try:
    np.fmin.reduce(np.full((1, 64), 4, dtype=np.float32), axis=0, dtype=np.float32, initial=7, out=o)
finally:
    try:
        np.ndarray.copy = _copy
    except TypeError:
        pass
print("broadcast uint64 out of 64 after an fmin of 4s with no room for a copy:", backing.tolist())
# (no room for the minimum's workspace either: the scan decides, allocating nothing; Codex review of a74ea91b)
_min = np.ndarray.min
backing = np.array(91, dtype=np.uint64)
o = np.broadcast_to(backing, (2,))
o.flags.writeable = True
try:
    np.ndarray.copy = _no_room
    np.ndarray.min = _no_room
except TypeError:
    pass
try:
    np.subtract.reduce(np.array([[0, 2]], dtype=np.int8), axis=0, dtype=np.int8, initial=7, out=o)
finally:
    try:
        np.ndarray.copy = _copy
        np.ndarray.min = _min
    except TypeError:
        pass
print("broadcast uint64 out of 2 after a subtract with no room for a copy or a minimum:", backing.tolist())
a2 = np.array([[2, 3], [4, 8]])
show("add.reduce axis=np.array(0)", lambda: np.add.reduce(a2, axis=np.array(0), initial=1))
show("add.reduce axis=np.int64(1)", lambda: np.add.reduce(a2, axis=np.int64(1), initial=1))
show("maximum.reduce axis=(np.array(0),)", lambda: np.maximum.reduce(a2, axis=(np.array(0),), initial=5))
_calls = []
class _Counter:
    def __int__(self):
        _calls.append(1)
        return len(_calls)
show("max initial converted once", lambda: (np.max(np.array([0]), initial=_Counter()), len(_calls)))
class _Idx:
    def __init__(self, v):
        self.v = v
    def __index__(self):
        return self.v
show("maximum.reduce axis=__index__ object", lambda: np.maximum.reduce(np.array([[np.nan, 1.], [2., 4.]]), axis=_Idx(1), initial=0))
show("add.reduce axis=(__index__ object,)", lambda: np.add.reduce(a2, axis=(_Idx(0),), initial=1))
# (the TESTS review of 494f5ef3: an extremum into an out= of another dtype, no dtype=: the first elements cast into
# out straight from the operand's dtype, as NumPy's (a uint64 2**63 into a signed out wraps, silently); with dtype=,
# through it, as before (maximum.reduce([1.75], dtype=int16, out=float) is 1.0))
u = np.array([[1, 2**63], [7, 5]], dtype=np.uint64)
for odt in (np.int32, np.int64, np.int8):
    for uf in (np.minimum, np.maximum):
        o = np.zeros(2, odt)
        with warnings.catch_warnings(record=True) as w:
            warnings.simplefilter("always")
            r = uf.reduce(u, axis=0, out=o)
        print("%s.reduce uint64 2**63 into %s out" % (uf.__name__, np.dtype(odt).name), r is o, o.tolist(), [str(m.message) for m in w])
o = np.zeros((), float)
print("maximum.reduce 1.75 dtype=int16 into float out", np.maximum.reduce(np.array([1.75]), dtype=np.int16, out=o).tolist())
# (the Codex review of 9d9ecd88: a reduction that raises leaves out's bytes as they were (a float32 NaN's payload,
# a bool byte of 2); an int subclass is its own value as an axis, an __index__ returning None is a TypeError)
for hexbytes, dt in (("0100807f", "<f4"), ("02", "?")):
    ob = np.frombuffer(bytearray.fromhex(hexbytes), dtype=dt).reshape(())
    try:
        np.add.reduce([1., 2.], axis=2, out=ob)
    except Exception as e:
        print("out bytes after %s" % type(e).__name__, ob.tobytes().hex())
class _IntAxis(int):
    def __index__(self):
        return 0
show("add.reduce axis=int subclass", lambda: np.add.reduce(np.array([[2, 3], [4, 8]]), axis=_IntAxis(1), initial=1, out=np.array([91, 92])))
class _NoneAxis:
    def __index__(self):
        return None
o99 = np.array(99)
show("add.reduce axis=__index__ None", lambda: np.add.reduce(np.array([[2, 3], [4, 8]]), axis=_NoneAxis(), initial=1, out=o99))
print("out after the TypeError", o99.tolist())
# initial's own conversion keeps the caller's errstate: an __int__ that catches its overflow saturates, and the sum
# then adds it without a warning (Codex review of 7b9ffe12)
class _SaturatingInitial:
    def __int__(self):
        try:
            return int(np.int64(2**62) + np.int64(2**62))
        except FloatingPointError:
            return 2**63 - 1

    def __radd__(self, other):
        return other + np.int64(int(self))


with np.errstate(over="raise"):
    print("saturating initial", repr(np.sum(np.array([0], dtype=np.int64), initial=_SaturatingInitial())))
with np.errstate(over="raise"):
    print("wrapping initial", repr(np.sum(np.array([2**62], dtype=np.int64), initial=2**62)))
