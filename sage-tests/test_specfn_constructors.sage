# Sage 10.10
R.<x> = PowerSeriesRing(Reals(24), default_prec=4)
print(parent(RR.pi()*x))
print(1/(1 + RR.pi() * x)^2)
a = Reals(17)(pi); b = Reals(42)(pi)
print(a, b)
print(type(a) == type(b))
print((parent(a), parent(b)))
print(Reals(100)(a) - 1/10)
print(Reals(53) == RR)

# Sage 10.10 checks the result. For operations outside Sagebrush's scope,
# a named refusal there will do, a wrong ring or parent won't.
try:
    import sage_all
    in_sagebrush = True
except ImportError:
    in_sagebrush = False

def boundary(label, check, name="vectors of VectorSpace over a field of fractions"):
    try:
        ok = check()
    except NotImplementedError as exc:
        print(label, in_sagebrush and name in str(exc))
    except TypeError:
        print(label, "TypeError")
    else:
        print(label, ok)

print(bessel_I(1,1))
print(bessel_I(1,1).n(250))
print(bessel_I(1,1).n())
print(bessel_I(2,1.1).n())
print(bessel_I(0,2).n())
print(bessel_I(1,2).n(100))
print(bessel_I(1,1/2).n(110), (1+bessel_I(1,1)).n())
print([(bessel_I(k,0), parent(bessel_I(k,0))) for k in (1,0,-2)])
print(bessel_I(1,2).operator() == bessel_I)
print(bessel_I(-1,-1).n(), bessel_I(-1,-1.0))
print(bessel_I(-2,-1).n(), bessel_I(1,-1).n(), bessel_I(-1,-1).n(100))

for z in (RDF(1), RDF(-1), RDF(0), RDF(2.5), RR(1), RealField(80)(1)):
    y = bessel_I(1,z)
    print("argument", y, parent(y))
for z in (0, 1, RDF(-1), RealField(24)(2)):
    y = bessel_I(RDF(1),z)
    print("order", y, parent(y))
print("rounding", bessel_I(RDF(2),1/3))
for z in (CDF(1), CDF(1,2), CC(0,1), ComplexField(80)(1,2), complex(1,2)):
    boundary(str(parent(z)), lambda: parent(bessel_I(1,z)) == parent(z), "bessel_I")

# Numeric SR operands also occur when rebuilding an operator.
for k, z in [(SR(1),0), (SR(1),RDF(1)), (1,SR(0)), (1,float(2)), (RDF(1),SR(1))]:
    y = bessel_I(k,z)
    print("Bessel parent", y, parent(y))
a = bessel_I(1,1)
print("conversion", RR(a), RDF(a), a.operator()(*a.operands()))

x = polygen(QQ)
print([chebyshev_T(n, x) for n in (0..4)])
print(chebyshev_T(5,x))
print([parent(chebyshev_T(i,x)) == parent(x) for i in (0..5)])
print(chebyshev_U(3,x), parent(chebyshev_U(3,x)))
x = SR.var('x')
print(chebyshev_U(2,x), parent(chebyshev_U(2,x)))
print(chebyshev_T(5,x))
for f in (chebyshev_T, chebyshev_U):
    print("composite", f(2,x+1e8).subs(x=-10^8), f(4,x+1e8).subs(x=-10^8))

V = VectorSpace(FractionField(PolynomialRing(ZZ,'x')),3)
print(V)
print(V.dimension(), V.base_ring())
C = QQ
x = polygen(QQ)
r = (2*x+1)/(x^2-1)
print(Frac(C['x'])(r).partial_fraction_decomposition())
K = Frac(QQ['t'])
V = VectorSpace(K,2)
Z = VectorSpace(K,0)
print(V == VectorSpace(K,2), Z == VectorSpace(K,0))
print(hash(V) == hash(VectorSpace(Frac(QQ['t']),2)), hash(Z) == hash(VectorSpace(K,0)))
print(V == Z, V == VectorSpace(Frac(QQ['s']),2))
print(V, Z)
print(V.rank(), V.degree(), Z.dimension(), V.base_ring() == K)
W = VectorSpace(Frac(GF(5)['t']),2)
print(V == W, len({V, Z, W, VectorSpace(Frac(QQ['t']),2)}))
t = K.gen()
boundary("call", lambda: V([t,1]).parent() is V)
boundary("finite coefficients", lambda: W([7,0])[0] == 2)
boundary("empty", lambda: Z([]).parent() is Z)
boundary("zero", lambda: not V.zero())
boundary("zero vector", lambda: not V.zero_vector())
boundary("iterator", lambda: iter(V) is not None)
boundary("gen", lambda: V.gen(0).parent() is V)
boundary("gens", lambda: len(V.gens()) == 2)
boundary("basis", lambda: [parent(b) is V for b in V.basis()] == [True, True])
boundary("basis matrix", lambda: V.basis_matrix().base_ring() == K)
boundary("gens dict", lambda: len(V.gens_dict()) == 2)
boundary("echelon basis", lambda: len(V.echelonized_basis()) == 2)
boundary("coordinates", lambda: V.coordinates([1,2]) == [1,2])
boundary("coordinate vector", lambda: V.coordinate_vector([1,2]).base_ring() == K)
boundary("combination", lambda: V.linear_combination_of_basis([1,2]).parent() is V)
for method in ("span", "subspace", "submodule"):
    boundary(method, lambda: getattr(V,method)([[1,2]]).dimension() == 1)
boundary("membership", lambda: vector([1,2]) in V)
boundary("sample", lambda: V.an_element().parent() is V)
boundary("random", lambda: random_vector(K,2).parent() is V)
boundary("explicit", lambda: vector(K,[1,2]).base_ring() == K)
boundary("sparse", lambda: vector(K,[1,2],sparse=True).base_ring() == K)
boundary("sparse dictionary", lambda: vector({0:t,1:1}).base_ring() == K)
boundary("row", lambda: matrix([[t,1]]).row(0).base_ring() == K)
boundary("inferred", lambda: vector([1,t]).base_ring() == K)
boundary("left product", lambda: parent(t * vector(QQ,[1,2])) == V)
boundary("finite product", lambda: parent(W.base_ring().gen() * vector(GF(5),[1,2])) == W)
boundary("right product", lambda: (vector(QQ,[1,2]) * t).base_ring() == K)
boundary("empty product", lambda: (vector(QQ,[]) * t).base_ring() == K)
boundary("quotient", lambda: (vector(QQ,[1,2]) / t).base_ring() == K)

z = SR.var('z')
v = vector([t,z])
print("mixed", v, v.base_ring(), parent(v[0]), matrix([[t,z]]).row(0))
print("mixed rows", matrix([[t,1],[z,1]]).row(0).base_ring(), vector({0:z,1:t}))
try:
    print("mixed products", t*vector([z,1]), vector([z,1])/t, vector(SR,[t,1]))
except NotImplementedError:
    print("mixed products", False)

def dictionary_rejected():
    try:
        V({0:t,1:1})
    except TypeError:
        return True
    return False

boundary("dictionary", dictionary_rejected)

# No common field. This operation already has a coercion error.
E = NumberField(x^2-2, 'a')
F = NumberField(x^3-3, 'b')
try:
    print("unrelated fields", vector(E,[0,0]) / F['t'].gen())
except (TypeError, NotImplementedError) as exc:
    print("unrelated fields", type(exc).__name__)
try:
    print("unrelated finite fields", (1/GF(7)['t'].gen()) * vector(GF(5),[0,0]))
except (TypeError, NotImplementedError) as exc:
    print("unrelated finite fields", type(exc).__name__)
# (over a number field each entry is computed; Sage names the field too)
c = E.gen(); Y = polygen(E, 'Y')
print("number field", vector([c,1])/Y, (1/Y)*vector([c,1]), vector([c,1])/polygen(QQ,'Y') == vector([c/Y,1/Y]), vector({0:c/Y,1:1}))
for f in (lambda: 1/Y + vector([c,1]), lambda: vector([c,1]) - 1/Y, lambda: (1/Y)/vector([c,1])):
    try: print(f())
    except TypeError: print("TypeError")
print(1/Y == vector([c,1]), vector([c,1]) == 1/Y)
print("constant vector", (1/Y)*vector([1,2]), vector([1,2])*(1/Y), vector([1,2])/Y, (1/Y)*vector(QQ,[1/2,0]))
print("dictionaries", [(v, v.base_ring()) for v in (vector({0:c,1:1}), vector({0:RR(2),2:1}), vector({0:GF(5)(2),2:1}), vector({1:1/2}), vector({3:7}), vector({}), vector(QQ,{0:1,2:3}), vector(GF(5),{1:7}), vector(RDF,{1:2}))])

from sympy import Function, symbols
n = symbols('n')
u = Function('u')
print(Function('abs')(-1), Function('abs')(-1) == 1, Function('sqrt')(4))
print(Function('sin')(0), Function('add')(2), Function('sqrt')(n).subs(n,4))
print(u == Function('u'), hash(u) == hash(Function('u')), u == Function('v'))
print(u(n).diff(n))
print(u(n).diff(n) - u(n))
print(u(n).diff(n,2), Function('sin')(n).diff(n), u(n+1).diff(n))
f = u(n+2) - (3/2)*u(n+1) + (1/2)*u(n)
print(f)
print(u(3), u(n+1) - u(n+1))
print(u(n+10) - u(n+2) + u(n))
d = u(n).diff(n)
print("substitution", (d-u(n)).subs(d,0), u(n).subs(u(n),d))
print("derivative keys", (d+u(n)).subs({d:3,u(n):2}), d.subs(d,u(n)))
boundary("inside derivative", lambda: str(d.subs(u(n),0)) == "Derivative(0, n)", "inside a derivative")
g = function('g')
print("nested derivative", u(g(z).diff(z)), u(g(z).diff(z,2)))
print("Boolean", u(1)==u(True), u(0)==u(False), u(True), u(False))
print("Boolean subs", u(n).subs(n,True), u(False).subs(0,3), u(True).subs(True,5))
print("Sage symbol", u(z).diff(z), u(z).subs(z,3))
n = SR.var('n')
print(u(n+2) - (3/2)*u(n+1) + (1/2)*u(n))

from sympy import false, true
n = symbols('n')
r = n.subs(n,False)
print("false result", bool(r), r == False, r is false, r == 0, u(r) == u(0))
r = n.subs(n,True)
print("true result", bool(r), r == True, r is true, r == 1, u(r) == u(1))

x = SR.var('x')
print("shifted", chebyshev_T(2,x+1e8).subs(x=-10^8), chebyshev_U(2,x+1e8).subs(x=-10^8))
print("degree doubling", chebyshev_T(50,x+0.9).subs(x=0), chebyshev_U(50,x+0.9).subs(x=0))
print("endpoint", (chebyshev_T(50,SR(1.0)), chebyshev_U(50,SR(1.0))))
for h in (chebyshev_T, chebyshev_U):
    print("exact", h(50,x+1/3).subs(x=0), h(5,SR(1/3)), h(5,SR(2)), h(5,1/3), h(5,2))
y = SR.var('y')
print("partial", chebyshev_T(50,x+y).subs(y=0).subs(x=0.9), chebyshev_U(50,x+y).subs(y=0).subs(x=0.9))
print("nested", (1 + chebyshev_T(2,chebyshev_U(2,x+1))).subs(x=-1))
arguments = (2*x, x+1, x+y, x^2, cos(x), 1/x, sqrt(x), -x, x/2, x)
for h in (chebyshev_T, chebyshev_U):
    for t in arguments:
        print("composite", [h(d,t) for d in (0..5)])
        q, p = h(3,t), h(3,y).subs(y=t)
        print("composite equal", q == p, bool(q == p), bool(q == p.expand()), bool(q == p + 1), (q - p).is_zero(), len({q, h(3,t)}))
        print("composite calculus", bool(q.diff(x) == p.diff(x)), q.subs(x=2, y=1), q.variables() == p.variables())
    print("composite decimals", [h(d,x+0.9) for d in (1..4)], h(3,1.5*x))
    print("composite degrees", all(bool(h(d,x+1).expand() == h(d,polygen(QQ)+1)(x)) for d in (1, 2, 30, 31, 32, 33)))
    print("composite large", h(50,x).subs(x=0.9), bool(abs(h(32,x).subs(x=0.9) - h(32,9/10)) < 1e-9), h(31,x+1).subs(x=0))
print("composite expand", chebyshev_T(3,x+1).expand(), chebyshev_T(3,2*x) == 32*x^3 - 6*x, bool(chebyshev_T(3,2*x) == 32*x^3 - 6*x))

print("constant keys", u(pi+e).subs({pi:3,e:2}), u(pi+e).subs({e:2,pi:3}), u(pi).subs(e,2))
constants = (pi, e, I, euler_gamma, oo)
print("constant atoms", [u(c).subs(pi,7) for c in constants])
print("imaginary key", u(e+I).subs({e:3,I:4}), u(I*x).subs({I:3,x:2}))
print("constant dictionary", [u(c).subs({pi:2,e:3,I:4,euler_gamma:5,oo:6}) for c in constants])

print("parsed Bessel", SR('bessel_I(1,1)').subs({bessel_I(1,1):3}), SR(str(bessel_I(1,1))) - bessel_I(1,1))
print("parsed substitution", SR('bessel_I(1,x)').subs(x=0), SR('bessel_I(1,x)').subs(x=1.0))
print("parsed sum", SR('2*bessel_I(1,1)+bessel_I(0,2)').subs({bessel_I(1,1):3}))

# function also binds its name in the session.
builtin = bessel_I
f = function('bessel_I')
print("rebound", SR('bessel_I(1,1)').subs({builtin(1,1):3}), SR('bessel_I(1,1)').subs({f(1,1):3}))
print("distinct", bool(f(1,1) == builtin(1,1)), f(z).operator()(z), builtin(1,1).n())
try:
    f(1,1).n()
except (TypeError, ValueError) as exc:
    print("undefined", type(exc) is (ValueError if in_sagebrush else TypeError))
else:
    print("undefined", False)

# Constants stay addressable as keys and evaluate between substitutions.
def constant_result(label, r):
    print(label, r, r == 0, bool(r))

constant_result("I cancellation", (n**2+1).subs(n,I))
constant_result("I square", (n**2).subs(n,I))
constant_result("I product", (n*n).subs(n,I) + 1)
constant_result("I fourth", (n**4).subs(n,I))
constant_result("I factors", ((n-I)*(n+I)).subs(n,0))
constant_result("I inverse", (n**(-1)).subs(n,I))
constant_result("I multiply", n.subs(n,I)*I)
constant_result("I sum", (n*2+1).subs(n,I))
constant_result("I scaled", (n**2+4).subs(n,-2*I))
constant_result("I nested", u(n**2+1).subs(n,I))
constant_result("I sequential", (n**2).subs([(n,I),(I,3)]))
constant_result("I retained", (n+1).subs(n,I).subs(I,3))

print("I quotient", ((n**2-1)/(n+1)).subs(n,I).subs(I,1))
print("radical substitution", u((1+sqrt(5))/2).subs(sqrt(5),3))
try:
    print("I comparison", (n+1).subs(n,I) > I)
except TypeError as exc:
    print("I comparison", type(exc).__name__)

# Reducing one factor can bring two more copies of I together.
r = (n*(n**2-n+1)-1).subs(n,-I)
constant_result("I rebuilt", r)
constant_result("I resubstitution", r.subs(I,1))
constant_result("I rebuilt scaled", (n*(n**2-n+4)-4).subs(n,2*I))
constant_result("I times sum", (n*(n+1)).subs(n,I))
constant_result("I two sums", ((n+1)*(n-1)).subs(n,I))
constant_result("I zero factor", (n*(n**2+1)).subs(n,I))
# A Python integer on the left keeps the product in SymPy.
constant_result("I cubic", (2r*n*(n**3+n)).subs(n,I))
constant_result("I nested product", (n*(n*(n*n))).subs(n,I))
constant_result("I repeated", (n*(n*(n**2-n+1)+n-1)+1).subs(n,-I))
constant_result("I in call", u(n*(n**2-n+1)-1).subs(n,-I))
constant_result("I rebuilt cube", ((n**2-n+4)**3).subs(n,2*I))
constant_result("I rebuilt inverse", (n/(n**2+n+1)).subs(n,I))

# An undefined function keeps the assumptions of its argument's symbols.
from sympy import symbols
for s in symbols('p', positive=True), symbols('r', real=True), symbols('q'):
    print("function of", s, u(s).diff(s), u(s).subs(s,2), u(s+1).subs(s,2), u(n).subs(n,s).diff(s))
    try:
        print("times it", (s*u(s)).diff(s))
    except NotImplementedError:
        print("times it", False)
# The powers of I after a substitution, reduced as the substitution's own are.
z = n.subs(n,I)
print("powers of I", [z**k for k in range(-4,6)], z**2 == -1, (z**2).subs(I,3), (n*z)**2, (n*z)**3, (z**n)**2, (z+1)**2)
# A vector over a field of rational functions has its entries there.
G = (1/Y).parent()
for w in vector({0:c/Y,1:3}), vector(G,[1,3]), vector(G,{1:3}), vector([Y,3,1/Y]), 3*vector([1/Y,1]), vector([c,Y])/Y:
    print("entries", w, ~w[-1], w[-1]*~w[-1] == 1, [e.parent() == G for e in w], [e.parent() == G for e in w + w], 1/w[-1])
X = SR.var('X')
for f in (lambda: vector([1/Y,0.5]), lambda: vector([1/Y,X]), lambda: vector([1/Y,1/polygen(QQ,'V')]), lambda: vector([1/Y,3])*X, lambda: ~G(0), lambda: ~vector(G,[1,0])[1]):
    try:
        print(f())
    except Exception as exc:
        print("no entries", type(exc).__name__)
# A symbolic operand of a rational function is not its variable.
for k in QQ, QuadraticField(2,'g'), CyclotomicField(3), c.parent(), GF(7):
    T = polygen(k,'T')
    for name, f in (("sum", lambda: 1/T+X), ("reflected sum", lambda: X+1/T), ("difference", lambda: 1/T-X), ("product", lambda: 1/T*X), ("reflected product", lambda: X*(1/T)), ("quotient", lambda: (1/T)/X), ("reflected quotient", lambda: X/(1/T)), ("number", lambda: 1/T+SR(2)), ("equal", lambda: (bool(1/T == X), bool(T^2/T == SR.var('T')), bool(1/T != X)))):
        try:
            print("symbolic", name, f())
        except TypeError:
            print("symbolic", name, "TypeError")
# A symbolic entry is in a field of rational functions only by the field's own variable.
S, s, t = SR.var('S'), SR.var('s'), SR.var('t')
for k in QuadraticField(2,'g'), c.parent(), CyclotomicField(3), GF(7):
    L = Frac(k['t'])
    for name, f in (("other", lambda: L(S)), ("own", lambda: L(t)), ("both", lambda: L(S+t)), ("denominator", lambda: L(1,S)), ("own denominator", lambda: L(1,t+1)), ("constant", lambda: L(S-S+t-t))):
        try:
            print("converted", name, f())
        except (TypeError, NotImplementedError):
            print("converted", name, False)
for k in QuadraticField(2,'g'), c.parent():
    L = Frac(k['t'])
    for name, f in (("two", lambda: vector(L,[S,s])), ("one", lambda: vector(L,[S,1])), ("sum", lambda: vector(L,[1,S+t])), ("dictionary", lambda: vector(L,{0:S,1:s})), ("own", lambda: vector(L,[t,t^2+1])), ("field's", lambda: vector(L,[L.gen(),1]))):
        try:
            print("explicit field", name, f())
        except (TypeError, NotImplementedError):
            print("explicit field", name, False)
L = Frac(GF(9,'g')['t'])
for name, f in (("other", lambda: L(S)), ("both", lambda: L(S+t)), ("denominator", lambda: L(1,S))):
    try:
        print("over GF(9)", name, f())
    except TypeError:
        print("over GF(9)", name, False)
# A symbolic variable is the ring's own one or none, and a vector is no list of coefficients.
x, y, T = SR.var('x'), SR.var('y'), SR.var('T')
def entries(f):
    try:
        return f()
    except (TypeError, ValueError, NotImplementedError):
        return "refused"
for k in QuadraticField(2,'g'), c.parent(), GF(7):
    R = k['T']; F = Frac(R)
    print("symbols", entries(lambda: vector(F,[x,y])), entries(lambda: vector(F,{0:x+1})), entries(lambda: (R(x), F(y))), entries(lambda: F(x*T)), entries(lambda: (R(T^2+3), F(T+1/3), F(SR(3)))), entries(lambda: (R(vector([1,2])), F(vector([1,2])))), entries(lambda: R([1,2])))
for k in ZZ, QQ:
    print("vector", entries(lambda: k['T'](vector([1,2]))), entries(lambda: Frac(k['T'])(vector([1,2]))), k['T']([1,2]))
for k in CyclotomicField(3), GF(4,'h'):
    print("symbols", entries(lambda: vector(Frac(k['T']),[x,y])), entries(lambda: k['T'](x+1)), entries(lambda: Frac(k['T'])(x*T)))
F = Frac(QuadraticField(2,'g')['T'])
print("entries", vector(F,[T,sqrt(2)*T]), vector(F,{0:T,2:1/2}))
# a vector's entries are coordinates over the base field of a relative number field
N.<s> = QuadraticField(2); L.<b> = N.extension(polygen(N, 'y')^2 - 3)
print("relative", entries(lambda: (L(vector([1,2])), L(vector(N,[1,s])), L(vector(GF(7),[1,2])), L([1,2]))), entries(lambda: L(vector([1,2,3]))), entries(lambda: L(vector([3]))))
# A vector over a field of rational functions keeps its field: assigned entries are converted, equal spaces are equal.
def tried(f):
    try:
        return f()
    except (TypeError, NotImplementedError, IndexError):
        return False
c = QuadraticField(2,'c').gen()
for k in QQ, ZZ, c.parent(), CyclotomicField(3):
    F = Frac(k['t']); t = F.gen()
    make = lambda *e: t*vector(k, e or (1,2))
    def set(i, x, v=None):
        v = make() if v is None else v
        v[i] = x
        return v, [parent(e) == F for e in v], v.base_ring() == F
    def used():
        v = make(); v[1] = 3
        return ~v[1], v[1]*~v[1] == 1, (v+v)[1].parent() == F, v*v, v/t
    for name, x in (("integer", 3), ("rational", 1/2), ("own", t), ("polynomial", F.ring().gen()), ("symbol", S), ("decimal", 3.0), ("string", 't'), ("True", True), ("vector", ZZ), ("other field", Frac(QQ['u']).gen())):
        print("assigned", name, tried(lambda: set(1, x)))
    print("assigned used", used())
    print("assigned negative", tried(lambda: set(-1, 5)), "outside", tried(lambda: set(2, 5)))
    print("assigned slice", tried(lambda: set(slice(0,1), [7])), "longer", tried(lambda: set(slice(0,1), [7,8,9])), "shorter", tried(lambda: set(slice(0,2), [7])), "symbol", tried(lambda: set(slice(0,2), [t,S])))
    for name, f in (("sum", lambda: make()+vector(k,[1,2])), ("reflected sum", lambda: vector(k,[1,2])+make()), ("negative", lambda: -make()), ("quotient", lambda: vector(k,[1,2])/t), ("part", lambda: make()[0:2])):
        v = f()
        print("assigned", name, set(1, 3, v), ~v[1], v.parent() == make().parent())
    V = VectorSpace(F, 2); v, w = make(), make(3,4)
    print("spaces", v.parent() == V, w.parent() == V, V == v.parent(), v.parent() == w.parent(), v.parent() != w.parent(), len({V, v.parent(), w.parent()}))
    print("spaces differ", v.parent() == make(1,2,3).parent(), v.parent() == VectorSpace(QQ, 2), v.parent() == VectorSpace(Frac(QQ['u']), 2), v.parent().dimension(), v.parent().rank(), v.parent().degree())
for k in QQ, ZZ:
    F = Frac(k['t']); t = F.gen(); M = t*matrix(k, [[1,2],[3,5]])
    for name, f in (("matrix vector", lambda: M*vector(k,[1,2])), ("vector matrix", lambda: vector(k,[1,2])*M), ("matrix product", lambda: M*(t*vector(k,[1,2])))):
        v = f()
        v[1] = 3
        print("assigned", name, v, tried(lambda: ~v[1]), v.parent() == VectorSpace(F, 2))
print("decimals", tried(lambda: ZZ['t'](1.5)), tried(lambda: Frac(ZZ['t'])(1.5)), ZZ['t'](2.0), Frac(QQ['t'])(1.5))
# In place: a new vector, and the old one unchanged.
def minus(u, w):
    u -= w
    return u
for v, w in (vector([1,2]), vector([3,4])), (vector(QQ,[1,2]), vector([1/2,4])), (vector([S,2]), vector([3,4])), (vector(GF(7),[1,2]), vector(GF(7),[3,6])), (vector([3,4]), vector(c.parent(),[1,c])), (Frac(QQ['t']).gen()*vector([1,2]), vector([3,4])):
    u = v; u += w
    print("in place", u, v, tried(lambda: v - w))
    u = tried(lambda: minus(v, w))
    y = v; y *= 2
    print("in place difference", u, y, v)
u = vector([1,2])
def plus(u, w):
    u += w
    return u
print("in place unequal", tried(lambda: plus(u, vector([1,2,3]))), u)
z = vector([2,4]); y = z; z /= 2
print("in place quotient", z, y)
# Spaces over different rings are different, also where a vector doesn't record its ring.
x, y, z = polygen(QQ,'x'), polygen(QQ,'y'), polygen(ZZ,'x')
spaces = [vector(e).parent() for e in ([x,1], [y,1], [z,1], [polygen(c.parent(),'x'),1], [polygen(GF(7),'x'),1], [polygen(GF(5),'x'),1], [QQ['x','y'].gen(0),1], [c/polygen(c.parent(),'x'),1], [c/polygen(c.parent(),'y'),1],
                                         [PowerSeriesRing(QQ,'x').gen(),1], [S,1], [x,1,1], [x,RR(1)], [y,RR(1)])]
spaces += [(2*vector([x,1,1,1])).parent(), VectorSpace(Frac(QQ['x']),2)]
print("different spaces", len({*spaces}) == len(spaces), [(i, j) for i in range(len(spaces)) for j in range(i) if spaces[i] == spaces[j]])
v = vector([S,1])
print("symbolic spaces", v.parent() == v.parent(), v.parent() == vector([1,s]).parent(), (v+v).parent() == v.parent(), v.simplify_full().parent() == v.parent(), v.parent() == VectorSpace(QQ,2), len({v.parent(), (2*v).parent()}))
v = vector([x,1])
print("base rings", [w.parent().base_ring() == w.base_ring() for w in (v, 2*v, v+v, -v, v[0:1], v/2, vector(QQ['x'],[x,1]), matrix([[x,1],[1,2]]).row(0), x*vector([1,2]))])
# Spaces of vectors with entries in other rings are equal only over the same ring.
x, y, z = polygen(QQ,'x'), polygen(QQ,'y'), polygen(ZZ,'x')
kinds = [("x", vector([x,1])), ("2", vector([x,2])), ("xx", vector([x,x])), ("half", vector([x,1/2])), ("y", vector([y,1])), ("ZZ", vector([z,1])), ("ZZ half", vector([z,1/2])), ("ZZ one", vector([z,QQ(1)])),
         ("field", vector([polygen(c.parent(),'x'),1])), ("in field", vector([x,c])), ("GF", vector([polygen(GF(7),'x'),1])), ("GF5", vector([polygen(GF(5),'x'),1])), ("two", vector([QQ['x','y'].gen(0),1])),
         ("fraction", vector(c.parent(),[1,2])/polygen(c.parent(),'x')), ("fraction y", vector(c.parent(),[1,2])/polygen(c.parent(),'y')), ("series", vector([PowerSeriesRing(QQ,'x').gen(),1])), ("symbol", vector([S,1])), ("symbols", vector([S,x])), ("long", vector([x,1,1])),
         ("twice", 2*vector([z,1/2])), ("twice ZZ", 2*vector([z,1])), ("sum", vector([z,1])+vector([x,1])), ("negative", -vector([y,1])), ("part", vector([x,1,2])[0:2]), ("product", x*vector([1,2]))]
for n, v in kinds:
    print("equal spaces", n, [m for m, w in kinds if v.parent() == w.parent()], [m for m, w in kinds if len({v.parent(), w.parent()}) == 1] == [m for m, w in kinds if w.parent() == v.parent()])
print("equal spaces decimal", vector([x,RR(1)]).parent() == vector([x,1]).parent(), (2*vector([x,RR(1)])).parent() == vector([x,2]).parent(), vector([x,RR(1)]).parent() == vector([y,RR(1)]).parent(), vector([y,1]).parent().base_ring())
# A symbolic factor beside a fraction over SR[x] is a constant of that ring, from either side.
def T(name, f):
    try: print(name, f())
    except (TypeError, NotImplementedError) as e: print(name, type(e).__name__)
a = SR.var('a'); W = SR['x'].gen(); f = 1/W
T("constant factor", lambda: (f*a, f + a, f - a, f*SR(2)))
T("constant on the left", lambda: (a*f, a + f, a - f, a/f, pi*f, (a*f).parent(), vector([a, f]), sum([a, f])))
T("constant equal", lambda: (W/W == SR(1), SR(1) == W/W, SR(1) != W/W, a == (a*W)/W, (a*W)/W == a, a == f, a != f, SR(0) == 0*f))
g = 1/QQ['x'].gen(); T("constant over QQ", lambda: (a*g, (a*g).parent(), g + a, a == g))
