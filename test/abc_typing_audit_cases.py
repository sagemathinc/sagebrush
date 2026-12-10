# Audit B1872 (abc, typing, collections.abc) as CPython 3.14.10: dict_items membership only of a pair; dict items ^
# copying the left dict as PyDict_Copy; dict() and update() of a dict subclass with its own __iter__ through keys()
# and []; a list or a list/tuple subclass with its own __iter__ iterated (list(), *, sorted, tuple, +=, extend, generic
# alias parameters and unpacked tuple args), a tuple by its items; type() keeping the bases tuple it was given.
# test/abc-typing-audit.test.ts; the .out is CPython's.
import types
from typing import TypeVar

print("items in", 'ab' in {'a': 'b'}.items(), ('a', 'b') in {'a': 'b'}.items(), ['a', 'b'] in {'a': 'b'}.items(), 0 in {}.items(), ('a',) in {'a': 1}.items())


class D(dict):
    def __iter__(self):
        return iter(['a'])

    def keys(self):
        return ['a']

    def __getitem__(self, k):
        return 1


print("items xor", sorted(D(b=2).items() ^ {'a': 1}.items()), sorted({'a': 1}.items() ^ D(b=2).items()))
print("dict of subclass", dict(D(b=2)), {**D(b=2)})
u = {}
u.update(D(b=2))
print("update", u)


class KeepIter(dict):
    def __getitem__(self, k):
        return 99


print("dict keeping __iter__", dict(KeepIter(z=1)))
T = TypeVar('T')
U = TypeVar('U')


class Args(list):
    def __iter__(self):
        return iter([str])


print("parameters", list[Args([T])].__parameters__, list[[T, [U]], (U,)].__parameters__)
inner = [T]
print("same list twice", list[inner, inner].__parameters__)


class Tup(tuple):
    def __iter__(self):
        return iter([str])


class Item:
    __typing_unpacked_tuple_args__ = Tup((int,))


print("unpacked args", list[T][Item()])


class R(list):
    def __iter__(self):
        return iter([9])


a = [0]
a += R([1, 2])
a.extend(R([3]))
print("iteration", list(R([1, 2])), [*R([1])], sorted(R([5])), tuple(R([1])), a)


class L(list):
    pass


print("plain subclass", list[L([T])].__parameters__, tuple(L([1, 2])), [*L([3])])


class Bases(tuple):
    pass


bases = Bases((int,))
C = types.new_class('C', bases)
print("new_class bases", type(C.__bases__).__name__, C.__bases__ is bases)


class B(tuple):
    def __iter__(self):
        return iter([str])


b = B((int,))
C2 = type('C2', b, {})
t = (int,)
print("type bases", C2.__mro__, C2.__bases__ is b, type('D2', t, {}).__bases__ is t, type('E2', (), {}).__bases__)


# (a bare object() has no __dict__: setting, deleting or reading attributes is CPython's AttributeError, so an alias's
# call can't attach __orig_class__ to one; deleting a missing attribute of an object without a __dict__ says so)
o = object()
for f in (lambda: setattr(o, 'x', 1), lambda: o.__setattr__('x', 1), lambda: delattr(o, 'x'), lambda: o.__dict__):
    try:
        f()
        print("set ok")
    except AttributeError as e:
        print("AttributeError", e)
print("object dict", hasattr(object(), '__dict__'))
try:
    vars(object())
except TypeError as e:
    print("TypeError", e)
class Plain:
    pass


print("orig_class", getattr(types.GenericAlias(object, int)(), '__orig_class__', None), getattr(types.GenericAlias(list, int)(), '__orig_class__', None),
      types.GenericAlias(Plain, int)().__orig_class__)


for target in (None, 1, 'a', (lambda: 0), Plain()):
    try:
        delattr(target, 'zz')
    except AttributeError as e:
        print("del", type(target).__name__, e)


# (audit B1381: a dict subclass whose __iter__ is dict's own merges by its table into ** keywords, whatever its
# __getitem__ says; the hashes a dict holds are not computed again; re.escape takes a str subclass)
import fnmatch
import glob


class Star(dict):
    __iter__ = dict.__iter__

    def __getitem__(self, k):
        return '*'


print("translate", glob.translate(**Star(pat='a')), fnmatch.translate(**Star(pat='a')), dict(Star(pat='a')))


class Once(int):
    def __hash__(self):
        if getattr(self, "hashed", False):
            raise ValueError('rehashed')
        self.hashed = True
        return 1


for f in (glob.translate, fnmatch.translate):
    try:
        f('*', **{Once(1): None})
    except Exception as e:
        print(type(e).__name__, e)


class Sep(str):
    pass


print("seps", glob.translate('*', seps=[Sep('/')]), type(__import__('re').escape(Sep('a.b'))).__name__)


# Codex round 1 rows: type() keeps the bases tuple unread and leaves a hook's __bases__; dict merges call an instance's
# keys(); an empty dict copied empty; re.escape through a str subclass's translate(); a subclass's length hint asked
# before it is listed; extend appends item by item; delattr on a builtin function says it has no __dict__.
def show(label, f):
    try: print(label, repr(f()))
    except Exception as e: print(label, type(e).__name__, e)
class B(tuple):
    def __iter__(self): raise ValueError("unexpected iteration")
b = B((int,))
def t1():
    C = type('C', b, {})
    return C.__bases__ is b, C.__mro__[1] is int
show("1 bases iter", t1)
class A: pass
class Bb: pass
class Desc:
    def __set_name__(self, owner, name):
        owner.__bases__ = (Bb,)
def t2():
    C = type('C', (A,), {'x': Desc()})
    return C.__base__ is Bb, C.__bases__ == (Bb,), issubclass(C, Bb)
show("2 set_name bases", t2)
seen = []
class Reader:
    def __set_name__(self, owner, name):
        seen.append(owner.__bases__)
tb = (A,)
C2 = type('C2', tb, {'r': Reader()})
show("2 reader", lambda: (seen[0] is tb, C2.__bases__ is tb))
class F(dict):
    def __iter__(self): return dict.__iter__(self)
    def keys(self): return ['default']
    def __getitem__(self, k): return 2 if k == 'default' else dict.__getitem__(self, k)
d = F(actual=1); d.keys = lambda: ['actual']
def t3():
    u = {}; u.update(d)
    return dict(d), u, {**d}, sorted(d.items() ^ {'actual': 1}.items())
show("3 instance keys", t3)
class V(dict):
    def __iter__(self): return dict.__iter__(self)
    def keys(self): return ['virtual']
    def __getitem__(self, k): return 5
show("4 empty xor", lambda: (sorted(V().items() ^ {}.items()), sorted(V(a=1).items() ^ {}.items())))
class S(str):
    def translate(self, table): return 'translated'
import re, glob
show("5 escape", lambda: (re.escape(S('a.b')), glob.translate('*', seps=[S('/')])))
class LL(list):
    def __iter__(self): yield 9
    def __len__(self): return -1
class TT(tuple):
    def __iter__(self): yield 9
    def __len__(self): return -1
for x in (LL([1]), TT((1,))):
    show("6 star list " + type(x).__name__, lambda: [*x])
    show("6 star tuple " + type(x).__name__, lambda: (*x,))
    def iadd():
        a = [0]; a += x; return a
    show("6 iadd " + type(x).__name__, iadd)
    def ext():
        a = [0]; a.extend(x); return a
    show("6 extend " + type(x).__name__, ext)
    show("6 list() " + type(x).__name__, lambda: list(x))
    show("6 tuple() " + type(x).__name__, lambda: tuple(x))
class Left(list):
    __iadd__ = list.__iadd__
class Bad(list):
    def __iter__(self):
        yield 9
        raise ValueError("boom")
def t7():
    a = Left([0])
    try: a += Bad()
    except ValueError: pass
    b = [0]
    try: b.extend(Bad())
    except ValueError: pass
    c = [0]
    try: c += Bad()
    except ValueError: pass
    return a, b, c
show("7 partial", t7)
show("9 builtin delattr", lambda: delattr(len, 'missing'))
def f(): pass
show("9 function delattr", lambda: delattr(f, 'missing'))
show("9 object delattr", lambda: delattr(object(), 'missing'))
