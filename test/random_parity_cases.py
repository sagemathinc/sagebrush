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
