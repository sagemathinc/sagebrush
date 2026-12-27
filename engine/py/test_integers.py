"""Where Sage gives an Integer, the library gives the user one (sagebrush/_integers.py): how, and that no name is forgotten.

    python engine/py/test_integers.py          # needs `pip install sagebrush` (or a dev build)

The types themselves are in sage-tests/test_integer_types.sage and test_integer_quotients.sage, printed by Sage.  Here:
the wrapped functions and methods are what they were to help(), inspect, pickle and a user's subclass; the library's own
modules still see ints; and a public function or method that gives the user an int is one of the names below, for which
Sage 10.10 has an int too.  A new name that fails here: ask Sage for type(value).  If that is an Integer, put the name in
METHODS or FUNCTIONS of _integers.py and a row in test_integer_types.sage; if not, in INTS here.
"""
import sys

if sys.implementation.name == "pyjs":
    print("integers: skipped (this runtime has one type of integer)")
    sys.exit(0)
import functools
import inspect
import io
import os
import pickle
import pydoc
import signal
import threading
import warnings

import sagebrush.sage as S
from sagebrush import _integers
from sagebrush.sage import *  # noqa: F401,F403
from sagebrush.sage import Integer, EllipticCurve, QuadraticField, ZZ, euler_phi, factor, gcd, lcm, matrix, prod, vector

warnings.simplefilter("ignore")
bad = []


def check(what, ok):
    if not ok:
        bad.append(what)
        print("WRONG", what)


def is_Z(x):
    return type(x) is Integer


# ---------------------------------------------------------------- the tables name what there is
import _sage_matrix  # noqa: E402  (the library's module, as the library imports it)
import _sage_poly    # noqa: E402
import sage_all      # noqa: E402

for module, classes in _integers.METHODS.items():
    m = __import__(module)
    for cls, text in classes.items():
        for name, places in _integers._table(text):
            f = vars(vars(m)[cls]).get(name) if cls in vars(m) else None
            check("%s.%s.%s is there and wrapped" % (module, cls, name), getattr(f, "_sagebrush_integers", None) == places)
for name, places in _integers._table(_integers.FUNCTIONS):
    check("%s is wrapped" % name, getattr(S, name)._sagebrush_integers == places)
    check("the library's own %s is not" % name, not hasattr(getattr(sage_all, name), "_sagebrush_integers"))

# ---------------------------------------------------------------- name, docstring, signature, pickling
Matrix, Polynomial = _sage_matrix.Matrix, _sage_poly.Polynomial
for f, plain in ((gcd, sage_all.gcd), (euler_phi, sage_all.euler_phi), (factor, sage_all.factor), (prod, sage_all.prod)):
    check("name of %r" % f, f.__name__ == plain.__name__ and f.__qualname__ == plain.__qualname__)
    check("docstring of %r" % f, f.__doc__ and f.__doc__ == plain.__doc__)
    check("signature of %r" % f, inspect.signature(f) == inspect.signature(plain))
    check("help of %r" % f, str(inspect.signature(plain)) in pydoc.render_doc(f, renderer=pydoc.plaintext) and f.__doc__.split("\n")[0] in pydoc.render_doc(f, renderer=pydoc.plaintext))
    check("source of %r" % f, inspect.getsource(f) == inspect.getsource(plain))
    check("pickle of %r" % f, pickle.loads(pickle.dumps(f)) is f)
for cls, name in ((Matrix, "det"), (Polynomial, "degree"), (Matrix, "__getitem__")):
    f = vars(cls)[name]
    g = f.__wrapped__
    check("name of %r" % f, (f.__name__, f.__qualname__, f.__module__, f.__doc__) == (g.__name__, g.__qualname__, g.__module__, g.__doc__))
    check("signature of %r" % f, inspect.signature(f) == inspect.signature(g))
M, p, v = matrix(ZZ, [[1, 2], [3, 4]]), ZZ["x"]([1, 2, 3]), vector(ZZ, [1, 2, 3])
check("a method is pickled", is_Z(pickle.loads(pickle.dumps(M.det))()))
check("objects are pickled", [pickle.loads(pickle.dumps(x)) == x for x in (M, p, v, factor(12), EllipticCurve("11a1"))] == [True] * 5)


# ---------------------------------------------------------------- a user's subclass
class MyGraph(S.Graph):
    def eccentricity(self, *args, **kwds):
        self.seen = super().eccentricity(*args, **kwds)
        return [n + 1 for n in self.seen]


class MyGroup(type(S.SymmetricGroup(4))):
    def order(self):
        return super().order()/5


H = MyGraph({0: [1, 2], 1: [2]})
check("super() of a wrapped method", H.eccentricity() == [2, 2, 2] and list(map(type, H.seen)) == [Integer]*3)
check("and the library calls the user's", MyGroup(4).order() == S.QQ(24)/5)
check("a method that is inherited", is_Z(type("Plain", (type(S.SymmetricGroup(4)),), {})(4).degree()))
check("a method called through its class", is_Z(Matrix.det(M)))

# ---------------------------------------------------------------- who calls
check("a function", is_Z(gcd(4, 6)) and is_Z(lcm(4, 6)) and gcd(4, 6)/lcm(4, 6) == S.QQ(1)/6)
check("map, partial, a lambda, reduce", all(map(is_Z, [
    next(map(M.__class__.det, [M])), functools.partial(gcd, 4)(6), (lambda: M.det())(), functools.reduce(gcd, [4, 6, 8]), next(map(p.__getitem__, [1]))])))
check("a comprehension and a generator", all(is_Z(x) for x in v) and all(map(is_Z, [M[0, 1] for _ in "a"])))
seen = []
sorted([M, M*M], key=lambda A: seen.append(type(A.det())) or A.det())
check("the key of sorted", seen == [Integer, Integer])
check("sum and prod of a map", is_Z(S.sum(map(p.__getitem__, [0, 1]))) and is_Z(prod(map(euler_phi, [5, 7]))))
t = threading.Thread(target=lambda: seen.append(type(M.det())))
t.start()
t.join()
check("in a thread", seen[-1] is Integer)
check("an unknown caller", is_Z(eval("M.det()", {"M": M})))
library = {_integers.LIBRARY: True, "M": M, "p": p, "v": v}
check("a caller in the library", eval("[type(x) for x in (M.det(), p.degree(), v[0], M[0, 1])] + [type(x) for x in v]", library) == [int]*7)
exec("def call(f, *a):\n    return f(*a)", library)
seen = library["call"](lambda: [type(M.det()), type(p.degree())])
check("a user's function called by the library", seen == [Integer, Integer])
check("a user's function given to the library", matrix(ZZ, 1, 1, lambda i, j: seen.append(type(gcd(4, 6))) or 1) == 1 and seen[-1] is Integer)
check("big and negative numbers", all(map(is_Z, [gcd(10**40, 10**30), matrix(ZZ, [[-10**30]]).det(), *vector(ZZ, [10**30, -5, 7])])) and list(vector(ZZ, [10**30, -5])) == [10**30, -5])
check("other types are left alone", type(M.nrows()) is int and type(prod(range(1, 4))) is int and type(sage_all.gcd(4, 6)) is int and M.is_square() is True)
check("rank(C) is as C.rank()", [type(S.rank(S.CartanType(c))) for c in (["F", 4], ["A", 3])] == [int, Integer])
check("all square roots", all(map(is_Z, S.sqrt(4, all=True))) and is_Z(S.sqrt(4)))

# ---------------------------------------------------------------- no name is forgotten
OBJECTS = """12; 3/4; 5/2; RR(2.5); RDF(2.5); RealField(100)(3); CC(2,1); QQbar(2); factor(360); factor(3/4); factor(x^2 - 1)
QQ; ZZ; RR; RDF; GF(7); GF(9, 'a'); Zmod(12); GF(9, 'a').gen(); Mod(5, 12); Qp(5); Qp(5)(75); Zp(3)
ZZ['x']; ZZ['x']([6, -4, 2, 8]); QQ['x']([6, -4, 1/2]); GF(5)['x']([1, 2, 3]); RR['t']([1, 2]); QQ['x,y'].gen(0)^2*3; QQ[['t']]; 1 + QQ[['t']].gen()^3
matrix(ZZ, [[2, 4], [6, 9]]); matrix(QQ, [[1/2, 3], [4, 5]]); matrix(GF(7), [[1, 2], [3, 4]]); matrix(GF(2), [[1, 1], [1, 1]]); vector(ZZ, [1, 2, 3])
vector(GF(5), [1, 2, 3]); MatrixSpace(ZZ, 2, 3); QQ^3; ZZ^3; (QQ^3).subspace([[1, 2, 3]])
QuadraticField(-23, 'a'); QuadraticField(-23, 'a').gen(); QuadraticField(-23, 'a').class_group(); QuadraticField(5, 'a').unit_group()
QuadraticField(-23, 'a').ideal(2); QuadraticField(5, 'a').primes_above(11)[0]; QuadraticField(-23, 'a').maximal_order(); CyclotomicField(12)
QuadraticField(5, 'a').prime_above(11).residue_field(); QuadraticField(5, 'a').galois_group()
SymmetricGroup(4); SymmetricGroup(4)('(1,2,3)'); AlternatingGroup(5); DihedralGroup(6); AbelianGroup([2, 6]); TransitiveGroup(8, 47); SymmetricGroup(3).algebra(QQ)
EllipticCurve('11a1'); EllipticCurve('37a1')([0, 0]); EllipticCurve(GF(101), [2, 3]); EllipticCurve('11a1').local_data(11)
graphs.PetersenGraph(); DiGraph({0: [1, 2], 1: [2]}); Partition([4, 2, 1]); Partitions(6); Permutation([3, 1, 4, 2]); StandardTableaux([3, 2]).first(); Set([1, 2, 3])
DirichletGroup(13); DirichletGroup(13).gen(); Gamma0(12); Gamma1(13); CuspForms(23, 2); ModularForms(11, 2).basis()[0]; Newforms(23, names='a')[0]
ModularSymbols(11); ModularSymbols(37).cuspidal_submodule(); continued_fraction(415/93); CartanType(['F', 4]); CartanMatrix(['A', 3]); codes.HammingCode(GF(2), 3)
Polyhedron(vertices=[[0, 0], [1, 0], [0, 1]]); Polyhedron(vertices=[[1, 0], [0, 1]]).faces(1)[0]; WeylGroup(['A', 3]); x^2 + 3*x"""
ARGUMENTS = "12; 12, 18; [4, 6]; 7/2; 2.5; 100, 7; 3, 5, 7; x^2 - 1; matrix(ZZ, [[2, 4], [6, 9]]); vector([1, 2, 3])"
# In Sage 10.10 these give a Python int too, or their value is of another type there (EdgesView, an enumerated set,
# PARI's integers), or there is no such name.
INTS = """AlternatingGroup.cycle_type_counts AlternatingGroup.domain AlternatingGroup.ngens AlternatingGroup.orbits CartanType_.index_set CartanType_.rank
CartanType_.special_node ClassGroup.ngens ComplexNumber.prec DiGraph.add_vertex DiGraph.connected_components
DiGraph.strongly_connected_components DiGraph.to_dictionary DiGraph.vertices DihedralGroup.blocks_all DihedralGroup.cycle_type_counts
DihedralGroup.domain DihedralGroup.ngens DihedralGroup.orbits DirichletGroup.ngens EllipticCurve_rational_field.real_components Expression.nops
Expression.number_of_operands Expression.roots FFMatrix.dict FFMatrix.dimensions FFMatrix.eigenvectors_left FFMatrix.eigenvectors_right
FFMatrix.fcp FFMatrix.left_eigenvectors FFMatrix.left_nullity FFMatrix.ncols FFMatrix.nonpivots FFMatrix.nonzero_positions FFMatrix.nrows
FFMatrix.nullity FFMatrix.pivot_rows FFMatrix.pivots FFMatrix.right_eigenvectors FFMatrix.right_nullity FFVector.degree FFVector.dict
FFVector.nonzero_positions FFVector.support Factorization.copy Factorization.subs FieldGroup.cycle_type_counts FieldGroup.domain FieldGroup.ngens
FieldGroup.orbits FiniteField_ext.factored_order FiniteField_ext.factored_unit_order FiniteField_ext.ngens Graph.add_vertex Graph.center
Graph.coloring Graph.connected_components Graph.degree_histogram Graph.edges Graph.edges_incident Graph.independent_set Graph.lex_BFS
Graph.matching Graph.periphery Graph.to_dictionary Graph.vertex_cover Graph.vertices Integer.bit_count Integer.bit_length
IntegerFactorization.radical IntegerModRing_.factored_order IntegerModRing_.factored_unit_order IntegerModRing_.ngens IntegerRing_class.ngens
MPolynomial.dict MPolynomial.exponents MPolynomial.factor MPolynomial.squarefree_decomposition Matrix.dict Matrix.dimensions
Matrix.eigenvectors_left Matrix.eigenvectors_right Matrix.left_eigenvectors Matrix.left_nullity Matrix.ncols Matrix.nrows Matrix.nullity
Matrix.pivots Matrix.rank Matrix.right_eigenvectors Matrix.right_nullity MatrixSpace_.dims MatrixSpace_.ncols MatrixSpace_.nrows
ModularSymbols.dimension ModularSymbols.rank ModularSymbols.sign ModularSymbols.weight NumberFieldElement.factor NumberFieldIdeal.factor NumberField_absolute.ngens
NumberField_absolute.number_of_roots_of_unity PermutationGroupElement.cycle_tuples PermutationGroupElement.dict PermutationGroupElement.domain
PermutationGroupElement.sign PermutationGroupElement.tuple PolyhedronFace.n_vertices Polynomial.dict Polynomial.exponents Polynomial.factor
Polynomial.roots Polynomial.squarefree_decomposition PolynomialInexact.dict PolynomialInexact.exponents PolynomialInexact.factor
PolynomialInexact.roots PolynomialRing_.ngens Polynomial_ff.exponents Polynomial_ff.factor Polynomial_ff.squarefree_decomposition
PrimeIdeal.factor Rational.factor RealDoubleElement.prec RealDoubleField_.ngens RealDoubleField_.prec RealDoubleField_.precision
ResidueField.factored_order ResidueField.factored_unit_order ResidueField.ngens Series.exponents SeriesRing_.ngens StandardTableau.size
SymmetricGroup.cycle_type_counts SymmetricGroup.domain SymmetricGroup.ngens SymmetricGroup.orbits SymmetricGroup.rank TransitiveGroup.blocks_all
TransitiveGroup.cycle_type_counts TransitiveGroup.domain TransitiveGroup.ngens TransitiveGroup.orbits UnitGroup.ngens UnitGroup.rank Vector.dict
WeylGroup_.index_set _Algebra.ngens _ModularSymbolsSubspace.sign _ModularSymbolsSubspace.weight _RealField.ngens _RealLiteral.sign factor flatten
moebius pAdicFieldCappedRelative.ngens pAdicRingCappedRelative.ngens rank sgn sign"""


def has_int(v, depth=0):
    t = type(v)
    if t is int:
        return True
    if depth > 4 or t in (str, bool, float, range) or v is None:
        return False
    if isinstance(v, dict):
        return any(has_int(k, depth + 1) or has_int(x, depth + 1) for k, x in v.items())
    if isinstance(v, (list, tuple, set, frozenset)):
        return any(has_int(x, depth + 1) for x in v)
    return False


class Late(BaseException):
    pass


def late(*args):
    raise Late


def answer(f, *args):
    """f(*args), or None when it fails, prints or takes long."""
    out, sys.stdout = sys.stdout, io.StringIO()
    signal.alarm(5)
    try:
        return f(*args)
    except (Exception, Late, SystemExit):
        return None
    finally:
        signal.alarm(0)
        sys.stdout = out


def scan():
    from sagebrush.preparse import preparse
    names = {k: getattr(S, k) for k in S.__all__}
    value = lambda text: eval(preparse(text), dict(names))
    skip = ("random", "randint", "randrange", "interact", "plot", "show", "save", "dump", "tachyon", "latex", "write", "an_element", "sample", "choice", "seed")
    found = {}
    for text in OBJECTS.replace("\n", "; ").split("; "):
        x = value(text)
        for name in dir(x):
            if name[0] != "_" and not any(s in name for s in skip):
                f = answer(getattr, x, name)
                if callable(f) and has_int(answer(f)):
                    found.setdefault("%s.%s" % (type(x).__name__, name), "(%s).%s()" % (text, name))
    arguments = [value("(%s,)" % text) for text in ARGUMENTS.split("; ")]
    for name, f in names.items():
        if inspect.isfunction(f) and not any(s in name for s in skip):
            for text, args in zip(ARGUMENTS.split("; "), arguments):
                if has_int(answer(f, *args)):
                    found.setdefault(name, "%s(%s)" % (name, text))
                    break
    return found


if hasattr(signal, "SIGALRM"):
    signal.signal(signal.SIGALRM, late)
    os.chdir(__import__("tempfile").mkdtemp())
    found, known = scan(), set(INTS.split())
    if "--print" in sys.argv:
        print("\n".join("%s\t%s" % kv for kv in sorted(found.items())))
    else:
        for name in sorted(set(found) - known):
            check("%s: a Python int in %s; what has Sage?" % (name, found[name]), False)
        for name in sorted(known - set(found)):
            check("%s gives no int any more: take it out of INTS" % name, False)

print("integers: %d classes, %d functions, %d names with an int: %s" % (
    sum(map(len, _integers.METHODS.values())), len(_integers.FUNCTIONS.split()), len(INTS.split()), "%d wrong" % len(bad) if bad else "ok"))
sys.exit(1 if bad else 0)
