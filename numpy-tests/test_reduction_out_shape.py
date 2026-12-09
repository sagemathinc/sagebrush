import numpy as np

# A reduction's out= of the wrong shape: np.sum, prod, max, min, all, any, var, std, the nan* ones, ptp, mean and
# median, as functions and as methods, refuse it before anything is written, in NumPy's words (fewer or more
# dimensions, an extra leading 1, a wrong length, a 1 where the result has more, keepdims' rules), and leave out as it
# was; an out of the result's shape is filled, cast to its dtype, and returned itself


def into(name, f, o):
    before = o.copy()
    try:
        r = f(o)
        print(name, "same" if r is o else "OTHER", o.shape, o.dtype, o.tolist())
    except (ValueError, TypeError, IndexError) as e:
        print(name, type(e).__name__, str(e), "unchanged" if np.array_equal(o, before) else "WRITTEN", o.tolist())


a = np.arange(1.0, 13.0).reshape(3, 4)
funcs = ["sum", "prod", "max", "min", "amax", "amin", "all", "any", "var", "std", "mean", "nansum", "nanprod",
         "nanmax", "nanmin", "nanmean", "nanvar", "nanstd", "ptp", "median"]
methods = ["sum", "prod", "max", "min", "all", "any", "var", "std", "mean"]
cases = [(None, False, ()), (None, False, (1,)), (None, False, (1, 1)), (None, True, (1, 1)), (None, True, ()),
         (None, True, (1,)), (0, False, (4,)), (0, False, (1, 4)), (0, False, (4, 1)), (0, False, (3,)),
         (0, False, (1,)), (0, False, ()), (1, False, (3,)), (1, False, (1, 3)), (1, False, (4,)), (1, False, (1,)),
         (0, True, (1, 4)), (0, True, (4,)), (0, True, (2, 4)), (0, True, (3, 4)), (0, True, (1, 1)),
         (-1, True, (3, 1)), ((0, 1), False, ()), ((0, 1), False, (1,)), ((0, 1), True, (1, 1))]
for name in funcs:
    f = getattr(np, name)
    for axis, kd, shp in cases:
        for dt in (float, np.float32):
            if name in ("all", "any") and dt is np.float32:
                dt = bool
            tag = "%s axis=%s keepdims=%s %s %s" % (name, axis, kd, shp, np.dtype(dt).name)
            into(tag, lambda o: f(a, axis=axis, out=o, keepdims=kd), np.full(shp, 7, dt))
for name in methods:
    for axis, kd, shp in cases:
        tag = "method %s axis=%s keepdims=%s %s" % (name, axis, kd, shp)
        into(tag, lambda o: getattr(a, name)(axis=axis, out=o, keepdims=kd), np.full(shp, 7.0))

# an integer out of a float result (cast), and the other arguments' checks, which come after out's
b = a + 0.5
for name in ("sum", "prod", "max", "min", "mean", "nansum", "nanmax"):
    into(name + " into int64", lambda o: getattr(np, name)(b, axis=0, out=o), np.zeros(4, np.int64))
    into(name + " into int64 wrong", lambda o: getattr(np, name)(b, axis=0, out=o), np.zeros(3, np.int64))
into("sum where", lambda o: np.sum(a, where=a > 3, out=o), np.zeros(1))
into("sum bad where", lambda o: np.sum(a, where=np.ones(3, bool), out=o), np.zeros(1))
into("sum initial None where", lambda o: np.sum(a, where=a > 3, initial=None, out=o), np.zeros(1))
into("max where no initial", lambda o: np.max(a, where=a > 3, out=o), np.zeros(1))
into("max where no initial right", lambda o: np.max(a, where=a > 3, out=o), np.zeros(()))
into("nanmax where no initial", lambda o: np.nanmax(a, where=a > 3, out=o), np.zeros(1))
into("prod initial", lambda o: np.prod(a, axis=1, initial=2.0, out=o), np.zeros(3))
into("prod initial wrong", lambda o: np.prod(a, axis=1, initial=2.0, out=o), np.zeros(4))
into("var ddof", lambda o: np.var(a, axis=1, ddof=1, out=o), np.zeros(3))
into("var ddof wrong", lambda o: np.var(a, axis=1, ddof=1, out=o), np.zeros((1, 3)))
into("var mean", lambda o: np.var(a, axis=1, mean=np.mean(a, axis=1, keepdims=True), out=o), np.zeros((1, 3)))
into("std where", lambda o: np.std(a, axis=0, where=a > 2, out=o), np.zeros((4, 1)))
into("empty max", lambda o: np.max(np.zeros((0, 3)), axis=0, out=o), np.zeros(2))
into("empty max right", lambda o: np.max(np.zeros((0, 3)), axis=0, out=o), np.zeros(3))
into("empty sum initial None", lambda o: np.sum(np.zeros((0, 3)), axis=0, initial=None, out=o), np.zeros(2))
into("0-d sum", lambda o: np.sum(np.array(3.0), out=o), np.zeros(1))
into("0-d sum right", lambda o: np.sum(np.array(3.0), out=o), np.zeros(()))
into("read-only", lambda o: np.sum(a, out=o), np.broadcast_to(np.zeros(()), ()))
into("read-only wrong", lambda o: np.sum(a, out=o), np.broadcast_to(np.zeros(1), (1,)))
into("read-only max", lambda o: np.max(a, axis=0, out=o), np.broadcast_to(np.zeros(1), (4,)))
into("3-D sum (1,)", lambda o: np.sum(np.ones((2, 3, 4)), axis=1, out=o), np.zeros(1))
into("3-D sum (2,4)", lambda o: np.sum(np.ones((2, 3, 4)), axis=1, out=o), np.zeros((2, 4)))
into("3-D sum (1,4)", lambda o: np.sum(np.ones((2, 3, 4)), axis=1, out=o), np.zeros((1, 4)))
into("3-D sum (2,1)", lambda o: np.sum(np.ones((2, 3, 4)), axis=1, out=o), np.zeros((2, 1)))
into("3-D sum (3,4)", lambda o: np.sum(np.ones((2, 3, 4)), axis=1, out=o), np.zeros((3, 4)))
into("3-D sum (1,1,4)", lambda o: np.sum(np.ones((2, 3, 4)), axis=1, out=o), np.zeros((1, 1, 4)))
