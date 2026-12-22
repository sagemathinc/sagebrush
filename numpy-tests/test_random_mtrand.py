# numpy.random.mtrand: the legacy module; its _rand is the global RandomState behind np.random's legacy functions
import importlib
import warnings
import numpy as np
import numpy.random.mtrand as mt
from numpy.random import mtrand

print(mt is np.random.mtrand, mtrand is mt)
print(mt.RandomState is np.random.RandomState, isinstance(mt._rand, np.random.RandomState))
np.random.seed(12345)
a = np.random.rand(3)
mt._rand.seed(12345)
print(np.array_equal(a, mt._rand.rand(3)))
# one stream: drawing through _rand advances the global functions' state, and back
np.random.seed(7)
x = [np.random.randint(100), mt._rand.randint(100), np.random.random(), mt._rand.random_sample()]
np.random.seed(7)
y = [mt._rand.randint(100), np.random.randint(100), mt._rand.random_sample(), np.random.random()]
print(x == y, x)
mt.seed(3)
print(mt.randint(0, 10, 5), mt.choice(5, 3), mt.normal(size=2))
print(mt._rand.get_state()[0], np.random.get_state()[1][:3])
import numpy.random.mtrand as mt
print(mt.__package__, importlib.import_module(".mtrand", mt.__package__) is mt)
print(list(np.random.RandomState(0).bytes(10)), list(np.random.RandomState(0).bytes(0)), list(np.random.RandomState(1).bytes(4)))
print(list(np.random.default_rng(0).bytes(8)), list(np.random.default_rng(3).bytes(5)))
mt.seed(0); print(list(mt.bytes(8)))
np.random.seed(0); print(list(np.random.bytes(3)), np.random.randint(100))
# bytes' word count is C's (length - 1) / 4 + 1: a length of 0 or -1 still draws a word, which moves the stream
for L in (0, -1, -3, -4, -5, 1, 5):
    for r in (np.random.RandomState(1), np.random.default_rng(1)):
        try:
            b = r.bytes(L).hex()
        except ValueError as e:
            b = "ValueError " + str(e)
        print(L, b, r.random())
# a float length is truncated, as NumPy's C npy_intp takes it
for L in (2.5, 4.0, True, np.int64(3)):
    for r in (np.random.RandomState(1), np.random.default_rng(1)):
        print(repr(L), r.bytes(L).hex(), r.random())
# NumPy integer lengths: converted to a Python int first, so a narrow type doesn't wrap in (length - 1)
for L in (np.uint8(0), np.uint64(0), np.int8(-128), np.int16(5), np.uint32(3), np.int64(-1)):
    for r in (np.random.RandomState(1), np.random.default_rng(1)):
        try:
            b = r.bytes(L).hex()
        except ValueError:
            b = "ValueError"
        n = r.randint(0, 2**32, size=1, dtype=np.uint32) if hasattr(r, "randint") else r.integers(0, 2**32, size=1, dtype=np.uint32)
        print(repr(L), b, n.tolist())
# lengths converted as NumPy's C long: an int as it is, else its type's __int__ (never __index__ alone), past a C long OverflowError
L1 = type("L", (), {"__int__": lambda self: 2, "__index__": lambda self: 5})
L2 = type("L", (), {"__int__": lambda self: 5})
L3 = type("L", (), {"__index__": lambda self: 5})
for L in (L1(), L2(), L3(), np.bool_(True), np.array(3.2), np.array([3]), -2**63 - 1, -1e100, 2**63, object(), 3, 2.9, np.int8(-128)):
    for r in (np.random.RandomState(1), np.random.default_rng(1)):
        try:
            b = r.bytes(L).hex()
        except Exception as e:
            b = type(e).__name__ + " " + str(e)
        n = r.randint(0, 2**32, size=1, dtype=np.uint32) if hasattr(r, "randint") else r.integers(0, 2**32, size=1, dtype=np.uint32)
        print(type(L).__name__, b, n.tolist())
# an int subclass by its value, not its overridden __int__ or __index__
class Length(int):
    def __int__(self):
        return 7
    def __index__(self):
        return 9
for L in (Length(2), True, Length(-1)):
    for r in (np.random.RandomState(1), np.random.default_rng(1)):
        try:
            b = r.bytes(L).hex()
        except Exception as e:
            b = type(e).__name__ + " " + str(e)
        n = r.randint(0, 2**32, size=1, dtype=np.uint32) if hasattr(r, "randint") else r.integers(0, 2**32, size=1, dtype=np.uint32)
        print(type(L).__name__, b, n.tolist())
