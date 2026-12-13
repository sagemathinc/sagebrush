# Generator inputs NumPy refuses are refused, with NumPy's errors, before any draw: a string count to
# hypergeometric, an object, string or complex alpha array to dirichlet, a string (or list, None, NumPy
# integer) word in a PCG64 state, and a size that is not an integer and can't be sliced to
# multivariate_normal. Each case prints its result or error and then the next draw, which shows whether the
# stream advanced. Controls: the inputs NumPy accepts (float and bool counts, lists of strings, float words,
# __index__ sizes elsewhere) keep their draws.
from fractions import Fraction

import numpy as np


def show(name, f):
    g = np.random.default_rng(0)
    try:
        r = f(g)
        print(name, repr(r))
    except Exception as e:
        print(name, "!!", type(e).__name__, e)
    print("   next", repr(g.random()))


# hypergeometric: the counts converted as arrays, then each read as a C integer
for v in ["1", b"1", np.str_("1"), 1.0, 1.5, np.float64(1.0), True, np.int8(1), None, [1],
          np.array("1"), np.array(1.0), np.array(["1"]), "abc"]:
    show("hyp ngood %r" % (v,), lambda g: g.hypergeometric(v, 7, 3))
show("hyp nbad str", lambda g: g.hypergeometric(1, "7", 3))
show("hyp nsample str", lambda g: g.hypergeometric(1, 7, "3"))
show("hyp str size", lambda g: g.hypergeometric("1", 7, 3, size=2))
show("hyp str then None", lambda g: g.hypergeometric("1", None, 3))
show("hyp list of str", lambda g: g.hypergeometric(["1", "2"], 7, 3))
show("hyp control", lambda g: g.hypergeometric(5, 7, 3, size=3))

# dirichlet: an array cast to float64 only safely
for a in [np.array([1, 2], dtype=object), np.array(["1", "2"]), np.array([1, 2], dtype=complex), [1, 2], (1, 2), ["1", "2"], np.array([1, 2]),
          np.array([1, 2], dtype=np.uint64), np.array([1, 2], dtype=np.float32), np.array([True, True])]:
    show("dir %r" % (a,), lambda g: g.dirichlet(a))


# PCG64 state: each word split as v // 2**64 and v % 2**64 into uint64s
def setter(key, v, sub=True):
    def f(g):
        st = g.bit_generator.state
        if sub:
            st["state"][key] = v
        else:
            st[key] = v
        g.bit_generator.state = st
        return g.bit_generator.state["state"][key] if sub else g.bit_generator.state[key]
    return f


for v in ["1", b"1", None, [1], 1 + 0j, np.int64(1), np.uint64(1), np.True_, np.array(1), np.array([1]),
          1.0, 1.5, np.float64(1.0), np.float32(3.0), np.array(1.0), True, Fraction(7, 2), -1.0, -0.5,
          float("nan"), float("inf"), 2.0**64, 2.0**70 + 3 * 2**18, 2.0**128, -1, 2**64 + 5, 2**128 - 1, 2**128]:
    show("state %r" % (v,), setter("state", v))
    show("inc %r" % (v,), setter("inc", v))
for v in ["1", b"1", None, [1], (1,), 1 + 0j, np.array([1]), 1.0, 1.5, -1.5, float("nan"), np.int64(1), True,
          Fraction(3, 2), -1, 2**31, 2**32, np.uint64(2**63)]:
    show("has_uint32 %r" % (v,), setter("has_uint32", v, False))
    show("uinteger %r" % (v,), setter("uinteger", v, False))


def both(g, **kw):
    st = g.bit_generator.state
    for k, v in kw.items():
        if k in ("state", "inc"):
            st["state"][k] = v
        else:
            st[k] = v
    g.bit_generator.state = st


show("state str, has_uint32 str", lambda g: both(g, state="1", has_uint32="x"))
show("inc str, state huge", lambda g: both(g, inc="1", state=2**200))
show("uinteger str, has_uint32 huge", lambda g: both(g, uinteger="1", has_uint32=2**40))
show("state round trip", lambda g: both(g, **{"state": g.bit_generator.state["state"]["state"]}))


# multivariate_normal: a size that is not an integer is sliced, size[:]
class One:
    def __index__(self):
        return 1


class Two:
    def __index__(self):
        return 2

    def __len__(self):
        return 1

    def __getitem__(self, i):
        if i == 0:
            return 2
        raise IndexError


for s in [One(), Two(), (One(),), 2.0, 1.5, np.float64(2.0), np.True_, True, np.array(2), "ab", {2: 1},
          range(2), np.array([[2]]), (2, 1.0), np.int64(2), np.uint8(1), 2, (2,), [2], np.array([2]),
          [np.int64(2)], (), [], None, np.str_("ab"), np.float32(2), np.False_]:
    show("mvn size %s" % type(s).__name__, lambda g: g.multivariate_normal([0, 1], np.eye(2), size=s))
    show("dir size %s" % type(s).__name__, lambda g: g.dirichlet([1, 2], size=s))


# Review round 1. Each case records the warnings it raised, and the full state after it (the 32-bit cache too),
# from a stream whose cache is primed.
import warnings


def show_state(name, f, seed=0):
    g = np.random.default_rng(seed)
    g.random()
    g.integers(0, 2**32, dtype=np.uint32)
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try:
            r = f(g)
            print(name, repr(r))
        except Exception as e:
            print(name, "!!", type(e).__name__, e)
    print("   warned", sorted({x.category.__name__ for x in w}))
    st = g.bit_generator.state
    print("   state", st["state"]["state"], st["state"]["inc"], st["has_uint32"], st["uinteger"])
    print("   next", repr(g.random()), repr(g.integers(0, 2**32, dtype=np.uint32)))


class NumStr(str):
    def __int__(self):
        return 1


class NumBytes(bytes):
    def __int__(self):
        return 1


class Seven(int):
    def __int__(self):
        return 7


class Twice:
    # (__int__ gives 1, then 2: NumPy reads a scalar count twice and draws with the second)
    def __init__(self):
        self.values = iter((1, 2))

    def __int__(self):
        return next(self.values)


# hypergeometric: a buffer is an array of its bytes; a str or bytes subclass with __int__ is a count
for mk in [lambda: bytearray(b"1"), lambda: memoryview(b"1"), lambda: bytearray(b"12"), lambda: bytearray(b""),
           lambda: NumStr("1"), lambda: NumStr("x"), lambda: NumBytes(b"1"), lambda: 3.0, lambda: np.float64(3.0),
           lambda: Seven(1), lambda: Twice(), lambda: np.complex128(1 + 2j), lambda: 1 + 2j, lambda: 2**63 - 1,
           lambda: 2**63, lambda: b"hi", lambda: "hi"]:
    show_state("hyp %s" % type(mk()).__name__, lambda g: g.hypergeometric(mk(), 7, 3, size=4))
    show_state("hyp1 %s" % type(mk()).__name__, lambda g: g.hypergeometric(mk(), 7, 3))
    show_state("hyp1 broadcast %s" % type(mk()).__name__, lambda g: g.hypergeometric(mk(), [7], 3))
show_state("hyp bytearray 0 1", lambda g: g.hypergeometric(bytearray(b"1"), 0, 1, size=4))
show_state("hyp memoryview 0 1", lambda g: g.hypergeometric(memoryview(b"1"), 0, 1, size=4))
show_state("hyp 3.0 5 5", lambda g: g.hypergeometric(3.0, 5, 5), seed=1)
show_state("hyp float64 5 5", lambda g: g.hypergeometric(np.float64(3.0), 5, 5), seed=1)


# PCG64 state words: each split by the value's own // and %, the halves stored as uint64 array elements
for v in [NumStr("1"), NumBytes(b"1"), np.array(1, dtype=object), np.array([1.5]), np.array([[1.5]]),
          np.array([1.5], dtype=object), np.array(["x"], dtype=object), np.array("x", dtype=object), np.array(1.5),
          np.array(-1.0), np.float64(2.0**128), np.float64(float("nan")), np.float64(-1.0), np.float64(2.5),
          np.float64(float("inf")), np.float64(-float("inf")), np.float64(-2.0**70), np.float64(-2.0**63),
          np.float64(2.0**64), np.float32(-1.0), np.float32(2.0**100), -(2**128), -(2**64), -(2**64) - 1,
          -(2**63) * 2**64, -(2**63) * 2**64 - 1, np.complex128(1 + 1j), np.complex64(1), np.array(1 + 1j),
          np.array([1 + 1j]), np.array("1"), Seven(1)]:
    for k in ("state", "inc"):
        show_state("%s %s %r" % (k, type(v).__name__, v), setter(k, v))
for v in [NumStr("1"), NumBytes(b"1"), np.array(1, dtype=object), np.complex128(1 + 1j), np.array("1"), Seven(1),
          2**64, 2**63, -(2**63) - 1, np.str_("1"), bytearray(b"1"), np.array(1.5)]:
    for k in ("has_uint32", "uinteger"):
        show_state("%s %s %r" % (k, type(v).__name__, v), setter(k, v, False))


def nested(d):
    def f(g):
        st = g.bit_generator.state
        st["state"] = d
        g.bit_generator.state = st
    return f


for d in [{"state": "no"}, {"inc": "no"}, {"state": 1}, {}, {"state": 1, "inc": "no"}, {"state": None}]:
    show_state("nested %r" % (d,), nested(d))

# dirichlet: an array's depth is checked before its cast; a memoryview is an array of its bytes
for a in [np.array([["1"]]), np.array([[1]], dtype=object), np.array([[1 + 0j]]), np.array([[1.0]]),
          np.array([[[1]]], dtype=object), np.array(["1"]), np.array("1"), np.array(1, dtype=object),
          memoryview(bytes([1, 2])), bytearray(bytes([3, 1]))]:
    show_state("dir %s" % (type(a).__name__ if isinstance(a, memoryview) else repr(a)), lambda g: g.dirichlet(a))

# dirichlet and multivariate_normal sizes: each dimension read as an index, a NumPy scalar named numpy.<type>
for s in [np.array(["1"]), np.array(["1", "2"]), np.str_("1"), np.array([1.0]), [np.True_], [2, np.True_],
          [np.float32(1)], [1.5, np.str_("1")], [np.str_("1"), 1.5], (np.complex128(1),), [-1, np.str_("x")],
          np.array([True]), [np.int8(2), np.str_("1")]]:
    show_state("dir size %r" % (s,), lambda g: g.dirichlet([1, 2], size=s))
    show_state("mvn size %r" % (s,), lambda g: g.multivariate_normal([0], [[1]], size=s))

# Review round 2. A str or bytes subclass is read as int() reads it: its own __int__ first, else its text; a
# size dimension's __index__ is read once, and one past a C ssize_t is refused before the next is looked at.


class CountText(str):
    pass


class CountBytes(bytes):
    pass


class SevenText(str):
    def __int__(self):
        return 1


class SevenBytes(bytes):
    def __int__(self):
        return 1


for mk in [lambda: CountText("1"), lambda: CountText("hi"), lambda: CountBytes(b"1"), lambda: SevenText("7"),
           lambda: SevenBytes(b"7")]:
    show_state("hyp2 %s %r" % (type(mk()).__name__, mk()), lambda g: g.hypergeometric(mk(), 7, 3, size=4))
    show_state("hyp2 broadcast %s %r" % (type(mk()).__name__, mk()), lambda g: g.hypergeometric(mk(), [7], 3))
for v in [SevenText("7"), SevenBytes(b"7")]:
    for k in ("has_uint32", "uinteger"):
        show_state("%s %s %r" % (k, type(v).__name__, v), setter(k, v, False))


class Dimension:
    # (__index__ gives 2, then 3: NumPy reads each dimension once)
    def __init__(self):
        self.values = iter((2, 3))

    def __index__(self):
        return next(self.values)


show_state("dir size Dimension", lambda g: g.dirichlet([1, 2], size=(Dimension(),)))
show_state("dir size Dimension True", lambda g: g.dirichlet([1, 2], size=(Dimension(), True)))
for s in [(2**63, "1"), (2**64, "1"), (-(2**63) - 1, "1"), (2**63 - 1, "1"), (-1, "1"), (2**63,), (True, 2**63),
          ("1", 2**63), [2**63, np.str_("1")], np.array([2, 3]), np.array([2, True])]:
    show_state("dir size2 %r" % (s,), lambda g: g.dirichlet([1, 2], size=s))
    show_state("mvn size2 %r" % (s,), lambda g: g.multivariate_normal([0], [[1]], size=s))
