# dataclasses, annotationlib, keyword, types.new_class and sys._clear_type_descriptors, as CPython 3.14.10 prints them
# (test/dataclasses.test.ts; the .out is CPython's, python3 -I).
import dataclasses, keyword, annotationlib, copy
from dataclasses import dataclass, field, fields, asdict, astuple, replace, make_dataclass, is_dataclass, InitVar, KW_ONLY, FrozenInstanceError

@dataclass
class Point:
    x: float
    y: float = 0.0
    def norm2(self): return self.x * self.x + self.y * self.y
p = Point(3, 4)
print(p, p.norm2(), p == Point(3, 4), p != Point(3, 5), Point.__init__.__annotations__)
print(repr(Point.__dataclass_fields__["y"].default), Point.__match_args__, is_dataclass(p), is_dataclass(Point), is_dataclass(3))

@dataclass(order=True, frozen=True)
class Version:
    major: int
    minor: int = 0
    label: str = field(default="", compare=False, repr=False)
vs = sorted([Version(2, 1), Version(1, 9, "x"), Version(2, 0)])
print(vs, Version(1) < Version(1, 1), hash(Version(1, 2)) == hash(Version(1, 2, "z")))
try:
    vs[0].major = 5
except FrozenInstanceError as e:
    print(type(e).__name__, e, isinstance(e, AttributeError))
print(replace(vs[0], minor=7), asdict(vs[0]), astuple(vs[0]))
try:
    replace(vs[0], nope=1)
except TypeError as e:
    print("TypeError", e)

@dataclass
class Bag:
    items: list = field(default_factory=list)
    count: int = field(init=False, default=0)
    scale: InitVar[int] = 1
    def __post_init__(self, scale):
        self.count = len(self.items) * scale
b1, b2 = Bag(), Bag([1, 2], scale=3)
b1.items.append(9)
print(b1, b2, Bag().items, [f.name for f in fields(Bag)])
try:
    @dataclass
    class Bad:
        xs: list = []
except ValueError as e:
    print("ValueError", e)
try:
    @dataclass
    class Order:
        a: int = 1
        b: int
except TypeError as e:
    print("TypeError", e)

@dataclass(kw_only=True)
class K:
    a: int
    b: int = 2
print(K(a=1), end=" ")
try:
    K(1)
except TypeError as e:
    print("TypeError", e)

@dataclass
class Mixed:
    a: int
    _: KW_ONLY
    b: int = 5
print(Mixed(1, b=2), Mixed(1))

@dataclass(slots=True)
class S:
    a: int
    b: str = "s"
s = S(1)
print(s, S.__slots__, hasattr(s, "__dict__"))

@dataclass
class Base:
    a: int
    b: int = 1
@dataclass
class Derived(Base):
    c: int = 2
    b: int = 10
print(Derived(0), [f.name for f in fields(Derived)])

@dataclass
class Tree:
    value: int
    children: list = field(default_factory=list)
t = Tree(1, [Tree(2), Tree(3, [Tree(4)])])
print(asdict(t))
print(astuple(t))
t2 = copy.deepcopy(t)
print(t2 == t, t2 is not t)

C = make_dataclass("C", [("x", int), "z", ("y", "list", field(default_factory=list))], namespace={"twice": lambda self: 2 * self.x})
c = C(3, z=0)
print(c, c.twice(), [(f.name, f.type) for f in fields(C)])

@dataclass(eq=False)
class NoEq:
    a: int
print(NoEq(1) == NoEq(1), NoEq.__hash__ is object.__hash__)
@dataclass(unsafe_hash=True)
class H:
    a: int
print(hash(H(5)) == hash((5,)))
@dataclass
class Unhash:
    a: int
print(Unhash.__hash__)
@dataclass(repr=False)
class NoRepr:
    a: int
print(repr(NoRepr(1)).startswith("<__main__.NoRepr object at"))
@dataclass
class Rec:
    a: list
r = Rec([])
r.a.append(r)
print(r)
print(type(dataclasses.MISSING).__name__)

print(keyword.iskeyword("lambda"), keyword.iskeyword("match"), keyword.issoftkeyword("match"), len(keyword.kwlist), keyword.softkwlist)
def g(a: int, b: "Point") -> list[int]: pass
print(annotationlib.get_annotations(g), annotationlib.get_annotations(g, eval_str=True))
print(annotationlib.get_annotations(Point), annotationlib.get_annotations(Derived), annotationlib.get_annotations(Point, format=annotationlib.Format.FORWARDREF))
print(annotationlib.Format.STRING, int(annotationlib.Format.FORWARDREF), annotationlib.type_repr(int), annotationlib.type_repr(Point), annotationlib.type_repr(list[int]))
fr = annotationlib.ForwardRef("Point")
print(fr, fr == annotationlib.ForwardRef("Point"), fr.evaluate(globals=globals()))
try:
    annotationlib.get_annotations(3)
except TypeError as e:
    print("TypeError", e)

# ---- part 2: slots with super(), properties, match, factories, inheritance, signatures
import dataclasses, weakref
from dataclasses import dataclass, field, fields, asdict, astuple, replace

@dataclass
class Base:
    a: int
    def describe(self): return f"Base({self.a})"
@dataclass(slots=True)
class Slotted(Base):
    b: int = 2
    def describe(self): return "Slotted+" + super().describe()
    @property
    def total(self): return self.a + self.b
    @classmethod
    def make(cls): return cls(1)
s = Slotted.make()
print(s, s.describe(), s.total, type(s).__slots__)

@dataclass(frozen=True, slots=True)
class FS:
    x: int
    def again(self): return super().__repr__()
fs = FS(1)
print(fs, hash(fs) == hash((1,)), fs.again().startswith("<__main__.FS object at "))
try:
    fs.x = 2
except dataclasses.FrozenInstanceError as e:
    print("frozen", e)

@dataclass(slots=True, weakref_slot=True)
class W:
    v: int
w = W(3)
print(weakref.ref(w)() is w, "__weakref__" in W.__slots__)

@dataclass
class Cfg:
    name: str = "n"
    meta: dict = field(default_factory=dict, metadata={"unit": "m"})
print([f.name for f in fields(Cfg)], fields(Cfg)[1].metadata["unit"], dict(fields(Cfg)[1].metadata), Cfg().name)

@dataclass
class Pt:
    x: int
    y: int
def where(p):
    match p:
        case Pt(0, 0): return "origin"
        case Pt(x, 0): return f"x-axis {x}"
        case Pt(x=x, y=y): return f"{x},{y}"
print(where(Pt(0, 0)), where(Pt(4, 0)), where(Pt(1, 2)), Pt.__match_args__)

print(asdict(Pt(1, 2), dict_factory=lambda kv: sorted(kv, reverse=True)), astuple(Pt(1, 2), tuple_factory=list))
print(Pt(1, 2) == (1, 2), Pt(1, 2) == Pt(1, 2), Pt(1, 2).__eq__(3))

@dataclass
class Parent:
    base: int
    log: list = field(default_factory=list, repr=False)
    def __post_init__(self):
        self.log.append("parent")
@dataclass
class Child(Parent):
    extra: int = 0
    def __post_init__(self):
        super().__post_init__()
        self.log.append("child")
c = Child(1, extra=3)
print(c, c.log)

@dataclass
class Opt:
    a: int = field(default=1, kw_only=True)
    b: int = 2
print(Opt(5), Opt(5, a=7))
print(dataclasses.fields(Opt(1))[0].kw_only, repr(fields(Opt)[0])[:40])
try:
    fields(3)
except TypeError as e:
    print("TypeError", e)
try:
    asdict(Pt)
except TypeError as e:
    print("TypeError", e)

@dataclass(init=False)
class Manual:
    a: int
    def __init__(self, v): self.a = v * 2
print(Manual(4))
@dataclass
class WithInit:
    a: int
    b: int = field(init=False)
    def __post_init__(self): self.b = self.a + 1
print(WithInit(1), replace(WithInit(5)))
print(dataclasses.is_dataclass(WithInit(1)), dataclasses.fields(WithInit)[1].init)
print(Pt.__init__.__qualname__, Pt.__repr__.__qualname__, Pt.__eq__.__qualname__)
import inspect
print(inspect.signature(Pt), inspect.signature(Opt), inspect.signature(Child))
print(Pt.__doc__)

# ---- part 3: the class-creation functions and the descriptor clearing slots=True needs
import types, sys
class Meta(type):
    def __new__(mcls, name, bases, ns, **kw):
        ns["made_by"] = "Meta"
        return super().__new__(mcls, name, bases, ns)
def body(ns):
    ns["x"] = 1
N = types.new_class("N", (), {"metaclass": Meta}, body)
print(N.__name__, N.x, N.made_by, type(N).__name__)
class Entry:
    def __mro_entries__(self, bases):
        return (dict,)
print(types.resolve_bases((Entry(), int)), types.get_original_bases(N), types.prepare_class("P", (), {"metaclass": Meta})[0].__name__)
Q = types.new_class("Q", (Entry(),))
print(Q.__mro__, types.get_original_bases(Q)[0].__class__.__name__)
class T:
    y = 2
print("__dict__" in T.__dict__, sys._clear_type_descriptors(T), "__dict__" in T.__dict__, "__weakref__" in T.__dict__, T.y)
try:
    sys._clear_type_descriptors(3)
except TypeError as e:
    print("TypeError", e)

# ---- review rounds' cases: frozen slotted guards, lambdas' class cells, a string like a cell's name, descriptor
# clearing, cached annotations, a recursive dataclass, formats, ForwardRef, type_repr, a defaultdict
from annotationlib import Format, ForwardRef, get_annotations, call_annotate_function, type_repr, annotations_to_string
import sys, types, dataclasses, inspect, annotationlib, collections
from dataclasses import dataclass, field, asdict, astuple
def show(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__, str(e)[:100])
# 1 frozen slotted guards
@dataclass(frozen=True, slots=True)
class F1:
    x: int
show("1 set", lambda: setattr(F1(1), "y", 2)); show("1 del", lambda: delattr(F1(1), "y"))
class S1(F1): pass
s1 = S1(1); s1.y = 5; print("1 sub", s1.y)
# 2 lambdas
class B2:
    def f(self): return "base"
@dataclass(slots=True)
class C2(B2):
    x: int
    owner = lambda self: __class__
    f = lambda self: super().f()
print("2", C2(1).owner() is C2, C2(1).f())
# 3 string literal
class L3:
    def a(self): return __class__
    def b(self): return '$cc0'
print("3", L3().a() is L3, L3().b())
# 4 clear object
show("4", lambda: sys._clear_type_descriptors(object))
class V4: pass
print("4 vars", "__module__" in vars(V4))
# 5 instance dict
class C5: pass
c5 = C5(); sys._clear_type_descriptors(C5); print("5", hasattr(c5, "__dict__"))
# 6 cached annotations win
def f6(x): pass
def ann6(fmt):
    if fmt == 1: return {"x": int}
    if fmt == 3: return {"x": str}
    raise NotImplementedError
f6.__annotate__ = ann6
f6.__annotations__
print("6", inspect.signature(f6, annotation_format=inspect.Format.FORWARDREF))
# 7 recursive dataclass
@dataclass
class Node:
    children: list[Node] = field(default_factory=list)
print("7", Node(), inspect.signature(Node))
# 8 fallback formats
def f8(x: Missing): pass
print("8", call_annotate_function(f8.__annotate__, Format.FORWARDREF), call_annotate_function(f8.__annotate__, Format.STRING))
# 9 validation
def f9(x: int): pass
show("9a", lambda: get_annotations(f9, format=9)); show("9b", lambda: call_annotate_function(f9.__annotate__, 9))
class H9:
    pass
def h9(fmt):
    if fmt == 1: return {"x": int}
    if fmt == 4: return None
    raise NotImplementedError
H9.__annotate__ = h9
show("9c", lambda: get_annotations(H9, format=Format.STRING))
# 10 owner globals and type params
ns = {"T": int}; exec("def owner(): pass", ns)
show("10a", lambda: ForwardRef("T", owner=ns["owner"]).evaluate())
tp = types.SimpleNamespace(__name__="T")
show("10b", lambda: ForwardRef("T").evaluate(type_params=(tp,)) is tp)
# 11 formats
show("11a", lambda: ForwardRef("int").evaluate(format=Format.STRING))
show("11b", lambda: ForwardRef("list[Unknown]").evaluate(format=Format.FORWARDREF))
show("11c", lambda: ForwardRef("int").evaluate(format=0))
# 12 identity
def o1(): pass
def o2(): pass
print("12", ForwardRef("x", owner=o1) == ForwardRef("x", owner=o2), ForwardRef("x", is_class=True) == ForwardRef("x"), repr(ForwardRef("x", is_class=True)))
def sub():
    class Ref(ForwardRef): pass
show("12s", sub)
# 13 type_repr
print("13", type_repr([].append), annotations_to_string({"x": [].append}), type_repr(dict.fromkeys))
# 14 defaultdict
Pair = collections.namedtuple("Pair", "x y")
@dataclass
class D14:
    d: dict
v = D14(collections.defaultdict(list, {("x",): Pair(2, [3])}))
show("14a", lambda: asdict(v)); show("14b", lambda: astuple(v))

# ---- annotationlib's FORWARDREF and STRING of compiled annotations (CPython runs them with fake globals)
def fa(x: Missing, y: list[Missing2] | None, z: "Quoted", w: int) -> Missing: pass
fr = get_annotations(fa, format=Format.FORWARDREF)
print(sorted(fr), fr["z"], fr["w"], fr["y"].__args__[1], fr["y"].__args__[0].__args__[0].__forward_arg__)
x = fr["x"]
print(x.__forward_arg__, x.__forward_module__, x.__owner__ is fa, x.__forward_is_class__, x.__globals__ is globals(), x.__cell__)
print(get_annotations(fa, format=Format.STRING))
class CA:
    a: Later
    b: dict[str, Later]
fc = get_annotations(CA, format=Format.FORWARDREF)
print(repr(fc["a"]).split(", owner=")[0], fc["a"].__owner__ is CA, fc["b"].__args__[1].__forward_is_class__)
def fg(a: 1 + 2, b: x.y, c: Missing.attr, d: "a b", e: (1, "x"), f: 1 < 2, g: [1, 2]): pass
print(get_annotations(fg, format=Format.STRING))
gr = get_annotations(fg, format=Format.FORWARDREF)
print(gr["a"], gr["b"].__forward_arg__, gr["c"].__forward_arg__, gr["d"], gr["e"], gr["f"], gr["g"])
try:
    fa.__annotate__(Format.FORWARDREF)
except NotImplementedError:
    print("a compiled __annotate__ called directly gives VALUE only")
try:
    fa.__annotate__("x")
except TypeError as e:
    print("TypeError", e)
print(ForwardRef("list[Unknown]").evaluate(format=Format.FORWARDREF), ForwardRef("Unknown2 | int").evaluate(format=Format.FORWARDREF))

# ---- the stringifier (round 3): each name not found, and each operation on one, a stringifier turned into a
# ForwardRef in place at the end; an existing ForwardRef left as it is; errors with no name to blame go on
def owner_of(r):
    return getattr(r.__owner__, "__qualname__", r.__owner__)
r = ForwardRef("Existing"); d = {r: 1}; h = hash(r)
def f1(x: r, y: Missing): pass
a = get_annotations(f1, format=Format.FORWARDREF)
print("s1", a["x"] is r, hash(r) == h, r in d, r.__owner__, owner_of(a["y"]))
def f2(x: 1 / 0): pass
show("s2", lambda: get_annotations(f2, format=Format.FORWARDREF))
class Hook:
    def __annotate__(format):
        if format in (1, 2):
            return {"x": Missing, "y": list[Missing], "z": int}
        raise NotImplementedError
print("s3", get_annotations(Hook, format=Format.FORWARDREF), get_annotations(Hook, format=Format.STRING))
def ev(format):
    if format in (1, 2):
        return list[Missing]
    raise NotImplementedError
print("s3", annotationlib.call_evaluate_function(ev, Format.FORWARDREF), annotationlib.call_evaluate_function(ev, Format.STRING))
def scope():
    def f(x: T, y: list[T]): pass
    fr = get_annotations(f, format=Format.FORWARDREF)
    same = fr == get_annotations(f, format=Format.FORWARDREF)
    T = int
    return fr["x"].evaluate(), fr["y"].__args__[0].evaluate(), same
print("s4", scope())
def f4(x: {Missing}, y: {Missing: int}):
    pass
a = get_annotations(f4, format=Format.FORWARDREF)
s, k = next(iter(a["x"])), next(iter(a["y"]))
print("s4", owner_of(s), owner_of(k))
Missing = str
print("s4", s.evaluate(), k.evaluate())
del Missing
def f5(x: list[Missing.Type], y: Missing == int, z: -Missing ** 2, w: (Missing + 1) * 2, v: Missing(1, k=2)[1:2, ...], u: tuple[*Missing], t: Missing[int, str]):
    pass
a = get_annotations(f5, format=Format.FORWARDREF)
print("s5", a["x"].__args__[0].__forward_arg__, [a[n].__forward_arg__ for n in "yzwvt"], a["u"].__args__[0].__forward_arg__)
print("s5", repr(a["t"]).split(", owner=")[0], a["t"].evaluate(format=Format.STRING), sorted(a["t"].__extra_names__.values(), key=repr))
print("s5", ForwardRef("list[Missing.Type]").evaluate(format=Format.FORWARDREF))
print("s5", get_annotations(f5, format=Format.STRING))
def f6(a: list[1 + 2], b: Missing < 1 < 2, c: [i for i in range(2)], d: 1e300 * 1e300): pass
print("s6", get_annotations(f6, format=Format.STRING))
calls = []
def scope2():
    def make():
        calls.append(1)
        return int
    def g(x: make()): pass
    return get_annotations(g, format=Format.STRING)
print("s6", scope2(), calls)
try:
    ForwardRef("Missing").evaluate()
except NameError as e:
    print("s7", type(e).__name__, e, e.name)
class V:
    @property
    def __args__(self):
        raise ValueError("not read")
v = V()
@dataclass
class C8:
    x: v
    y: "C8"
print("s8", C8(1, 2))
class P: pass
class Q: pass
class R(P, Q): pass
sys._clear_type_descriptors(P)
o = R(); o.z = 1
print("s9", o.__dict__, end=" ")
o.__dict__ = {"w": 2}
print(o.w)
class P2: pass
class Q2: pass
class R2(P2, Q2): pass
sys._clear_type_descriptors(Q2)
o = R2(); o.z = 1
print("s9", o.__dict__)
class U: pass
sys._clear_type_descriptors(U)
show("s9", lambda: delattr(U(), "__dict__"))
show("s9", lambda: delattr(P2(), "__dict__"))
class D(list): pass
class E(dict): pass
print("s10", annotationlib.type_repr(D().append), annotationlib.type_repr(E.fromkeys), annotationlib.type_repr([].append), annotationlib.type_repr(dict.fromkeys))
# ---- the fake-globals run reaches only the __annotate__ function's own code: another function's global misses are
# its own NameErrors, a lambda's parameters are its own, and one closure variable is one cell for every __annotate__
def fallback():
    try:
        return Missing
    except NameError:
        return int
@dataclass
class Record:
    value: fallback()
    child: Record
print("r1", fields(Record)[0].type is int, repr(fields(Record)[1].type).split(", owner=")[0])
def fl(x: (lambda T: (lambda: T))(int)()): pass
print("r2", get_annotations(fl, format=Format.STRING), get_annotations(fl, format=Format.FORWARDREF))
def scope3():
    def x(a: T): pass
    def y(a: T): pass
    r = call_annotate_function(x.__annotate__, Format.FORWARDREF)["a"]
    s = call_annotate_function(y.__annotate__, Format.FORWARDREF)["a"]
    T = int
    return (r == s, len({r, s}), r.evaluate(), s.evaluate())
print("r3", scope3())
def fg2(a: list[Missing], b: (lambda q: q)(Other)): pass
a = get_annotations(fg2, format=Format.FORWARDREF)
print("r4", a["a"].__args__[0].__forward_arg__, a["b"].__forward_arg__, get_annotations(fg2, format=Format.STRING))
# ---- one closure variable's cell, also for an __annotate__ in a class body: repeated calls give equal references
def scope5():
    class CB:
        def f(a: T): pass
        b: T
    r = call_annotate_function(CB.f.__annotate__, Format.FORWARDREF)["a"]
    s = call_annotate_function(CB.f.__annotate__, Format.FORWARDREF)["a"]
    u = call_annotate_function(CB.__annotate__, Format.FORWARDREF)["b"]
    v = call_annotate_function(CB.__annotate__, Format.FORWARDREF)["b"]
    T = int
    return (r == s, len({r, s}), r.evaluate()), (u == v, len({u, v}), u.evaluate())
print("r5", scope5())
# ---- a hand-written hook under exec with its own __builtins__: a builtin it lacks is a reference under FORWARDREF and
# STRING, an ordinary call's NameError otherwise; the run's state put back when the hook raises
gb = {"__builtins__": {"NotImplementedError": NotImplementedError}}
exec("def hook(fmt):\n    if fmt > 2:\n        raise NotImplementedError\n    return {'x': len}\n", gb)
fb = call_annotate_function(gb["hook"], Format.FORWARDREF)
print("b1", type(fb["x"]).__name__, fb["x"].__forward_arg__, call_annotate_function(gb["hook"], Format.STRING))
show("b1", lambda: gb["hook"](1))
def bad_hook(fmt):
    if fmt > 2:
        raise NotImplementedError
    return 1 / 0
for fmt in (Format.FORWARDREF, Format.STRING):
    show("b2", lambda: call_annotate_function(bad_hook, fmt))
def reads_missing():
    return MissingAfterRun
show("b2", reads_missing)
# the run reaches only the hook's own code: a helper it calls keeps its own lookups, directly, by eval and by exec
for body in ("    try:\n        return len\n    except NameError:\n        return 42\n",
             "    try:\n        return eval('len', g)\n    except NameError:\n        return 42\n",
             "    local = dict()\n    try:\n        exec('out = len', g, local)\n        return local['out']\n    except NameError:\n        return 42\n"):
    gh = {"__builtins__": {"NameError": NameError, "NotImplementedError": NotImplementedError, "eval": eval, "exec": exec, "dict": dict}}
    gh["g"] = gh
    exec("def read():\n" + body + "def hook(fmt):\n    if fmt > 2:\n        raise NotImplementedError\n    return {'x': read()}\n", gh)
    print("b3", call_annotate_function(gh["hook"], Format.FORWARDREF))
def miss_helper():
    return NotDefinedHere
def hook_calls_helper(fmt):
    if fmt > 2:
        raise NotImplementedError
    try:
        h = miss_helper()
    except NameError:
        h = "helper NameError"
    return {"x": h, "y": AlsoMissing}
rh = call_annotate_function(hook_calls_helper, Format.FORWARDREF)
print("b3", rh["x"], rh["y"].__forward_arg__)
# ... and the functions, lambdas and comprehensions made inside the hook, which take its fake globals, as CPython's
for body in ("    def inner():\n        return len\n    return {'a': inner(), 'b': len}\n",
             "    return {'a': (lambda: abs)(), 'b': len}\n",
             "    return {'a': [len for _ in (1,)][0], 'b': len}\n"):
    gn = {"__builtins__": {"NotImplementedError": NotImplementedError}}
    exec("def hook(format):\n    if format > 2: raise NotImplementedError\n" + body, gn)
    rn = call_annotate_function(gn["hook"], Format.FORWARDREF)
    print("b3", {k: v.__forward_arg__ for k, v in rn.items()}, call_annotate_function(gn["hook"], Format.STRING))
# comprehensions (list, set, dict) in the hook; a lambda hook and a renamed one; a helper sharing the hook's name
def comp_hook(fmt):
    if fmt > 2:
        raise NotImplementedError
    return {'x': [Missing for _ in (0,)][0], 'y': {Missing2 for _ in (0,)}, 'z': {k: Missing3 for k in (0,)}}
rc = call_annotate_function(comp_hook, Format.FORWARDREF)
print("b4", rc['x'].__forward_arg__, [v.__forward_arg__ for v in rc['y']], rc['z'][0].__forward_arg__, call_annotate_function(comp_hook, Format.STRING))
def decline():
    raise NotImplementedError
lam_hook = lambda fmt: decline() if fmt > 2 else {'x': Missing}
print("b4", call_annotate_function(lam_hook, Format.FORWARDREF)['x'].__forward_arg__, call_annotate_function(lam_hook, Format.STRING))
def renamed_hook(fmt):
    if fmt > 2:
        raise NotImplementedError
    return {'x': Missing}
renamed_hook.__name__ = "other"
print("b4", call_annotate_function(renamed_hook, Format.FORWARDREF)['x'].__forward_arg__)
gs = {"__builtins__": {"NameError": NameError, "NotImplementedError": NotImplementedError}}
exec("def hook():\n    try:\n        return len\n    except NameError:\n        return 42\nhelper = hook\ndef hook(fmt):\n    if fmt > 2:\n        raise NotImplementedError\n    return {'x': helper()}\n", gs)
print("b4", call_annotate_function(gs["hook"], Format.FORWARDREF))
print("b4", (lambda: 0).__code__.co_firstlineno)
# where the stack can't place the hook's own code, misses do what they did before: a lambda hook inside a bracketed
# statement, and a hook whose block has a continuation line at column 0 (in brackets, in a string)
paren_hook = (
    lambda fmt: decline() if fmt > 2 else {'x': Missing}
)
print("b5", paren_hook.__code__.co_firstlineno, call_annotate_function(paren_hook, Format.FORWARDREF)['x'].__forward_arg__, call_annotate_function(paren_hook, Format.STRING))
def cont_hook(fmt):
    if fmt > 2:
        raise NotImplementedError
    t = (1,
0,
    )
    def inner():
        return Missing
    return {'x': inner()}
print("b5", call_annotate_function(cont_hook, Format.FORWARDREF)['x'].__forward_arg__, call_annotate_function(cont_hook, Format.STRING))
def str_hook(fmt):
    if fmt > 2:
        raise NotImplementedError
    s = """
x"""
    def inner():
        return Missing
    return {'x': inner()}
print("b5", call_annotate_function(str_hook, Format.FORWARDREF)['x'].__forward_arg__, call_annotate_function(str_hook, Format.STRING))
# a helper defined below the hook keeps its own lookups while the hook's own builtin miss is a reference (its decorators
# and a signature over several lines included)
gb6 = {"__builtins__": {"NameError": NameError, "NotImplementedError": NotImplementedError, "int": int}}
exec('''def hook(fmt):
    if fmt > 2:
        raise NotImplementedError
    return {"x": helper(), "s": len}

def helper():
    try:
        return Missing
    except NameError:
        return int
''', gb6)
print("b6", call_annotate_function(gb6["hook"], Format.FORWARDREF)["x"], call_annotate_function(gb6["hook"], Format.FORWARDREF)["s"].__forward_arg__)
# a decorated hook and one with a signature over several lines: a builtin missing in code nested inside them is the
# run's (a reference, as CPython), which only the hook's own code gets
g6d = {"__builtins__": {"NotImplementedError": NotImplementedError}}
exec('''def b6_deco(f):
    return f
@b6_deco
def deco_hook(fmt):
    if fmt > 2:
        raise NotImplementedError
    def inner():
        return len
    return {'x': inner()}
def multi_hook(
    fmt,
):
    if fmt > 2:
        raise NotImplementedError
    def inner():
        return len
    return {'x': inner()}
''', g6d)
for name in ("deco_hook", "multi_hook"):
    print("b6", call_annotate_function(g6d[name], Format.FORWARDREF)['x'].__forward_arg__, call_annotate_function(g6d[name], Format.STRING))
def hook_calls_below(fmt):
    if fmt > 2:
        raise NotImplementedError
    try:
        return {'x': helper_below()}
    except NameError:
        return {'x': 'nameerror'}
def helper_below():
    return Missing
print("b6", call_annotate_function(hook_calls_below, Format.FORWARDREF))
g7 = {"__builtins__": {"NotImplementedError": NotImplementedError}}
exec('''def hook(fmt):
    if fmt > 2:
        raise NotImplementedError
    s = f"""a{
1}b"""
    def inner():
        return len
    return {'x': inner()}
''', g7)
print("b7", call_annotate_function(g7["hook"], Format.FORWARDREF)['x'].__forward_arg__, call_annotate_function(g7["hook"], Format.STRING))
g = {"__builtins__": {"NameError": NameError, "NotImplementedError": NotImplementedError, "int": int}}
exec('''def hook(fmt):
    if fmt > 2:
        raise NotImplementedError
    return {"x": helper(), "s": len}
# a comment ending in a backslash \\
def helper():
    try:
        return Missing
    except NameError:
        return int
''', g)
print("b7", call_annotate_function(g["hook"], Format.FORWARDREF)["x"], call_annotate_function(g["hook"], Format.FORWARDREF)["s"].__forward_arg__)
g2 = {"__builtins__": {"NameError": NameError, "NotImplementedError": NotImplementedError, "int": int}}
exec('''def hook(fmt):
    if fmt > 2:
        raise NotImplementedError
    t = "a\\
b"
    return {"x": helper(), "s": len}
[
0]
def helper():
    try:
        return Missing
    except NameError:
        return int
''', g2)
print("b7", call_annotate_function(g2["hook"], Format.FORWARDREF)["x"], call_annotate_function(g2["hook"], Format.FORWARDREF)["s"].__forward_arg__)
# a function's lookups are where it was made: one made during the run (and called by a helper, or recursively) takes
# the run's, one made before it (a closure kept from a real call) its own, even with one of the run's on the stack; and
# eval in the hook reads a name it lacks as the run's
g8 = {"__builtins__": {"NameError": NameError, "NotImplementedError": NotImplementedError, "eval": eval}}
exec('''def bridge(f):
    return f()
def decline():
    raise NotImplementedError
lam = lambda fmt, invoke=bridge: decline() if fmt > 2 else {'x': invoke(lambda: Missing), 'y': invoke(lambda: len)}
def kept(fmt):
    def inner(g=None):
        if g is not None:
            return g()
        try:
            return len
        except NameError:
            return 42
    if fmt == 0:
        return inner
    if fmt > 2:
        raise NotImplementedError
    return {'x': saved(), 'y': inner(saved), 's': len}
def evals(fmt):
    if fmt > 2:
        raise NotImplementedError
    return {'x': eval("Missing")}
def rec(fmt):
    if fmt > 2:
        raise NotImplementedError
    def r(n):
        return len if n == 0 else r(n - 1)
    return {'x': r(3)}
''', g8)
g8["saved"] = g8["kept"](0)
for name in ("lam", "kept", "evals", "rec"):
    r8 = call_annotate_function(g8[name], Format.FORWARDREF)
    print("b8", name, {k: getattr(v, "__forward_arg__", v) for k, v in r8.items()})
print("b8", call_annotate_function(g8["lam"], Format.STRING))
