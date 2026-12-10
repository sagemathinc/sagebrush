# Template strings (PEP 750): t"..." literals and string.templatelib, as CPython 3.14.10 (#5502).
# test/tstring.test.ts runs this; tstring_cases.out is `python3 -I test/tstring_cases.py` with CPython 3.14.10.
from string.templatelib import Template, Interpolation, convert
import string.templatelib


def show(label, f):
    try:
        print(label, "->", repr(f()))
    except Exception as e:
        print(label, "->", type(e).__name__, e)


# the issue's case
print(t"x".strings[0])

# literals: strings, values, interpolations (expression text, conversion, format spec)
x, w = 2, 5
show("plain", lambda: t"a{1+1}b")
show("strings", lambda: t"a{1+1}b".strings)
show("values", lambda: t"a{1+1}b".values)
show("conv spec", lambda: t"{x!r:>{w}}c")
show("debug", lambda: t"{x=}")
show("debug spaces", lambda: t"{ x = }")
show("debug spec", lambda: t"{x=:>4}")
show("debug conv", lambda: t"{ x = !s}")
show("expr text spaces", lambda: t"{ x }{x !r}{x :>3}")
show("expr text comment", lambda: t"""{x # c
}""")
show("nested spec", lambda: t"{x:{w}{w}.{x!r}}")
show("empty spec", lambda: t"{x:}".interpolations)
show("adjacent", lambda: t"{x}{x}".strings)
show("empty", lambda: t"")
show("braces", lambda: t"{{a}}{x}")
show("raw", lambda: (rt"\n{x}".strings, tr"{x}\t".strings))
show("implicit concat", lambda: t"a" t"{x}" t"b")
show("triple", lambda: t"""a
{x}
b""".strings)
show("nested t-string", lambda: t"{t'{1}'}".values)
show("in f-string", lambda: f"{t'{x}'}")

# evaluation: in order, each value then its spec, once
def log(v):
    print("eval", v)
    return v
show("order", lambda: t"{log(1)}{log(2):{log(3)}}{log(4)!r:>{log(5)}}")
show("NameError", lambda: t"{undefined_name}")
show("ZeroDivisionError", lambda: t"{1/0}")


# scopes: comprehensions, closures, class bodies, generators, coroutines
def scopes():
    y = 10
    return [t"{y}{i}" for i in range(2)], (lambda: t"{y+1}")()
print(scopes())
class C:
    z = 5
    t = t"{z}"
print(C.t)
def gen():
    yield t"{(yield 1)}"
g = gen()
print(next(g), g.send(7))
print(t"{(v := 3)}", v)
class Aw:
    def __await__(self):
        return (yield 4)
async def coro():
    return t"{await Aw()}"
co = coro()
print(co.send(None))
try:
    co.send(9)
except StopIteration as e:
    print(e.value)

# the types
print(type(t"") is Template, Template is string.templatelib.Template)
print(Template.__name__, Template.__module__, Interpolation.__name__, Interpolation.__module__)
print(type(iter(t"")).__name__, type(iter(t"")).__module__)
print(Template.__doc__, "/", Interpolation.__doc__)
print(Interpolation.__match_args__, hasattr(Template, "__match_args__"))
show("iter", lambda: list(t"a{1}{2}b{3}"))
show("iter empty strings", lambda: list(t"{1}"))
show("iter twice", lambda: list(iter(iter(t"a{1}"))))
show("bool", lambda: bool(t""))
show("eq", lambda: (t"a" == t"a", Template("a") == Template("a")))
show("len", lambda: len(t"a"))

# Template(*args)
show("Template()", lambda: Template())
show("Template strs", lambda: Template("a", "b", Interpolation(1), "c"))
show("Template interps", lambda: Template(Interpolation(1), Interpolation(2)))
show("Template trailing strs", lambda: Template(Interpolation(1), "a", "b"))
show("Template int", lambda: Template(1))
show("Template kwargs", lambda: Template(x=1))

# Interpolation(value, expression="", conversion=None, format_spec="")
show("Interpolation(1)", lambda: Interpolation(1))
show("by name", lambda: Interpolation(value=1, expression="e", conversion="s", format_spec="f"))
show("no value", lambda: Interpolation())
show("only expression", lambda: Interpolation(expression="e"))
show("5 args", lambda: Interpolation(1, 2, 3, 4, 5))
show("unknown kwarg", lambda: Interpolation(1, foo=2))
show("twice", lambda: Interpolation(1, "e", expression="f"))
show("value twice", lambda: Interpolation(1, value=2))
show("expression int", lambda: Interpolation(1, 2))
show("conversion int", lambda: Interpolation(1, "e", 1))
show("conversion q", lambda: Interpolation(1, "e", "q"))
show("conversion rr", lambda: Interpolation(1, "e", "rr"))
show("format_spec int", lambda: Interpolation(1, "e", None, 3))

# immutable, final
show("set strings", lambda: setattr(t"a", "strings", ()))
show("del strings", lambda: delattr(t"a", "strings"))
show("set value", lambda: setattr(Interpolation(1), "value", 3))
show("set other", lambda: setattr(Interpolation(1), "foo", 3))
def subclass(base):
    class X(base):
        pass
show("subclass Template", lambda: subclass(Template))
show("subclass Interpolation", lambda: subclass(Interpolation))

# +: two templates; anything else, after its __radd__
show("t + t", lambda: t"a" + t"{x}")
show("t + t strings", lambda: (t"{x}" + t"y").strings)
show("t + Template()", lambda: t"{x}" + Template())
show("t + str", lambda: t"a" + "b")
show("t + int", lambda: t"a" + 1)
class R:
    def __radd__(self, o):
        return "radd"
show("t + R()", lambda: t"a" + R())

# convert
show("convert", lambda: (convert(1, "r"), convert("é", "a"), convert("a", "s"), convert(1, None)))
show("convert x", lambda: convert(1, "x"))
show("convert 5", lambda: convert(1, 5))

# pickling, and pattern matching
import pickle
show("pickle", lambda: pickle.loads(pickle.dumps(t"a{x!r:>3}b")))
show("Interpolation reduce", lambda: Interpolation(1).__reduce__())
match t"a{1}":
    case Template():
        print("match Template")
match t"a{1}".interpolations[0]:
    case Interpolation(value, expr, conv, spec):
        print("match Interpolation", value, expr, conv, spec)

# rendering, as PEP 750's f-string-like processor
def render(template):
    return "".join(p if isinstance(p, str) else format(convert(p.value, p.conversion), p.format_spec) for p in template)
print(render(t"pi={3.14159:.2f} {'q'!r:>5}!"))

# a stringized annotation: t-string fields as written, as CPython's unparse
ns = {}
exec('from __future__ import annotations\ndef f(a: t"x{1+1 !r:>{2}}{ y = }{{", b: t"{d[\'k\']}"): pass', ns)
print(ns["f"].__annotations__)
