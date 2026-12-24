# The random module (lib/random.py over src/runtime/modules.ts's _random.Random): results, errors and the generator's
# state after each call. Every line is CPython 3.14.10's (test/random_parity_cases.out, python3 -I).
# The last part draws 6000 seeded calls and prints one digest per 25; with "-v" it prints each call instead.
import copy
import pickle
import random
import re
import sys
import warnings
import zlib
from fractions import Fraction

INF, NAN = float("inf"), float("nan")
VERBOSE = "-v" in sys.argv


def crc(x, start=0):
    # (zlib's: the runtime's own; a hashlib digest of each state would take minutes)
    return zlib.crc32(x.encode(), start)


def state(r):
    return f"{crc(repr(r.getstate())):08x}"


def show(x):
    s = re.sub(r' at 0x[0-9a-f]+', '', repr(x))
    return s if len(s) <= 160 else f"{type(x).__name__} {len(s)} {crc(s):08x}"


def outcome(f, *a, **k):
    try:
        return show(f(*a, **k))
    except Exception as e:
        return f"{type(e).__name__}: {e}"


def case(label, name, *a, **k):
    # (twice on one generator: the second call sees the state the first left, gauss's kept value too)
    r = random.Random(5)
    print(label, "|", outcome(getattr(r, name), *a, **k), "|", outcome(getattr(r, name), *a, **k), "|", state(r))


class K(dict):
    # (a call's keyword arguments, last in its tuple)
    __repr__ = dict.__repr__


def each(name, *argses):
    for a in argses:
        a, k = (a[:-1], a[-1]) if a and type(a[-1]) is K else (a, {})
        case(f"{name}{show(a)}{show(k) if k else ''}", name, *a, **k)


class Index:
    def __init__(self, n):
        self.n = n

    def __index__(self):
        return self.n

    def __repr__(self):
        return f"Index({self.n})"


class Seq:
    # (__len__ and __getitem__ alone: no Sequence)
    def __len__(self):
        return 9

    def __getitem__(self, i):
        return i * i

    def __repr__(self):
        return "Seq()"


print("# names")
print(sorted(random.__all__))
print([n for n in random.__all__ if n[0].islower() and getattr(random, n).__self__ is not random._inst])
print(random.Random.__mro__[1], random.Random.VERSION, random.TWOPI, random.LOG4, random.SG_MAGICCONST, random.NV_MAGICCONST, random.BPF, random.RECIP_BPF)

print("# seeds")
for v in (1, 2, 3):
    # (version 3 of a str or bytes is its hash(), which CPython makes new for each process)
    for s in (0, 1, -1, 2**31, 2**32, -2**32, 2**64 - 1, 2**200 + 3, -2**70, True, 0.0, -0.0, 1.0, 1.5, -2.25, 1e300, INF, "", "a", "héllo", "x" * 300,
              b"", b"a", b"\xff\x00", bytearray(b"a"), (1, 2), [1], {1}, 1j, Fraction(1, 2), Index(3), range(3)):
        if v == 3 and isinstance(s, (str, bytes)):
            continue
        r = random.Random(0)
        r.gauss()
        print(v, show(s), "|", outcome(r.seed, s, v), "|", state(r), r.gauss_next)
print(outcome(random.Random, (1,)), state(random.Random("a")), state(random.Random(x="a")), state(random.Random(7)))
r = random.Random(1)
print(outcome(r.seed, a=5, version=2), state(r), outcome(r.seed, 1, 2, 3))
print(random.Random().random() != random.Random().random(), random.Random(None).getstate() != random.Random(None).getstate())

print("# getstate, setstate")
r = random.Random(12)
print(type(r.getstate()), len(r.getstate()), r.getstate()[0], len(r.getstate()[1]), r.getstate()[1][:3], r.getstate()[1][-1], r.getstate()[2])
r.gauss()
st = r.getstate()
a = [r.random() for _ in range(700)] + [r.gauss() for _ in range(3)]
q = random.Random()
print(q.setstate(st), a == [q.random() for _ in range(700)] + [q.gauss() for _ in range(3)], q.getstate() == r.getstate())
q.setstate((2, tuple(x - 2**32 if x >= 2**31 else x for x in st[1]), 0.5))
print(q.getstate()[1] == st[1], q.gauss(), state(q))
words = st[1]
for bad in ((), (3,), (1, words, None), (4, words, None), (3, words), (3, words, None, 1), (3, list(words), None), (3, words[:-1], None), (3, words + (1,), None), (3, words[:-1] + (625,), None),
            (3, words[:-1] + (-1,), None), (3, words[:-1] + (624,), None), (3, words[:-1] + (0,), None), (3, (-1,) + words[1:], None), (3, (2**64,) + words[1:], None), (3, (2**32 + 5,) + words[1:], None),
            (3, (1.0,) + words[1:], None), (3, ("1",) + words[1:], None), (3, words[:-1] + (1.0,), None), (3, words[:-1] + (2**70,), None), (3, words[:-1] + (True,), None),
            (2, words, None), (2, (1.5,) + words[1:], None), (2, ("a",) + words[1:], None), (2, 5, None), 5, None, "abc", [3, words, 0.25], (3, (True,) * 624 + (3,), "g"), (3, (Index(3),) + words[1:], None)):
    r = random.Random(9)
    r.gauss()
    label = (show(bad[0]), len(bad)) if isinstance(bad, tuple) and bad else show(bad)
    print(label, "|", outcome(r.setstate, bad), "|", state(r), r.random(), repr(r.gauss_next))

print("# pickle, copy")
class Sub(random.Random):
    tag = 1
r = random.Random(77)
r.gauss()
s = Sub(77)
s.extra = 3
for x in (r, s):
    for how in [copy.copy, copy.deepcopy] + [lambda x, p=p: pickle.loads(pickle.dumps(x, p)) for p in range(pickle.HIGHEST_PROTOCOL + 1)]:
        y = how(x)
        print(type(y).__name__, y is x, y.getstate() == x.getstate(), vars(y), end="; ")
        y.random()
        print(y.getstate() == x.getstate())
print(r.__reduce__()[:2], r.__reduce__()[2] == r.getstate(), r.__getstate__() == r.getstate(), sorted(vars(r)))
print(outcome(pickle.dumps, random.SystemRandom()), outcome(copy.copy, random.SystemRandom()))
print(outcome(copy.copy, random._random.Random(5)), outcome(pickle.dumps, random._random.Random(5)))

print("# bits and bytes")
each("random", (), (3,))
each("getrandbits", (0,), (1,), (31,), (32,), (33,), (64,), (100,), (3000,), (True,), (Index(9),), (-1,), (1.0,), ("3",), (None,), (), (1, 2), (2**64,))
each("randbytes", (0,), (1,), (3,), (4,), (5,), (17,), (1000,), (True,), (-1,), (1.5,), ("a",), (None,), ())

print("# integers")
each("randrange", (1,), (10,), (2**70,), (0,), (-3,), (True,), (Index(8),), (5.0,), (5.5,), ("5",), (None,), (), (3, 9), (-9, -3), (9, 3), (3, 3), (0, 10**30), (-10**30, 10**30), (0, 5.0), (0.0, 5), (0, "5"),
     (0, 100, 7), (0, 100, 1), (100, 0, -7), (0, 100, -7), (100, 0, 7), (0, 100, 1000), (0, 10, 0), (0, 10, 1.0), (0, 10, 2.0), (0, 10, None), (0, 10, True), (0, 10, Index(3)), (Index(1), Index(9), Index(2)), (0, 10**40, 10**20),
     (0, -10**40, -3), (5, K({"step": 1})), (5, K({"step": 2})), (5, None, 1), (5, None, 2), (5, None, 1.0), (5, None, True), (5, None, -1), (K({"start": 2, "stop": 90, "step": 11}),), (K({"stop": 4}),), (1, 2, 3, 4))
each("randint", (1, 6), (1, 1), (0, 2**80), (-5, 5), (2, 1), (True, 3), (Index(1), Index(4)), (1.0, 6), (1, 6.0), ("", 2), (1, "a"), (None, None), (1,), (1, 2, 3), (K({"a": 3, "b": 8}),))

print("# sequences")
each("choice", ([1, 2, 3],), ("abcdef",), ((1,),), (range(10**15),), (b"abc",), ({0: "a", 1: "b", 2: "c"},), (Seq(),), ([],), ("",), ({},), ({1, 2},), ({5: 1},), (5,), (None,), (iter([1]),), ())
def shuffled(r, x, *a):
    return r.shuffle(x, *a), x
for x in ([], [1], list(range(2)), list(range(50)), list(range(3000)), bytearray(b"abcdefgh"), {i: i for i in range(6)}, (1, 2, 3), (1,), "ab", "a", range(4), {1, 2}, 5, None):
    r = random.Random(5)
    print(show(x), "|", outcome(shuffled, r, x), "|", state(r))
print(outcome(random.Random(1).shuffle, [1, 2], random.random))

print("# sample")
for n in list(range(0, 40)) + [84, 85, 86, 87, 100, 276, 277, 278, 300, 1045, 1046, 1047, 5000]:
    # (either side of each switch from the pool to the set: 21, 21 + 4**ceil(log(3k, 4)))
    line = []
    for k in (0, 1, 2, 4, 5, 6, 16, 21, 22, 85, n - 1, n):
        if 0 <= k <= n:
            r = random.Random(n * 1000 + k)
            line.append(f"{crc(repr((r.sample(range(n), k), r.getstate()))) & 0xffff:04x}")
    print(n, *line)
r = random.Random(5)
print(r.sample(range(22), 4), state(r))
each("sample", (range(21), 4), (range(22), 4), ([3, 3, 3], 2), ("abcdefghijklmnopqrstuvwxyz", 5), (b"abcdef", 3), ((1, 2, 3), 3), (range(10**12), 6), (range(10**12), 100), (range(0, -10**15, -7), 4), (range(2**63 - 1), 3),
     ({1, 2, 3}, 2), (frozenset((1, 2)), 1), ({1: 2}, 1), (iter([1, 2]), 1), (Seq(), 2), (5, 1), (None, 0), ([1, 2], 3), ([1, 2], -1), ([], 0), ([], 1), ([1, 2, 3], 2.0), ([1, 2, 3], 1.5), ([1, 2, 3], True), ([1, 2, 3], "a"), ([1, 2, 3], None), ([1, 2, 3],), (bytearray(b"abc"), 2), (memoryview(b"abcd"), 2),
     (["a", "b"], 5, K({"counts": [4, 2]})), (["a", "b"], K({"counts": [4, 2], "k": 6})), (["a", "b"], 7, K({"counts": [4, 2]})), ("abc", 4, K({"counts": (10**9, 1, 10**12)})), ("abc", 2, K({"counts": [1, 2]})), ("ab", 2, K({"counts": [1, 2, 3]})), ("ab", 1, K({"counts": [1.0, 2.0]})), ("ab", 1, K({"counts": [1, 2.0]})),
     ("ab", 1, K({"counts": [1, -2]})), ("abc", 2, K({"counts": [3, -1, 2]})), ("ab", 0, K({"counts": [0, 0]})), ("ab", 1, K({"counts": [0, 0]})), ([], 0, K({"counts": []})), ([], 1, K({"counts": []})), ("ab", 1, K({"counts": 3})), ("ab", 1, K({"counts": "xy"})), ("ab", 1, K({"counts": [True, True]})), ("ab", 1, K({"counts": iter([2, 3])})),
     ("ab", 1, [1, 2]), ("ab", 1, K({"counts": [Fraction(1), Fraction(2)]})), ({1, 2}, 1, K({"counts": [1, 2]})))

print("# choices")
each("choices", ("abc",), ("abc", K({"k": 5})), (range(10**12), K({"k": 3})), ("abc", None, K({"k": 0})), ("abc", None, K({"k": -1})), ("abc", K({"k": 2.0})), ("abc", K({"k": None})), ("abc", K({"k": True})), ("abc", [1, 2, 3], K({"k": 6})), ("abc", [1, 0, 0], K({"k": 4})), ("abc", [0, 0, 1], K({"k": 4})), ("abc", [0.1, 0.2, 0.7], K({"k": 6})), ("abc", (1, 2.5, Fraction(1, 3)), K({"k": 5})),
     ("abc", K({"cum_weights": [1, 3, 6], "k": 6})), ("abc", K({"cum_weights": (0.5, 0.75, 1.0), "k": 6})), ("abc", K({"weights": [1, 2, 3], "cum_weights": [1, 3, 6]})), ("abc", [1, 2]), ("abc", [1, 2, 3, 4]), ("abc", K({"cum_weights": [1, 2]})), ("abc", 3), ("abc", True), ("abc", 1.5), ("abc", [0, 0, 0]), ("abc", [1, 1, -3]), ("abc", [-1, 5, 2], K({"k": 6})),
     ("abc", [1, INF, 2]), ("abc", [1, NAN, 2]), ("abc", ["a", "b", "c"]), ("abc", K({"cum_weights": "xyz"})), ("abc", K({"cum_weights": 5})), ("abc", K({"cum_weights": iter([1, 2, 3])})), ("abc", iter([1, 2, 3]), K({"k": 3})), ([],), ([], K({"k": 0})), ([], [], K({"k": 0})), ([], [], K({"k": 1})), ({1, 2, 3},), ({1, 2, 3}, K({"k": 0})), ({0: 5, 1: 6}, K({"k": 3})),
     (5,), (Seq(), K({"k": 4})), ("abc", [10**400, 1, 1]), ("abc", [2**60, 2**61, 2**62], K({"k": 5})), ("abc", None, 3), (K({"population": "ab", "k": 2}),))

print("# distributions")
# (no NaN and no infinite shape for gammavariate, betavariate and vonmisesvariate: CPython draws forever)
each("uniform", (0, 1), (10, 20), (20, 10), (1.5, 1.5), (-INF, INF), (Fraction(1, 2), 3), (1j, 2), ("a", 1), (1,), (0, 10**400))
each("triangular", (), (0, 1), (1, 3, 2), (1, 3, 1), (1, 3, 3), (3, 1, 2), (2, 2), (2, 2, 2), (0, 1, 5), (0, 1, -5), (0, 1, None), (K({"mode": 0.2}),), (K({"low": 2, "high": 9.0}),), (0, INF), ("a", 1), (Fraction(1), Fraction(5), Fraction(2)))
each("betavariate", (1, 1), (0.5, 0.5), (3.0, 2.0), (1e-3, 1e-3), (200.0, 0.1), (0, 1), (1, 0), (-1, 1), ("a", 1))
each("expovariate", (), (1,), (2.5,), (-2,), (0,), (0.0,), (INF,), (1e-300,), ("a",), (K({"lambd": 3}),))
each("gammavariate", (0.3, 1.0), (0.999, 2.0), (1.0, 1.0), (1, 3), (1.0000001, 2.0), (2.0, 0.5), (50.5, 3), (1e6, 1.0), (1e-10, 1), (0, 1), (1, 0), (-1, 1), (1, -1), ("a", 1), (Fraction(1, 2), 1), (2,))
each("gauss", (), (5,), (1, 2), (0, -1), (K({"mu": 1, "sigma": 0}),), (1j, 1), ("a", 1), (0, "a"), (0, 2**2000))
each("normalvariate", (), (5,), (1, 2), (0, -1), (K({"mu": 1, "sigma": 0}),), (1j, 1), ("a", 1))
each("lognormvariate", (0, 1), (2, 0.25), (1000, 1), (-1000, 1), (0,), ("a", 1))
each("vonmisesvariate", (0, 0), (1, 1e-7), (1, 1e-6), (0, 4), (3.0, 0.5), (-2, 100), (100, 1e10), (0, -1), (0, INF), ("a", 1))
each("paretovariate", (1,), (3.5,), (-2,), (0,), (0.0,), (1e-3,), (INF,), ("a",))
each("weibullvariate", (1, 1), (2, 1.5), (1, 0), (1, -2), (0, 3), ("a", 1), (1, INF))
each("binomialvariate", (), (1, 0.3), (0, 0.5), (5, 0), (5, 1), (5, 1.0), (5, 0.5), (10, 0.2), (10, 0.9), (100, 0.05), (100, 0.0999), (100, 0.1), (100, 0.5), (100, 0.7), (10**6, 0.3), (10**9, 1e-12), (10**15, 0.25), (10**20, 0.5), (50, 1e-300), (50, 1e-17), (-1, 0.5), (5, -0.1), (5, 1.1), (5, NAN), (1, NAN), (5.5, 0.5),
     (25.5, 0.5), ("a", 0.5), (5, "a"), (K({"n": 20, "p": 0.25}),), (True, 0.5), (Fraction(40), Fraction(1, 2)))

print("# subclasses")
class OnlyRandom(random.Random):
    def __init__(self, *a):
        self.calls = 0
        super().__init__(*a)

    def random(self):
        self.calls += 1
        return super().random()
class OnlyBits(random.Random):
    calls = 0

    def getrandbits(self, k):
        self.calls += 1
        return super().getrandbits(k)
class Both(OnlyBits, OnlyRandom):
    pass
class BitsThenRandom(OnlyBits):
    def random(self):
        return 0.25
class Below(random.Random):
    def _randbelow(self, n):
        return n - 1
class BelowRandom(Below):
    def random(self):
        return 0.5
class NoSeed(random.Random):
    def seed(self, *a, **k):
        pass
class OwnInit(random.Random):
    def __init__(self, a, b=0):
        super().__init__(a * 1000 + b)
class FixedState(random.Random):
    def getstate(self):
        return "mine"
class Logistic(random.Random):
    # (Python's docs' example shape: a whole generator of one's own)
    def seed(self, a=None, version=2):
        self.x = 0.4 if a is None else a
        self.gauss_next = None

    def random(self):
        self.x = (self.x * 997.13 + 0.317) % 1.0
        return self.x
for cls in (OnlyRandom, OnlyBits, Both, BitsThenRandom, Below, BelowRandom, NoSeed, OwnInit, FixedState, Logistic):
    x = cls(0.3 if cls is Logistic else 3)
    print(cls.__name__, cls._randbelow.__name__)
    calls = [lambda: x.randrange(1000), lambda: x.randrange(2**30), lambda: x.randint(1, 6), lambda: x.choice("abcdefgh"), lambda: x.sample(range(30), 4), lambda: x.sample(range(10), 4)]
    if cls in (Below, BitsThenRandom, NoSeed):
        calls = calls[:4]  # (a constant draw never leaves sample's set: the pool alone)
        calls.append(lambda: x.sample(range(10), 4))
    elif cls is BelowRandom:
        calls = calls[:4]
    for f in calls:
        print(" ", outcome(f), end="")
    print()
    y = list(range(12))
    print(" ", outcome(x.shuffle, y), y, outcome(x.choices, "abcd", k=5), outcome(x.randbytes, 3), outcome(x.uniform, 0, 9), getattr(x, "calls", None))
    if cls not in (BitsThenRandom, BelowRandom, NoSeed):
        print(" ", outcome(x.gauss), outcome(x.gammavariate, 2.5, 1.0), outcome(x.binomialvariate, 100, 0.4))
    print(" ", show(x.getstate()))
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    print(OnlyRandom(3).randrange(2**53), OnlyRandom(3).randrange(2**60), OnlyRandom(3).randrange(2**53 - 1), [str(x.message) for x in w])
x = OwnInit(3, b=4)
print(x.random(), outcome(OwnInit), outcome(copy.copy, x))
x = random.Random(3)
x.mt, x.mti, x.genrand, x.random = 1, 2, 3, lambda: 0.75
print(show(vars(x)), x.uniform(0, 1), random.Random.random(x), x.getrandbits(20), x.randrange(100))

def join(*bases):
    return outcome(lambda: [c.__name__ for c in type("J", bases, {}).__mro__])
class SlotX(random.Random):
    __slots__ = ("x",)
class SlotY(random.Random):
    __slots__ = ("y",)
class Mixin:
    pass
print([c.__name__ for c in Both.__mro__], Both.__base__.__name__)
print(join(OnlyRandom, Mixin, OnlyBits), join(Mixin, Both, random.SystemRandom), join(random._random.Random, Mixin), join(random.Random, random._random.Random))
print(join(SlotX, SlotY), join(random.Random, dict), join(OnlyBits, type("Hdict", (dict,), {})), join(OnlyBits, int))
class Negative(random.Random):
    # (out of random()'s range: choices floors)
    def random(self):
        return -0.3
print(Negative(1).choices("abcd", k=2), Negative(1).choices("abcd", [1, 2, 3, 4], k=2))

# (never seeded: all zeros and index 0, as made; setstate takes it back)
x = NoSeed(3)
print(x.getstate()[1] == (0,) * 625, x.random(), x.getstate()[1][-1], random.Random(1).setstate(NoSeed().getstate()))

print("# SystemRandom")
s = random.SystemRandom()
print(0 <= s.random() < 1, 0 <= s.getrandbits(70) < 2**70, s.getrandbits(0), len(s.randbytes(9)), 3 <= s.randrange(3, 9) < 9, s.choice("a"), len(set(s.sample(range(100), 50))), sorted(s.choices("ab", k=200))[::199], 0 <= s.binomialvariate(5, 0.5) <= 5, isinstance(s.gauss(), float))
print(s.seed(), s.seed(1, 2, x=3), outcome(s.getstate), outcome(s.setstate, 1), outcome(s.getrandbits, -1), outcome(s.randbytes, -1), outcome(s.randbytes, 1.5), outcome(s.getrandbits, 1.5), outcome(random.SystemRandom, 5), s.gauss_next is None or isinstance(s.gauss_next, float))
print(len({s.random() for _ in range(100)}), s._randbelow.__name__)

print("# the module's functions share one generator")
random.seed(5)
x = random.Random(5)
for name, a, k in (("random", (), {}), ("getrandbits", (50,), {}), ("randbytes", (5,), {}), ("randrange", (3, 99, 4), {}), ("randint", (1, 6), {}), ("choice", ("abc",), {}), ("choices", ("abc",), {"k": 4}), ("sample", (range(99),), {"k": 4}), ("uniform", (1, 2), {}), ("triangular", (), {}),
                   ("betavariate", (2, 3), {}), ("expovariate", (), {}), ("gammavariate", (2, 3), {}), ("gauss", (), {}), ("normalvariate", (), {}), ("lognormvariate", (0, 1), {}), ("vonmisesvariate", (1, 2), {}), ("paretovariate", (2,), {}), ("weibullvariate", (2, 3), {}), ("binomialvariate", (50, 0.4), {})):
    print(name, outcome(getattr(random, name), *a, **k), outcome(getattr(x, name), *a, **k) is not None, random.getstate() == x.getstate())
st = random.getstate()
v = random.random()
random.setstate(st)
print(v == random.random())

print("# subclasses of int, float, str and bytes as arguments")
import enum


class SI(int):
    pass


class HI(int):
    # (none of these is asked: an int subclass is its own value)
    def __hash__(self):
        return 5

    def __abs__(self):
        return 6

    def __index__(self):
        return 7


class SF(float):
    pass


class HF(float):
    # (a float's hash is asked)
    def __hash__(self):
        return -12345


class ST(str):
    pass


class BT(bytes):
    pass


class BA(bytearray):
    pass


class E(enum.IntEnum):
    A = -5
    B = 2**70
    C = 7
    D = 2**61 - 1


class F(enum.IntFlag):
    A = 1
    B = 2**65


INTS = (0, 1, -1, 5, -5, 2**31, -2**31, 2**32, 2**53 + 1, 2**61 - 2, 2**61 - 1, 2**61, 1 - 2**61, 2**64 - 1, 2**64, -2**64, 2**70 + 1, -2**70, 2**200 + 3)
for v in INTS:
    plain = state(random.Random(v))
    print(v, plain, [state(random.Random(c(v))) == plain for c in (SI, HI)], [state(random.Random(v)) == plain for v in (enum.IntEnum("X", {"V": v}).V,)])
    for version in (1, 2, 3):
        r = random.Random(0)
        r.seed(SI(v), version)
        print(" ", state(r) == plain, end="")
    print()
for v in (E.A, E.B, E.C, E.D, F.A, F.B, F.A | F.B, ~F.A, True, False, SF(1.5), SF(-2.25), SF(3.0), SF(-0.0), SF(1e300), SF(INF), HF(1.5), ST(""), ST("a"), ST("héllo"), BT(b""), BT(b"a\xff"), BA(b"abc"), ST("5")):
    for version in (1, 2, 3):
        if version == 3 and isinstance(v, (str, bytes)):
            continue  # (its hash(), made new for each process)
        r = random.Random(0)
        print(type(v).__name__, repr(v), version, outcome(r.seed, v, version), state(r), end="; ")
    print("(done)")
random.seed(E.A)
print(random.random(), random._random.Random(E.A).random(), random._random.Random(SI(-2**70)).random(), random._random.Random(True).random())
each("getrandbits", (SI(0),), (SI(40),), (HI(40),), (E.C,), (E.A,), (E.B,), (SF(3.0),))
each("randbytes", (SI(5),), (HI(5),), (E.C,), (E.A,))
each("randrange", (SI(9),), (HI(9),), (E.C,), (E.B,), (E.A,), (SI(3), SI(90), SI(7)), (HI(3), HI(90), HI(7)), (0, 99, HI(1)), (E.A, E.C), (SF(5.0),), (0, SF(5.0)))
each("randint", (SI(1), SI(6)), (HI(1), HI(6)), (E.A, E.C), (E.C, E.A), (True, SI(4)), (SF(1.0), 6))
each("sample", (range(50), SI(4)), (range(50), HI(4)), (range(50), E.C), (range(50), E.A), (range(50), SF(3.0)), (range(SI(50)), 4), ("abc", 4, K({"counts": [SI(2), SI(3), SI(4)]})), ("abc", 4, K({"counts": [HI(2), HI(3), HI(4)]})), ("abc", 3, K({"counts": [E.C, True, E.C]})), ("abc", 1, K({"counts": [SF(2.0), 1, 1]})), (ST("abcdef"), 3), (BT(b"abcdef"), 3), (BA(b"abcdef"), 3))
each("choices", ("abc", K({"k": SI(4)})), ("abc", K({"k": HI(4)})), ("abc", K({"k": E.C})), ("abc", K({"k": E.A})), ("abc", K({"k": SF(2.0)})), ("abc", [SI(1), SI(2), E.C], K({"k": 5})), ("abc", [HI(1), HI(2), HI(3)], K({"k": 5})), ("abc", [SF(0.5), SF(1.5), 2], K({"k": 5})), ("abc", K({"cum_weights": [SF(0.5), E.C, SI(9)], "k": 5})), ("abc", SI(3)), ("abc", E.C), ("abc", HI(3)), ("abc", SF(3.0)))
each("choice", (ST("abc"),), (BT(b"abc"),), (BA(b"abc"),))
each("binomialvariate", (SI(100), SF(0.4)), (HI(100), 0.4), (E.C, 0.4), (E.A, 0.4), (SI(9), SI(1)), (SI(9), E.A), (SF(9.0), 0.4))
for name, args in (("uniform", (1.5, 9)), ("triangular", (1, 9.5, 3)), ("gauss", (1, 2.5)), ("normalvariate", (1, 2.5)), ("lognormvariate", (1, 0.5)), ("expovariate", (2,)), ("vonmisesvariate", (1, 4)), ("gammavariate", (2.5, 3)), ("gammavariate", (0.5, 3)), ("gammavariate", (1, 3)), ("betavariate", (2, 3.5)), ("paretovariate", (3,)), ("weibullvariate", (2, 1.5))):
    a, b = random.Random(5), random.Random(5)
    v = [(getattr(a, name)(*args), getattr(b, name)(*[SF(x) if type(x) is float else SI(x) for x in args])) for _ in range(3)]
    print(name, args, [x == y for x, y in v], v[0][1], type(v[0][1]).__name__, state(a) == state(b))
st = random.Random(5).getstate()
r = random.Random(1)
print(outcome(r.setstate, (SI(3), tuple(SI(x) for x in st[1]), None)), r.getstate() == st, outcome(r.setstate, (3, tuple(HI(x) for x in st[1]), None)), r.getstate() == st)

print("# sample of any Sequence, and of what only looks like one")
import array
import collections
import collections.abc
class MySeq(collections.abc.Sequence):
    def __len__(self):
        return 60

    def __getitem__(self, i):
        if not 0 <= i < 60:
            raise IndexError(i)
        return -i

    def __repr__(self):
        return "MySeq()"
class Registered:
    # (__len__ and __getitem__ alone, but registered as a Sequence)
    def __len__(self):
        return 40

    def __getitem__(self, i):
        if i >= 40:
            raise IndexError(i)
        return i * i

    def __repr__(self):
        return "Registered()"
collections.abc.Sequence.register(Registered)
class SubList(list):
    pass
each("sample", (MySeq(), 3), (MySeq(), 60), (Registered(), 3), (Registered(), 30), (Seq(), 3), (collections.deque(range(50)), 3), (array.array("i", range(50)), 3), (collections.UserList(range(50)), 3), (collections.UserString("abcdefgh"), 3), (SubList(range(50)), 3),
     (collections.OrderedDict(a=1), 1), (collections.Counter("ab"), 1), ({1: 2}.keys(), 1), ({1: 2}.items(), 1), (map(str, [1]), 1), (collections.namedtuple("P", "x y")(1, 2), 1))

print("# choices: k past a C ssize_t, and random() below 0")
each("choices", *[("abc", *w, K({"k": k})) for w in ((), ([1, 2, 3],)) for k in (2**63, 2**70, -2**63 - 1, -2**70, -2**63, -1, Index(2), Index(2**70), "3")])
each("choices", ("abc", [0, 0, 0], K({"k": 2**70})), ((), K({"k": 2**70})), (5, K({"k": 2**70})))
r = random.Random(1)
r.random = lambda: -0.3
print(r.choices("abcdef", k=2), r.choices("abcdef", [1] * 6, k=2), r.uniform(0, 1))
class Prop(random.Random):
    @property
    def random(self):
        return lambda: -0.3
class Getattr(random.Random):
    def __getattribute__(self, name):
        return (lambda: -0.3) if name == "random" else super().__getattribute__(name)
class Renamed(random.Random):
    random = random.Random.random
r = random.Random(1)
r.random = random.Random(1).random
print(Prop(1).choices("abcdef", k=2), Getattr(1).choices("abcdef", k=2), Renamed(1).choices("abcdef", k=2), r.choices("abcdef", k=2))

print("# draws at the edges: a generator that gives these in turn")
class Script(random.Random):
    def __init__(self, *v):
        self.v = list(v)
        super().__init__(1)

    def random(self):
        return self.v.pop(0)
def script(name, args, *v):
    r = Script(*v)
    print(name, args, v, outcome(getattr(r, name), *args), "left", len(r.v))
LOW, HIGH = 2.0**-53, 1 - 2.0**-53
script("gammavariate", (2.0, 1.0), 0.0, 1e-8, 1e-7, HIGH, 0.9999999, 0.99999995, 0.3, 0.6, 0.5, 0.5)
script("gammavariate", (2.0, 1.0), 1.1e-7, 0.5, 0.4, 0.5, 0.5)
script("gammavariate", (0.5, 1.0), LOW, 0.0, 0.5, 0.5)
script("betavariate", (0.001, 2.0), 0.0, 0.0, 0.5)
script("binomialvariate", (9, 0.3), 0.0, 0.3, 0.0, 0.6, 0.0, 1e-9)
script("binomialvariate", (9, 0.3), HIGH, 0.01, 0.01, 0.01)
script("binomialvariate", (100, 0.4), 0.0, 0.3, 0.5, 0.5)
script("binomialvariate", (100, 0.4), LOW, HIGH, 0.5, 0.5, 0.5)
script("binomialvariate", (100, 0.4), 0.07, 0.8, 0.5, 0.5, 0.5, 0.5)
for u in (0.0695, 0.07, 0.0705, 0.0725, 0.0745, 0.0755, 0.9245, 0.9255, 0.9275, 0.9295, 0.9305):
    for n, p in ((25, 0.4), (100, 0.1), (100, 0.4), (10**6, 0.3)):
        # (v just at and just past the squeeze's 0.92 - 4.2 / b)
        vr = 0.92 - 4.2 / (1.15 + 2.53 * (n * p * (1 - p)) ** 0.5)
        script("binomialvariate", (n, p), u, vr - 1e-9, 0.5, 0.5, 0.5, 0.5)
        script("binomialvariate", (n, p), u, vr + 1e-9, 0.5, 0.5, 0.5, 0.5)
script("randrange", (3 * 2**51,), 0.75, 0.5, 0.25)
script("randrange", (3 * 2**51,), HIGH, 0.75 - LOW, 0.25)
script("randrange", (3 * 2**51,), 0.9, 0.8, 0.1)
script("randrange", (10,), HIGH, 0.5, 0.25)
script("sample", (range(3 * 2**51), 2), 0.75, 0.75, 0.1, 0.1, 0.2, 0.3)
script("normalvariate", (), LOW, HIGH, 0.5, 0.5)
script("vonmisesvariate", (1, 1e-6), 0.25, 0.5, 0.5, 0.5)
script("vonmisesvariate", (1, 2), 0.0, 0.5, 0.75)
script("triangular", (1, 5, 2), 0.25, 0.5)
script("choices", ("abc", [1, 2, 3]), HIGH, 0.5)
s = random.SystemRandom()
for v in (b"\xff" * 7, b"\0" * 7, b"\x12\x34\x56\x78\x9a\xbc\xde", b"\0\0\0\0\0\0\x0f"):
    random._urandom = lambda n: (v * 5)[:n]
    print(s.random().hex(), s.getrandbits(53), s.getrandbits(8), s.getrandbits(9), s.getrandbits(1), s.randbytes(3))
import os
random._urandom = os.urandom

print("# __class__ and __bases__")
B = random._random.Random
class P1(random.Random):
    who = 1
class P2(random.Random):
    who = 2

    def random(self):
        return 0.5
class P3(P1):
    pass
class X1(random.Random):
    __slots__ = ("x",)
class X2(random.Random):
    __slots__ = ("x",)
class Y1(random.Random):
    __slots__ = ("y",)
class N1(random.Random):
    __slots__ = ()
class C1(B):
    pass
class C2(B):
    pass
class CN1(B):
    __slots__ = ()
class CN2(B):
    __slots__ = ()
class CX(B):
    __slots__ = ("x",)
class Plain:
    pass
class Dict(dict):
    pass
class Int(int):
    pass
class Err(Exception):
    pass
class Mod(type(sys)):
    pass
CLASSES = [random.Random, B, random.SystemRandom, P1, P2, P3, X1, X2, Y1, N1, C1, C2, CN1, CN2, CX]
OTHERS = [Plain, Dict, Int, Err, object, dict, int, type, type(sys)]
def full(c):
    return f"{c.__module__}.{c.__name__}"
def assign(a, c):
    a.__class__ = c
    return full(type(a))
for old in CLASSES:
    for new in CLASSES + OTHERS + [5, None]:
        a = old(3)
        print(full(old), "->", full(new) if isinstance(new, type) else new, "|", outcome(assign, a, new))
for old, args in ((Plain, ()), (Dict, ()), (Int, (3,)), (Err, ()), (Mod, ("m",)), (dict, ()), (object, ())):
    for new in CLASSES:
        print(full(old), "->", full(new), "|", outcome(assign, old(*args), new))
a = P1(3)
a.extra = [1]
v = a.random(), a.gauss()
a.__class__ = P2
print(type(a).__name__, a.who, a.extra, a.random(), a.getrandbits(20), a.randrange(100), a.gauss_next)
a.__class__ = random.Random
print(type(a) is random.Random, a.extra, a.random(), a.randrange(100), state(a), outcome(lambda: a.who), pickle.loads(pickle.dumps(a)).getstate() == a.getstate())
x = X1(3)
x.x = 8
x.__class__ = X2
print(x.x, x.random(), type(x).__name__)
def rebase(c, *bases):
    c.__bases__ = bases
    return [k.__name__ for k in c.__mro__], c(3).random()
for bases in ((P2,), (P1, P2), (P1,), (random.Random,), (B,), (C1,), (Plain,), (X1,), (N1,), (random.SystemRandom, P1), (dict,)):
    class Moved(P1):
        pass
    got = outcome(rebase, Moved, *bases)
    print([full(b) for b in bases], "|", got if bases[0] is not random.SystemRandom else got.split("], ")[0])

print("# _random.Random's subclasses: copy, pickle")
class G0(B):
    pass
class G1(B):
    def __getstate__(self):
        return self.getstate()

    def __setstate__(self, s):
        self.setstate(s)
class G2(B):
    def __getnewargs__(self):
        return (9,)

    def __init__(self, *a):
        super().__init__(9)
class G3(B):
    def __reduce__(self):
        return G3, (4,)
class G4(B):
    __slots__ = ("x",)

    def __getstate__(self):
        return None, {"x": 5}
class G5(B):
    def __getnewargs_ex__(self):
        return (9,), {}
class G6(G1):
    pass
class G7(random.Random):
    def __getstate__(self):
        return "never asked"
for c in (B, G0, G1, G2, G3, G4, G5, G6, G7, C1, CN1):
    x = c(77)
    x.random()
    for label, how in [("copy", copy.copy), ("deepcopy", copy.deepcopy)] + [(p, lambda x, p=p: pickle.loads(pickle.dumps(x, p))) for p in range(pickle.HIGHEST_PROTOCOL + 1)]:
        def go():
            y = how(x)
            return type(y).__name__, y.random(), getattr(y, "x", None)
        print(c.__name__, label, outcome(go))
    print(c.__name__, outcome(lambda: x.__getstate__() if c is not G1 and c is not G6 and c is not G7 else None))

print("# object's own __getstate__ however it is reached, protocols 0 and 1, __new__ and bound methods")
class A1(B):
    __getstate__ = object.__getstate__
class A2(B):
    __slots__ = ("x",)
class A3(random.Random):
    def __getnewargs_ex__(self):
        return (), {"z": 1}

    def __init__(self, *a, **k):
        super().__init__(3)
HOWS = [("copy", copy.copy), ("deepcopy", copy.deepcopy)] + [(p, lambda x, p=p: pickle.loads(pickle.dumps(x, p))) for p in range(pickle.HIGHEST_PROTOCOL + 1)]
def set_on(x, f):
    x.__getstate__ = f
    return x
for name, make in (("A1", lambda: A1(1)), ("A2", lambda: A2(1)), ("A3", lambda: A3()), ("own", lambda: (lambda x: set_on(x, object.__getstate__.__get__(x)))(G0(1))),
                   ("another's", lambda: set_on(G0(1), object.__getstate__.__get__(G0(2)))), ("given", lambda: set_on(G0(1), lambda: {"q": 1}))):
    print(name, [outcome(lambda: how(make()).random()) for label, how in HOWS])
print(outcome(lambda: A1(1).__getstate__()), outcome(lambda: set_on(G0(1), lambda: {"q": 1}).__reduce_ex__(2)[2]))
for p in ("reduce", 0, 1):
    f, a = G0(1).__reduce__() if p == "reduce" else G0(1).__reduce_ex__(p)
    print(f.__name__, a[:2], type(a[2]) is B, end="; ")
print(outcome(lambda: B(1).__reduce__()))
NEWS = (random.Random, B, random.SystemRandom, int, str, float, dict, list, tuple, set, object, type, bytes, bool)
print([(type(t.__new__).__name__, t.__new__.__name__, t.__new__.__self__.__name__) for t in NEWS])
print([(t.__new__.__reduce__()[1], [how(t.__new__) is t.__new__ for label, how in HOWS]) for t in (B, int, object)])
for m in ("random", "getrandbits", "getstate", "gauss", "uniform"):
    r = random.Random(123)
    f = copy.deepcopy(getattr(r, m))
    a = {"getrandbits": (40,), "uniform": (0, 1)}.get(m, ())
    print(m, f.__self__ is r, crc(repr(f(*a))), r.random())
l, d = [], {}
print(copy.deepcopy(l.append)(1), l, copy.deepcopy(d.setdefault)("k", 2), d, copy.deepcopy([l.append, l])[0].__self__ is l)

print("# names and docs")
print(outcome(lambda: B.random(3)), outcome(lambda: B.__new__(int)), outcome(lambda: B.__new__(3)), outcome(lambda: B.__new__()))
print(outcome(lambda: setattr(B(1), "x", 1)), outcome(lambda: B(1).x), outcome(lambda: B(1).__dict__), outcome(lambda: vars(B(1))), outcome(lambda: B(1) + 1), outcome(lambda: B(1)()), outcome(lambda: len(B(1))))
print(repr(B(1)).split(" at ")[0], repr(B), repr(C1(1)).split(" at ")[0], outcome(lambda: random.Random.seed(3)), outcome(lambda: random.Random.random(3)), outcome(lambda: random.Random.__new__(int)))
print(outcome(lambda: B(x=1)), outcome(lambda: B.__init__(B(1), x=1)), outcome(lambda: B.__init__(C1(1), 1, x=1)), outcome(lambda: B(1, 2)), outcome(lambda: C1(x=1)), outcome(lambda: B.__init__(B(1), 1, 2)))
import inspect
print(repr(B.__doc__), repr(random._random.__doc__))
for n in ("seed", "random", "getrandbits", "getstate", "setstate"):
    print(n, repr(getattr(B, n).__doc__), getattr(B, n).__text_signature__, outcome(lambda: str(inspect.signature(getattr(B, n)))), outcome(lambda: str(inspect.signature(getattr(random.Random(1), n)))), getattr(B, n).__qualname__)

print("# drawn calls")
g = random.Random(20261222)


def real():
    return g.choice([g.uniform(0.01, 1), g.uniform(1, 5), g.uniform(5, 500), float(g.randrange(1, 9)), g.randrange(1, 40), 1.0, 10 ** g.uniform(-6, 6)])


def whole():
    return g.choice([g.randrange(1, 30), g.randrange(1, 5000), g.randrange(1, 2**40), g.getrandbits(g.randrange(1, 200)) + 1])


def draw():
    name = g.choice(["random", "getrandbits", "randbytes", "randrange", "randrange", "randint", "choice", "shuffle", "sample", "sample", "sample", "choices", "choices", "uniform", "triangular", "betavariate", "expovariate",
                     "gammavariate", "gammavariate", "gauss", "normalvariate", "lognormvariate", "vonmisesvariate", "paretovariate", "weibullvariate", "binomialvariate", "binomialvariate"])
    k = {}
    if name == "random":
        a = ()
    elif name in ("getrandbits", "randbytes"):
        a = (g.randrange(0, 130),)
    elif name == "randrange":
        lo, step = g.choice([0, whole(), -whole()]), g.choice([1, 1, g.randrange(2, 50), whole()])
        w = whole()
        a = g.choice([(w,), (lo, lo + w), (lo, lo + w, step), (lo, lo - w, -step), (lo + w, lo, step)])
    elif name == "randint":
        lo = g.choice([whole(), -whole()])
        a = (lo, lo + whole() - 1)
    elif name == "choice":
        a = (range(min(whole(), 2**40)),)
    elif name == "shuffle":
        a = (list(range(g.randrange(0, 60))),)
    elif name == "sample":
        n = g.choice([g.randrange(0, 40), g.randrange(20, 120), g.randrange(100, 3000), g.randrange(1, 2**40)])
        a = (range(n),)
        k = {"k": g.randrange(0, min(n, g.choice([6, 30, 400])) + 1)}
        if g.random() < 0.15:
            c = [g.randrange(0, 50) for _ in range(g.randrange(1, 20))]
            a, k = (range(len(c)),), {"counts": c, "k": g.randrange(0, sum(c) + 1)}
    elif name == "choices":
        n = g.randrange(1, 40)
        a = (range(n),)
        how = g.randrange(4)
        if how == 1:
            k["weights"] = [g.randrange(1, 100) for _ in range(n)]
        elif how == 2:
            k["weights"] = [g.random() for _ in range(n)]
        elif how == 3:
            k["cum_weights"] = sorted(g.uniform(0.1, 9) for _ in range(n))
        k["k"] = g.randrange(0, 30)
    elif name == "uniform":
        a = (-real(), real())
    elif name == "triangular":
        lo, w = -real(), real()
        a = (lo, lo + w) + g.choice([(), (lo + w * g.random(),)])
    elif name in ("expovariate", "paretovariate"):
        a = (real(),)
    elif name in ("gauss", "normalvariate", "lognormvariate"):
        a = (g.uniform(-9, 9), g.uniform(0, 5))
    elif name == "binomialvariate":
        a = (g.choice([g.randrange(0, 40), g.randrange(0, 5000), g.randrange(1, 2**50)]), g.choice([g.random(), g.uniform(0, 0.01), 1 - g.uniform(0, 0.01)]))
        if a[0] > 5000 and a[1] * a[0] < 10:
            a = (a[0], 0.3)
    else:
        a = (real(), real())
    return name, a, k


r = random.Random(1)
h = 0
for i in range(6000):
    if i % 40 == 0:
        r.seed(g.choice([i, -i, i / 7, str(i), str(i).encode()]), g.choice([1, 2]))
    name, a, k = draw()
    got = outcome(shuffled, r, *a) if name == "shuffle" else outcome(getattr(r, name), *a, **k)
    line = f"{i} {name} {show(a)} {show(k)} {got} {state(r)}"
    if VERBOSE:
        print(line)
    h = crc(line, h)
    if i % 25 == 24:
        print(i, f"{h:08x}")
