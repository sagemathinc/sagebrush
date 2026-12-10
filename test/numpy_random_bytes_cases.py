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
