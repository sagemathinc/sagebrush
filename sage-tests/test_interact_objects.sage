# rewritten from public sources: Sage 10.10 printed answers.
# Mathematical objects as defaults: which are one value and which a list of choices, matrices over their own ring before
# and after an edit, rationals with very many steps, and auto_update given to interact().
import sys, json, builtins
sys.tracebacklimit = 0
local = sys.implementation.name == "pyjs"
pages = []
if local:
    import _interact as ui
    original = builtins.__pyjs_host__
    def host(op,*args):
        if op == "interact":
            pages.append(json.loads(args[0]))
            return True
        if op == "target":
            return None
        return original(op,*args)
    builtins.__pyjs_host__ = host
else:
    import contextlib, io
    from sage.repl.ipython_kernel.interact import sage_interactive
    from sage.repl.ipython_kernel.widgets_sagenb import slider
    from sage.repl.user_globals import set_globals
    set_globals(globals())

def start(f, **controls):
    # (the interact, with what it prints kept away)
    if local:
        interact(f, **controls)
        return ui._interacts[pages[-1]["id"]].controls
    with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
        return sage_interactive(f, **controls)

def one(s):
    z = sage_eval(s, locals=globals())
    seen = []
    def f(z=z):
        seen.append(z)
    try:
        it = start(f)
        if local:
            choices = getattr(it["z"], "values", None) is not None
        else:
            choices = type(it.children[0]).__name__ in ("Dropdown", "SelectionSlider")
        print(s, "|", "choices" if choices else "one value", "|", [str(v).replace("\n", " ") for v in seen])
    except Exception as e:
        print(s, "|", type(e).__name__)

a = GF(4,'a').0
for s in """vector(GF(7),[1,2])
vector(GF(4,'a'),[a,1])
vector(GF(49,'b'),[1,2])
vector(Integers(6),[1,2])
vector(RDF,[1,2])
vector(CDF,[1,2+I])
vector(CC,[1,2])
vector(RealField(100),[1,2])
vector(QuadraticField(5,'s'),[1,2])
vector(QQbar,[1,2])
vector(GF(7),[1,0,2],sparse=True)
vector(GF(5),[])
vector(ZZ,[1,2])
vector(QQ,[1/2,2])
vector(SR,[x,2])
vector(QQ['s'],[1,2])
vector(QQ[['t']],[1,2])
vector(RIF,[1,2])
('lab',vector(GF(7),[1,2]))
[vector(GF(7),[1,2]),vector(GF(7),[3,4])]
(GF(7)^2).0
(ZZ^2).0
matrix(GF(7),[[2,1],[1,1]]).row(0)
AdditiveAbelianGroup([2,3]).0
(GF(2)^2).basis()
GF(7)^2
GF(7)
QQ['t'].0^2+1
GF(5)['t'].0^2+1
RR['t'].0^2+1
QQ['s,t'].0+1
QQ[['t']].0+1
LaurentSeriesRing(QQ,'t').0+1
QuadraticField(5,'s').0
GF(7)(3)
CC(1,2)
x+1
x.function(x)
EllipticCurve(GF(7),[1,3])
EllipticCurve(GF(7),[1,3]).points()[1]
EllipticCurve([0,0,1,-1,0])(0,0)
Partition([3,1])
Partitions(4)
Permutation([2,1,3])
Composition([2,1])
Set([1,2])
Word([1,2,3])
Family([1,2])
SymmetricGroup(3)
SymmetricGroup(3)((1,2))
graphs.PetersenGraph()
codes.HammingCode(GF(2),3)
SymmetricGroup(3).irreducible_characters()[1]
AlternatingSignMatrices(2)
AlternatingSignMatrices(2)[0]
MatrixSpace(GF(2),2)
Polyhedron([[0,0],[1,0],[0,1]]).inequalities()[0]
Polyhedron([[0,0],[1,0],[0,1]]).vertices()[0]
QuadraticField(5,'s').ideal(3).factor()
Hom(GF(4,'a'),GF(4,'a'))
continued_fraction(22/7)
factor(12)
factor(-12/5)
factor(1)
factor(QQ['x'].0^2-1)
plot(x,(x,0,1))
sphere()
circle((0,0),1)
animate([plot(x,(x,0,1))])
Primes()""".splitlines():
    one(s)

def text(f):
    try:
        return str(f()).replace("\n", " ")
    except Exception as e:
        return type(e).__name__

def told(m, inverse):
    return [text(lambda: m), text(lambda: m.base_ring()), text(lambda: m*m)] + ([text(lambda: m.inverse())] if inverse else [])

def cells(w):
    r = []
    for c in getattr(w, "children", ()):
        r += [c] if type(c).__name__ == "EvalText" else cells(c)
    return r

def edited(m, entry):
    # the function's matrices at the start and after the first entry's text is `entry`
    seen = []
    def f(M=m):
        seen.append(M)
    it = start(f)
    before = len(seen)
    if local:
        rows = [[str(x) for x in row] for row in m.rows()]
        rows[0][0] = entry
        ui._update(pages[-1]["id"], json.dumps({"M": "[%s]" % ", ".join("[%s]" % ", ".join(row) for row in rows)}))
    else:
        with contextlib.redirect_stdout(io.StringIO()), contextlib.redirect_stderr(io.StringIO()):
            cells(it.children[0])[0].value = entry
    return seen[:before], seen[before:]

for s in ["matrix(GF(7),[[3,2],[3,4]])", "matrix(GF(2),[[1,1],[0,1]])", "matrix(GF(4,'a'),[[1,a],[0,1]])", "matrix(Integers(10),[[3,2],[3,5]])",
          "matrix(QQ,[[1,2],[3,4]])", "matrix(ZZ,[[2,1],[1,1]])", "matrix(RDF,[[1,2],[3,4]])", "matrix(CC,[[1,2],[3,4]])", "matrix(RR,[[1,2],[3,4]])",
          "matrix(RealField(100),[[1,2],[3,4]])", "matrix(QuadraticField(5,'s'),[[1,2],[3,4]])", "matrix(GF(7),[[3,2],[3,4]],sparse=True)", "matrix(QQ,[[1/3]])"]:
    inverse = "RDF" not in s
    for i, entry in enumerate(["5", "1/2", "2.5", "1/7", "I", "9"]):
        try:
            m = sage_eval(s, locals=globals())
            before, after = edited(m, entry)
            if i == 0:
                print(s, [told(m, inverse) for m in before])
            print("  ", entry, [told(m, inverse) for m in after])
        except Exception as e:
            print(s, entry, type(e).__name__)
for s in ["matrix(QQ,0,2)", "matrix(QQ,2,0)", "matrix(GF(7),0,0)"]:
    one(s)

for v in [1/3, 25+1/2, 1000+1/2, 30000+1/3, 10^6+1/2, 10^30+1/3, -10^9-1/7, 12345+1/7]:
    seen = []
    def f(z=v):
        seen.append(z)
    it = start(f)
    if local:
        c = it["z"]
        s = c.spec()
        ends = c.convert(s["min"]), c.convert(s["max"])
    else:
        ends = it.children[0].min, it.children[0].max
    print(v, [float(t) for t in seen], [float(t) for t in ends])

# sliders of exact rationals, short and long: where they start
for s in ["0,1,1/3", "0,10,1/3", "1/2,20,1/2", "0,200,1/7", "0,1000,1/3", "1/2,2000,1/2", "QQ(0),QQ(1000),1/3",
          "0,1000,1/3,default=7/3", "0,1000,1/3,default=7/2", "0,10,1/3,default=7/2"]:
    seen = []
    def f(z=sage_eval("slider(%s)" % s, locals=globals())):
        seen.append(z)
    start(f)
    print("slider(%s)" % s, seen, parent(seen[0]))

def auto(tag, f, seen, **controls):
    try:
        it = start(f, **controls)
        before = list(seen)
        if local:
            manual = ui._interacts[pages[-1]["id"]].manual is not None
            ui._update(pages[-1]["id"], json.dumps({"n": 7}), True)
        else:
            manual = bool(it.manual)
            with contextlib.redirect_stdout(io.StringIO()):
                it.children[0].value = 7
        print(tag, "manual" if manual else "automatic", before, seen)
    except Exception as e:
        print(tag, type(e).__name__)
def without(seen):
    def f(n=5):
        seen.append(n)
    return f
def anything(seen):
    def f(n=5, **more):
        seen.append((n, sorted(more.items())))
    return f
def true(seen):
    def f(n=5, auto_update=True):
        seen.append((n, auto_update))
    return f
def false(seen):
    def f(n=5, auto_update=False):
        seen.append((n, auto_update))
    return f
for name, make in [("without", without), ("anything", anything), ("true", true), ("false", false)]:
    for given in [{}, {"auto_update": False}, {"auto_update": True}, {"auto_update": False, "n": (1,9)}]:
        seen = []
        auto("%s %s" % (name, sorted(given.items())), make(seen), seen, **given)

# a labelled slider of exact rationals starts at the parameter's own default where that is equal to a step, decimals too,
# whether its steps are few or many
for ends in ((0, 10, 1/10), (0, 10, 1/100), (-3, 400, 1/7)):
    for d in (2.5, float(2.5), 0.1, 2.505, 7/2, 10.0, -1.0, 5000.0, RealField(100)(2.5), 1/3, 9.99, float('nan'), float('inf'), 'a'):
        seen = []
        def f(t=d):
            seen.append(t)
        it = start(f, t=('Time', slider(*ends)))
        print(ends, d, seen)
if local:
    builtins.__pyjs_host__ = original
