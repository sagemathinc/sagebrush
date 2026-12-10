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
