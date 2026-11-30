# functools, collections and datetime as CPython 3.14's (two audits' findings): reduce pulling its iterator with
# next() alone and taking function and iterable by position only; lru_cache reading typed once, hashing a key once,
# checking its function and maxsize, reporting maxsize as an int; a defaultdict on the right of | keeping its type
# and factory; a deque subclass's copy, + and * made by its type; deque's maxlen a Py_ssize_t; an OrderedDict's
# iterators seeing a key moved; ISO offsets with a fraction of a second.  Values
# and exception types compared with CPython line for line by stdlib-iter-fidelity.test.ts
import functools
from functools import reduce, lru_cache
from collections import defaultdict, deque, OrderedDict
from datetime import time, datetime, timezone
import operator
import warnings


def show(label, f):
    try:
        r = f()
        r = f"{type(r).__name__} {r!r}"
    except BaseException as e:
        r = "!! " + type(e).__name__
    print(f"{label} | {r}")


class Reiter:
    def __init__(self, items, second):
        self.items, self.second, self.log = list(items), second, []

    def __iter__(self):
        self.log.append("iter")
        return self if len(self.log) == 1 else iter(self.second)

    def __next__(self):
        self.log.append("next")
        if not self.items:
            raise StopIteration
        return self.items.pop(0)


# reduce
src = Reiter([2], [5])
show("reduce over a reiterating source", lambda: (reduce(operator.add, src, 0), src.log))
src = Reiter([2, 3], [5])
show("reduce without an initial over a reiterating source", lambda: (reduce(operator.add, src), src.log))
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always")
    show("reduce(sequence=)", lambda: reduce(int, sequence=[3]))
    show("reduce(function=, iterable=)", lambda: reduce(function=int, iterable=[3]))
    show("reduce(initial=)", lambda: reduce(operator.add, [1, 2], initial=5))
    show("reduce warnings", lambda: len(w))
for args in ((), (int,), (int, None), (int, []), (int, [], 0), (int, [7]), (operator.mul, range(1, 6)), (operator.add, "abc", "")):
    show(f"reduce{args!r}", lambda: reduce(*args))
show("reduce(None, [1, 2])", lambda: reduce(None, [1, 2]))


# lru_cache: typed read once
class Flag:
    def __init__(self):
        self.v = True

    def __bool__(self):
        return self.v


flag = Flag()
f = lru_cache(typed=flag)(lambda x: type(x).__name__)
flag.v = False
show("lru_cache typed read once", lambda: (f(1.0), f(True), f(1), f.cache_info()))
show("lru_cache typed in cache_parameters", lambda: f.cache_parameters()["typed"] is flag)


# a key hashed once
class Key:
    def __init__(self, v):
        self.v = v
        self.hashes = 0

    def __hash__(self):
        self.hashes += 1
        if self.hashes > 1:
            raise ValueError("second hash")
        return hash(self.v)

    def __eq__(self, o):
        return isinstance(o, Key) and o.v == self.v


for size in (2, None, 1):
    g = lru_cache(size)(lambda k: 7)
    k = Key(1)
    show(f"lru_cache({size}) a key hashed once", lambda: (g(k), k.hashes))
    show(f"lru_cache({size}) a second key", lambda: (g(Key(2)), g.cache_info()))
g = lru_cache(1)(lambda *a, **kw: len(a) + len(kw))
show("lru_cache eviction", lambda: (g(Key(3)), g(Key(4)), g(Key(5), x=1), g.cache_info()))
for m in (2**63, 2**63 - 1, -1, -2**70, 0, True, False, None):
    show(f"lru_cache({m!r})(int).cache_info()", lambda: tuple(lru_cache(m)(int).cache_info()))
    show(f"lru_cache({m!r}) maxsize type", lambda: type(lru_cache(m)(int).cache_info().maxsize).__name__)
    show(f"lru_cache({m!r}) parameters", lambda: lru_cache(m)(int).cache_parameters())
for fn in (0, None, "s", [1]):
    show(f"lru_cache()({fn!r})", lambda: tuple(lru_cache()(fn).cache_info()))
show("lru_cache(1.5)", lambda: lru_cache(1.5))
show("lru_cache(int) direct", lambda: (lru_cache(int)(3), lru_cache(int).cache_info()))
h = lru_cache(2)(lambda x: x * 2)
show("lru_cache hits and misses", lambda: ([h(1), h(2), h(1), h(3), h(2), h(1)], h.cache_info()))
show("lru_cache unhashable", lambda: lru_cache()(int)([]))
t = lru_cache(typed=True)(lambda x: type(x).__name__)
show("lru_cache typed True", lambda: (t(1), t(1.0), t(True), t.cache_info()))
show("cache", lambda: (lambda c: (c(2), c(2), c.cache_info()))(functools.cache(lambda x: x + 1)))

# defaultdict on the right of |
show("{} | defaultdict", lambda: {} | defaultdict(list, {"a": 1}))
show("dict | defaultdict", lambda: {"b": 2, "a": 0} | defaultdict(list, {"a": 1}))
show("defaultdict | dict", lambda: defaultdict(list, {"a": 1}) | {"b": 2})
show("defaultdict | defaultdict", lambda: defaultdict(list, {"a": 1}) | defaultdict(set, {"b": 2}))
show("{} | defaultdict factory", lambda: ({} | defaultdict(list)).default_factory)


class DD(defaultdict):
    pass


show("dict | DD", lambda: type({"x": 1} | DD(int)).__name__)
show("dict | DD values", lambda: ({"x": 1} | DD(int, {"y": 2}))["z"])
show("[] | defaultdict", lambda: [] | defaultdict(list))
d = {"a": 1}
d |= defaultdict(list, {"b": 2})
show("dict |= defaultdict", lambda: d)


# a deque subclass's copy, +, *
class D(deque):
    pass


class DInit(deque):
    def __init__(self, it=(), maxlen=None, *, extra=None):
        super().__init__(it, maxlen)
        self.extra = extra


for mk in (lambda: D([1, 2], maxlen=3), lambda: D([1, 2]), lambda: deque([1], 2), lambda: DInit([1, 2], 3)):
    d = mk()
    show(f"{type(d).__name__} copy", lambda: (type(d.copy()).__name__, d.copy(), d.copy().maxlen))
    show(f"{type(d).__name__} __copy__", lambda: type(d.__copy__()).__name__)
    show(f"{type(d).__name__} +", lambda: (type(d + d).__name__, d + d))
    show(f"{type(d).__name__} *", lambda: (type(d * 2).__name__, d * 2, (d * 2).maxlen))
    show(f"{type(d).__name__} rmul", lambda: (type(2 * d).__name__, 2 * d))
    show(f"{type(d).__name__} * 0", lambda: (type(d * 0).__name__, d * 0))
    import copy
    show(f"{type(d).__name__} copy.copy", lambda: (type(copy.copy(d)).__name__, copy.copy(d)))
for m in (2**100, -(2**100), 2**63, 2**63 - 1, -1, 0, 1.0, True, None, "2"):
    show(f"deque([], {m!r})", lambda: deque([], m).maxlen)

# an OrderedDict's iterators and a moved key
for label, act, rev in (("move a to the end", lambda o: o.move_to_end("a"), False), ("move c to the end", lambda o: o.move_to_end("c"), False),
                        ("move b to the front", lambda o: o.move_to_end("b", last=False), False), ("move a to the front", lambda o: o.move_to_end("a", last=False), False),
                        ("set b", lambda o: o.__setitem__("b", 5), False), ("add d", lambda o: o.__setitem__("d", 1), False),
                        ("delete c", lambda o: o.__delitem__("c"), False), ("move c to the end, reversed", lambda o: o.move_to_end("c"), True),
                        ("move a to the front, reversed", lambda o: o.move_to_end("a", last=False), True),
                        ("move b to the end, reversed", lambda o: o.move_to_end("b"), True), ("pop b", lambda o: o.pop("b"), False),
                        ("popitem", lambda o: o.popitem(), False), ("clear", lambda o: o.clear(), False)):
    o = OrderedDict.fromkeys("abc")
    it = reversed(o) if rev else iter(o)
    first = next(it)
    act(o)
    out = []
    for _ in range(3):
        try:
            out.append(next(it))
        except BaseException as e:
            out.append("!" + type(e).__name__)
    show(f"OrderedDict iteration, {label}", lambda: (first, out, list(o)))
o = OrderedDict.fromkeys("abc")
show("OrderedDict move_to_end missing", lambda: o.move_to_end("z"))
show("OrderedDict move_to_end empty", lambda: OrderedDict().move_to_end("z"))
show("OrderedDict move_to_end equal key", lambda: (o.move_to_end("c"), list(o), o.move_to_end("a", False), list(o)))
show("OrderedDict vars", lambda: vars(OrderedDict(a=1)))
show("OrderedDict iter type", lambda: type(iter(o)).__name__)
show("OrderedDict list and reversed", lambda: (list(o), list(reversed(o)), list(o.items()), list(o.keys()), list(o.values())))


class OD(OrderedDict):
    pass


show("OrderedDict subclass", lambda: (OD(a=1, b=2), vars(OD(a=1)), list(reversed(OD(a=1, b=2)))))
import copy
o = OrderedDict(a=1, b=2)
o.move_to_end("a")
show("OrderedDict copy after a move", lambda: (copy.copy(o), copy.deepcopy(o), o.copy(), vars(copy.copy(o))))
import pickle
show("OrderedDict pickle after a move", lambda: pickle.loads(pickle.dumps(o)))

# ISO offsets with a fraction of a second (CPython 3.14.10's: a nonzero fraction is not UTC)
for s in ("00:00+00:00:00.1", "00:00+00:00:01.5", "00:00-00:00:00.000001", "00:00+01:00:00.1", "12:00+00:00:00.0", "00:00+00:00:00.100000",
          "00:00+00:00", "00:00Z", "00:00-00:30:00.5", "00:00+000000.25"):
    show(f"time.fromisoformat({s!r})", lambda: (time.fromisoformat(s).utcoffset(), time.fromisoformat(s).tzinfo is timezone.utc))
    show(f"datetime.fromisoformat('2020-01-01T' + {s!r})", lambda: datetime.fromisoformat("2020-01-01T" + s).utcoffset())
d = D([1])
d.append(d)
show("deque subclass containing itself", lambda: repr(d))
show("deque subclass repr", lambda: (repr(D()), repr(D([D([1])], 4)), repr(deque([D()]))))
# OrderedDict views see a moved key too, both ways
for view in ("keys", "values", "items"):
    for rev in (False, True):
        o = OrderedDict.fromkeys("abc")
        v = getattr(o, view)()
        it = reversed(v) if rev else iter(v)
        first = next(it)
        o.move_to_end("b", last=rev)
        out = []
        for _ in range(3):
            try:
                out.append(next(it))
            except BaseException as e:
                out.append("!" + type(e).__name__)
        show(f"OrderedDict {view}() {'reversed' if rev else 'forward'}, a key moved", lambda: (first, out))
o = OrderedDict([(1, "a"), (2, "b")])
o.move_to_end(1.0)
show("move_to_end(1.0) keeps the key 1", lambda: (list(o), [type(k).__name__ for k in o]))
o = OrderedDict([(1, "a"), (2, "b"), (3, "c")])
o.move_to_end(3.0, last=False)
show("move_to_end(3.0, last=False) keeps the key 3", lambda: (list(o), [type(k).__name__ for k in o]))
o = OrderedDict.fromkeys("abc")
show("OrderedDict views", lambda: (list(o.keys()), list(o.values()), list(o.items()), list(reversed(o.items())), o.keys() == {"a", "b", "c"}, len(o.items()), ("a", None) in o.items()))


# int subclass sizes read by value, never by __int__
class I9(int):
    def __int__(self):
        return 9


show("deque maxlen I9(2)", lambda: (lambda d: (d.maxlen, list(d)))(deque(range(4), I9(2))))
show("lru_cache(I9(2)) maxsize", lambda: lru_cache(I9(2))(int).cache_info().maxsize)


# deque + and defaultdict | without a subclass's own extend and update
class DE(deque):
    def extend(self, it):
        raise ValueError("extend")


class DU(defaultdict):
    def update(self, *a, **k):
        raise ValueError("update")


show("DE([1]) + deque([2])", lambda: DE([1]) + deque([2]))
show("{'a': 1} | DU(int, b=2)", lambda: (lambda r: (type(r).__name__, dict(r), r.default_factory))({"a": 1} | DU(int, b=2)))


def pulls(it, k):
    out = []
    for _ in range(k):
        try:
            out.append(repr(next(it)))
        except BaseException as e:
            out.append("!" + type(e).__name__)
    return out


# OrderedDict views see a key moved before their first pull, both ways
for view in ("keys", "values", "items"):
    for rev in (False, True):
        o = OrderedDict.fromkeys("abc")
        v = getattr(o, view)()
        it = reversed(v) if rev else iter(v)
        o.move_to_end("b", last=rev)
        show(f"OrderedDict {view}() {'reversed' if rev else 'forward'}, a key moved before a pull", lambda: pulls(it, 2))


# move_to_end and the views read the dict itself, never a subclass's __contains__ or __getitem__
class ODNoContains(OrderedDict):
    def __contains__(self, key):
        return False


class OD99(OrderedDict):
    def __getitem__(self, key):
        return 99


o = ODNoContains.fromkeys("abc")
show("move_to_end past a subclass's __contains__", lambda: (o.move_to_end("a"), list(o)))
o = OD99(a=1, b=2)
show("OrderedDict views past a subclass's __getitem__", lambda: (list(o.values()), list(o.items()), list(reversed(o.values())), list(reversed(o.items()))))


# deque *: the count read before the copy is made; repr by iterating, a subclass's __iter__ too
log = []


class DLog(deque):
    def __init__(self, *a):
        log.append("init")
        super().__init__(*a)


class Two:
    def __index__(self):
        log.append("index")
        return 2


d = DLog([1])
log = []
show("deque subclass * order", lambda: (d * Two(), log))
log = []
show("deque subclass rmul order", lambda: (Two() * d, log))
show("deque * non-int", lambda: deque([1]) * 1.5)
show("deque * huge", lambda: deque([1]) * 2**64)


class DIter(deque):
    def __iter__(self):
        return iter([8, 9])


show("deque subclass repr by its __iter__", lambda: (repr(DIter([1, 2])), repr(DIter([1], 3))))


# an OrderedDict's iterators, its views' too, have no length hint: length_hint() is 0, before and after a pull
def hints(make):
    o = OrderedDict(a=1, b=2)
    it = make(o)
    before = operator.length_hint(it)
    next(it)
    return before, operator.length_hint(it)


for label, make in (("iter", iter), ("reversed", reversed), ("keys", lambda o: iter(o.keys())), ("values", lambda o: iter(o.values())),
                    ("items", lambda o: iter(o.items())), ("reversed items", lambda o: reversed(o.items()))):
    show(f"OrderedDict {label} iterator length_hint", lambda: hints(make))


# move_to_end: one lookup in the dict, the entry found compared with the end one by identity (no other key's __eq__),
# last read once, the mutation count kept past a subclass's __setattr__
class RaisingEq:
    def __init__(self, h):
        self.h = h

    def __hash__(self):
        return self.h

    def __eq__(self, other):
        raise ValueError("eq")


def move_raising_eq(last):
    a, b = RaisingEq(1), RaisingEq(2)
    o = OrderedDict([(a, "a"), (b, "b")])
    show(f"move_to_end past a raising __eq__, last={last}", lambda: (o.move_to_end(a if last else b, last), list(o.values())))
    show(f"move_to_end past a raising __eq__ at that end, last={last}", lambda: (o.move_to_end(a if last else b, last), list(o.values())))


move_raising_eq(True)
move_raising_eq(False)


class Flip:
    calls = 0

    def __bool__(self):
        Flip.calls += 1
        return Flip.calls == 1


def flip_move():
    o = OrderedDict.fromkeys("abc")
    Flip.calls = 0
    o.move_to_end("b", Flip())
    return "".join(o), Flip.calls


show("move_to_end reads last once", flip_move)


class NoSetattr(OrderedDict):
    def __setattr__(self, name, value):
        raise AttributeError(name)


def move_no_setattr():
    o = NoSetattr(a=1, b=2)
    it = iter(o)
    r = o.move_to_end("a")
    return r, pulls(it, 1), list(o)


show("move_to_end past a subclass's __setattr__", move_no_setattr)


def move_at_end():
    o = OrderedDict.fromkeys("abc")
    it = iter(o)
    o.move_to_end("c")
    o.move_to_end("a", last=False)
    return pulls(it, 4)


show("move_to_end of a key at that end already: no mutation", move_at_end)
show("move_to_end of a missing key", lambda: OrderedDict(a=1).move_to_end("z"))
show("move_to_end of an unhashable key", lambda: OrderedDict(a=1).move_to_end([]))
show("move_to_end of an unhashable key, empty", lambda: OrderedDict().move_to_end([]))
show("move_to_end(1.0) keeps the key 1, front", lambda: (lambda o: (o.move_to_end(1.0, False), list(o)))(OrderedDict([(2, "b"), (1, "a")])))


# OrderedDict views: size and membership the dict's own, past a subclass's __contains__, __getitem__ and __len__
class ODHooks(OrderedDict):
    def __contains__(self, key):
        return False

    def __getitem__(self, key):
        return 99

    def __len__(self):
        return 99


o = ODHooks(a=1, b=2)
show("OrderedDict views past subclass hooks", lambda: ("a" in o.keys(), "z" in o.keys(), ("a", 1) in o.items(), ("a", 2) in o.items(),
                                                       1 in o.values(), 99 in o.values(), len(o.keys()), len(o.values()), len(o.items())))


# move_to_end: the dict's one lookup, so a key its own __eq__ deletes is not found (KeyError), and the end compared as
# it is after the key's __hash__ ran
class Alias:
    def __init__(self, d=None):
        self.d = d

    def __hash__(self):
        return 7

    def __eq__(self, other):
        if self.d is not None:
            del self.d[self]
            self.d = None
            return True
        return NotImplemented


def move_deleted(last):
    stored = Alias()
    o = OrderedDict([(stored, 1), ("b", 2)])
    stored.d = o
    show(f"move_to_end of a key its __eq__ deletes, last={last}", lambda: o.move_to_end(Alias(), last))
    return len(o), list(o), stored in o


show("move_to_end of a key its __eq__ deletes: after", lambda: (move_deleted(True), move_deleted(False)))


class HashMoves(str):
    od = None

    def __hash__(self):
        if HashMoves.od is not None:
            o, HashMoves.od = HashMoves.od, None
            o.move_to_end("a")
        return str.__hash__(self)

    def __eq__(self, other):
        return str.__eq__(self, other)


def move_hash_moves():
    o = OrderedDict.fromkeys("abc")
    HashMoves.od = o
    o.move_to_end(HashMoves("c"))
    return "".join(o)


show("move_to_end: the end as it is after the key's __hash__", move_hash_moves)


# values() membership: the values iterated in order, as they are when reached, each compared with ==
class SetsB:
    def __eq__(self, other):
        o["b"] = 99
        return False


o = OrderedDict(a=SetsB(), b=2)
show("OrderedDict values membership reads each value when reached", lambda: (2 in o.values(), 99 in o.values()))


# this module's own move_to_end without the runtime (as CPython runs it in some tests): the same moves, no unrelated
# key compared, the exact end key not looked up
def module_od():
    try:
        import _pyjs_types  # noqa: F401
        return OrderedDict
    except ImportError:
        import importlib.util
        import os
        spec = importlib.util.spec_from_file_location("_lib_collections", os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib", "collections", "__init__.py"))
        mod = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(mod)
        return mod.OrderedDict


def module_moves():
    OD = module_od()
    a, b = RaisingEq(1), RaisingEq(2)
    o = OD([(a, "a"), (b, "b")])
    out = []
    for args in ((b,), (a, False), (a,), (b, False), (b,)):
        try:
            out.append((o.move_to_end(*args), list(o.values())))
        except BaseException as e:
            out.append(type(e).__name__)
    o = OD([(2, "b"), (1, "a")])
    o.move_to_end(1.0, False)
    o.move_to_end(2.0)
    it = iter(o)
    o.move_to_end(2)
    return out, list(o), pulls(it, 1)


show("move_to_end of this module without the runtime", module_moves)
