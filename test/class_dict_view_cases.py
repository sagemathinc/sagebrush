# Classes' __dict__ views, defaultdict's | and arguments, SystemExit.code as a field, str subclasses as source, and
# "\N{...}" in a format spec (test/class-dict-view.test.ts); the .out is CPython 3.14.10's.
import ast, collections, types

# a class's __dict__ is a view: it shows what is set and deleted later (#5995, #12345)
class C:
    a = 1
    def m(self): pass
v = vars(C)
C.x = 1
print("x" in v, v["x"], v.get("x"), v.get("zz", 3), [k for k in v if k == "x"], dict(v)["x"], v == C.__dict__)
C.x = 2
print(v["x"], v.keys() >= {"x", "a"}, 2 in v.values(), ("x", 2) in v.items())
C.none = None
print(v["none"], v.get("none", 5), "none" in v)
del C.x
print("x" in v, v.get("x"), v.get("x", 7), type(v).__name__, type(v | {}).__name__, v["m"] is C.__dict__["m"], v["__dict__"])
for bad in ("x", 5, ()):
    try: v[bad]
    except KeyError as e: print("KeyError", e)
for f in (lambda: v[[]], lambda: [] in v, lambda: v.__setitem__("q", 1), lambda: v.update(q=1)):
    try: f()
    except (TypeError, AttributeError) as e: print(type(e).__name__, e)
class S(str): pass
D = type("D", (), {S("x"): 1})
p = vars(D)
D.x = 2
print(p["x"], p[S("x")], S("x") in p, p.get(S("x")))
class Meta(type):
    def __setattr__(cls, k, w): super().__setattr__(k, w * 2)
class M(metaclass=Meta): pass
w = M.__dict__
M.q = 4
print(w["q"], vars(int)["bit_length"], "real" in vars(int), type(vars(Meta)["__setattr__"]).__name__)
class Sub(C): pass
print("a" in vars(Sub), "a" in vars(C), types.MappingProxyType({"y": 1})["y"])

# defaultdict: | keeps the factory whichever side it is on, and default_factory= is an item (#10533, #10534)
dd = collections.defaultdict
print({"a": 1} | dd(list, b=2), dd(list, b=2) | {"a": 1}, dd(default_factory=list), dd(int, default_factory=3))
d = {"a": 1} | dd(list)
d["new"].append(1)
print(d, dd(list).__ror__([]), dd(list).__or__([]))
class DD(dd): pass
print(type({} | DD(int)).__name__, type(dd(int) | DD(str)).__name__, (dd(int) | DD(str)).default_factory)

# SystemExit.code: a field, so a subclass's own attribute comes first (#16458)
class E(SystemExit): code = 0
class P(SystemExit):
    @property
    def code(self): return 44
class N:
    def __get__(self, o, t): return 45
class G(SystemExit): code = N()
print(E(7).code, P(7).code, G(7).code, SystemExit(7).code, SystemExit().code, SystemExit(1, 2).code)
e = E(7); e.code = 5
print(e.code)
s = SystemExit(3); s.code = 4; print(s.code, s.args)
del s.code; print(s.code)
print("code" in vars(SystemExit(1)), "code" in vars(SystemExit))

# a str subclass as source (#17766)
print(ast.dump(ast.parse(S("x\n"))), eval(S("1+1")), eval(compile(S("2+3"), S("f"), "eval")))
exec(S("print('ran')"))
class Odd(str):
    def __str__(self): return "1"
print(eval(Odd("40+2")), ast.dump(ast.parse(Odd("y"), mode="eval")))

# an escape by name in a format spec (#15745, #9940)
x = 3
print(f"{x:\N{GREATER-THAN SIGN}8}|", f"{x!r:\N{DIGIT FIVE}}|", f"{'a':\x3e8}|", f"{x:\N{ASTERISK}^{x}}|", f"{x:{'\N{DIGIT FIVE}'}}|")
t = t"{x:\N{GREATER-THAN SIGN}8}"
print(repr(t.interpolations[0].format_spec))
def ann(a: f"{x:\N{GREATER-THAN SIGN}4}"): pass
print(ann.__annotations__)

# the review's: a class's __dict__ is one live dict, its keys, values, items and iterators too
class C:
    a = 1
    b = 2
v = vars(C)
ks, its, vs, rv, it = v.keys(), v.items(), v.values(), reversed(v), iter(v)
next(it)
C.x = 99
print("x" in ks, ("x", 99) in its, 99 in vs, len(ks) == len(v), v == vars(C), next(reversed(v)))
for f in (lambda: next(it), lambda: next(rv)):
    try: f()
    except RuntimeError as e: print(e)
names = [k for k in v if k in ("a", "b", "x", "y", "__dict__")]
print(names)
C.y = 1
del C.x
print([k for k in v if k in ("a", "b", "x", "y", "__dict__")])
C.x = 5
del C.a
C.a = 0
print([k for k in reversed(v) if k in ("a", "b", "x", "y", "__dict__")])
del C.y, C.x, C.a
C.z = 0
print([k for k in v.keys() if k in ("a", "b", "z", "__dict__")], [k for k, _ in v.items()] == list(v), len(list(v.values())) == len(v))
it = iter(v)
for k in it: C.b = 3
print(v["b"], next(it, "end"))
C.d = vars(C)
print(repr(C.d).count("mappingproxy({...})"), str(C.d).count("{...}"), repr(vars(C)["__dict__"]))
class Leak:
    def __eq__(self, o):
        self.o = o
        return True
leak = Leak()
vars(C) == leak
leak.o["q"] = 4
print(C.q, leak.o.pop("q"), "q" in vars(C))
class Slots:
    __slots__ = ("p", "__dict__")
print([k for k in vars(Slots) if k in ("p", "__dict__", "__slots__")], "__dict__" in vars(C), "__dict__" in vars(type("K", (C,), {})), "__dict__" in vars(int))
print(vars(C).copy() == dict(vars(C)), type(vars(C).copy()).__name__, len({**vars(C)}) == len(vars(C)), (vars(C) | {"zz": 1})["zz"], ({"zz": 1} | vars(C))["b"])

# defaultdict's | goes by the operands' types and dict's own update, and __ror__ called by name by the other's factory
D = type("D", (dd,), {"update": lambda *a: None})
print(dict({"x": 0} | D(int, x=1, y=2)), dict(D(int, x=1, y=2) | {"x": 5}))
D = type("D", (dd,), {"__class__": property(lambda s: dict)})
print(dict({} | D(int, a=1)), type({} | D(int, a=1)).__name__, type(D(int).copy()).__name__, repr(D(int, a=1)))
print(dd(list).__ror__(dd(int)).default_factory.__name__, dd(list).__or__(dd(int)).default_factory.__name__, dd(list).__ror__({}).default_factory.__name__)
print(type(dd(list).__ror__(DD(int))).__name__, dd(list, a=1).__ror__(dd(int, a=2)))

# SystemExit.code is a member; a second __init__ with no arguments keeps it
print(type(SystemExit.code).__name__, SystemExit.code)
e = SystemExit(7)
e.__init__()
print(e.code, e.args)
e.__init__(1, 2)
print(e.code)
del e.code
del e.code
vars(e)["code"] = 3
print(e.code, SystemExit.code.__get__(e))
class E(SystemExit): __slots__ = ("code",)
try: E(7).code
except AttributeError as e: print(e)

# source with a lone surrogate, a str's or a str subclass's: its UTF-8 first, so nothing runs
for T in (str, S, Odd):
    for f in (exec, eval, lambda s: compile(s, "f", "exec"), ast.parse):
        try: print("ran", f(T("print('\ud800')")))
        except UnicodeEncodeError as e: print(e)
for s in ("a\ud800", "\U0001f600\udfff"):
    try: eval(S(s))
    except UnicodeEncodeError as e: print(e.start, e.end)
print(eval(S("len('\U0001f600')")))
