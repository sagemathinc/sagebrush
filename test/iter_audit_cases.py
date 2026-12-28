# Audit B1443 (zip, map, enumerate) as CPython 3.14.10: an old-style sequence iterator advances only past an item it got
# and ends for good at IndexError; a subclass's own __iter__ and __next__ are used; a generator's return value passes
# through enumerate, zip and map to yield from. test/iter-audit.test.ts; the .out is CPython's.
def show(label, f):
    try: print(label, repr(f()))
    except Exception as e: print(label, type(e).__name__, e)
class S:
    def __getitem__(self, i):
        if i == 0: raise IndexError
        return 42
class SV:
    def __getitem__(self, i):
        if i == 0: raise ValueError('first')
        return 42
for name, mk in (("zip", lambda s: zip(s, strict=True)), ("map", lambda s: map(lambda v: v, s)), ("enum", lambda s: enumerate(s)), ("iter", iter), ("list-it", lambda s: iter(s))):
    z = mk(S()); show("1 " + name, lambda: [next(z, 'end'), next(z, 'end')])
    z2 = mk(SV())
    def two():
        out = []
        for _ in range(2):
            try: out.append(next(z2, 'end'))
            except ValueError as e: out.append('VE ' + str(e))
        return out
    show("1v " + name, two)
class Z(zip):
    def __iter__(self): return iter([42])
show("2 iter", lambda: next(zip(Z([0]), strict=True)))
class Z2(zip):
    def __next__(self): return ('override',)
show("2 next", lambda: next(Z2([0], strict=True)))
show("2 zipnext", lambda: next(zip(Z2([0, 1]))))
class E(enumerate):
    def __next__(self): return 'E'
show("2 enum", lambda: [next(E([0])), next(zip(E([0, 1])))])
class M(map):
    def __iter__(self): return iter(['m'])
show("2 map", lambda: list(zip(M(str, [1]))))
def g():
    return 42
    yield
def outer(s):
    yield (yield from enumerate(g(), s))
show("3 enum ret big", lambda: list(outer(2**63)))
show("3 enum ret small", lambda: list(outer(0)))
def outer2():
    yield (yield from zip(g()))
show("3 zip ret", lambda: list(outer2()))
def outer3():
    yield (yield from map(str, g()))
show("3 map ret", lambda: list(outer3()))
# (round 1: a return value left by a loop inside the source is not the wrapper's; reversed's own iterators and hooks
# returned as they are, for a subclass too; an override installed while an iterator is active is followed)
def inner():
    yield 1
    return 73
def falls():
    for _ in inner(): pass
    yield 'x'
def first():
    for _ in inner(): pass
    yield 'y'
def grab(it):
    return (yield from it)
def drain(gen):
    try:
        while True: next(gen)
    except StopIteration as e: return e.value
show("4 stale return", lambda: [drain(grab(w)) for w in (enumerate(falls()), zip(falls()), map(str, falls()), zip(first(), []))])
class RN(reversed):
    def __next__(self): return 'override'
class RI(reversed):
    def __iter__(self): return iter(['override'])
class RP(reversed): pass
class Rev:
    def __reversed__(self): return iter([5])
show("4 reversed subclass", lambda: (next(RN([1])), list(RI([1])), next(RP(range(3)), 'end'), next(RP(Rev()), 'end'), type(RP('ab')).__name__, list(RP('ab'))))
class ZL(zip): pass
def late():
    outer = zip(ZL([1]))
    ZL.__next__ = lambda self: ('override',)
    return next(outer)
show("4 late override", late)
class ZM(zip): pass
def mid():
    out = []
    for i, v in enumerate(ZM([1, 2, 3])):
        out.append(v)
        if i == 0: ZM.__next__ = lambda self: ('o',)
        if i > 1: break
    return out
show("4 override mid-loop", mid)
class ZH(zip):
    def __next__(self): return ('override',)
class Holder:
    def __iter__(self): return ZH([0])
show("4 subclass from __iter__", lambda: next(iter(Holder())))
class Flaky:
    calls = 0
    def __getitem__(self, i):
        Flaky.calls += 1
        if Flaky.calls == 1: raise IndexError
        return 40
def flaky():
    it = iter(Flaky())
    return (next(it, 'end'), next(it, 'end'))
show("4 ended for good", flaky)
class ZI(zip): pass
class EI(enumerate):
    def __next__(self): return 'e'
def same():
    z, e = ZI([1]), EI([1])
    return (iter(z) is z, iter(e) is e, type(iter(z)).__name__, next(iter(e)))
show("4 iter of a subclass instance is itself", same)
class GenHolder:
    def __iter__(self): return falls2()
def falls2():
    for _ in enumerate(inner()): pass
    for _ in iter(inner()): pass
    yield 'z'
show("4 stale return, wrapped inner loop", lambda: [drain(grab(w)) for w in (enumerate(falls2()), zip(falls2()), map(str, falls2()), filter(None, falls()), filter(None, falls2()), filter(None, GenHolder()))])
# (final round: a filter predicate's own loop leaves no StopIteration; a reverse hook's existing iterator is returned
# as it is, never made a subclass's instance)
def reject(x):
    for _ in inner(): pass
    return False
show("4 filter predicate's loop", lambda: [drain(grab(w)) for w in (filter(reject, [0]), enumerate(filter(reject, [0])), zip(filter(reject, [0])), map(str, filter(reject, [0])))])
class HookOld:
    def __reversed__(self): return reversed((1, 2))
class RO(reversed):
    def __next__(self): return 'override'
show("4 reverse hook's existing iterator", lambda: (next(RO(HookOld())), type(RO(HookOld())).__name__, type(RO((1, 2))).__name__))
class LH(list):
    def __reversed__(self): return iter(['hook'])
class LHH(LH): pass
class LS(list): pass
class LN(list): __reversed__ = None
class TH(tuple):
    def __reversed__(self): return map(str, range(len(self)))
show("4 reverse hook of a list or tuple subclass", lambda: (list(reversed(LH([1, 2]))), list(reversed(LHH())), list(reversed(LS([1, 2]))), [x for x in reversed(TH([7, 8]))]))
show("4 reverse hook None", lambda: reversed(LN([1])))
class LU(list):
    def __reversed__(self): return super().__reversed__()
def grown():
    a = [1, 2]; r = a.__reversed__(); a.append(3); return next(r), r.__length_hint__(), list(r), next(r, 'end')
show("4 list's own __reversed__", lambda: (list(reversed(LU([1, 2, 3]))), list([1, 2].__reversed__()), list(list.__reversed__(LU('ab'))), [].__reversed__().__length_hint__(), hasattr((), '__reversed__')))
show("4 list's own __reversed__, the list changed", grown)
show("4 list's own __reversed__, a tuple", lambda: list.__reversed__((1, 2)))
show("4 list's own __reversed__, its type", lambda: (type([1].__reversed__()) is type(reversed([1])), type(RO(LU([1]))) is type([1].__reversed__())))
