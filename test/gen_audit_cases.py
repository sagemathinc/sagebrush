# Audit B1519 (generators) as CPython 3.14.10: yield from returns a StopIteration's stored value whatever its args
# became, and a list or tuple delegates through its own iterator (send of a value its AttributeError, throw
# CLEANUP_THROW's); a tuple's iterator is tuple_iterator. test/gen-audit.test.ts; the .out is CPython's.
def show(label, f):
    try: print(label, repr(f()))
    except Exception as e: print(label, type(e).__name__, e, getattr(e, 'value', None) if isinstance(e, StopIteration) else '')
class It:
    def __iter__(self): return self
    def __next__(self):
        e = StopIteration("original"); e.args = ("mutated", "extra"); raise e
def g1():
    r = yield from It()
    yield r
show("1 mutated args", lambda: next(g1()))
def g2(src):
    return (yield from src)
for name, src in (("list", lambda: [10, 20]), ("tuple", lambda: (10, 20)), ("range", lambda: range(10, 30, 10)), ("iter", lambda: iter([10, 20]))):
    def a(src=src):
        g = g2(src()); next(g); return g.send(99)
    show("2 send " + name, a)
    def b(src=src):
        g = g2(src()); next(g); return g.throw(StopIteration(7))
    show("2 throw stop " + name, b)
    def c(src=src):
        g = g2(src()); next(g); return g.throw(ValueError("v"))
    show("2 throw value " + name, c)
    def d(src=src):
        g = g2(src()); next(g); return g.send(None), list(g)
    show("2 send None " + name, d)
show("tuple iterator type", lambda: (type(iter((1, 2))).__name__, type(iter(())).__name__, type(iter([1])).__name__))
