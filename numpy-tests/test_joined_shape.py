# The shape and casting checks of concatenate with out=, dtype= and casting=, over many operands.
import itertools
import numpy as np


def t(name, f):
    try:
        r = f()
        print(name, r.dtype.str, r.shape, r.tolist())
    except Exception as e:
        print(name, type(e).__name__, e)


shapes = [(), (0,), (2,), (3,), (0, 2), (2, 0), (1, 2), (2, 2), (2, 3), (1, 2, 2)]
for s, u in itertools.product(shapes, repeat=2):
    a, b = np.ones(s), np.zeros(u, int)
    for axis in (0, 1, -1, -3, None):
        n = (s, u, axis)
        t(n, lambda: np.concatenate([a, b], axis, dtype=float))
        t(n, lambda: np.concatenate([a, b], axis, out=np.zeros((4, 2))))
        t(n, lambda: np.concatenate([a, b], axis, out=np.zeros(4)))
t("none", lambda: np.concatenate([], dtype=float))
t("none, axis None", lambda: np.concatenate([], axis=None, dtype=float))
kinds = ["?", "i1", "u1", "i8", ">i4", "u8", "f4", ">f8", "f8", "c8", "O"]
for k, to in itertools.product(kinds, repeat=2):
    a = np.array([1, 0], dtype=k)
    for casting in ("no", "equiv", "safe", "same_kind", "unsafe"):
        if k in ("c8", "O") and to not in ("c8", "O") and casting == "unsafe":
            continue
        t((k, to, casting), lambda: np.concatenate([a, a], dtype=to, casting=casting))
        t((k, to, casting, "out"), lambda: np.concatenate([a, a], out=np.zeros(4, dtype=to), casting=casting))
# What casting= takes: a str, bytes or a subclass's own value, never an array or an equal object.


class Mode(str):
    def __eq__(self, other):
        return True
    __hash__ = str.__hash__


class Equal:
    def __eq__(self, other):
        return True


ints, floats = np.array([1, 2]), np.array([1.5, 2.5])
for name, casting in (("array", np.array("same_kind")), ("bytes", b"same_kind"), ("bytes no", b"no"), ("bytes unsafe", b"unsafe"),
                      ("np.str_", np.str_("same_kind")), ("Mode no", Mode("no")), ("Mode", Mode("same_kind")), ("Equal", Equal()),
                      ("None", None), ("list", ["same_kind"]), ("other", "kind"), ("upper", "SAME_KIND")):
    t((name, "plain"), lambda: np.concatenate([ints], casting=casting))
    t((name, "up"), lambda: np.concatenate([ints], dtype=float, casting=casting))
    t((name, "down"), lambda: np.concatenate([floats], dtype=int, casting=casting))
    out = np.zeros(2)
    t((name, "out"), lambda: np.concatenate([ints], out=out, casting=casting))
    print(out.tolist())
    t((name, "stack"), lambda: np.stack([ints], dtype=float, casting=casting))
# An object array is not cast to text under the default rule, whatever it holds.
for held in ([b"abc"], ["abc"], [b"abc", 1]):
    o = np.array(held, object)
    for casting in ("no", "safe", "same_kind", "unsafe"):
        out = np.array(["!!!!"] * len(held))
        if casting == "unsafe" and held == [b"abc", 1]:
            continue
        t((held, casting, "out"), lambda: np.concatenate([o], out=out, casting=casting))
        print(out.tolist())
        t((held, casting, "str"), lambda: np.concatenate([o], dtype=str, casting=casting))
