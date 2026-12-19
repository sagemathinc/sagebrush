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
# (round 1: yield from's result the StopIteration's stored value, never a subclass's value property; a value assigned
# after construction is the stored one)
class EndP(StopIteration):
    @property
    def value(self): return "property"
class EndR(StopIteration):
    @property
    def value(self): raise ValueError("value property ran")
class Raiser:
    def __init__(self, e): self.e = e
    def __iter__(self): return self
    def __next__(self): raise self.e
def delegate(src):
    yield (yield from src)
def reassigned():
    e = StopIteration('original'); e.value = 'changed'
    return e
show("5 value property", lambda: (next(delegate(Raiser(EndP("stored")))), next(delegate(Raiser(EndR("stored")))), next(delegate(Raiser(reassigned())))))
def thrown():
    g = delegate([1, 2]); next(g)
    return g.throw(EndP("stored"))
show("5 value property, thrown in", thrown)
# (final round: the stored value a field of the exception, not an instance-dict entry; vars(e)['value'] changes
# nothing yield from returns)
class EndM(StopIteration):
    @property
    def value(self): return self.args[0]
class Meta:
    def __iter__(self): return self
    def __next__(self):
        error = EndM("payload")
        vars(error)["value"] = "metadata"
        raise error
def sent_list():
    g = delegate([1, 2]); next(g)
    try: g.send(5)
    except AttributeError as e: return str(e)
show("6 stored value, not instance metadata", lambda: (next(delegate(Meta())), StopIteration(5).value, 'value' in vars(StopIteration(5)), sent_list()))
import copy, pickle
def copies():
    e = StopIteration(4)
    e.value = 9
    e.note = 'n'
    d = StopIteration(4)
    del d.value
    class S(StopIteration): pass
    return (copy.copy(StopIteration(4)).value, copy.deepcopy(StopIteration(4)).value, pickle.loads(pickle.dumps(StopIteration(4))).value,
            StopIteration(4).__reduce__(), copy.copy(e).value, copy.copy(e).note, e.__reduce__()[1:], d.value, type(copy.deepcopy(S(5))).__name__, copy.deepcopy(S(5)).value)
show("6 value through copy and pickle", copies)
def shadowed():
    e = StopIteration("payload")
    vars(e)["value"] = "metadata"
    return (e.value, copy.copy(e).value, copy.deepcopy(e).value, pickle.loads(pickle.dumps(e)).value)
show("7 shadowing metadata through copy and pickle", shadowed)
class KeyStr(str): pass
def subclass_key():
    e = StopIteration("payload")
    vars(e)[KeyStr("value")] = "metadata"
    return (copy.copy(e).value, copy.deepcopy(e).value, pickle.loads(pickle.dumps(e)).value)
show("7 str-subclass state key", subclass_key)
class EndUpper(StopIteration):
    def __setattr__(self, name, value):
        if type(name) is str and name == "value":
            value = value.upper()
        super().__setattr__(name, value)
def subclass_key_setter():
    e = EndUpper("payload")
    vars(e)[KeyStr("value")] = "metadata"
    return (copy.copy(e).value, copy.deepcopy(e).value, pickle.loads(pickle.dumps(e)).value)
show("7 str-subclass key reaches a custom __setattr__", subclass_key_setter)
