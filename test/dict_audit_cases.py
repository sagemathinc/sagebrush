# dict: a str key finds an equal str-subclass key, live values from vars(), o.__dict__ = d keeps d the instance's
# dict, popitem without hashing again, and %-formatting through a mapping's own __getitem__ (bytes keys for bytes
# formats). test/dict-audit.test.ts; the .out is CPython 3.14.10's.


def show(label, f):
    try:
        print(label, repr(f()))
    except Exception as e:
        print(label, type(e).__name__, e)


class M(dict):
    def __missing__(self, k):
        return "missing"


class S(str):
    def __hash__(self):
        return str.__hash__(self)

    def __eq__(self, o):
        return str.__eq__(self, o)


m = M()
m[S("x")] = 1
show("strsub missing", lambda: (m["x"], m.get("x"), "x" in m))
d = {S("x"): 1, "y": 2}
show("strsub get", lambda: (d.get("x"), d["x"], "x" in d, d.get("z")))
d["x"] = 3
show("strsub set", lambda: (len(d), [type(k).__name__ for k in d], d["x"]))
del d["x"]
show("strsub del", lambda: (len(d), list(d)))
d[S("a")] = 1
show("strsub pop", lambda: (d.pop("a"), d.pop("a", "gone"), d.setdefault("q", 9), d))


class C:
    pass


c = C()
c.x = 1
c.y = 1
i = iter(vars(c).values())
it = iter(vars(c).items())
c.x = 2
c.y = 3
show("vars values", lambda: list(i))
show("vars items", lambda: list(it))

# (o.__dict__ = d makes d the instance's dict, as CPython's: no copy)
class C:
    pass


def a1():
    c = C(); c.old = 0; d = {"x": 1}; c.__dict__ = d; d["y"] = 2; c.z = 3
    return d.popitem(), hasattr(c, "x"), hasattr(c, "y"), hasattr(c, "old"), vars(c) is d, c.__dict__ is d, sorted(d)
show("alias", a1)
def a2():
    c = C(); d = {"x": 1}; c.__dict__ = d; del c.x; return "x" in d, d
show("alias del", a2)
def a3():
    c = C(); d = vars(c); c.__dict__ = d; d["x"] = 3; return vars(c) is d, c.x
show("own dict", a3)
def a4():
    o = C(); o.x = 1; old = vars(o); it = iter(old.values()); o.__dict__ = {}; old['x'] = 2; return list(it), old, vars(o)
show("old dict iterator", a4)


log = []


class K:
    def __init__(self, fail=False):
        self.fail = fail

    def __hash__(self):
        log.append("hash")
        if self.fail and len(log) > 1:
            raise ValueError("second hash")
        return 7


d7 = {K(): 1}
show("popitem hashes", lambda: (d7.popitem()[1], log))
log.clear()
d8 = {K(True): 1}
show("popitem second hash", lambda: (d8.popitem()[1], len(d8), log))


class G(dict):
    def __getitem__(self, k):
        return "override"


show("% getitem", lambda: "%(x)s" % G(x="base"))
show("% missing", lambda: "%(x)s %(y)s" % M(y=1))
show("% plain", lambda: ("%(x)s" % {"x": 1}, "%(x)s" % {S("x"): "sub"}))
show("% plain miss", lambda: "%(x)s" % {})
show("bytes %", lambda: b"%(x)s" % {b"x": b"bytes", "x": b"text"})
show("bytes % miss", lambda: b"%(x)s" % {"x": b"text"})
show("bytearray %", lambda: bytearray(b"%(k)s") % {b"k": b"v"})


# A same-size mutation during iteration is implementation-defined (the language reference: it "may raise
# RuntimeError or fail to iterate over all entries"); here it ends, never yields a key twice, and raises only
# RuntimeError. A size change raises RuntimeError, as CPython's.
def same_size(view, step):
    d = {k: k for k in range(6)}
    seen, err = [], None
    try:
        for n, x in enumerate(view(d)):
            if n > 1000:
                break
            seen.append(x if not isinstance(x, tuple) else x[0])
            k = step(d, n)
            del d[k]
            d[100 + n] = n
    except RuntimeError as e:
        err = "RuntimeError"
    return len(seen) <= 1000, len(seen) == len(set(seen)), err in (None, "RuntimeError")


for vname, view in [("keys", lambda d: d), ("items", lambda d: d.items()), ("keys view", lambda d: d.keys()),
                    ("reversed", lambda d: reversed(d)), ("reversed items", lambda d: reversed(d.items()))]:
    for sname, step in [("first", lambda d, n: next(iter(d))), ("last", lambda d, n: next(reversed(d)))]:
        print("same size", vname, sname, same_size(view, step))


def size_change(f):
    d = {1: 1, 2: 2}
    try:
        for n, _ in enumerate(f(d)):
            d[n + 10] = 0
    except RuntimeError as e:
        return str(e)


print("size change", size_change(lambda d: d), size_change(lambda d: d.items()), size_change(lambda d: d.values()),
      size_change(lambda d: reversed(d)))


# An instance dict changed while it is iterated: a deleted attribute is passed over, an added one follows, a value
# stored over one is the one seen (as CPython's here); in every case no name twice, none deleted, at most a
# RuntimeError.
class O:
    pass


def attr_run(view, mut):
    o = O()
    o.a, o.b, o.c = 1, 2, 3
    out, err = [], None
    try:
        for n, x in enumerate(view(o.__dict__)):
            out.append(x)
            if n == 0:
                mut(o)
    except RuntimeError:
        err = "RuntimeError"
    return o, out, err


def del_b_add_d(o):
    del o.b
    o.d = 4


def del_c_add_d(o):
    del o.c
    o.d = 4


def set_b(o):
    o.b = 20


def del_a_add_d(o):
    del o.a
    o.d = 4


def del_b_readd(o):
    del o.b
    o.b = 5


views = [("items", lambda d: d.items()), ("values", lambda d: d.values()), ("keys", lambda d: d)]
for vname, view in views:
    for mname, mut in [("del b add d", del_b_add_d), ("del c add d", del_c_add_d), ("set b", set_b)]:
        print("attr iter", vname, mname, attr_run(view, mut)[1])
for vname, view in views:
    for mname, mut in [("del a add d", del_a_add_d), ("del b re-add b", del_b_readd)]:
        o, out, err = attr_run(view, mut)
        names = [x[0] if isinstance(x, tuple) else x for x in out] if vname != "values" else None
        ok = (names is None or (len(names) == len(set(names)) and all(n in vars(o) or n == "a" for n in names))) and None not in out
        print("attr iter properties", vname, mname, ok, err in (None, "RuntimeError"))


# An iterator over an instance's __dict__ goes on in that dict after the instance gets another one (adopted, or
# copied from a dict subclass), whatever the instance's attributes become.
class DSub(dict):
    pass


# (a dict subclass is refused here: design/python-deviations.md, "Assigning __dict__ shares the dict or refuses")
for label, new in (("plain", lambda: {"p": 3}),):
    for start in (0, 1):
        o = O()
        o.a, o.b = 1, 2
        it = iter(o.__dict__.items())
        got = [next(it) for _ in range(start)]
        o.__dict__ = new()
        o.a = 9
        o.z = 7
        del o.p
        print("replaced dict iter", label, start, got + list(it), sorted(vars(o).items()))


# Codex round 1 rows: a second same-size edit, writes to a dict replaced since, a refused key leaving nothing behind,
# pop comparing once (an iterated dict or a non-str key under __dict__ assignment: the documented refusals).
class C:
    pass


def c1():
    o = C(); o.a, o.b, o.c = 1, 2, 3
    it = iter(vars(o).items()); kt = iter(vars(o)); out = [next(it), next(kt)]
    del o.b, o.c; o.d, o.e = 4, 5
    out += [next(it), next(kt)]
    del o.e; o.f = 6
    out += [next(it), next(kt)]
    return out
show("1 second edit", c1)
def c5():
    o = C(); o.x = 1; old = vars(o); it = iter(old.values()); o.__dict__ = {}; old['x'] = 2
    return list(it), old
show("5 detached writes", c5)
class S(str):
    def __hash__(self): return str.__hash__(self)
    def __eq__(self, o):
        calls.append(o); return str.__eq__(self, o)
calls = []
def c7():
    o = C(); d = vars(o)
    try: d[S('x')] = 1
    except TypeError: pass
    d['x'] = 2
    return dict(d)
show("7 after rejected", c7)
def c8():
    calls.clear(); d = {S('x'): 7}; r = d.pop('x', 'missing'); return r, len(d), calls
show("8 pop once", c8)


# Codex final-round rows at a09ab668: an ordinary str-subclass key in an instance dict, a colliding pop in one lookup,
# iteration after same-size replacements staying linear.
import time


class C:
    pass


class S(str): pass
def r1():
    o = C(); vars(o)[S('x')] = 1; a = o.x; vars(o)[S('x')] = 2; return a, o.x, list(vars(o))
show("str subclass key in instance dict", r1)
calls2 = []
class S2(str):
    def __hash__(self): return hash("x")
    def __eq__(self, other):
        calls2.append(other)
        return False
def r2():
    # (how many times CPython compares depends on the hash seed: whether it compared at all is the row)
    d = {S2("different"): 7}; return d.pop("x", "missing"), len(d), len(calls2) > 0
show("colliding pop unequal", r2)
calls3 = []
class S3(str):
    def __hash__(self): return hash("x")
    def __eq__(self, other):
        calls3.append(other); return True
def r3():
    d = {S3("different"): 7}; return d.pop("x", "missing"), len(d), calls3
show("colliding pop equal", r3)
def r4():
    o = C(); d = vars(o)
    for i in range(4096): d['old%d' % i] = i
    it = iter(d)
    for i in range(4096):
        del d['old%d' % i]; d['new%d' % i] = i
    t = time.perf_counter(); out = list(it); dt = time.perf_counter() - t
    return len(out), out[0], out[-1], dt < 0.5
show("same-size replacements", r4)
# (final check: a dict that once held a non-str key, since deleted, is shared as any str-keyed dict)
class CK: pass
def once_nonstr():
    o = CK()
    d = {'x': 1, (0,): 0}
    del d[(0,)]
    o.__dict__ = d
    o.y = 2
    return (o.x, o.__dict__ is d, sorted(d))
show("8 deleted non-str key", once_nonstr)
# (a str lookup whose key's __eq__ clears the dict: no stale entry kept, the same lines as the set audit's)
class TextClear(str):
    def __hash__(self): return super().__hash__()
    def __eq__(self, other):
        box[0].clear()
        return super().__eq__(other)
box = [None]
def clear_assign():
    c = {TextClear('a'): 1}; box[0] = c
    c['a'] = 2
    return (c.get('a'), list(c.values()), len(c))
def clear_pop():
    c = {TextClear('a'): 1}; box[0] = c
    return (c.pop('a', 'missing'), len(c))
show("9 __eq__ clears during a str lookup", lambda: (clear_assign(), clear_pop()))
# (re-check: __eq__ that clears and re-inserts during a str lookup: the lookup restarted, as CPython's, so no duplicate
# or stale key is left)
class TextSwap(str):
    def __hash__(self): return super().__hash__()
    def __eq__(self, other):
        c = box[0]
        if isinstance(c, set):
            c.clear(); c.add(other)
        elif c[self] == 1:
            c.clear(); c[self] = 3
        return super().__eq__(other)
def swap_dict():
    c = {TextSwap('a'): 1}; box[0] = c
    c['a'] = 2
    del c['a']
    return (c.get('a'), len(c))
def swap_set():
    c = {TextSwap('a')}; box[0] = c
    c.discard('a')
    return ('a' in c, len(c))
def swap_get_pop():
    c = {TextSwap('a'): 1}; box[0] = c
    g = c.get('a')
    c2 = {TextSwap('a'): 1}; box[0] = c2
    return (g, c2.pop('a', 'missing'), len(c2))
show("re-inserted during a str lookup", lambda: (swap_dict(), swap_set(), swap_get_pop()))
# (Codex check at 719b3a14: an attribute deleted by delattr or del takes its str-subclass key object with it, so the
# name set again is a plain str key; deleting __dict__ forgets them all)
import enum
class Field(enum.StrEnum):
    NAME = "name"
class Holder:
    pass
def strenum_key_after_delattr():
    o = Holder()
    vars(o)[Field.NAME] = "old"
    before = [type(k).__name__ for k in vars(o)]
    delattr(o, "name")
    o.name = "new"
    after = [type(k).__name__ for k in vars(o)]
    p = Holder()
    vars(p)[Field.NAME] = 1
    del p.name
    p.name = 2
    q = Holder()
    vars(q)[Field.NAME] = 1
    del q.__dict__
    q.name = 3
    return before, after, [type(k).__name__ for k in vars(p)], [type(k).__name__ for k in vars(q)]
show("str-subclass key object dropped with its attribute", strenum_key_after_delattr)

# A plain instance's state keeps its keys. Deep copies and pickle rebuild a
# shared key and value as one object, while a shallow copy reuses the key.
import copy, pickle
class KeyStr(str): pass
class P: pass
def state_key():
    o = P(); key = KeyStr("x"); o.__dict__[key] = key
    def check(p):
        k = next(iter(vars(p)))
        return type(k).__name__, k is key, k is p.x
    return (o.__reduce_ex__(4)[2] is vars(o), check(copy.copy(o)),
            check(copy.deepcopy(o)), check(pickle.loads(pickle.dumps(o))))
show("str-subclass state key", state_key)

def attr_key():
    o = P(); key = KeyStr("y")
    setattr(o, key, 1)
    first = next(iter(vars(o))) is key
    setattr(o, KeyStr("y"), 2)
    kept = next(iter(vars(o))) is key
    value = getattr(o, KeyStr("y"))
    present = hasattr(o, key)
    delattr(o, KeyStr("y"))
    missing = getattr(o, key, "gone"), hasattr(o, key)
    o.y = 3
    return first, kept, value, present, missing, type(next(iter(vars(o)))).__name__
show("str-subclass attribute names", attr_key)

# An update leaves the first key in place. Deleting it through the dict
# drops that record, including when the name is later set as an attribute.
o = P(); o.a = 0; o.__dict__[KeyStr("a")] = 1
print([type(k).__name__ for k in vars(o)])
o = P(); o.__dict__[KeyStr("a")] = 1; o.__dict__["a"] = 5
print([type(k).__name__ for k in vars(o)])
o = P(); o.__dict__[KeyStr("a")] = 1; del o.__dict__["a"]; o.a = 3
print([type(k).__name__ for k in vars(o)])
o = P(); o.__dict__[KeyStr("a")] = 1; o.__dict__.pop("a"); o.a = 2
print([type(k).__name__ for k in vars(o)])

# Deleting __dict__ detaches it, including its keys and outstanding iterators.
q = P(); q.b = 2
old = q.__dict__
del q.__dict__
print(vars(q), old)
def detached():
    q = P(); key = KeyStr("b"); vars(q)[key] = 2
    old = vars(q); it = iter(old.items())
    del q.__dict__
    q.b = 3; old["b"] = 4
    k, v = next(it)
    return old is vars(q), k is key, v, q.b, type(next(iter(vars(q)))).__name__
show("detached instance dict", detached)

# A failed descriptor delete leaves the shadowed key alone.
class C:
    @property
    def p(self): return "prop"
c = C(); c.__dict__[KeyStr("p")] = 1
try: del c.p
except AttributeError: pass
print([type(k).__name__ for k in vars(c)])
class S:
    __slots__ = ("s", "__dict__")
s = S(); s.__dict__[KeyStr("s")] = 1
try: del s.s
except AttributeError: pass
print([type(k).__name__ for k in vars(s)])

# Hooks see the actual name. Forwarding it to object stores the same key.
class Forward:
    def __setattr__(self, name, value):
        seen.append(name)
        object.__setattr__(self, name, value)
    def __getattribute__(self, name):
        seen.append(name)
        return object.__getattribute__(self, name)
    def __delattr__(self, name):
        seen.append(name)
        object.__delattr__(self, name)
    def __getattr__(self, name):
        seen.append(name)
        raise AttributeError
seen = []
def forwarded():
    f = Forward(); key = KeyStr("x")
    setattr(f, key, 5)
    value = getattr(f, key)
    stored = next(iter(object.__getattribute__(f, "__dict__"))) is key
    delattr(f, key)
    return value, stored, hasattr(f, key), [k is key for k in seen]
show("str-subclass name through hooks", forwarded)

class Spelling(str):
    def __str__(self): return "other"
    def __hash__(self): return str.__hash__(self)
    def __eq__(self, other): return str.__eq__(self, other)
def by_spelling():
    o = P(); key = Spelling("y")
    setattr(o, key, 1)
    before = o.y, next(iter(vars(o))) is key, getattr(o, key)
    delattr(o, key)
    return before, hasattr(o, key)
show("str-compatible hash and equality", by_spelling)

class UnhashableName(str):
    __hash__ = None
show("unhashable name", lambda: setattr(P(), UnhashableName("x"), 1))
def missing_name():
    o = P(); key = KeyStr("absent")
    out = []
    for op in (getattr, delattr, object.__getattribute__, object.__delattr__):
        try: op(o, key)
        except AttributeError as e: out.append((e.name is key, e.obj is o))
    return out
show("str-subclass missing name", missing_name)
def plain_missing_delete():
    o = P(); out = []
    for op in (lambda: delattr(o, "absent"), lambda: object.__delattr__(o, "absent")):
        try: op()
        except AttributeError as e: out.append((e.name, e.obj is o))
    return out
show("plain missing delete", plain_missing_delete)
class Base7:
    x = 7
class Sub7(Base7):
    pass
def builtin_hooks():
    s = super(Sub7, Sub7())
    return (hasattr(s, KeyStr("x")), getattr(s, KeyStr("x"), None),
            getattr(list[int], KeyStr("__origin__"), None) is list, getattr(list[int], KeyStr("__class__")).__name__)
show("str-subclass name through builtin hooks", builtin_hooks)
class NoHash(str):
    __hash__ = None
def unhashed_to_hooks():
    seen = []
    class H:
        def __getattribute__(self, n): return n
        def __setattr__(self, n, v): seen.append(("set", n is u))
        def __delattr__(self, n): seen.append(("del", n is u))
    o = H(); u = NoHash("x")
    r = (getattr(o, u) is u, hasattr(o, u))
    setattr(o, u, 1); delattr(o, u)
    return r, seen
show("unhashable str-subclass name to user hooks", unhashed_to_hooks)
def meta_forward():
    class M(type):
        def __setattr__(cls, n, v): super().__setattr__(n, v)
        def __delattr__(cls, n): super().__delattr__(n)
    class C(metaclass=M):
        x = 1
    k = KeyStr("x")
    setattr(C, k, 2); a = C.x
    delattr(C, k)
    return a, hasattr(C, "x"), [type(n).__name__ for n in vars(C) if n == "x"]
show("metaclass hooks forwarding a str-subclass name", meta_forward)
def strenum_through_builtin_setter():
    from enum import StrEnum
    class Field(StrEnum):
        COLOR = "color"
    class Options(dict):
        __setattr__ = dict.__setitem__
        __delattr__ = dict.__delitem__
    o = Options()
    setattr(o, Field.COLOR, "red")
    kept = [type(k).__name__ for k in o]
    delattr(o, Field.COLOR)
    return kept, dict(o)
show("StrEnum name through a builtin setter", strenum_through_builtin_setter)
