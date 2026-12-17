# ast.parse, dump, walk, the visitors, unparse and the location helpers on ordinary source (#17637). The .out is
# CPython 3.14.10's (python3 -I test/ast_cases.py); test/ast.test.ts runs Sagebrush on it. Its known divergences (a
# cp1252 source, an eval-mode SyntaxError at the end of input) are pinned in test/ast.test.ts beside CPython's answers.
import ast
import hashlib
import os


def show(label, f):
    try:
        r = f()
    except Exception as e:
        if isinstance(e, SyntaxError):
            print(label, "!!", type(e).__name__, repr(e.msg), e.filename, e.lineno, e.offset, repr(e.text),
                  e.end_lineno, e.end_offset)
        else:
            print(label, "!!", type(e).__name__, e)
        return
    print(label, "->", ast.dump(r) if isinstance(r, ast.AST) else r)


print("== a notebook cell's last expression")
cell = "import math\nx = 1 + 2\ny = [i * x for i in range(3)]\nmath.sqrt(x) + y[-1]\n"
tree = ast.parse(cell)
print([type(n).__name__ for n in tree.body], type(tree.body[-1]).__name__)
last = tree.body[-1]
print(last.lineno, last.col_offset, last.end_lineno, last.end_col_offset)
print(ast.get_source_segment(cell, last.value))
print(ast.unparse(ast.Module(body=tree.body[:-1], type_ignores=[])))
print(ast.unparse(ast.Expression(body=last.value)))

print("== dump")
t = ast.parse("def f(a, /, b=2, *c, d, **e):\n    'doc'\n    return a + b\n")
print(ast.dump(t))
print(ast.dump(t, indent=2))
print(ast.dump(t, indent="\t", include_attributes=True))
print(ast.dump(t, annotate_fields=False))
print(ast.dump(t, show_empty=True))
print(ast.dump(ast.parse("x", mode="eval")))
print(ast.dump(ast.parse("1 if a else b", mode="eval"), annotate_fields=False, include_attributes=True))
show("dump of a non-node", lambda: ast.dump([1]))

print("== positions")
src = "a = (\n  1,\n  2)\nprint(  'é', b'x', f'{a!r:>{w}}')\n"
for node in ast.walk(ast.parse(src)):
    if isinstance(node, (ast.expr, ast.stmt)):
        print(type(node).__name__, node.lineno, node.col_offset, node.end_lineno, node.end_col_offset,
              repr(ast.get_source_segment(src, node)), repr(ast.get_source_segment(src, node, padded=True)))

print("== walk, iter_fields, iter_child_nodes")
t = ast.parse("for i in range(10):\n    if i % 2:\n        print(i)\n    else:\n        continue\n")
print(sorted(type(n).__name__ for n in ast.walk(t)))
print([(k, type(v).__name__) for k, v in ast.iter_fields(t.body[0])])
print([type(n).__name__ for n in ast.iter_child_nodes(t.body[0])])


class Names(ast.NodeVisitor):
    def __init__(self):
        self.seen = []

    def visit_Name(self, node):
        self.seen.append((node.id, type(node.ctx).__name__))
        self.generic_visit(node)


v = Names()
v.visit(ast.parse("x = y + f(z, w=x)\ndel q\n"))
print(v.seen)


class Double(ast.NodeTransformer):
    def visit_Constant(self, node):
        if isinstance(node.value, int):
            return ast.copy_location(ast.Constant(node.value * 2), node)
        return node

    def visit_Pass(self, node):
        return None

    def visit_Expr(self, node):
        self.generic_visit(node)
        return [node, ast.Expr(ast.Name("marker"))]


t = Double().visit(ast.parse("x = 1 + 2\nif x:\n    pass\n    print('s', 3)\n"))
ast.fix_missing_locations(t)
print(ast.unparse(t))
print(ast.dump(t, include_attributes=True))
t2 = ast.increment_lineno(ast.parse("a\nb\n"), 10)
print([(n.lineno, n.end_lineno) for n in ast.walk(t2) if hasattr(n, "lineno")])

print("== docstrings")
t = ast.parse('"""Module.\n\n    Indented.\n    """\nclass C:\n    """C doc"""\nasync def g():\n    "g"\ndef h(): pass\n')
print(repr(ast.get_docstring(t)), repr(ast.get_docstring(t, clean=False)))
print([repr(ast.get_docstring(n)) for n in t.body[1:]])
show("docstring of an expr", lambda: ast.get_docstring(ast.Name("x")))

print("== compare")
a, b = ast.parse("x = 1"), ast.parse("x  =  1")
print(ast.compare(a, b), ast.compare(a, b, compare_attributes=True), ast.compare(a, ast.parse("x = 2")))

print("== match on nodes")
for n in ast.walk(ast.parse("a + b * 2\nf(1)\n")):
    match n:
        case ast.BinOp(ast.Name(l), ast.Add(), _):
            print("add of", l)
        case ast.Call(func=ast.Name(id=fn), args=[ast.Constant(value=c)]):
            print("call", fn, c)
print(ast.Name.__match_args__, ast.BinOp.__match_args__, ast.Constant.__match_args__)

print("== unparse round trips")
SOURCES = [
    "x = 1",
    "a, *b = c",
    "x: int = 5\ny: 'list[int]'\n(z): int = 1",
    "del a[1:2, ::3], b.c",
    "f(*a, **k, x=1)\nf(a for a in b)",
    "lambda x, /, y=1, *a, z, **k: (x, y)",
    "[x async for x in y if x if not x]",
    "{k: v for k, v in d.items()}\n{a for a in b}",
    "(yield)\n(yield from x)\nawait x",
    "x if y else z\nnot a and b or c",
    "a < b <= c is not d in e not in f",
    "-x ** -y\n(-x) ** y\nx ** y ** z\n(x ** y) ** z",
    "(a := 1)\nif (n := len(a)) > 10: pass",
    "f'{x!r:>{width}} {y=} {{}} {z:%Y}'\nf'''a\n{b}'''",
    "t'{x} and {y!s:>3}'",
    "b'\\x00' b'y'\n'é' u'x'\n1e400\n1e400j\n-(1e400)\n0x10\n1_000",
    "@d\n@e.f(1)\nclass C(B, metaclass=M):\n    x = 1\n    def m(self) -> int:\n        return 1",
    "async def f():\n    async with a as b, c:\n        async for x in y:\n            pass",
    "try:\n    pass\nexcept* (A, B) as e:\n    raise X from e\nelse:\n    pass\nfinally:\n    pass",
    "try:\n    pass\nexcept A, B:\n    pass",
    "with (open(a) as f, open(b) as g):\n    pass",
    "match p:\n    case [1, *rest] | (2, 3):\n        pass\n    case {'k': v, **kw}:\n        pass\n"
    "    case Point(x=0, y=_) if x:\n        pass\n    case str() as s:\n        pass\n    case None | True | -1 | 1+2j:\n        pass",
    "def f[T: int, *Ts, **P](x: T) -> T: ...\ntype A[T = int] = list[T]\nclass C[T]: pass",
    "global a, b\nnonlocal c",
    "while x:\n    break\nelse:\n    continue",
    "assert x, 'msg'\nimport a.b as c\nfrom . import d\nfrom ..e import (f as g, h)",
    "x[1:2]\nx[1:2, 3]\nx[()]\nx[a, b]\nx[*a]",
    "print(*args, sep='')\n(a, b)\n()\n(1,)\n[*a, *b]\n{**a, 'b': 1}",
    "'''tri\nple'''\n'\\n'\n'\\''",
    "if a:\n    pass\nelif b:\n    pass\nelse:\n    pass",
    "x = y = z\nx += 1\nx @= m\nx //= 2",
]
for s in SOURCES:
    t = ast.parse(s)
    u = ast.unparse(t)
    print(repr(u))
    print("  stable:", ast.unparse(ast.parse(u)) == u, ast.compare(t, ast.parse(u)))

print("== eval mode and literal_eval")
show("eval", lambda: ast.parse("[1, 2][0]", mode="eval"))
show("eval of a statement", lambda: ast.parse("x = 1", mode="eval"))
print(ast.literal_eval("{'a': (1, -2.5, 3+4j), 'b': {1, 2}, 'c': [None, True, b'x']}"))

print("== syntax errors")
for s in ["x = (1,", "def f(:\n  pass", "x = [1, 2 3]", "  x = 1", "if x:\npass", "f(**k, *a)", "x = 'abc",
          "a b", "return\n", "print 'x'", "\tif x:\n        pass\n\t  y"]:
    show(repr(s), lambda: ast.parse(s))
show("filename", lambda: ast.parse("x = (", filename="cell.py"))
show("filename bytes", lambda: ast.parse("x = (", filename=b"cell.py"))
show("filename path", lambda: ast.parse("x = (", filename=__import__("pathlib").PurePosixPath("p/c.py")))

print("== sources: bytes, encodings, NUL, BOM")
show("bytes", lambda: ast.parse(b"x = 1"))
show("bytearray", lambda: ast.parse(bytearray(b"x = 1")))
show("memoryview", lambda: ast.parse(memoryview(b"x = 1")))
show("bytes BOM", lambda: ast.parse(b"\xef\xbb\xbfx = '\xc3\xa9'"))
show("latin-1 cookie", lambda: ast.parse(b"# -*- coding: latin-1 -*-\nx = '\xe9'"))
show("cookie on line 2", lambda: ast.parse(b"#!/usr/bin/env python\n# vim: set fileencoding=latin-1 :\nx = '\xe9'"))
show("cookie after code", lambda: ast.parse(b"x = 1\n# coding: latin-1\ny = '\xe9'"))
show("non-UTF-8", lambda: ast.parse(b"x = 1\ny = '\xe9'\n"))
show("unknown encoding", lambda: ast.parse(b"# coding: nope\nx = 1"))
show("BOM and latin-1", lambda: ast.parse(b"\xef\xbb\xbf# coding: latin-1\nx = 1"))
for name in ["LATIN_1", "iso-latin-1-x", "utf8", "UTF-8", "utf-8-sig", "cp1252", "Latin1", "nope"]:
    show("BOM and " + name, lambda: ast.parse(b"\xef\xbb\xbf# coding: " + name.encode() + b"\nx = 1"))
show("no final newline", lambda: ast.parse("x = 1 +"))
show("str BOM", lambda: ast.parse("\ufeffx = 1"))
show("str NUL", lambda: ast.parse("x = 1\0"))
show("bytes NUL", lambda: ast.parse(b"x = 1\0"))
show("surrogate", lambda: ast.parse("x = '\udc80'"))
show("CRLF", lambda: ast.parse("x = 1\r\ny = (\r\n 2)\r\n"))

print("== arguments")
show("int source", lambda: ast.parse(5))
show("bad mode", lambda: ast.parse("x", mode="foo"))
show("AST source", lambda: ast.parse(ast.parse("x")))
show("AST of another mode", lambda: ast.parse(ast.parse("x"), mode="eval"))
show("expression for eval", lambda: ast.parse(ast.parse("x", mode="eval"), mode="eval"))
show("filename int", lambda: ast.parse("x", filename=3))
show("feature_version (3, 14)", lambda: ast.parse("x", feature_version=(3, 14)))
show("feature_version 14", lambda: ast.parse("x", feature_version=14))
show("feature_version (2, 7)", lambda: ast.parse("x", feature_version=(2, 7)))
show("optimize 0", lambda: ast.parse("1 + 2", optimize=0))

print("== library files: dump and unparse digests")
LIB = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "lib")
for name in ["queue.py", "contextlib.py", "_ast_unparse.py", "difflib.py", "fractions.py"]:
    with open(os.path.join(LIB, name), encoding="utf-8") as f:
        text = f.read()
    t = ast.parse(text, name)
    d = ast.dump(t, include_attributes=True)
    u = ast.unparse(t)
    print(name, hashlib.sha256(d.encode()).hexdigest()[:16], hashlib.sha256(u.encode()).hexdigest()[:16],
          ast.compare(t, ast.parse(u)))
