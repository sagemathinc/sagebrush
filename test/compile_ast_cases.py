# compile() of an ast.AST: programs parsed and compiled from their tree, trees changed by a NodeTransformer, trees built
# by hand, their constants, line numbers and errors. Its .out is CPython 3.14.10's (python3 -I).
import ast
import re
import traceback

N, C, S, D = ast.Name, ast.Constant, ast.Store(), ast.Del()
P = ast.Pass()


def show(x):
    return x if isinstance(x, str) else f"{type(x).__name__}: {x}"


def run(label, tree, mode="exec", names=None, **how):
    ns = {"__name__": "case", **(names or {})}
    try:
        code = compile(tree, "case.py", mode, **how)
    except SyntaxError as e:
        print(label, "| compile:", type(e).__name__, e.msg, e.lineno, e.filename, e.text)
        return
    except BaseException as e:
        print(label, "| compile:", type(e).__name__, *([] if isinstance(e, SystemError) else [e]))
        return
    try:
        v = eval(code, ns)
        print(label, "|", ascii(ns["r"]) if "r" in ns else ascii(v))
    except BaseException as e:
        print(label, "| run:", show(e), lines(e))


def lines(e):
    return [(name, int(n)) for n, name in re.findall(r'File "case.py", line (\d+), in (\S+)', "".join(traceback.format_exception(e)))]


def module(*body):
    return ast.fix_missing_locations(ast.Module(list(body), []))


def let(v):
    return ast.Assign([N("r", S)], v)


def value(v):
    return ast.fix_missing_locations(ast.Expression(v))


def params(**k):
    return ast.arguments(**{**dict(posonlyargs=[], args=[], vararg=None, kwonlyargs=[], kw_defaults=[], kwarg=None, defaults=[]), **k})


def function(name="g", args=None, body=None):
    return ast.FunctionDef(name, args or params(), body or [P], [], None, None, [])


# ---- the repair's own line
exec(compile(ast.parse("print(5)"), "f", "exec"))

# ---- programs
PROGRAMS = {
    "function": "def f(a, /, b=2, *c, d, e=5, **k):\n    'doc'\n    return a, b, c, d, e, k\nr = f(1, 3, 4, d=6, z=7), f.__doc__, f.__name__",
    "closure": "def f():\n    n = 0\n    def g():\n        nonlocal n\n        n += 1\n        return n\n    return g\ng = f(); g(); r = g()",
    "class": "class A:\n    'about'\n    x = 1\n    __y = 2\n    def m(self): return self.__y, super().__repr__()[:5]\nclass B(A, metaclass=type):\n    @property\n    def p(self): return self.x + 1\nr = B().p, A().m(), A.__doc__, sorted(k for k in vars(A) if 'y' in k)",
    "loops": "r = []\nfor i in range(5):\n    if i == 1: continue\n    if i == 4: break\n    r.append(i)\nelse:\n    r.append('no')\nwhile len(r) < 5: r += [0]\nelse: r.append('yes')",
    "comprehensions": "r = [[x*y for x in range(3) if x] for y in (1, 2)], {x % 2 for x in range(4)}, {x: -x for x in range(2)}, list(x for x in 'ab')",
    "try": "r = []\ntry:\n    try: 1/0\n    except (ValueError, ZeroDivisionError) as e: r.append(str(e)); raise KeyError(3) from e\n    finally: r.append('f')\nexcept KeyError as e: r.append((e.args, str(e.__cause__)))\nelse: r.append('no')",
    "with": "class M:\n    def __enter__(self): return 7\n    def __exit__(self, *a): return True\nwith M() as x, M() as (y): r = x + y; 1/0",
    "match": "def f(v):\n    match v:\n        case 0 | -1: return 'zero'\n        case 1+2j: return 'c'\n        case [a, *b] if a: return a, b\n        case {'k': x, **rest}: return x, rest\n        case complex(real=q): return q\n        case str() as s: return s\n        case None: return 'none'\n        case _: return '?'\nr = [f(v) for v in (0, -1, 1+2j, [1, 2, 3], {'k': 4, 'm': 5}, 5j, 'x', None, 2.5)]",
    "strings": "a, w = 'q', 6\nr = f'{a!r:>{w}}|{a=}|{{}}{3.14159:.2f}', 'x' f'{1}' 'y', b'a\\x00\\xff', '\\ud800\\x00\\u2028\\'\"\\\\', r'\\d', u'\\u00e9\\U0001F600'",
    "generator": "def g(n):\n    got = yield n\n    yield from [got, 2]\n    return 3\nx = g(1); r = [next(x), x.send('s'), next(x)]\ntry: next(x)\nexcept StopIteration as e: r.append(e.value)",
    "async": "async def f(x):\n    return x + 1\nasync def g():\n    return await f(await f(1))\nc = g()\ntry: c.send(None)\nexcept StopIteration as e: r = e.value",
    "assignments": "a = b = [1, 2, 3]\na[0], (c, *d) = 5, 'xyz'\na[1:2] = [8, 9]\nb[-1] **= 2\nx: int = 3\ndel a[0], c\nr = a, d, x, (y := 4) + y, 'c' in globals()",
    "operators": "r = [7 // 2, -7 % 3, 2 ** -1, 6 & 3, 6 | 1, 6 ^ 3, ~6, 1 << 70, 5 >> 1, not 1, 1 < 2 < 3, [] is None, 3 not in [3], 1 if 0 else 2, 0 or 5, 1 and 6, +True, 5 / 2]",
    "calls": "def f(*a, **k): return a, k\nr = f(1, *[2, 3], *(4,), x=5, **{'y': 6}, z=7), (lambda x, *, y=2: x + y)(1)",
    "imports": "import os.path as p, sys\nfrom math import floor as fl, pi\nr = p.basename('/a/b'), fl(pi), sys.__name__",
    "global": "def f():\n    global z\n    z = 3\nf(); r = z",
    "names": "caf\u00e9 = 1\n\ufb01 = 2\nr = caf\u00e9, fi",
    "docstring": "'''  about\n    this'''\nr = __doc__",
    "assert": "try:\n    assert 1 > 2, 'why'\n    r = 'dropped'\nexcept AssertionError as e: r = e.args",
    "exec inside": "x = 1\ndef f():\n    y = 2\n    return eval('x + y'), eval(compile('y', '', 'eval'))\nr = f()",
}
for name, text in PROGRAMS.items():
    run(name, ast.parse(text))

# ---- constants: a literal's, and what only a tree has
LITERALS = ["10**40", "123456789012345678901234567890", "9007199254740993", "0xffffffffffffffffffff", "1e400", "-1e400", "0.1", "1e16", "1.0", "-0.0", "5e-324", "1e-7",
            "2.5j", "-0j", "1e400j", "'a\\n\\r\\t\\0\\x7f\\u2028\\ud83d'", "'${x}`'", "b'\\x00\\r\\n\\xff\"'", "'''a\nb'''", "...", "None, True, False", "()", "''", "b''"]
for text in LITERALS:
    run("literal " + ascii(text), ast.parse(text, mode="eval"), "eval")
VALUES = [-1, -10**40, 2**53 + 1, True, False, None, ..., -0.0, 0.0, 1e300 * 1e10, -1e300 * 1e10, float("nan"), -2.5, 3.0, 1 + 2j, complex(-0.0, -0.0), complex(0.0, -0.0), complex(-0.0, 1.0),
          complex(float("inf"), float("nan")), (), (1,), (1, "a", (2.5, None, b"x"), -0.0), frozenset([1]), frozenset(), "\ud800", "\0", "\r\n", "`${1}\\", bytes(range(256))]
for v in VALUES:
    run("value " + ascii(v), value(C(v)), "eval")
run("types", value(ast.Tuple([ast.Call(N("type"), [C(v)], []) for v in VALUES], ast.Load())), "eval")
for label, e in {
    "-3 .real": ast.Attribute(C(-3), "real"), "(-2)**2": ast.BinOp(C(-2), ast.Pow(), C(2)), "3 - -2": ast.BinOp(C(3), ast.Sub(), C(-2)),
    "-(-3)": ast.UnaryOp(ast.USub(), C(-3)), "-(-0.0)": ast.UnaryOp(ast.USub(), C(-0.0)), "-(1.5-0j)": ast.UnaryOp(ast.USub(), C(complex(1.5, -0.0))),
    "~-1": ast.UnaryOp(ast.Invert(), C(-1)), "big**2": ast.BinOp(C(-10**20), ast.Pow(), C(2)), "a[-1]": ast.Subscript(C("abc"), C(-1)),
    "a[tuple]": ast.Subscript(ast.Dict([C((1, 2))], [C(3)]), C((1, 2))), "[*tuple]": ast.List([ast.Starred(C((1, 2)))]), "% tuple": ast.BinOp(C("%s-%r"), ast.Mod(), C((1, "b"))),
    "in frozenset": ast.Compare(C(2), [ast.In()], [C(frozenset([1, 2]))]), "not 0": ast.UnaryOp(ast.Not(), C(-0.0)),
}.items():
    run(label, value(e), "eval")

# ---- the same tree under other modes, and other arguments
run("eval", ast.parse("x + 1", mode="eval"), "eval", {"x": 2})
run("single", ast.Interactive(ast.parse("3; 'a'\nNone\nr = 4\nr + 1").body), "single")
run("single docstring", ast.Interactive(ast.parse("'shown'").body), "single")
for kind in ("exec", "eval", "single"):
    for tree in (ast.parse("1"), ast.parse("1", mode="eval"), ast.parse("1", mode="single"), ast.Name("x"), ast.Pass()):
        try:
            print(kind, type(tree).__name__, type(compile(tree, "f", kind)).__name__)
        except Exception as e:
            print(kind, type(tree).__name__, show(e))
code = compile(ast.parse("print('exec of eval code')", mode="eval"), "f", "eval")
exec(code)
print(eval(compile(ast.parse("print('eval of exec code')"), "f", "exec")))
for bad in (lambda: compile(ast.parse("1"), "f", "other"), lambda: exec(ast.parse("1")), lambda: eval(ast.parse("1", mode="eval")), lambda: compile(ast.parse("1"), "f\0", "exec"),
            lambda: compile(ast.parse("1"), "f", "exec", 1), lambda: compile(ast.parse("1"), "f", "exec", 0, False, 3), lambda: compile(ast.AST(), "f", "exec"),
            lambda: compile(compile(ast.parse("1"), "f", "exec"), "f", "eval")):
    try:
        print(bad())
    except Exception as e:
        print(show(e))
for optimize in (-1, 0, 1, 2):
    run(f"optimize={optimize}", ast.parse("'doc'\ndef f():\n    'its doc'\n    assert 0\n    return 1\nclass A:\n    'about'\ntry: r = f()\nexcept AssertionError: r = 'raised'\nr = r, __debug__, f.__doc__, A.__doc__, globals().get('__doc__')"), optimize=optimize)
FUTURE = 0x1000000
for flags, alone in ((0, False), (FUTURE, False), (FUTURE, True)):
    run(f"flags={flags:#x} dont_inherit={alone}", ast.parse("def f(a: int | None, *b: 'q', c: x[1, 2] = 3) -> -1: pass\nr = f.__annotations__ if later else f.__code__.co_name", mode="exec"), flags=flags, dont_inherit=alone, names={"later": flags})
run("future import", ast.parse("from __future__ import annotations\nx: y.z = 1\nr = __annotations__"))
print(hex(compile(ast.parse("from __future__ import annotations"), "f", "exec").co_flags & 0x1FE0000), hex(compile(ast.parse("1"), "f", "exec").co_flags & 0x1FE0000))


class Text(str):
    pass


name = Text("sub.py")
print(compile(ast.parse("1"), name, "exec").co_filename is name, compile(ast.parse("1"), b"by.py", "exec").co_filename, compile(ast.parse("1"), "f", "exec").co_name)
tree = ast.parse("r = 1")
code = compile(tree, "case.py", "exec")
tree.body[0].value.value = 2
tree.body.append(ast.parse("r = 3").body[0])
for _ in range(2):
    ns = {}
    exec(code, ns)
    print("a later change", ns["r"])
run("changed", tree)
print("the tree is left as it was", ast.dump(tree))


# ---- changed by a NodeTransformer
class Constants(ast.NodeTransformer):
    def visit_Constant(self, node):
        return ast.copy_location(C(node.value * 2), node) if isinstance(node.value, int) else node


class Rename(ast.NodeTransformer):
    def visit_Name(self, node):
        return ast.copy_location(N(node.id + "_new", node.ctx), node) if node.id in ("a", "b") else node


class Wrap(ast.NodeTransformer):
    def visit_BinOp(self, node):
        self.generic_visit(node)
        return ast.copy_location(ast.Call(N("note", ast.Load()), [node, C(ast.unparse(node))], []), node)


class Drop(ast.NodeTransformer):
    def visit_Assert(self, node):
        return None

    def visit_Expr(self, node):
        return [node, node]


def note(v, text):
    seen.append((text, v))
    return v


text = "a = 3\nb = a + 4 * 5\ndef f(x): return x - 1\nr = f(b) * 2"
run("constants", Constants().visit(ast.parse(text)))
run("renamed", ast.fix_missing_locations(Rename().visit(ast.parse(text + "\nr = r, 'a' in globals(), a_new"))))
seen = []
run("wrapped", ast.fix_missing_locations(Wrap().visit(ast.parse(text))), names={"note": note})
print(seen)
run("dropped and doubled", Drop().visit(ast.parse("r = []\nassert 0\nr.append(1)")))
run("all of them", ast.fix_missing_locations(Wrap().visit(Rename().visit(Constants().visit(ast.parse(text))))), names={"note": note})
print(len(seen))

# ---- built by hand
run("a function", module(function("add", params(args=[ast.arg("x"), ast.arg("y")], defaults=[C(10)]), [ast.Return(ast.BinOp(N("x"), ast.Add(), N("y")))]), let(ast.Call(N("add"), [C(1)], []))))
run("a loop", module(let(C(0)), ast.For(N("i", S), ast.Call(N("range"), [C(5)], []), [ast.AugAssign(N("r", S), ast.Add(), N("i"))], [])))
run("a class", module(ast.ClassDef("A", [], [], [ast.Assign([N("x", S)], C(5))], [], []), let(ast.Attribute(N("A"), "x"))))
run("empty module", module())
run("types", module(let(C(7))), names={})


class MyName(ast.Name):
    pass


run("a node of a subclass", module(let(MyName("k"))), names={"k": 8})
shared = N("k")
run("one node twice", module(let(ast.BinOp(shared, ast.Add(), shared))), names={"k": 8})
run("names that are keywords", module(ast.Assign([N("if", S)], C(1)), ast.Assign([N("var", S)], C(2)), function("def", params(args=[ast.arg("class")]), [ast.Return(N("class"))]),
    let(ast.Tuple([N("if"), N("var"), ast.Call(N("def"), [C(3)], []), ast.Call(N("def"), [], [ast.keyword("class", C(4))])]))))
a = {"a": [1, 2], "k": 5}
f = ast.FormattedValue(N("k"), -1, None)
HAND = {
    "f-string": ast.JoinedStr([C("<"), ast.FormattedValue(N("a"), 114, None), C(">"), ast.FormattedValue(N("k"), -1, ast.JoinedStr([C("0"), f]))]),
    "f-string empty": ast.JoinedStr([]), "f-string twice": ast.JoinedStr([C("a"), C("b"), ast.JoinedStr([C("c"), f, C("d")]), C("e")]),
    "a field alone": f, "a field's format a field": ast.JoinedStr([ast.FormattedValue(N("k"), -1, ast.FormattedValue(C("03"), -1, None))]),
    "a field's format a str": ast.JoinedStr([ast.FormattedValue(N("k"), -1, C("04"))]),
    "a slice alone": ast.Slice(C(1), None, N("k")), "a slice in a tuple": ast.Tuple([ast.Slice(None, None, None)]), "set empty": ast.Set([]), "dict **": ast.Dict([None, C(1)], [ast.Dict([C(0)], [C("z")]), C(2)]),
    "starred": ast.Set([ast.Starred(N("a")), C(1)]), "compare": ast.Compare(C(1), [ast.Lt(), ast.NotEq()], [C(2), C(3)]), "a call": ast.Call(N("dict"), [], [ast.keyword(None, ast.Dict([C("x y")], [C(1)]))]),
}
for label, e in HAND.items():
    run(label, module(let(e)), names=a)
run("not simple", module(ast.AnnAssign(N("w", S), N("int"), C(1), 0), let(ast.Compare(C("__annotate__"), [ast.In()], [ast.Call(N("globals"), [], [])]))))
run("match -1", module(ast.Match(C(-1), [ast.match_case(ast.MatchValue(C(-1)), None, [let(C("hit"))])])))
run("match 1+2j", module(ast.Match(C(1 + 2j), [ast.match_case(ast.MatchValue(C(1 + 2j)), None, [let(C("hit"))])])))
run("match key", module(ast.Match(ast.Dict([C(-1)], [C(3)]), [ast.match_case(ast.MatchMapping([C(-1)], [ast.MatchAs(None, "r")], None), None, [P])])))
run("match keys twice", module(ast.Match(C(1), [ast.match_case(ast.MatchMapping([C(1 + 2j), C(1 + 2j)], [ast.MatchAs(), ast.MatchAs()], None), None, [P])])))
run("a nested target", module(ast.Assign([ast.Tuple([ast.Starred(ast.Tuple([N("p", S), N("q", S)], S), S)], S)], C("xy")), let(ast.Tuple([N("q"), N("p")]))))

# ---- line numbers
text = "def f(n):\n    if n == 0:\n        return 1 / n\n    return f(n - 1)\n\n\nclass A:\n    def m(self): return f(1)\n\nx = (1, f(2))"
run("lines", ast.parse(text))
run("lines in a class", ast.parse(text.replace("x = (1, f(2))", "A().m()")))
run("lines moved", ast.increment_lineno(ast.parse(text), 1000))
run("a line of its own", ast.Module([ast.Expr(ast.BinOp(C(1, lineno=2**31 - 1, col_offset=0), ast.Div(), C(0, lineno=70, col_offset=0), lineno=77, col_offset=0), lineno=77, col_offset=0)], []))
run("line 0", ast.fix_missing_locations(ast.Module([ast.parse("1").body[0], ast.Raise(N("KeyError", lineno=0, col_offset=0), None, lineno=0, col_offset=0)], [])))
run("lines backwards", ast.Module([ast.increment_lineno(ast.parse("r = 1"), 50).body[0], ast.increment_lineno(ast.parse("r = nope"), 5).body[0]], []))
g = {}
exec(compile(ast.increment_lineno(ast.parse("def f():\n    pass"), 41), "case.py", "exec"), g)
print(g["f"].__code__.co_firstlineno)

# ---- what a tree must have
gone = ast.parse("x = 1")
del gone.body[0].value
BAD = {
    "a field missing": gone, "no positions": ast.Module([ast.Expr(C(1))], []), "no lineno": ast.Module([ast.Pass()], []),
    "a str among the statements": ast.Module(["x"], []), "body no list": ast.Module(ast.Pass(), []), "None among the statements": ast.Module([None], []),
    "an expression as a statement": ast.Module([C(1, lineno=1, col_offset=0)], []), "id no str": module(ast.Expr(N(5))), "Load where it is stored": module(ast.Assign([N("x")], C(1))),
    "Store where it is read": module(ast.Expr(N("x", S))), "a list as a constant": module(let(C([1]))), "a list in a constant": module(let(C((1, [2])))), "an int's subclass": module(let(C(type("I", (int,), {})(3)))),
    "empty body": module(ast.If(C(1), [], [])), "no targets": module(ast.Assign([], C(1))), "one value": module(let(ast.BoolOp(ast.And(), [C(1)]))), "lengths": module(let(ast.Compare(C(1), [], []))),
    "keys": module(let(ast.Dict([C(1)], []))), "a name None": module(let(N("None"))), "defaults": module(function(args=params(defaults=[C(1)]))), "cause": module(ast.Raise(None, C(1))),
    "a target of :=": module(ast.Expr(ast.NamedExpr(ast.Attribute(N("x"), "y", S), C(1)))), "a star pattern": module(ast.Match(C(1), [ast.match_case(ast.MatchStar("x"), None, [P])])),
    "a line that ends before it starts": ast.Module([ast.Pass(lineno=3, col_offset=0, end_lineno=2, end_col_offset=0)], []), "a line below 0": ast.Module([ast.Pass(lineno=-3, col_offset=0, end_lineno=2, end_col_offset=0)], []),
    "a large line": ast.Module([ast.Pass(lineno=2**31, col_offset=0)], []), "lineno a str": ast.Module([ast.Pass(lineno="1", col_offset=0)], []),
}
for label, tree in BAD.items():
    run(label, tree)
loop = ast.UnaryOp(ast.USub(), None, lineno=1, col_offset=0)
loop.operand = loop
try:
    compile(ast.Expression(loop), "f", "eval")
except RecursionError:
    print("a tree in itself: RecursionError")

# ---- a program's own attributes on a tree's nodes (contexts and operators are the same nodes in every tree)
TEXT = "a = [1, 2]\na[0] += len(a) * 2\nr = f'{a[0]!r:>4}' if a and not a[1] < 1 else -1"
kept = []
for label, note in {
    "a dict": lambda n: setattr(n, "note", {"k": 1}), "itself": lambda n: setattr(n, "me", n),
    "its parent": lambda n: [setattr(c, "parent", n) for c in ast.iter_child_nodes(n)],
    **{f"{k} = {v!r}": lambda n, k=k, v=v: setattr(n, k, v) for k, v in {"_type": "Zz", "odd": True, "t": 5, "alt": [1], "sage": True, "k": "Name", "line": 77}.items()},
}.items():
    noted = ast.parse(TEXT)
    for n in list(ast.walk(noted)):
        note(n)
    run("a clean tree beside one with " + label, ast.parse(TEXT))
    run("a tree with " + label, noted)
    kept.append(noted)
run("a clean tree after them", ast.parse(TEXT))
print(eval(compile(ast.parse("len", mode="eval"), "f", "eval")) is len)
for n in ast.walk(noted):
    for k in list(vars(n)):
        if k not in n._fields + n._attributes:
            delattr(n, k)

# ---- what the compiler refuses
E = "__debug__"
LATE = {
    "return": ast.Return(C(1)), "break": ast.Break(), "continue": ast.Continue(), "yield": ast.Expr(ast.Yield(None)), "await": function(body=[ast.Expr(ast.Await(N("a")))]),
    "starred": let(ast.Starred(N("a"))), "starred alone": ast.Expr(ast.Starred(N("a"))), "starred target": ast.Assign([ast.Starred(N("a", S), S)], C("x")),
    "two starred": ast.Assign([ast.Tuple([ast.Starred(N("a", S), S), ast.Starred(N("b", S), S)], S)], C("x")), "for starred": ast.For(ast.Starred(N("b", S), S), N("a"), [P], []),
    "with starred": ast.With([ast.withitem(N("a"), ast.Starred(N("b", S), S))], [P]), "del starred": ast.Delete([ast.Starred(N("a", D), D)]), "del starred in a tuple": ast.Delete([ast.Tuple([ast.Starred(N("a", D), D)], D)]),
    "a starred element": let(ast.ListComp(ast.Starred(N("a")), [ast.comprehension(N("i", S), C("ab"), [], 0)])), "a starred index": let(ast.Subscript(N("a"), ast.Starred(N("a")))),
    "a starred body": let(ast.Lambda(params(), ast.Starred(N("a")))), "ann starred": ast.AnnAssign(ast.Starred(N("a", S), S), N("int"), C(1), 0),
    "except first": ast.Try([P], [ast.ExceptHandler(None, None, [P]), ast.ExceptHandler(N("E"), None, [P])], [], []), "a keyword twice": let(ast.Call(N("dict"), [], [ast.keyword("a", C(1)), ast.keyword("a", C(2))])),
    "an argument twice": function(args=params(args=[ast.arg("a"), ast.arg("a")])), "nonlocal": ast.Nonlocal(["a"]), "global late": function(body=[ast.Assign([N("a", S)], C(1)), ast.Global(["a"])]),
    "import * in a function": function(body=[ast.ImportFrom("os", [ast.alias("*")], 0)]), "no such future": ast.ImportFrom("__future__", [ast.alias("nope")], 0),
    "a wildcard first": ast.Match(C(1), [ast.match_case(ast.MatchAs(), None, [P]), ast.match_case(ast.MatchValue(C(1)), None, [P])]),
    "aug tuple": ast.AugAssign(ast.Tuple([N("a", S)], S), ast.Add(), C(1)), "aug starred": ast.AugAssign(ast.Starred(N("a", S), S), ast.Add(), C(1)), "ann tuple": ast.AnnAssign(ast.Tuple([N("a", S)], S), N("int"), C(1), 0),
    "ann list": ast.AnnAssign(ast.List([N("a", S)], S), N("int"), None, 0), "conversion 99": let(ast.JoinedStr([ast.FormattedValue(C(5), 99, None)])), "conversion 0": let(ast.JoinedStr([ast.FormattedValue(C(5), 0, None)])),
    "conversion 2000000": let(ast.JoinedStr([ast.FormattedValue(C(5), 2000000, None)])),
    "conversion -2": let(ast.JoinedStr([ast.FormattedValue(C(5), -2, None)])),
    "debug =": ast.Assign([N(E, S)], C(1)), "debug del": ast.Delete([N(E, D)]), "debug attribute": ast.Assign([ast.Attribute(N("a"), E, S)], C(1)), "debug del attribute": ast.Delete([ast.Attribute(N("a"), E, D)]),
    "debug def": function(E), "debug class": ast.ClassDef(E, [], [], [P], [], []), "debug argument": function(args=params(args=[ast.arg(E)])), "debug *args": function(args=params(vararg=ast.arg(E))),
    "debug keyword": let(ast.Call(N("dict"), [], [ast.keyword(E, C(1))])), "debug import": ast.Import([ast.alias(E)]), "debug import as": ast.Import([ast.alias("os", E)]), "debug from": ast.ImportFrom("os", [ast.alias("path", E)], 0),
    "debug except": ast.Try([P], [ast.ExceptHandler(N("E"), E, [P])], [], []), "debug capture": ast.Match(C(1), [ast.match_case(ast.MatchAs(None, E), None, [P])]),
    "debug rest": ast.Match(C(1), [ast.match_case(ast.MatchMapping([], [], E), None, [P])]), "debug star": ast.Match(C(1), [ast.match_case(ast.MatchSequence([ast.MatchStar(E)]), None, [P])]),
    "debug class pattern": ast.Match(C(1), [ast.match_case(ast.MatchClass(N("int"), [], [E], [ast.MatchAs()]), None, [P])]), "debug :=": ast.Expr(ast.NamedExpr(N(E, S), C(4))), "debug read": let(N(E)),
}
for label, s in LATE.items():
    run(label, ast.increment_lineno(module(s), 6), names={"a": [1]})
run("future late", module(P, ast.ImportFrom("__future__", [ast.alias("annotations")], 0)))

# ---- deep and long
long = "+".join(["1"] * 900)
print(eval(compile(ast.parse(long, mode="eval"), "f", "eval")))
many = ast.parse("r = 0\n" + "r += 1\n" * 5000)
run("many statements", many)
chain = "def f(a):\n    if a == 0: return 0\n" + "".join(f"    elif a == {i}: return {i * i}\n" for i in range(1, 300))
run("a long elif", ast.parse(chain + "r = f(299), f(7), f(300)"))
