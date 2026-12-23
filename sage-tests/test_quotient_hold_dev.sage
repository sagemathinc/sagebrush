# Where our answers differ from Sage 10.10's on purpose: see test_quotient_hold_dev.deviations.md
def row(name, f):
    try:
        r = repr(f())
    except Exception as e:
        r = type(e).__name__
    print(name, "->", r)

R = PolynomialRing(QQ, 'x,y'); x, y = R.gens(); Q = R.quo([x**2]); a, b = Q.gens(); D = Q.ideal(a)
u, v, w = PolynomialRing(QQ, 'x,y,z').gens()
row("a + z", lambda: a + w)
row("parent of a + u", lambda: (a + u).parent() == Q)
row("b/v", lambda: b/v)
row("R ideal == Q ideal", lambda: (R.ideal(x) == D, D == R.ideal(x)))
row("R ideal <= Q ideal", lambda: R.ideal(x) <= D)
row("Q ideal >= R ideal", lambda: D >= R.ideal(x))
row("other ring *", lambda: D*R.quo([x]).ideal(0))
row("None +", lambda: D + None)
def star(m):
    d = {}
    exec("from %s import *" % m, d)
    return "solve" in d
row("star sage.sat", lambda: star("sage.sat"))
row("star sage.sat.boolean_polynomials", lambda: star("sage.sat.boolean_polynomials"))
def one():
    from sage.sat.boolean_polynomials import solve
row("solve", one)
row("E6 0-arrows", lambda: crystals.KirillovReshetikhin(['E', 6, 1], 2, 1).module_generator().f(0))
import _capacity
figure = _capacity.heap_figure
_capacity.heap_figure = lambda: 1000
# (no room for a table: the lists are counted one at a time)
row("no table", lambda: (Partitions(40, max_part=3).cardinality(), Partitions(40, length=2).cardinality(), Compositions(12, max_part=3).cardinality()))
row("no room for a product", lambda: Q.ideal(a, b, a + b)**3)
_capacity.heap_figure = figure
row("table", lambda: (Partitions(40, max_part=3).cardinality(), Partitions(40, length=2).cardinality(), Compositions(12, max_part=3).cardinality()))
K = crystals.KirillovReshetikhin(['E', 6, 1], 2, 1)
row("E6 foreign elements", lambda: K(crystals.Letters(['E', 6])((1,))))
row("E6 foreign elements 5", lambda: K.classical_decomposition()(5))
row("E6 empty", lambda: K([]) == K.module_generators[0])
L = crystals.Letters(['E', 6]); K = crystals.KirillovReshetikhin(['E', 6, 1], 1, 2)
row("E6 from factors", lambda: K([L((1,)), L((1,))]) == K.module_generators[0])
