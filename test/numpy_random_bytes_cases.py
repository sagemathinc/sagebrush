# numpy.random.bytes (the global RandomState's, #6641) and RandomState.bytes / Generator.bytes: ((length - 1) / 4 + 1)
# 32-bit words in C's division, each 4 bytes little-endian, cut to [:length]. Every line is NumPy 2.5.1's
# (test/numpy_random_bytes_cases.out: this file run by NumPy 2.5.1's python -I).
import hashlib

import numpy as np


def t(label, f):
    try:
        print(label, repr(f()))
    except Exception as e:
        print(label, type(e).__name__ + ":", str(e).replace("\n", " "))


def module(n):
    np.random.seed(0)
    return list(np.random.bytes(n)), np.random.randint(0, 2**32)


def legacy(n):
    rs = np.random.RandomState(0)
    return list(rs.bytes(n)), rs.randint(0, 2**32)


def gen(n):
    g = np.random.default_rng(0)
    return list(g.bytes(n)), g.integers(0, 2**32)


t("in __all__", lambda: "bytes" in np.random.__all__)
t("type", lambda: type(np.random.bytes(3)).__name__)
for n in (0, 1, 3, 4, 5, 8, 9, -2, -3, -4, -5, 2.5, 1.9, True, np.int64(6)):
    t(f"module {n!r}", lambda: module(n))
    t(f"RandomState {n!r}", lambda: legacy(n))
    t(f"Generator {n!r}", lambda: gen(n))
for n in ("3", None):
    t(f"module refused {n!r}", lambda: module(n))
    t(f"Generator refused {n!r}", lambda: gen(n))
np.random.seed(5)
t("module 1001 sha256", lambda: hashlib.sha256(np.random.bytes(1001)).hexdigest())
g = np.random.default_rng(5)
t("Generator 1001 sha256", lambda: hashlib.sha256(g.bytes(1001)).hexdigest())
g = np.random.default_rng(0)
t("Generator bytes(4) twice", lambda: (list(g.bytes(4)), list(g.bytes(4)), list(g.bytes(1)), g.integers(0, 100)))


# (the length read as a C long through __int__, as NumPy's: a refused length draws nothing, so the next draw is the
# first; a count of words below 0 is refused, and a length outside a C long overflows)
class IntIndex:
    def __int__(self):
        return 5

    def __index__(self):
        return 9


class IndexOnly:
    def __index__(self):
        return 3


class IntOnly:
    def __int__(self):
        return 3


class IntHuge:
    def __int__(self):
        return 2**70


def then(rng, n):
    try:
        b = list(rng.bytes(n))
    except Exception as e:
        b = type(e).__name__ + ": " + str(e)
    nxt = int(rng.integers(0, 2**32)) if isinstance(rng, np.random.Generator) else rng.randint(0, 2**32)
    return b, nxt


for label, n in (("-6", -6), ("-7", -7), ("-9", -9), ("-2**62", -2**62), ("-2**63", -2**63), ("-2**63-1", -2**63 - 1),
                 ("2**63", 2**63), ("array([5])", np.array([5])), ("array([])", np.array([], dtype=np.int64)),
                 ("array(5)", np.array(5)), ("array(5.5)", np.array(5.5)), ("IntIndex", IntIndex()),
                 ("IndexOnly", IndexOnly()), ("IntOnly", IntOnly()), ("IntHuge", IntHuge()), ("1j", 1j),
                 ("nan", float("nan")), ("inf", float("inf")), ("1e30", 1e30), ("float64(2.5)", np.float64(2.5)),
                 ("uint64(3)", np.uint64(3))):
    t(f"RandomState then {label}", lambda: then(np.random.RandomState(0), n))
    t(f"Generator then {label}", lambda: then(np.random.default_rng(0), n))
np.random.seed(0)
t("module then array([5])", lambda: then(np.random, np.array([5])))
