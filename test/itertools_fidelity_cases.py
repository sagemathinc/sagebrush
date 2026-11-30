# itertools as CPython 3.14's C module (two audits' itertools findings): every iterator an object of a type named
# as CPython's, its arguments read when it is made, positional-only ones refusing keywords, no pickling or copying
# (but tee's), each source's iterator taken once and pulled with next() after, groupby's state after a key error
# and its stale groups, count by + in its two modes, tee copying a tee, reading its count through the type,
# refusing a reentrant read, product making one result at a time, islice's argument checks and its index errors
# cleared, batched's strict read when it is made, chain.from_iterable running no __init__.  Values and exception
# types compared with CPython line for line by itertools-fidelity.test.ts
import itertools
from itertools import *
import copy


def show(label, f):
    try:
        r = f()
        r = f"{type(r).__name__} {r!r}"
    except BaseException as e:
        r = "!! " + type(e).__name__
    print(f"{label} | {r}")


def pulls(it, k):
    out = []
    for _ in range(k):
        try:
            out.append(repr(next(it)))
        except BaseException as e:
            out.append("!" + type(e).__name__)
    return out


# the types: isinstance, names, modules, copying and pickling refused, tee's copy kept
makers = {
    "accumulate": lambda: accumulate([1, 2]), "batched": lambda: batched([1, 2], 1), "chain": lambda: chain([1]),
    "combinations": lambda: combinations([1, 2], 1), "combinations_with_replacement": lambda: combinations_with_replacement([1], 1),
    "compress": lambda: compress([1], [1]), "count": lambda: count(), "cycle": lambda: cycle([1]),
    "dropwhile": lambda: dropwhile(bool, [1]), "filterfalse": lambda: filterfalse(None, [0]), "groupby": lambda: groupby([1]),
    "islice": lambda: islice([1], 1), "pairwise": lambda: pairwise([1, 2]), "permutations": lambda: permutations([1]),
    "product": lambda: product([1]), "repeat": lambda: repeat(1, 2), "starmap": lambda: starmap(pow, [(2, 3)]),
    "takewhile": lambda: takewhile(bool, [1]), "zip_longest": lambda: zip_longest([1]),
}
# (count, groupby, islice, zip_longest, product, permutations, the combinations, pairwise and batched are public
# functions still, as the recorded Core API has them: their isinstance and subclassing wait for its change)
FUNCS = {"batched", "combinations", "combinations_with_replacement", "count", "groupby", "islice", "pairwise", "permutations", "product", "zip_longest"}
for name, mk in makers.items():
    t = getattr(itertools, name)
    if name not in FUNCS:
        show(f"{name} isinstance", lambda: isinstance(mk(), t))
    show(f"{name} type", lambda: (type(mk()).__name__, type(mk()).__module__))
    show(f"{name} copy", lambda: type(copy.copy(mk())).__name__)
    show(f"{name} deepcopy", lambda: type(copy.deepcopy(mk())).__name__)
    show(f"{name} reduce", lambda: mk().__reduce__())
    show(f"{name} iter is self", lambda: iter(mk()) is mk() or (lambda o: iter(o) is o)(mk()))
show("tee copy", lambda: (lambda a: (type(copy.copy(a)).__name__, next(copy.copy(a))))(tee([5, 6])[0]))
show("type(tee) name", lambda: (type(tee([1])[0]).__name__, type(tee([1])[0]).__module__))
show("groupby grouper name", lambda: type(next(groupby([1]))[1]).__name__)

# positional-only arguments refuse keywords; the others take them
for label, f in (
    ("cycle(iterable=)", lambda: list(cycle(iterable=[]))),
    ("dropwhile(predicate=)", lambda: dropwhile(predicate=bool, iterable=[])),
    ("filterfalse(function=)", lambda: filterfalse(function=None, iterable=[])),
    ("takewhile(predicate=)", lambda: takewhile(predicate=bool, iterable=[])),
    ("starmap(function=)", lambda: starmap(function=pow, iterable=[])),
    ("chain(x=)", lambda: chain(x=[])),
    ("islice(iterable=)", lambda: islice(iterable=[], stop=1)),
    ("accumulate(iterable=, func=, initial=)", lambda: list(accumulate(iterable=[1, 2], func=max, initial=0))),
    ("batched(iterable=, n=, strict=)", lambda: list(batched(iterable="abc", n=2, strict=False))),
    ("combinations(iterable=, r=)", lambda: list(combinations(iterable="abc", r=2))),
    ("combinations_with_replacement(iterable=, r=)", lambda: list(combinations_with_replacement(iterable="ab", r=2))),
    ("compress(data=, selectors=)", lambda: list(compress(data="abc", selectors=[1, 0, 1]))),
    ("count(start=, step=)", lambda: pulls(count(start=2, step=3), 2)),
    ("groupby(iterable=, key=)", lambda: [k for k, g in groupby(iterable="aab", key=str.upper)]),
    ("permutations(iterable=, r=)", lambda: list(permutations(iterable="ab", r=1))),
    ("product(repeat=)", lambda: list(product("ab", repeat=2))),
    ("zip_longest(fillvalue=)", lambda: list(zip_longest("ab", "c", fillvalue="-"))),
    ("chain.from_iterable(iterable=)", lambda: list(chain.from_iterable(iterable=["ab"]))),
):
    show(label, f)


# a source counting its protocol calls; its second __iter__ another iterator, or an error
class Source:
    def __init__(self, items, second=None):
        self.items = list(items)
        self.log = []
        self.second = second

    def __iter__(self):
        self.log.append("iter")
        if len(self.log) > 1 and self.second is not None:
            if isinstance(self.second, BaseException):
                raise self.second
            return iter(self.second)
        return self

    def __next__(self):
        self.log.append("next")
        if not self.items:
            raise StopIteration
        return self.items.pop(0)


for name, f in (
    ("pairwise", lambda s: list(pairwise(s))),
    ("batched", lambda s: list(batched(s, 2))),
    ("groupby", lambda s: [(k, list(g)) for k, g in groupby(s)]),
    ("islice", lambda s: list(islice(s, 1, None))),
    ("zip_longest", lambda s: list(zip_longest(s, "ab"))),
    ("cycle", lambda s: list(islice(cycle(s), 5))),
    ("accumulate", lambda s: list(accumulate(s))),
    ("chain", lambda s: list(chain(s, s))),
    ("compress", lambda s: list(compress(s, [1, 1, 1]))),
    ("starmap", lambda s: list(starmap(lambda x: -x, ((v,) for v in s)))),
    ("product", lambda s: list(product(s))),
    ("tee", lambda s: [list(t) for t in tee(s)]),
    ("tee 1", lambda s: [list(t) for t in tee(s, 1)]),
    ("tee len", lambda s: len(tee(s))),
    ("dropwhile", lambda s: list(dropwhile(lambda x: x < 2, s))),
    ("filterfalse", lambda s: list(filterfalse(None, s))),
    ("takewhile", lambda s: list(takewhile(bool, s))),
):
    src = Source([2, 3, 4], second=[5, 6])
    show(f"{name} over a reiterating source", lambda: (f(src), src.log))
    src = Source([2, 3], second=ValueError("second iter"))
    show(f"{name} over a source refusing a second iter", lambda: (f(src), src.log))

# groupby: a key error consumes its value; the next pull goes on; a shared NaN one group; stale groups empty
# (distinct NaNs as distinct objects wait for float identity, the core hashing and comparison change)
def raising_key(x):
    if x == 0:
        raise ValueError("key")
    return x


g = groupby([0, 1, 1, 2], key=raising_key)
show("groupby after a key error", lambda: [pulls(g, 1), [(k, list(v)) for k, v in g]])
nan = float("nan")
show("groupby keyed NaNs", lambda: [len(list(v)) for k, v in groupby([1, 2, 3], key=lambda x: nan)])
g = groupby("aabbc")
k1, g1 = next(g)
k2, g2 = next(g)
show("groupby stale group", lambda: (list(g1), list(g2), [k for k, _ in g]))
g = groupby("aab")
k1, g1 = next(g)
show("groupby group partly read, then the next", lambda: (next(g1), next(g)[0], list(g1)))
g = groupby([1, 1, 2])
k1, g1 = next(g)
show("groupby group read, then next group", lambda: (list(g1), next(g)[0], list(g1)))
g = groupby([1, 1, 2, 1, 1])
k1, g1 = next(g)
k2, g2 = next(g)
k3, g3 = next(g)
show("groupby stale group whose key comes back", lambda: (list(g1), list(g2), list(g3)))
g = groupby([1, "x", 1, 2], key=lambda v: v + 0)
k1, g1 = next(g)
show("groupby a key error inside a group, then on", lambda: (pulls(g1, 3), [(k, list(v)) for k, v in g]))


class Eq:
    def __init__(self, v, log):
        self.v, self.log = v, log

    def __eq__(self, o):
        self.log.append((self.v, o.v))
        return self.v == o.v

    __hash__ = None


log = []
show("groupby comparisons", lambda: ([len(list(v)) for k, v in groupby([Eq(1, log), Eq(1, log), Eq(2, log)])], log))


class BadEq:
    def __eq__(self, o):
        raise KeyError("eq")


g = groupby([BadEq(), BadEq(), 3])
show("groupby a raising ==", lambda: (pulls(g, 3)[0][:9], pulls(g, 2)))
g = groupby(iter([1, 2]), key=lambda x: 1 / (x - 1))
show("groupby a ZeroDivisionError key, then on", lambda: [p[:5] for p in pulls(g, 3)])


# count: + and never +=, its two modes, its state kept on an error
class Num:
    def __init__(self, v):
        self.v = v

    def __float__(self):
        return float(self.v)

    def __add__(self, o):
        return 7

    def __iadd__(self, o):
        return 8

    def __repr__(self):
        return "Num(%r)" % self.v


class BadAdd(Num):
    def __add__(self, o):
        raise ValueError("add")


class IntAdd(int):
    def __add__(self, o):
        return 70


show("count of a number with __add__ and __iadd__", lambda: pulls(count(Num(1)), 3))
show("count of a number whose + raises", lambda: pulls(count(BadAdd(1)), 3))
show("count by a step whose + raises", lambda: pulls(count(1.5, BadAdd(0)), 3))
for args in ((), (False,), (True,), (True, 2), (False, 1.0), (True, True), (1, True), (2**63 - 2,), (IntAdd(5),), (IntAdd(5), 2),
             (5, IntAdd(1)), (1.5,), (1.5, 1), (1, 0.5), (1j,), (1, 1j), (2, -1), (0, 2**70), (Num(2), 1)):
    show(f"count{args!r}", lambda: (pulls(count(*args), 3), repr(count(*args))))
    c = count(*args)
    next(c)
    show(f"count{args!r} after one pull", lambda: repr(c))
for args in (("a",), (1, "b"), (None,), ([],)):
    show(f"count{args!r}", lambda: count(*args))


# tee: a tee's tee is a copy; its count through the type's __index__; huge counts; reentrancy
a = tee(range(3), 1)[0]
b = tee(a, 1)[0]
show("tee of a tee", lambda: (a is b, next(a), next(b), next(a), next(b)))
a = tee(range(3), 1)[0]
next(a)
bs = tee(a, 2)
show("tee of an advanced tee", lambda: (list(bs[0]), list(bs[1]), list(a)))


class Idx:
    def __index__(self):
        return 1


n = Idx()
n.__index__ = lambda: 2
show("tee count through the type", lambda: len(tee([], n)))
for k in (-1, 0, 3, -2**63, -2**63 - 1, 2**63, True, 2.0, "2", None):
    show(f"tee count {k!r}", lambda: len(tee([], k)))


class Reenter:
    def __init__(self):
        self.calls = 0
        self.sibling = None

    def __iter__(self):
        return self

    def __next__(self):
        self.calls += 1
        if self.calls == 1:
            return next(self.sibling)
        return self.calls


r = Reenter()
t1, t2 = tee(r)
r.sibling = t2
show("tee reentrant read", lambda: (pulls(t1, 2), pulls(t2, 2)))


class Flaky:
    def __init__(self):
        self.n = 0

    def __iter__(self):
        return self

    def __next__(self):
        self.n += 1
        if self.n == 2:
            raise KeyError("flaky")
        if self.n > 4:
            raise StopIteration
        return self.n


t1, t2 = tee(Flaky())
show("tee an error from the source", lambda: (pulls(t1, 5), pulls(t2, 5)))

# product: one result at a time
show("product of 20 pairs, first", lambda: len(next(product(range(2), repeat=20))))
p = product(range(2048), repeat=2)
show("product 2048 squared, first", lambda: (next(p), next(p)))
for args, kw in ((("ab", "cd"), {}), (("ab",), {"repeat": 2}), ((), {}), (("ab", ""), {}), (("", "ab"), {}), (("abc",), {"repeat": 0}),
                 ((range(3), "x", [1, 2]), {}), (("ab",), {"repeat": -1}), (("ab",), {"repeat": 2.0}), (("ab",), {"repeat": 2**63})):
    show(f"product{args!r} {kw!r}", lambda: list(product(*args, **kw)))

# islice: argument checks, the index errors cleared, an error from the source ends it


class Interrupt:
    def __index__(self):
        raise KeyboardInterrupt("index")

    def __repr__(self):
        return "Interrupt()"


for args in ((1,), (None,), (-1,), (-2,), (-2**63,), (2**63,), (Interrupt(),), (1.5,), (0, 1), (1, -1), (-1, 2), (Interrupt(), 2),
             (1, Interrupt()), (1, 2, Interrupt()), (1, 2, 0), (1, 2, -1), (1, 2, 2**63), (1, 2, None), (None, 2), (None, None, None),
             (0, 1, 2, 3)):
    show(f"islice{args!r}", lambda: list(islice(range(5), *args)))
show("islice()", lambda: islice([]))
it = islice(Flaky(), 4)
show("islice an error ends it", lambda: pulls(it, 3))
it = islice(Flaky(), 0, None, 2)
show("islice an error while skipping ends it", lambda: pulls(it, 3))

# batched: strict read when made, an error ends it, the partial batch dropped


class BadBool:
    def __bool__(self):
        raise ValueError("strict")


show("batched strict raising", lambda: bool(batched([], 1, strict=BadBool())))
show("batched strict truthy", lambda: list(batched("abc", 2, strict=[1])))
show("batched strict, short", lambda: list(batched("abc", 2, strict=True)))
it = batched(Flaky(), 2)
show("batched an error ends it", lambda: pulls(it, 3))
for n in (0, -1, 2**63, 1.0, True):
    show(f"batched n {n!r}", lambda: list(batched("ab", n)))
b = batched("abc", 2, strict=True)
show("batched strict after the error", lambda: pulls(b, 3))

# pairwise and zip_longest: an error ends them
it = pairwise(Flaky())
show("pairwise an error ends it", lambda: pulls(it, 3))
it = zip_longest(Flaky(), "abcdef")
show("zip_longest an error ends it", lambda: pulls(it, 3))
it = zip_longest("a", Flaky())
show("zip_longest an error in the second", lambda: pulls(it, 3))
show("zip_longest none", lambda: list(zip_longest()))

# the iterators that keep their state across an error
for name, mk in (("cycle", lambda: cycle(Flaky())), ("chain", lambda: chain(Flaky(), "z")), ("accumulate", lambda: accumulate(Flaky())),
                 ("compress", lambda: compress(Flaky(), repeat(1))), ("dropwhile", lambda: dropwhile(lambda x: x < 3, Flaky())),
                 ("takewhile", lambda: takewhile(lambda x: x < 4, Flaky())), ("filterfalse", lambda: filterfalse(lambda x: x == 3, Flaky())),
                 ("starmap", lambda: starmap(lambda x: x, ((v,) for v in [1, 2]))), ("groupby", lambda: groupby(Flaky()))):
    it = mk()
    show(f"{name} across an error", lambda: [x if isinstance(x, str) else x for x in pulls(it, 6)] if name != "groupby" else [p[:8] for p in pulls(it, 6)])


# chain.from_iterable: no __init__ or __new__ of a subclass
class C(chain):
    def __init__(self, *a):
        raise ValueError("init")


class D(chain):
    def __new__(cls, *a):
        raise ValueError("new")


show("chain subclass from_iterable", lambda: (type(C.from_iterable([[1]])).__name__, list(C.from_iterable([[1]]))))
show("chain subclass with __new__ from_iterable", lambda: list(D.from_iterable([[1, 2]])))
show("chain subclass made", lambda: list(C([1])))
show("chain[int]", lambda: repr(chain[int]))


# subclasses: arguments in __new__, a subclass __init__ sees them
class Cy(cycle):
    def __init__(self, it, extra=None):
        self.extra = extra


show("cycle subclass with an extra argument", lambda: Cy([1], 2))
show("cycle subclass", lambda: (lambda c: (c.extra, next(c)))(Cy([1])))
for t, args in ((repeat, (1, 2)), (accumulate, ([1, 2],)), (compress, ("ab", [0, 1])), (starmap, (pow, [(2, 5)])), (takewhile, (bool, [1, 0])),
                (dropwhile, (bool, [1, 0, 1])), (filterfalse, (None, [1, 0])), (cycle, ("ab",)), (chain, ("ab", "c"))):
    sub = type("S" + t.__name__, (t,), {})
    show(f"subclass of {t.__name__}", lambda: (type(sub(*args)).__name__, [x[0] if t is groupby else x for x in islice(sub(*args), 4)]))


# count of an int subclass's start past Py_ssize_t: by its own +
class BigI(int):
    def __add__(self, o):
        return 13


show("count of an int subclass past ssize", lambda: [(type(x).__name__, int(x)) for x in islice(count(BigI(2**63 + 2)), 3)])
show("count of an int subclass within ssize", lambda: [(type(x).__name__, int(x)) for x in islice(count(BigI(5)), 3)])
show("count from 2**63 - 1", lambda: list(islice(count(2**63 - 1), 3)))
show("count from -2**63 - 1", lambda: list(islice(count(-2**63 - 1), 3)))

# islice's argument order: start, then stop, then the step
log = []


class Logged:
    def __init__(self, name, v):
        self.name, self.v = name, v

    def __index__(self):
        log.append(self.name)
        if isinstance(self.v, BaseException):
            raise self.v
        return self.v

    def __repr__(self):
        return self.name


for args in ((Logged("start", -1), 5, Logged("step", 1)), (Logged("start", 1), Logged("stop", -1), Logged("step", 1)),
             (Logged("start", ValueError()), Logged("stop", 3), Logged("step", 1)), (Logged("start", 1), Logged("stop", 3), Logged("step", 0)),
             (Logged("start", 1), Logged("stop", KeyboardInterrupt()), Logged("step", 1)), (Logged("stop", KeyboardInterrupt()),)):
    log.clear()
    def go():
        try:
            return list(islice(range(5), *args))
        except ValueError as e:
            return ("ValueError", e.__context__)
    show(f"islice order {args!r}", lambda: (go(), list(log)))

# product and batched at the sizes CPython can't allocate
import sys
for args, kw in (([], {"repeat": sys.maxsize}), ([[1]], {"repeat": sys.maxsize}), ([[1], [2]], {"repeat": sys.maxsize // 2}), ([[]], {"repeat": 2**60})):
    show(f"product({len(args)} iterables, {kw})", lambda: type(product(*args, **kw)).__name__)
for n in (sys.maxsize, 2**60):
    def go():
        try:
            return next(batched([1], n))
        except MemoryError:
            return "MemoryError"
    show(f"next(batched([1], {n}))", go)
show("batched([1], sys.maxsize) made", lambda: type(batched([1], sys.maxsize)).__name__)


# count's int start and step read by value: no subclass's __int__ or __eq__
class I9(int):
    def __int__(self):
        return 9


class EqOne(int):
    def __eq__(self, other):
        return True

    __hash__ = int.__hash__


show("count of an int subclass with __int__", lambda: (pulls(count(I9(2)), 3), repr(count(I9(2)))))
show("count by an int subclass equal to everything", lambda: (pulls(count(2, EqOne(5)), 3), repr(count(2, EqOne(5)))))
show("count by an int subclass of value 1", lambda: (pulls(count(I9(2), EqOne(1)), 3), repr(count(2, EqOne(1)))))


# count at Py_ssize_t's top: on by + of its step, a subclass's __radd__ too, as CPython's slow mode
import sys


class RAdd(int):
    def __radd__(self, other):
        return -9


show("count from sys.maxsize by an int subclass with __radd__", lambda: (pulls(count(sys.maxsize, RAdd(1)), 3), repr(count(sys.maxsize, RAdd(1)))))
c = count(sys.maxsize - 1, RAdd(1))
show("count to sys.maxsize by an int subclass with __radd__", lambda: (pulls(c, 4), repr(c)))
c = count(sys.maxsize)
show("count past sys.maxsize", lambda: (pulls(c, 3), repr(c)))
