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

print("== arguments")
class S(str): pass
class M(str): pass
class I:
    def __index__(self): return 0
class P:
    def __fspath__(self): return "p"
def t(l,f):
    try: r=f(); print(l,"->",ast.dump(r) if isinstance(r,ast.AST) else r)
    except SyntaxError as e: print(l,"-> SyntaxError",e.args)
    except Exception as e: print(l,"->",type(e).__name__,e)
p = ast.parse
for mode in (1,None,b"exec","ex\0ec","nope",M("eval"),""): t("mode %r"%(mode,),lambda:p("x",mode=mode))
for fn in ("a\0b",b"a\0b","\ud800",1,None,3.5,b"a",bytearray(b"a"),memoryview(b"a"),P(),S("q")): t("filename %s"%(type(fn).__name__+ascii(fn) if not isinstance(fn,(P,memoryview)) else type(fn).__name__),lambda:p("x +",fn))
for o in (-2,-1,0,0.0,3,False,I(),None,"1",2**31,2**64): t("optimize %s"%(o if not isinstance(o,I) else "I"),lambda:p("x",optimize=o))
for v in (14.0,14,15,"14",(3,14),(3,14.0),(2,7),(3,),(3,14,1),2**31,(4,0),-1): t("feature_version %s"%(v if not isinstance(v,I) else "I",),lambda:p("x",feature_version=v))
t("S",lambda:p(S("x\n"))); t("S eval",lambda:p(S("x"),mode="eval"))
class S2(str):
    def encode(self,*a): return b"no"
    def endswith(self,*a): return True
    def __str__(self): return "zz"
t("S2",lambda:p(S2("x"))); t("S2 lit",lambda:ast.literal_eval(S2("7")))
for b in (memoryview(b"axb")[::2],memoryview(b"axb")[::-1],memoryview(b"ab"),bytearray(b"ab"),memoryview(b"ab\0\0").cast("H"),7,None,[1]): t("source %s"%(type(b).__name__),lambda:p(b))
print("== order")
t("source, filename",lambda:p(7,1)); t("source, mode",lambda:p(7,mode="nope")); t("filename, mode",lambda:p("x",1,1)); t("mode, optimize",lambda:p("x",mode="nope",optimize=-2)); t("mode type, optimize type",lambda:p("x",mode=1,optimize="a"))
t("optimize, fv",lambda:p("x",optimize=0.0,feature_version=14.0)); t("optimize str",lambda:p("x",optimize="a",feature_version=(2,7))); t("filename, optimize",lambda:p("x",1,optimize=0.0)); t("optimize, source",lambda:p(7,optimize=-2)); t("fv type, optimize value",lambda:p("x",optimize=-2,feature_version=14.0)); t("tree, optimize",lambda:p(ast.Module([],[]),optimize=-2)); t("tree, mode",lambda:p(ast.Module([],[]),mode="x"))
t("fv, mode type",lambda:p("x",mode=1,feature_version=14.0))
print("== positions")
def pos(l,**k):
    t(l,lambda:p(ast.Module([ast.Pass(**k)],[])))
for a in ((3,2,1,0),(1,2,1,1),(1,2,1,2),(-1,0,1,0),(-1,0,-1,0),(1,-1,1,0),(1,-1,1,-1),(1,-1,2,0),(1,5,2,0),(0,0,0,0),(-2,-5,-2,-5),(-1,5,-1,0)): pos(str(a),lineno=a[0],col_offset=a[1],end_lineno=a[2],end_col_offset=a[3])
for v in (2**31, 2**31-1, -2**31, -2**31-1, 2**64, 1.0, "1", None, True):
    pos("lineno %r" % (v,),lineno=v,col_offset=0);
    t("level %r" % (v,),lambda:p(ast.fix_missing_locations(ast.Module([ast.ImportFrom("m",[ast.alias("a")],v)],[]))))
BAD=dict(lineno=1,col_offset=2,end_lineno=1,end_col_offset=1)
G=dict(lineno=1,col_offset=0,end_lineno=1,end_col_offset=1)
def tr(l,s): t(l,lambda:p(ast.fix_missing_locations(ast.Module([s],[]))))
n=ast.Name
tr("expr",ast.Expr(n("x",ast.Load(),**BAD)))
tr("expr ctx first",ast.Expr(n("x",ast.Store(),**BAD)))
tr("pattern",ast.Match(n("x"),[ast.match_case(ast.MatchAs(None,"_",**BAD),None,[ast.Pass()])]))
tr("handler",ast.Try([ast.Pass()],[ast.ExceptHandler(None,"a",[],**BAD)],[],[]))
for h in ("True","None","_","a"): tr("handler name "+h,ast.Try([ast.Pass()],[ast.ExceptHandler(n("E"),h,[ast.Pass()])],[],[]))
tr("handler name, type",ast.Try([ast.Pass()],[ast.ExceptHandler(n("E",ast.Store()),"True",[])],[],[]))
tr("handler name, body",ast.Try([ast.Pass()],[ast.ExceptHandler(n("E"),"True",[])],[],[]))
tr("alias",ast.Import([ast.alias("a",None,**BAD)]))
tr("keyword",ast.Expr(ast.Call(n("f"),[],[ast.keyword("a",n("x"),**BAD)])))
tr("keyword name",ast.Expr(ast.Call(n("f"),[],[ast.keyword("True",n("x"))])))
tr("arg",ast.Expr(ast.Lambda(ast.arguments([],[ast.arg("a",**BAD)],None,[],[],None,[]),n("x"))))
tr("arg name",ast.Expr(ast.Lambda(ast.arguments([],[ast.arg("True")],None,[],[],None,[]),n("x"))))
tr("type_param",ast.TypeAlias(n("X",ast.Store()),[ast.TypeVar("None",**BAD)],n("x")))
tr("attr name",ast.Expr(ast.Attribute(n("x"),"None",ast.Load())))
tr("global name",ast.Global(["None"]))
tr("module name",ast.ImportFrom("None",[ast.alias("a")],0))
print("== which positions are read")
for who in ("pattern", "type_param", "expr", "arg"):
    for missing in ("lineno", "col_offset", "end_lineno", "end_col_offset"):
        for how in ("absent", "None"):
            m = p({"pattern": "match x:\n case 1: pass", "type_param": "type X[T] = T", "expr": "x", "arg": "lambda a: a"}[who]).body[0]
            q = {"pattern": lambda: m.cases[0].pattern, "type_param": lambda: m.type_params[0], "expr": lambda: m.value, "arg": lambda: m.value.args.args[0]}[who]()
            if how == "None":
                setattr(q, missing, None)
            else:
                delattr(q, missing)
            t("%s %s %s" % (who, missing, how), lambda: p(ast.Module([m], [])))
for src, at in (("f(a=1)", lambda m: m.value.keywords[0]), ("lambda *a: a", lambda m: m.value.args.vararg), ("lambda **a: a", lambda m: m.value.args.kwarg), ("import a", lambda m: m.names[0]), ("lambda *, a: a", lambda m: m.value.args.kwonlyargs[0])):
    m = p(src).body[0]
    at(m).end_lineno = 0
    t("backwards in " + src, lambda: p(ast.Module([m], [])))
tr("True, stored", ast.Expr(n("True", ast.Store())))
m = p("match x:\n case 1: pass").body[0]
m.cases[0].pattern = p("1").body[0].value
del m.cases[0].pattern.end_lineno
t("an expression as a pattern, no end_lineno", lambda: p(ast.Module([m], [])))
print("== except*, subclasses, odd arguments")
for src in ("try: pass\nexcept E: pass", "try: pass\nexcept* E: pass"):
    for k, v in (("lineno", 10), ("end_lineno", 0), ("col_offset", -1)):
        m = p(src)
        setattr(m.body[0].handlers[0], k, v)
        t("%s %s=%d" % (src.split("\n")[1], k, v), lambda: p(m))
class NoEnd(ast.MatchAs):
    end_lineno = None
class Prop(ast.MatchAs):
    end_lineno = property(lambda self: None)
class Sub(ast.MatchAs):
    pass
for c in (NoEnd, Prop, Sub):
    m = p("match x:\n case 1: pass")
    m.body[0].cases[0].pattern = c(lineno=1, col_offset=0, end_col_offset=1)
    t(c.__name__, lambda: p(m))
class Two(ast.Pass, ast.Break):
    pass
tr("Two", Two())
view = memoryview(b"x")
view.release()
t("released view", lambda: p(view))
t("feature_version -5", lambda: p("x", feature_version=-5))
print("== except* names, odd subclasses and truth values")
for kind in ("except", "except*"):
    m = p("try: pass\n%s E: pass" % kind)
    m.body[0].handlers[0].name = "True"
    t(kind + " as True", lambda: p(m))
t("feature_version (3, None)", lambda: p("x", feature_version=(3, None)))
for src in ("\ufeffx", "x +", b"\xff", b"# coding: nope\nx"):
    fn = S("p")
    try:
        p(src, fn)
    except SyntaxError as e:
        print(ascii(src), e.filename is fn, type(e.filename).__name__)
class Low(int):
    __int__ = __index__ = lambda self: 0
class High(int):
    __int__ = __index__ = lambda self: 2**31
    __lt__ = __le__ = __gt__ = __ge__ = lambda self, other: False
for v in (Low(2**31), High(1)):
    name = type(v).__name__
    t(name + " lineno", lambda: ast.Constant(p(ast.Module([ast.Pass(lineno=v, col_offset=0)], [])).body[0].lineno))
    t(name + " feature_version", lambda: p("x", feature_version=v if name == "Low" else High(14)))
t("Low optimize", lambda: p("x", optimize=Low(2**31)))
t("mode surrogate", lambda: p("x", mode="\ud800"))
t("mode surrogate, optimize", lambda: p("x", mode="\ud800", optimize=-2))
class B(bytes):
    decode = lambda self, *args: "other"
t("bytes subclass filename", lambda: p("x", B(b"a\0")))
t("bytes subclass filename in an error", lambda: p("x +", B(b"a")))
t("bytes filename not UTF-8", lambda: ascii(p("x", b"\xff") and "read"))
class O(int):
    def __gt__(self, other):
        return self
    def __bool__(self):
        raise RuntimeError("truth")
t("optimize's truth", lambda: p(ast.Module([], []), optimize=O(0)))
class T:
    def __bool__(self):
        raise RuntimeError("type_comments")
t("type_comments' truth", lambda: p(ast.Module([], []), type_comments=T()))
t("type_comments' truth, feature_version", lambda: p("x", type_comments=T(), feature_version=(2, 7)))
class L(list):
    def __iter__(self):
        return iter(())
    def __len__(self):
        return 0
m = p("match x:\n case [y]: pass")
m.body[0].cases[0].pattern.patterns[0].name = "_"
m.body[0].cases[0].pattern.patterns = L(m.body[0].cases[0].pattern.patterns)
t("a list subclass's own items", lambda: p(m))
class Claims:
    __class__ = list
t("a claimed list", lambda: p(ast.Module(Claims(), [])))
