"""A class's (or metaclass's) __getattr__, __getattribute__, __delattr__, __init__ and __call__ held as something other
than a plain function: a staticmethod, a classmethod, functools.partial, an object with __call__, a property, another
descriptor, None.  Each line is printed by CPython 3.14 and by Sagebrush alike (test/attr-hook-kinds.test.ts)."""
import functools
import types


class Caller:
    def __init__(self, f):
        self.f = f

    def __call__(self, *args, **kw):
        return self.f(*args, **kw)


class Getter:
    """a descriptor that says what it was bound to"""

    def __init__(self, f):
        self.f = f

    def __get__(self, obj, owner):
        return functools.partial(self.f, "bound to", obj, owner)


def text(x):
    if isinstance(x, type):
        return "class " + x.__name__
    if type(x).__name__ in ("Thing", "Meta"):
        return "a " + type(x).__name__
    return repr(x)


def show(label, f):
    try:
        print(label, "->", text(f()))
    except Exception as e:
        print(label, "-> raises", type(e).__name__ + ":", e)


def kinds(f):
    return [("function", f), ("staticmethod", staticmethod(f)), ("classmethod", classmethod(f)), ("partial", functools.partial(f, "first")),
            ("partialmethod", functools.partialmethod(f, "first")), ("callable object", Caller(f)), ("property", property(lambda self: f)),
            ("descriptor", Getter(f)), ("staticmethod of an object", staticmethod(Caller(f))), ("bound method", Caller(f).__call__),
            ("None", None), ("number", 5), ("property without a getter", property())]


def join(*args, **kw):
    return " ".join([text(a) for a in args] + [f"{k}={v!r}" for k, v in kw.items()])


def missing(*args):
    raise AttributeError("no " + args[-1])


def broken(*args):
    raise KeyError(args[-1])


reads = [("o.x", lambda o: o.x), ("getattr", lambda o: getattr(o, "x")), ("default", lambda o: getattr(o, "x", "the default")), ("hasattr", lambda o: hasattr(o, "x"))]

for name in ("__getattr__", "__getattribute__"):
    for what, f in (("answers", join), ("has none", missing), ("breaks", broken)):
        for kind, hook in kinds(f):
            print(f"-- {name}, {kind}, {what}")
            thing = type("Thing", (), {name: hook, "here": "found"})()
            cls = type("Meta", (type,), {name: hook})("Thing", (), {})
            for label, read in reads:
                show(label, lambda: read(thing))
                show("class, " + label, lambda: read(cls))
            show("here", lambda: thing.here)

# __getattribute__ first, then __getattr__, each of another kind; an attribute whose getter has none
for kind, hook in kinds(join):
    show(f"both, {kind}", lambda: type("Thing", (), {"__getattribute__": staticmethod(missing), "__getattr__": hook})().x)
    show(f"getter, {kind}", lambda: type("Thing", (), {"x": property(lambda self: missing("x")), "__getattr__": hook})().x)
    show(f"inherited, {kind}", lambda: type("Thing", (type("Base", (), {"__getattr__": hook}),), {})().x)

# a hook put on the class later, and changed
class Thing:
    pass


o = Thing()
for hook in (staticmethod(join), classmethod(join), join, Caller(join)):
    Thing.__getattr__ = hook
    print(o.x, "|", hasattr(o, "y"))
del Thing.__getattr__
print(hasattr(o, "x"))


# written as a decorated method
class Decorated:
    @staticmethod
    def __getattr__(name):
        if name.startswith("_"):
            raise AttributeError(name)
        return name * 2


print(Decorated().ab, hasattr(Decorated(), "_ab"), getattr(Decorated(), "_ab", 0), [getattr(Decorated(), c) for c in "xy"])

# a module's __getattr__ is called with the name, whatever it is
for kind, hook in kinds(join):
    m = types.ModuleType("m")
    m.__getattr__ = hook
    show(f"module, {kind}", lambda: m.x)


# __delattr__
def removed(*args):
    print(f"  removed({join(*args)})")


for kind, hook in kinds(removed):
    show(f"__delattr__, {kind}", lambda: delattr(type("Thing", (), {"__delattr__": hook})(), "x"))


# __init__, by position and by keyword, and what it may give back
def made(*args, **kw):
    print(f"  made({join(*args, **kw)})")


for kind, hook in kinds(made):
    Thing = type("Thing", (), {"__init__": hook})
    show(f"__init__, {kind}", lambda: Thing())
    show(f"__init__(1), {kind}", lambda: Thing(1))
    show(f"__init__(a=1), {kind}", lambda: Thing(2, a=1))
for kind, hook in kinds(join):
    show(f"__init__ with a value, {kind}", lambda: type("Thing", (), {"__init__": hook})())
for kind, hook in kinds(made):
    show(f"metaclass __init__, {kind}", lambda: type("Meta", (type,), {"__init__": hook})("Thing", (), {}))

# a metaclass's __call__
for kind, hook in kinds(join):
    Thing = type("Meta", (type,), {"__call__": hook})("Thing", (), {})
    show(f"metaclass __call__, {kind}", lambda: Thing())
    show(f"metaclass __call__(1), {kind}", lambda: Thing(1))
    show(f"metaclass __call__(a=1), {kind}", lambda: Thing(1, a=2))
    show(f"metaclass __call__, map, {kind}", lambda: list(map(Thing, "ab")))
