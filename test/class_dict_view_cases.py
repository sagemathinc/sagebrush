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
