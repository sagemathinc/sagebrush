# Symbolic calculus as Sage 10.10 (audit B69's P1s): what assume() implies for bool() of a relation, its
# consistency check, solve() of Python's booleans, and a series' truncation below its order.
#
# Every assumption block starts from forget(); the inconsistent assumptions come last (Sage's Maxima keeps a
# refused fact after forget(), which would change the rows after it).  The arbitrary constants of solve(True, x)
# are numbered by the session in Sage (c3515): printed here as c#.
# Left out: the repr of an exact series such as (1/x).series(x, 0) (Sage prints no O-term) and the series methods
# default_prec and is_terminating_series; assume(x, 'positive'), which Sage refuses (not one of its features).
import re

def show(label, f):
    try:
        v = f()
        print(label, "|", re.sub(r"\bc\d+\b", "c#", repr(v)))
    except Exception as e:
        print(label, "| ERR", type(e).__name__, "|", e)

var('y z n')
assumption_sets = [
    ("x>1", [x > 1]), ("x>=0", [x >= 0]), ("x<0", [x < 0]), ("x<=-2", [x <= -2]), ("2*x+1>0", [2*x + 1 > 0]),
    ("x>1,x<3", [x > 1, x < 3]), ("x>=0,x<=0", [x >= 0, x <= 0]), ("x>0,y>0", [x > 0, y > 0]),
    ("x>0,y<0", [x > 0, y < 0]), ("x>y", [x > y]), ("x>=y+1", [x >= y + 1]), ("x>1/2 integer", [(n, 'integer'), n > 1/2]),
    ("x real", [(x, 'real')]),
    ("x>0 (y unknown)", [x > 0]), ("x==2", [x == 2]),
]
queries = [
    ("x>0", lambda: x > 0), ("x>=0", lambda: x >= 0), ("x<0", lambda: x < 0), ("x>1", lambda: x > 1),
    ("x>=1", lambda: x >= 1), ("x>2", lambda: x > 2), ("x<2", lambda: x < 2), ("x!=0", lambda: x != 0),
    ("x==0", lambda: x == 0), ("x==2", lambda: x == 2), ("2*x>2", lambda: 2*x > 2), ("x^2>1", lambda: x^2 > 1),
    ("x^2>=0", lambda: x^2 >= 0), ("x^3<0", lambda: x^3 < 0), ("x+1>2", lambda: x + 1 > 2), ("-x<0", lambda: -x < 0),
    ("x/2>0", lambda: x/2 > 0), ("x+y>0", lambda: x + y > 0), ("x*y>0", lambda: x*y > 0), ("x*y<0", lambda: x*y < 0),
    ("x-y>0", lambda: x - y > 0), ("y<x", lambda: y < x), ("x>y", lambda: x > y), ("x-y>=1", lambda: x - y >= 1),
    ("x-y>2", lambda: x - y > 2), ("n>=1", lambda: n >= 1), ("n>1", lambda: n > 1), ("exp(x)>0", lambda: exp(x) > 0),
    ("sqrt(x)>0", lambda: sqrt(x) > 0), ("x^2+1>0", lambda: x^2 + 1 > 0), ("z>0", lambda: z > 0),
]
for an, assumed in assumption_sets:
    forget()
    for a in assumed:
        assume(*a) if isinstance(a, tuple) else assume(a)
    for qn, q in queries:
        show("[%s] bool(%s)" % (an, qn), lambda: bool(q()))
forget()

# assumptions consistent with the others are kept
for an, rels in [("x>1 then x>3", [x > 1, x > 3]), ("x>=0 then x<=0", [x >= 0, x <= 0]), ("x>y then x>y-1", [x > y, x > y - 1])]:
    forget()
    for r in rels:
        assume(r)
    show("[%s] assumptions()" % an, lambda: assumptions())
forget()

# solve of Python's booleans
for label, f in [("solve(False, x)", lambda: solve(False, x)), ("solve(True, x)", lambda: solve(True, x)),
                 ("solve(x == x, x)", lambda: solve(x == x, x)), ("solve(0 == 1, x)", lambda: solve(SR(0) == 1, x)),
                 ("solve([False], x)", lambda: solve([False], x)), ("solve([x==1, False], x)", lambda: solve([x == 1, False], x)),
                 ("solve(False, x, y)", lambda: solve(False, x, y)), ("solve(x^2+1==x^2, x)", lambda: solve(x^2 + 1 == x^2, x)),
                 ("solve(False, x, solution_dict=True)", lambda: solve(False, x, solution_dict=True)),
                 ("solve(True, x, solution_dict=True)", lambda: solve(True, x, solution_dict=True)),
                 ("solve([x==1, True], x)", lambda: solve([x == 1, True], x))]:
    show(label, f)

# a series keeps only the terms below its order
for label, f in [("x.series(x,0)", lambda: x.series(x, 0)), ("x.series(x,0).truncate()", lambda: x.series(x, 0).truncate()),
                 ("(1+x).series(x,0)", lambda: (1 + x).series(x, 0)), ("(1+x).series(x,0).truncate()", lambda: (1 + x).series(x, 0).truncate()),
                 ("(1/x).series(x,0).truncate()", lambda: (1/x).series(x, 0).truncate()),
                 ("(1/x+x).series(x,0).truncate()", lambda: (1/x + x).series(x, 0).truncate()),
                 ("x.series(x,1).truncate()", lambda: x.series(x, 1).truncate()), ("x.series(x,2).truncate()", lambda: x.series(x, 2).truncate()),
                 ("sin(x).series(x,0).truncate()", lambda: sin(x).series(x, 0).truncate()), ("sin(x).series(x,1).truncate()", lambda: sin(x).series(x, 1).truncate()),
                 ("exp(x).series(x,0)", lambda: exp(x).series(x, 0)), ("exp(x).series(x,0).truncate()", lambda: exp(x).series(x, 0).truncate()),
                 ("x.series(x,-1)", lambda: x.series(x, -1)), ("x.series(x,-1).truncate()", lambda: x.series(x, -1).truncate()),
                 ("(x^2).series(x,0).truncate()", lambda: (x^2).series(x, 0).truncate()),
                 ("x.series(x==1,0).truncate()", lambda: x.series(x == 1, 0).truncate()), ("x.series(x==1,1).truncate()", lambda: x.series(x == 1, 1).truncate()),
                 ("(1/x^2).series(x,-1).truncate()", lambda: (1/x^2).series(x, -1).truncate()),
                 ("(1/x^2+1/x+1).series(x,-1).truncate()", lambda: (1/x^2 + 1/x + 1).series(x, -1).truncate()),
                 ("(1/(1-x)).series(x,3)", lambda: (1/(1 - x)).series(x, 3)), ("cos(x).series(x,4).truncate()", lambda: cos(x).series(x, 4).truncate())]:
    show(label, f)

# inconsistent assumptions are refused, and the earlier ones stay (last: see above)
for an, rels in [("x>1 then x<=1", [x > 1, x <= 1]), ("x>1 then x==0", [x > 1, x == 0]), ("x<0 then x>0", [x < 0, x > 0]),
                 ("x>y then y>x", [x > y, y > x]), ("x>=1 then x<1", [x >= 1, x < 1])]:
    forget()
    try:
        for r in rels:
            assume(r)
        print("[%s] accepted" % an)
    except ValueError as e:
        print("[%s] ValueError | %s" % (an, e))
    show("[%s] assumptions()" % an, lambda: assumptions())
forget()
