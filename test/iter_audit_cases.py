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
