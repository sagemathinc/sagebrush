"""Where Sage gives an Integer, the library gives the user one (sagebrush/_integers.py): how, and that no name is forgotten.

    python engine/py/test_integers.py          # needs `pip install sagebrush` (or a dev build)

The types themselves are in sage-tests/test_integer_types.sage and test_integer_quotients.sage, printed by Sage.  Here:
the wrapped functions and methods are what they were to help(), inspect, pickle and a user's subclass; plain Python ints that
go in give what Sage gives for them; the library's own
modules still see ints; and a public function or method that gives the user an int is one of the names below, for which
Sage 10.10 has an int too.  A new name that fails here: ask Sage for type(value).  If that is an Integer, put the name in
METHODS or FUNCTIONS of _integers.py and a row in test_integer_types.sage; if not, in INTS here.
"""
import sys

if sys.implementation.name == "pyjs":
    print("integers: skipped (this runtime has one type of integer)")
    sys.exit(0)
import builtins
import functools
import inspect
import io
import itertools
import math
import operator
import os
import pickle
import pydoc
import signal
import subprocess
import threading
import warnings
from copy import copy as copy_of, deepcopy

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
EXPORTED = list(_integers._table(_integers.FUNCTIONS))
for name, places in EXPORTED:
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


def signature(f, **kwds):
    try:
        return inspect.signature(f, **kwds)
    except ValueError:  # (int.__round__ says nothing of its own before Python 3.14)
        return None


def is_kept(f):
    """Whether pickle finds f, and its name, docstring and signature are the plain function's, true also of a call by keyword."""
    g, i, j = f.__wrapped__, signature(f), signature(f, follow_wrapped=False)
    named = [q.name for q in j.parameters.values() if q.kind not in (q.VAR_POSITIONAL, q.VAR_KEYWORD)]
    return (pickle.loads(pickle.dumps(f)) is f and (f.__name__, f.__doc__) == (g.__name__, g.__doc__) and i == signature(g)
            and (len(named) < len(j.parameters) or named == list(i.parameters)))


for name, _ in EXPORTED:
    check("%s is kept" % name, is_kept(getattr(S, name)) or name == "pow" and S.pow.__doc__ == pow.__doc__)  # (pow has Python's help)
for module, classes in _integers.METHODS.items():
    for cls, text in classes.items():
        for name, _ in _integers._table(text):
            check("%s.%s.%s is kept" % (module, cls, name), is_kept(vars(vars(__import__(module))[cls])[name]))
check("aliases stay one function", S.ln is S.log and S.mul is S.prod and S.ceiling is S.ceil and S.real is S.real_part and S.imag is S.imag_part
      and S.derivative is S.diff and Polynomial.lc is Polynomial.leading_coefficient)
check("moebius.range is pickled", pickle.loads(pickle.dumps(S.moebius.range)) is S.moebius.range and is_Z(S.moebius.range(1, 3)[0]))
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
w = vector(ZZ, [2, 3])
it = iter(w)
w[0] = 9
check("an iterator reads the vector when it is asked", next(it) == 9 and is_Z(next(it)))
w = vector(ZZ, [1]*5)
for i, x in enumerate(w):
    if i < 4:
        w[i + 1] = w[i + 1] + x
check("a loop sees what it writes", w == vector(ZZ, [1, 2, 3, 4, 5]))
seen = []
next(map(seen.append, iter(p)))
check("and nothing is read before", seen == [1] and is_Z(seen[0]))
check("~n is 1/n for the user", ~Integer(7) == S.QQ(1)/7 and ~M.det() == S.QQ(1)/-2 and ~7 == -8 and eval("~n", {**library, "n": Integer(7)}) == -8)
F = factor(-12)
check("a factorization keeps its unit", (str(F), F.unit(), F.value()) == ("-1 * 2^2 * 3", -1, -12) and [type(e) for _, e in F] == [Integer]*2)
G = deepcopy(F)
check("a deep copy too", (str(G), G.unit(), G.value(), G == F) == ("-1 * 2^2 * 3", -1, -12, True) and [type(e) for _, e in G] == [int]*2)
check("a call by keyword", v.__mul__(other=v) == 14 and is_Z(v.__mul__(other=v)) and M.__getitem__(**{list(inspect.signature(M.__getitem__).parameters)[0]: (0, 1)}) == 2)
check("big and negative numbers", all(map(is_Z, [gcd(10**40, 10**30), matrix(ZZ, [[-10**30]]).det(), *vector(ZZ, [10**30, -5, 7])])) and list(vector(ZZ, [10**30, -5])) == [10**30, -5])
check("other types are left alone", type(M.nrows()) is int and type(prod(range(1, 4))) is int and type(sage_all.gcd(4, 6)) is int and M.is_square() is True)
check("rank(C) is as C.rank()", [type(S.rank(S.CartanType(c))) for c in (["F", Integer(4)], ["A", Integer(3)])] == [int, Integer])
check("square roots of an Integer, and in SR of a plain int", all(map(is_Z, S.sqrt(ZZ(4), all=True))) and is_Z(S.sqrt(ZZ(4)))
      and [S.parent(a) for a in (S.sqrt(4), S.sqrt(4, extend=False), *S.sqrt(4, all=True))] == [S.SR]*4)
check("a plain int's parent is int, and its factorial one", S.parent(5) is int and S.parent(ZZ(5)) is ZZ and (S.factorial(3)/4, S.factorial(ZZ(3))/4) == (1.5, S.QQ((3, 2))))

# ---------------------------------------------------------------- plain Python, no preparser: 12 is an int
# The types that Sage 10.10 has for these: i is an int, I an Integer, Q a Rational, s a text, - something else; a list shows
# the types of its elements once, a tuple all of them.
PLAIN = {
    'i': """factorial(5); legendre_symbol(ZZ(2),ZZ(7)); ZZ(9).nbits(); ZZ(2).kronecker(7); graphs.PathGraph(3).order(); graphs.PathGraph(3).size(); graphs.PathGraph(3).degree(0);
graphs.CompleteGraph(3).girth(); graphs.PathGraph(3).chromatic_number(); graphs.PathGraph(3).wiener_index(); vector(ZZ,[1,2]).degree(); Partition([3,2,1]).length(); polytopes.cube().dim();
polytopes.cube().n_vertices(); ZZ['s,t'].ngens(); ZZ['s,t'].gen(0).nvariables(); AbelianGroup([2,4]).ngens(); codes.HammingCode(GF(2),3).minimum_distance(); RIF.prec();
LaurentSeriesRing(QQ,'u').gen().valuation(); pow(2,3); sum(vector(ZZ,[])); sum(vector(ZZ,[]),4); sum(ZZ['x'](0)); sum(matrix(ZZ,0,0)); sum([2,3],4); sum([True,True]); prod([],7); prod(iter([]),7);
prod([],z=5); prod([2,3],7); prod(range(1,5)); prod(vector(ZZ,[]),7); log(8,2); log(8,base=2); log(8,2,base=None); log(1,10); log(2**60,2); prime_pi(100); real(3);
imag(3); conjugate(3); graphs.PathGraph(3).eccentricity(0); CartanType(['A',2]).rank(); CartanType(['A',2])[1]; rank(CartanType(['A',2]));
CartanType(['A',18,1]).classical()[1]; CartanType(['F',ZZ(4)]).rank(); CartanType('E8').rank(); 1<<ZZ(2); 5>>ZZ(1); 1<<ZZ['x']([1,2,3]).degree(); ~7;
matrix(ZZ,2,2,[2,0,0,3]).eigenvectors_left()[0][2]; matrix(ZZ,[[1,2],[3,4]]).nrows()""",
    'I': """factorial(ZZ(5)); CC.characteristic(); PowerSeriesRing(QQ,'q').gen().valuation(); Graph([(0,1,2)],weighted=True).wiener_index(by_weight=True); sum(vector(ZZ,[]),ZZ(4)); sum(vector(ZZ,[2,3]),4); sum([2,3],ZZ(4)); sum(map(euler_phi,[3,5])); prod([],ZZ(7)); prod([2,ZZ(3)]);
prod(vector(ZZ,[2,3]),7); prod(x=vector(ZZ,[2])); prod(x=[]); prod(range(0)); prod(frozenset()); prod(Graph()); prod({}.items()); prod(k for k in []);
prod(map(euler_phi,[5,7])); prod([vector(ZZ,[1,2]),vector(ZZ,[2,3])]); log(8,ZZ(2)); log(ZZ(8),2); log(QQ(8),2); log(K.ideal(3).norm(),3); K.maximal_order()(2).norm(); K.maximal_order()(2).trace();
prime_pi(QQ((7,2))); prod(iter(vector(ZZ,[]))); gcd(4,6); lcm(4,6); euler_phi(12); fibonacci(10);
floor(2.5); ceil(QQ((7,2))); isqrt(17); moebius(30); moebius(n=30); sigma(12); valuation(12,2); dim(x=ZZ**2); rank(x=ZZ**2);
CartanType(['B',ZZ(4)]).rank(); rank(CartanType(['B',ZZ(4)])); CartanType(['A',ZZ(17),1]).classical().rank(); CartanType(['A',5,2]).rank();
CartanType([['A',19],['C',ZZ(20)]]).rank(); pow(ZZ(7),2,5); 7+ZZ(2); 7//ZZ(2); ZZ(1)<<2; ZZ(7)&3; round(RR(1.2),0); round(RDF(1.2),0);
round(RealField(100)(-3.5),0); round(RR(2.5)); round(RDF(2.5)); round(QQ((5,2)),0); next(iter(vector(ZZ,[2,3]))); next(reversed(vector(ZZ,[1,2])));
max(vector(ZZ,[1,2])); matrix(SR,2,2,[2,0,0,3]).eigenvectors_left()[0][2]; matrix(SR,2,2,[2,0,0,3]).eigenvectors_right()[0][2];
matrix(ZZ,[[1,2],[3,4]]).det(); sage_eval("fibonacci(10)")""",
    '(I,I,I)': """xgcd(4,6)""",
    '[I]': """divisors(12); graphs.PathGraph(3).eccentricity(); graphs.PathGraph(3).eccentricity([2,1,0]); graphs.PathGraph(3).eccentricity(algorithm='BFS');
graphs.PathGraph(3).eccentricity(algorithm='DHV'); Graph(1).eccentricity(); list(vector(ZZ,[2,3])); list(reversed(vector(ZZ,[1,2])));
list(ZZ['x']([1,2]))""",
    '[(I,I)]': """factor(12); ZZ['s,t'](12).factor(); factor(ZZ['s,t'](12)); factor(n=12); factor(-12); factor(2**62); factor(12)**1; list(factor(12))""",
    '[(I,i)]': """factor(2**63); ZZ['x'](12).factor(); QQ['s,t'](12).factor(); ZZ['s,t'](2**70).factor(); Partition([3,2,1]).corners(); factor(10**20); factor(QQ(12)); factor(12).gcd(factor(8)); factor(12).lcm(factor(8)); factor(12)*factor(3); factor(12)*2; factor(12)/2;
factor(12)**2; factor(12).subs(); ~factor(12); -factor(12); factor(12).radical(); copy(factor(12)); Factorization([(ZZ(2),ZZ(3))]);
prod([factor(12)]*2)""",
    '[Q]': """list(reversed(vector(QQ,[2,3]))); list(reversed(vector(QQ,[2,QQ((1,2))]))); list(K(2)); K(2).list(); divisors(QQ(12))""",
    '-': """diff(ZZ(2)); derivative(QQ(2)); (SR.var('x')**2).degree(SR.var('x'))""",
    '[-]': """identity_matrix(SR,2).list(); list(reversed(vector(GF(7),[2,3]))); list(reversed(vector(K,[2,3])))""",
    '[[-]]': """(2*SR.var('x')**2+3).coefficients()""",
    '[(-,i)]': """factor(K(12)); factor(ZZ['x']([-1,0,1]))**ZZ(2)""",
    '[(i,i)]': """Factorization([(2,3)]); Factorization([(2,3)]).gcd(Factorization([(2,1)]))""",
    '(I,I)': """factor(12)[0]; ZZ(7).quo_rem(2); divmod(ZZ(7),ZZ(2)); divmod(ZZ(7),2); divmod(7,ZZ(2))""",
    '[i]': """graphs.PathGraph(3).degree(); graphs.PathGraph(3).degree_sequence(); digraphs.Circuit(3).in_degree(); Permutation([2,1,3]).descents(); graphs.PathGraph(3).eccentricity([0,1]); graphs.PathGraph(3).eccentricity(by_weight=True);
graphs.PathGraph(3).eccentricity(algorithm='Floyd-Warshall-Python'); graphs.PathGraph(3).eccentricity(weight_function=lambda e: 1);
graphs.PathGraph(3).eccentricity(dist_dict={0:{0:0,1:1,2:2},1:{0:1,1:0,2:1},2:{0:2,1:1,2:0}})""",
    '{i:I}': """graphs.PathGraph(3).eccentricity(with_labels=True)""",
    '{i:i}': """graphs.PathGraph(3).eccentricity(by_weight=True,with_labels=True); graphs.PathGraph(3).eccentricity([0,1],with_labels=True)""",
    '[i,s]': """list(CartanType(['A',2]))""",
    '(s,i,i)': """tuple(CartanType(['A',12,1]))""",
    '(s,I,i)': """tuple(CartanType(['D',ZZ(5),ZZ(1)]))""",
    '[I,s]': """list(CartanType(['B',ZZ(4)]))""",
    '(i,i)': """divmod(7,2)""",
    'Q': """K.ideal(3).norm(); norm(K.ideal(3)); K(2).norm(); K(2).trace(); norm(K(2)); sum(K(2)); imag(QQ(2)); max(reversed(vector(QQ,[2,3])));
sum(reversed(vector(QQ,[2,3]))); prod(reversed(vector(QQ,[2,3]))); next(reversed(matrix(QQ,2,2,[1,2,3,4])[0])); next(reversed(matrix(QQ,2,2,[1,2,3,4]).column(0)));
~ZZ(7); ~ZZ(-1); ~matrix(ZZ,[[1,2],[3,5]]).det(); ZZ(12)/5; sage_eval("gcd(4,6)/lcm(4,6)")""",
    '[(i,I)]': """list(enumerate(vector(ZZ,[5,6])))""",
}


def kinds(v):
    t = type(v)
    if t is int or t is Integer or t is str:
        return "i" if t is int else "I" if t is Integer else "s"
    if isinstance(v, dict):
        return "{%s}" % ",".join(sorted({kinds(k) + ":" + kinds(x) for k, x in v.items()}))
    if t is tuple:
        return "(%s)" % ",".join(map(kinds, v))
    if isinstance(v, list):
        return "[%s]" % ",".join(sorted(set(map(kinds, v))))
    return "Q" if t.__name__ == "Rational" else "-"


for kind, text in PLAIN.items():
    for e in text.replace("\n", " ").split("; "):
        x = eval(e, {**{k: getattr(S, k) for k in S.__all__}, "K": QuadraticField(5, "a")})
        check("%s has the types %s, Sage has %s" % (e, kinds(x), kind), kinds(x) == kind)
check("Python's pow(3, n, 7) is an Integer where Python asks n",
      type(builtins.pow(3, ZZ(2), 7)) is (Integer if sys.version_info >= (3, 14) else int))
check("pow is Python's, and with a modulus an Integer if one of its arguments is", [
    (type(r), r) for r in (S.pow(*a) for a in ((3, ZZ(2), 7), (3, 2, ZZ(7)), (3, -2, ZZ(7)), (3, 2, 7), (3, -2, 7), (3, ZZ(2)), (2, -1), (2, 3, -5), (2, ZZ(-1)), (2, ZZ(3), -5), (2, 3, ZZ(-5)), (2, -1, ZZ(5)), (-2, ZZ(3), 5), (2, ZZ(3), True)))]
      == [(Integer, 2), (Integer, 2), (Integer, 4), (int, 2), (int, 4), (int, 9), (float, 0.5), (int, -2), (float, 0.5), (Integer, 3), (Integer, 3), (Integer, 3), (Integer, 2), (Integer, 0)])
check("a power of an Integer modulo 0 and modulo a negative number", [S.pow(ZZ(2), 3, m) for m in (0, -5, 5)] == [8, 3, 3] and S.pow(ZZ(4), -1, 0) == S.QQ((1, 4)))

# ---------------------------------------------------------------- iterators: backwards as forwards, copied, pickled
for R in (ZZ, S.QQ, S.GF(7), QuadraticField(5, "a"), S.RR, S.CC, S.SR, S.QQ["x"]):
    v = vector(R, [2, 3, 0])
    check("reversed over %s" % R, [(type(a), S.parent(a), a) for a in reversed(v)] == [(type(a), S.parent(a), a) for a in v][::-1] and S.parent(v[0]) is R)
    for it in (iter(v), reversed(v), iter(R["t"]([2, 3, 4]))) if R is not S.QQ["x"] else ():
        n, first = operator.length_hint(it), next(it)
        copies = [copy_of(it), deepcopy(it)] + ([pickle.loads(pickle.dumps(it))] if R is not S.SR else [])
        rest = list(it)
        check("a copy of an iterator over %s goes on by itself" % R, n == 3 and len(rest) == 2 and all(list(c) == rest for c in copies))
        check("at the end over %s too" % R, [operator.length_hint(it), list(copy_of(it)), list(deepcopy(it))] == [0, [], []])
check("2 and 3 are units of QQ", [a.is_unit() for a in reversed(vector(S.QQ, [2, 3]))] == [True, True])
v = vector(ZZ, [2, 3])
r = reversed(v)
v[1] = 9
check("reversed reads an entry when it is asked for", next(r) == 9)
data = pickle.dumps([iter(vector(ZZ, [2, 5000])), reversed(vector(S.QQ, [2, 5000]))])
run = subprocess.run([sys.executable, "-c", "import pickle, sys; print([[(x, type(x).__name__) for x in i] for i in pickle.loads(sys.stdin.buffer.read())])"],
                     input=data, stdout=subprocess.PIPE)
check("pickled for another process", run.stdout.decode().strip() == "[[(2, 'Integer'), (5000, 'Integer')], [(5000, 'Rational'), (2, 'Rational')]]")

# ---------------------------------------------------------------- NumPy: a rational is a number (values and dtypes from Sage 10.10)
check("the array protocol without NumPy", S.QQ((1, 2)).__array_interface__["typestr"][1:] == "f8" and S.QQ(2).__array_interface__["typestr"][1:] == "i8"
      and not hasattr(S.QQ(2**63), "__array_interface__") and not hasattr(S.QQ((10**400, 3)), "__array_interface__"))
try:
    import numpy as np
except ImportError:
    np = None
if np is not None:
    h, w, big = S.QQ((1, 2)), S.QQ(3), S.QQ(2**63)
    for kind, arrays in {
        "float64": [np.array(h), np.array([h]), np.array([h, 1]), np.array([1, h]), np.array([h, 1.5]), np.array([h, ZZ(1)]), np.array([h, w]), np.array([[h, 1], [2, 3]]),
                    np.array([w, 1.5]), np.array([S.QQ((10**30, 7))]), np.array([1, 2])*h, h*np.array([1, 2]), np.array([1, 2])/w, np.array([1., 2.])**h, np.array([h]*2) - w],
        "int64": [np.array(w), np.array([w]), np.array([w, 1]), np.array([w, ZZ(1)]), np.array([S.QQ(2**63 - 1)]), np.array([S.QQ(-2**63)]), np.array([1, 2])*w,
                  np.array([gcd(4, 6)/Integer(2)]), np.array([ZZ(3)]), np.array([ZZ(3), 2])],
        "object": [np.array(big), np.array([big]), np.array([big, 1]), np.array([h], dtype=object), np.array([h, None]), np.array([S.QQ(-2**63 - 1)]), np.array([ZZ(10**30)])],
        "complex128": [np.array([h, 1j])], "bool": [np.array([1, 2]) < h, w == np.array([1, 3])], "uint64": [np.array([ZZ(2**63)])],
    }.items():
        check("NumPy has the dtype %s: %s" % (kind, [a.dtype.name for a in arrays]), all(a.dtype == kind for a in arrays))
    check("exact past int64", np.array([big, 1]).tolist() == [2**63, 1] and type(np.array([big])[0]).__name__ == "Rational")
    M, a = matrix(ZZ, [[1, 2], [3, 4]]), np.array([1., 2.])
    check("NumPy's functions of a quotient", abs(np.exp(M.det()/Integer(3)) - 0.513417119032592) < 1e-15 and np.sin(a*(gcd(4, 6)/Integer(4))).round(8).tolist() == [0.47942554, 0.84147098]
          and np.linalg.inv(np.array([[x/Integer(2) for x in r] for r in M])).round(12).tolist() == [[-4, 2], [3, -1]]
          and np.histogram([d/Integer(2) for d in divisors(12)], 3)[0].tolist() == [4, 1, 1] and abs(np.mean([euler_phi(n)/Integer(n) for n in range(1, 6)]) - 0.6933333333333334) < 1e-15
          and np.array([h, 3, 2.5]).tolist() == [0.5, 3, 2.5] and np.maximum(h, a).tolist() == [1, 2])

# ---------------------------------------------------------------- a whole number of the symbolic ring, and a rational, where an integer is wanted (values and types from Sage 10.10;
# many more in sage-tests/test_symbolic_index.sage)
def value(text, **names):
    try:
        return eval(text, dict(vars(S), S=S, ZZ=ZZ, QQ=S.QQ, SR=S.SR, math=math, itertools=itertools, operator=operator, np=np, vector=vector, matrix=matrix, **names))
    except Exception as e:
        return type(e).__name__


sr_x = S.SR.var("x")
f, prime = 3*sr_x**2 + sr_x + 5, S.QuadraticField(5, "a").primes_above(5)[0]
SYMBOLIC = """operator.index(d) == 2 and type(operator.index(d)) is int; range(d) == range(2); [1, 2, 3][d] == 3; [1, 2, 3][:d] == [1, 2]; [0]*d == [0, 0]; 'ab'*d == 'abab'
math.factorial(d) == 2; math.gcd(d, 4) == 2; math.comb(5, d) == 10; type(math.floor(d)) is int; list(itertools.product([0, 1], repeat=d)) == [(0, 0), (0, 1), (1, 0), (1, 1)]
len(list(itertools.combinations(range(4), d))) == 6; vector([1, 2, 3])[d] == 3; [f.coefficient(x, k) for k in range(d + 1)] == [5, 1, 3]; QQ['t']([5, 6, 7])[d] == 7
matrix(ZZ, d, d).nrows() == 2; matrix(2, 2, d).det() == 4; parent(3 << d) is ZZ and 3 << d == 12; 24 >> d == 6; pow(3, d) == 9; parent(gcd(d, 4)) is SR and gcd(d, 4) == 2
parent(lcm(6, d)) is SR and lcm(6, d) == 6; gcd([d, 6, 4]) == 2; binomial(9, d) == 36; parent(falling_factorial(5, d)) is ZZ and falling_factorial(5, d) == 20
ZZ(3).powermod(d, 7) == 2; power_mod(3, d, 7) == 2; ZZ(24).digits(d) == [0, 0, 0, 1, 1]; ZZ(24).digits(padto=d + 1) == [4, 2, 0]; ZZ(24).str(d) == '11000'"""
if np is not None:
    SYMBOLIC += "; np.zeros(d).tolist() == [0, 0]; np.zeros((d, 1)).shape == (2, 1); np.arange(d).tolist() == [0, 1]; np.array([5, 6, 7])[d] == 7"
for name, d in (("the degree", f.degree(sr_x)), ("an exponent", f.coefficients(sr_x)[2][1]), ("a derivative", S.diff(2*sr_x, sr_x)), ("SR(2)", S.SR(2)), ("an entry over SR", matrix(S.SR, 1, 1, [2]).list()[0])):
    check("%s is an element of SR" % name, S.parent(d) is S.SR)
    for text in SYMBOLIC.replace("\n", "; ").split("; "):
        check("%s, d = 2: %s" % (name, text), value("bool(%s)" % text, d=d, f=f, x=sr_x) is True)
for d in (S.SR(5)/2, S.sqrt(S.SR(2)), sr_x, S.pi):
    for text in "operator.index(d); range(d); [1, 2][d]; [0]*d; math.factorial(d); vector([1, 2, 3])[d]; list(itertools.product([0, 1], repeat=d)); 3 << d; matrix(ZZ, d, d)".split("; ") + ["np.zeros(d)"]*(np is not None):
        check("%s refused in %s" % (d, text), value(text, d=d) == "TypeError")
RATIONAL = """range(d) == range(5); math.factorial(d) == 120; parent(gcd(d, 10)) is QQ and gcd(d, 10) == 5; binomial(7, d) == 21; ZZ(24).str(d) == '44'; ZZ(3).powermod(d, 7) == 5
power_mod(3, d, 7) == 5; parent(3**d) is QQ and 3**d == 243; parent(d) is QQ; matrix(ZZ, d, d).nrows() == 5"""
for name, d in (("a prime ideal's norm", prime.norm()), ("a divisor of a rational", S.divisors(S.QQ(10))[2]), ("a trace", S.QuadraticField(5, "a")(S.QQ((5, 2))).trace())):
    for text in RATIONAL.replace("\n", "; ").split("; "):
        check("%s, d = 5: %s" % (name, text), value("bool(%s)" % text, d=d) is True)
check("pow of an Integer with an exponent or a modulus of QQ or SR", value("[pow(ZZ(3), P.norm(), 7), pow(ZZ(2), 3, P.norm() + 5), pow(ZZ(2), SR(5), 7), pow(ZZ(2), ZZ(3), SR(7))]", P=prime) == [5, 8, 4, 1]
      and value("pow(ZZ(2), 3, QQ((7, 2)))") == value("pow(ZZ(2), x, 7)", x=sr_x) == "TypeError")
for text, expected in (("gcd(d, 2.5)", 1), ("lcm(d, 2.5)", 5), ("lcm(d, 0.5)", 1), ("gcd(S.RR(2.5), d)", 1), ("lcm(S.RR(2.5), d)", 5), ("gcd(d, 0.0)", 2)):
    check("%s, d = 2: the degree beside a decimal" % text, value("bool(%s == %s) and parent(%s) is SR" % (text, expected, text), d=f.degree(sr_x)) is True)
K = S.QuadraticField(5, "a")
b = K.extension(S.polygen(K)**2 + 1, "b").gen()
for v, expected in ((prime.absolute_norm(), 5), (K.ideal(3).absolute_norm(), 9), (b.absolute_norm(), 1), ((b + 1).norm(S.QQ), 4), ((b + 1).trace(S.QQ), 4), *zip(S.xgcd(S.QQ((4, 3)), 2), (S.QQ((2, 3)), 0, S.QQ((1, 3))))):
    check("%r is the rational %s" % (v, expected), S.parent(v) is S.QQ and v == expected)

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
DiGraph.connected_components_number DiGraph.connected_components_sizes DiGraph.number_of_connected_components
DiGraph.strongly_connected_components DiGraph.to_dictionary DiGraph.vertices DihedralGroup.blocks_all DihedralGroup.cycle_type_counts
DihedralGroup.domain DihedralGroup.ngens DihedralGroup.orbits DirichletGroup.ngens EllipticCurve_rational_field.real_components Expression.nops
Expression.number_of_operands Expression.roots FFMatrix.dict FFMatrix.dimensions FFMatrix.eigenvectors_left FFMatrix.eigenvectors_right
FFMatrix.fcp FFMatrix.left_eigenvectors FFMatrix.left_nullity FFMatrix.ncols FFMatrix.nonpivots FFMatrix.nonzero_positions FFMatrix.nrows
FFMatrix.nullity FFMatrix.pivot_rows FFMatrix.pivots FFMatrix.right_eigenvectors FFMatrix.right_nullity FFVector.degree FFVector.dict
FFVector.nonzero_positions FFVector.support Factorization.copy Factorization.subs FieldGroup.cycle_type_counts FieldGroup.domain FieldGroup.ngens
FieldGroup.orbits FiniteField_ext.factored_order FiniteField_ext.factored_unit_order FiniteField_ext.ngens Graph.add_vertex Graph.center
Graph.coloring Graph.connected_components Graph.connected_components_number Graph.connected_components_sizes
Graph.number_of_connected_components Graph.degree_histogram Graph.edges Graph.edges_incident Graph.independent_set Graph.lex_BFS
Graph.matching Graph.periphery Graph.to_dictionary Graph.vertex_cover Graph.vertices Integer.bit_count Integer.bit_length
IntegerFactorization.radical IntegerFactorization.subs IntegerModRing_.factored_order IntegerModRing_.factored_unit_order IntegerModRing_.ngens IntegerRing_class.ngens
MPolynomial.dict MPolynomial.exponents MPolynomial.factor MPolynomial.squarefree_decomposition Matrix.dict Matrix.dimensions
Matrix.eigenvectors_left Matrix.eigenvectors_right Matrix.left_eigenvectors Matrix.left_nullity Matrix.ncols Matrix.nrows Matrix.nullity
Matrix.pivots Matrix.rank Matrix.right_eigenvectors Matrix.right_nullity MatrixSpace_.dims MatrixSpace_.ncols MatrixSpace_.nrows
ModularSymbols.dimension ModularSymbols.rank ModularSymbols.sign ModularSymbols.weight NumberFieldElement.factor NumberFieldIdeal.factor NumberField_absolute.ngens
NumberField_absolute.number_of_roots_of_unity PermutationGroupElement.cycle_tuples PermutationGroupElement.dict PermutationGroupElement.domain
PermutationGroupElement.sign PermutationGroupElement.tuple PolyhedronFace.n_vertices Polynomial.dict Polynomial.exponents Polynomial.factor
Polynomial.roots Polynomial.squarefree_decomposition PolynomialInexact.dict PolynomialInexact.exponents PolynomialInexact.factor
PolynomialInexact.roots PolynomialInexact.squarefree_decomposition PolynomialRing_.ngens Polynomial_ff.exponents Polynomial_ff.factor Polynomial_ff.squarefree_decomposition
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
        # (and those that _integers.py makes ints, as Sage does: the rows in PLAIN)
        made = {name for texts in _integers.METHODS.values() for text in texts.values() for name, places in _integers._table(text) if "i" in places}
        known |= {name for name in found if name.rpartition(".")[2] in made or name == "legendre_symbol"}
        for name in sorted(set(found) - known):
            check("%s: a Python int in %s; what has Sage?" % (name, found[name]), False)
        for name in sorted(known - set(found)):
            check("%s gives no int any more: take it out of INTS" % name, False)

print("integers: %d classes, %d functions, %d names with an int: %s" % (
    sum(map(len, _integers.METHODS.values())), len(EXPORTED), len(INTS.split()), "%d wrong" % len(bad) if bad else "ok"))
sys.exit(1 if bad else 0)
