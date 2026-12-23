# What compile (and ast.parse) says of hand-built trees: match patterns first (#17758). Recorded from CPython 3.14.10
# (python3 -I test/ast_validate_cases.py).
import ast

N = lambda s, ctx=ast.Load: ast.Name(s, ctx())
C = ast.Constant
E = lambda s: ast.parse(s, mode="eval").body
As, Val, Star = ast.MatchAs, ast.MatchValue, ast.MatchStar


def show(label, node):
    m = ast.Module([node], [])
    try:
        ast.fix_missing_locations(m)
        print(label, "->", ast.dump(ast.parse(m).body[0]))
    except (TypeError, ValueError) as e:
        print(label, "->", type(e).__name__, e)


def pattern(label, p, guard=None):
    show(label, ast.Match(N("x"), [ast.match_case(p, guard, [ast.Pass()])]))


EXPRS = ["1", "1.5", "2j", "'s'", "b's'", "None", "True", "...", "-1", "-1.5", "-2j", "+1", "~1", "--1", "-x", "-True",
         "-'s'", "-None", "1+2j", "1-2j", "-1+2j", "1.5-2j", "1+2", "1j+1j", "1+-2j", "1*2j", "True+1j", "(-1)+(-2j)",
         "-(1+2j)", "x", "x.y", "x.y.z", "f().y", "f()", "(1,)", "[1]", "f'x'", "t'x'", "x[1]"]
print("== values")
for s in EXPRS:
    pattern(s, Val(E(s)))
for v in [(1, 2), frozenset({1}), [1], {}, object]:
    pattern("constant %s" % type(v).__name__, Val(C(v)))
pattern("store", Val(ast.Attribute(N("a"), "b", ast.Store())))
print("== mapping keys")
for s in EXPRS:
    pattern(s, ast.MatchMapping([E(s)], [As()], None))
pattern("fewer patterns", ast.MatchMapping([C(1)], [], None))
pattern("fewer keys", ast.MatchMapping([], [As()], None))
pattern("star value", ast.MatchMapping([C(1)], [Star("a")], None))
print("== class")
for s in EXPRS:
    pattern(s, ast.MatchClass(E(s), [], [], []))
pattern("attrs", ast.MatchClass(N("C"), [As()], ["a", "b"], [As(), As(None, "n")]))
pattern("fewer patterns", ast.MatchClass(N("C"), [], ["a"], []))
pattern("attr None", ast.MatchClass(N("C"), [], ["None"], [As()]))
pattern("attr _", ast.MatchClass(N("C"), [], ["_"], [As()]))
pattern("star", ast.MatchClass(N("C"), [Star()], [], []))
pattern("keyword star", ast.MatchClass(N("C"), [], ["a"], [Star()]))
print("== names")
for name in [None, "a", "_", "None", "True", "False", "match", b"a", 1]:
    pattern("as %r" % (name,), As(None, name))
    pattern("1 as %r" % (name,), As(Val(C(1)), name))
    pattern("star %r" % (name,), ast.MatchSequence([Star(name)]))
    pattern("rest %r" % (name,), ast.MatchMapping([], [], name))
print("== stars, or, singletons")
pattern("star alone", Star("a"))
pattern("star in as", As(Star("a"), "b"))
pattern("star in or", ast.MatchOr([As(), Star("a")]))
pattern("two stars", ast.MatchSequence([Star("a"), Star("b")]))
pattern("star in a nested sequence", ast.MatchSequence([ast.MatchSequence([Star("a")]), As()]))
for n in range(3):
    pattern("or of %d" % n, ast.MatchOr([Val(C(k)) for k in range(n)]))
for v in [None, True, False, 0, 1, 1.0, "s", ..., [1]]:
    pattern("singleton %r" % (v,), ast.MatchSingleton(v))
print("== which error is first")
pattern("pattern before guard", Star(), C([1]))
pattern("guard", As(), C([1]))
show("subject, then case", ast.Match(None, [ast.match_case(As(None, 1), None, [ast.Pass()])]))
show("no pattern, bad guard", ast.Match(N("x"), [ast.match_case(None, N("a", ast.Store), [ast.Pass()])]))
print("== the rest of the validator")
show("type alias", ast.TypeAlias(E("a.b"), [], N("x")))
show("type parameter None", ast.TypeAlias(N("X", ast.Store), [None, ast.TypeVar("T")], N("x")))
show("asname", ast.Import([ast.alias("a", "None")]))
show("from asname", ast.ImportFrom("m", [ast.alias("a", "True")], 0))
show("bytes kind", ast.Expr(C("s", b"u")))
show("bytes type comment", ast.Assign([N("a", ast.Store)], C(1), b"int"))
show("int kind", ast.Expr(C("s", 1)))
show("constant", ast.Expr(C([1])))
show("constant in a tuple", ast.Expr(C((1, (2, [3])))))
show("constant after a context", ast.Assign([N("a")], C([1])))
for spec in [None, C("x"), N("x", ast.Store), ast.JoinedStr([None]), ast.JoinedStr([C([1])])]:
    show("format spec", ast.Expr(ast.JoinedStr([ast.FormattedValue(N("x"), -1, spec)])))
    show("template format spec", ast.Expr(ast.TemplateStr([ast.Interpolation(N("x"), "x", -1, spec)])))
show("Interpolation.str", ast.Expr(ast.TemplateStr([ast.Interpolation(N("x"), [1], -1, None)])))
