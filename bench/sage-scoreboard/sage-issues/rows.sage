# Rows from sagemath/sage open bug issues (see README.md): inputs as the issue gives them, each row
# citing its issue as i<issue>_<n>. Expected outputs are Sage 10.10's (expected.out).

#@ coercion i12160_1
float(1.1) < float('nan')
1.1 < float('nan')

#@ coercion i12715_1
K.<a> = NumberField(x^3 - x - 1, embedding = AA(1))
K.coerce_embedding()

#@ coercion i13980_1
R.<x,y> = QQ[]; J = ideal([ x^7-(100*x-1)^2, y-x^7+1 ]) 
J.variety(RDF)

#@ coercion i14836_1
RLF(3) > RLF(pi)
RLF(SR(3)) > RLF(oo)

#@ coercion i15954_1
R.<x> = PolynomialRing(Integers(101), implementation='NTL')
1/x

#@ coercion i16769_1
QQ(RR(2^54))

#@ coercion i18849_1
from sage.sets.set_from_iterator import EnumeratedSetFromIterator
C=CombinatorialFreeModule(ZZ,EnumeratedSetFromIterator(Integers)) ; C
U = tensor((C,)) ; U
C.basis().category()
U.basis().category()

#@ coercion i19375_1
E = CombinatorialFreeModule(ZZ, [1,2])
F = CombinatorialFreeModule(QQ, ['a', 'b'])
cartesian_product([E, F])

#@ coercion i19669_1
F = GF(17)
R.<x, y> = PolynomialRing(F)
MS = MatrixSpace(F, 5, 4)
cm = sage.structure.element.get_coercion_model()
cm.explain(R,MS)

#@ coercion i20261_1
K12 = CyclotomicField(12)
K6 = CyclotomicField(6)
K12(K6(0))   # coercion K6 -> K12 is fine
K6(K12(0))

#@ coercion i20743_1
F = GF(5)
F.list()
F.list().remove(0)
F.list()

#@ coercion i22834_1
~CIF(RIF(-1,1))

#@ coercion i23906_1
R1 = PolynomialRing(QQ, 't', 1000)
S1 = PolynomialRing(R1, 'b', 10)
S2 = PolynomialRing(QQ, 'b', 10)
S1.an_element() * S2.an_element()

#@ coercion i24296_1
min(1,RIF(0,2))
min(RIF(0,2),1)

#@ coercion i24928_3
RBF([-infinity,infinity])
RBF([-infinity,infinity]).endpoints()

#@ coercion i25527_1
C = ComplexBallField(100)
C.integral(lambda x, _: cosh(x), 0, 1)

#@ coercion i26149_1
L = LieAlgebras(ZZ).FiniteDimensional().WithBasis().example()
L.an_element() in ZZ

#@ coercion i27933_1
P.<sP> = PolynomialRing(QQ)
F = P.fraction_field(); sF = F.gen()
sF.subs(sP+1)

#@ coercion i28238_1
PS = PolynomialRing(SR,'x')
P = PolynomialRing(QQ,'x')
q = P((1,1,5)); q
p = PS(q)
p.coefficients()

#@ coercion i28610_1
M = MatrixSpace(ZZ, 2)
x = polygen(M)
p = M([1,0,1,2]) + M([-1,2,3,0]) * x
p / 2

#@ coercion i29156_1
2^(-21111111111/11111111111)

#@ combinatorics i8139_1
m = WordMorphism('a->ab,b->ba')
m^30
m^31

#@ combinatorics i15325_1
rt = RootSystem(['E',8])
lat = rt.root_lattice()
spc = rt.ambient_space()
lat.simple_root(1) == spc.simple_root(1)
lat.simple_coroot(2) == spc.simple_coroot(2)
lat.simple_root(1).scalar(lat.simple_coroot(2))
spc.simple_root(1).scalar(spc.simple_coroot(2))
spc.simple_root(1).scalar(lat.simple_coroot(2))
lat.simple_root(1).scalar(spc.simple_coroot(2))

#@ combinatorics i16748_1
P = Poset([[],[[0,1]]])
Q = Poset([[],[[0,2]]])
R = Q.canonical_label()
P.hasse_diagram() == R.hasse_diagram()
list(P) == list(R)
P.cover_relations() == R.cover_relations()
P is R
P == R

#@ combinatorics i22374_1
g = DiGraph([[1..12],lambda i,j: i!=j and i.divides(j)])
[type(v) for v in g.vertices()]

#@ combinatorics i22381_1
B = matrix(3,[0,1,-1]); B
Q = ClusterQuiver(B)
list(Q.mutation_class())

#@ combinatorics i25575_1
ST = SemistandardTableaux(shape=[4,4,4],eval=[1]*12)
ST.cardinality()
ST.random_element()

#@ combinatorics i29277_1
G = DiGraph({0: ['a']})
G.incidence_matrix()

#@ combinatorics i31309_1
def random_element(m, n, bound=5, special_probability=0.2, 
                   *, is_primal=True, **kwds): 
    return 1 
from sage.misc.sageinspect import sage_getargspec                                                                                                                                                                    
sage_getargspec(random_element)

#@ combinatorics i34418_1
nn = NonattackingFillings([0,0,1],PermutationGroupElement([2,1,3]))[0]; nn
nn.coinv()

#@ combinatorics i38526_2
[2, 0, 1] in Compositions(3)

#@ combinatorics i38768_5
P = graphs.PetersenGraph()
P
P.delete_vertex(0)
P

#@ combinatorics i38768_6
G = graphs.CycleGraph(4)
G
G.delete_edge(0, 1)
G

#@ combinatorics i38768_7
D = digraphs.Circuit(5)
D
D.delete_edge(0, 1)
D

#@ combinatorics i38768_8
G = graphs.CycleGraph(4)
G
G.add_vertex()
G

#@ combinatorics i43342_2
M = graphs.PetersenGraph().topological_minor(graphs.CompleteGraph(4))
sorted(l for l in M.get_vertices().values() if l is not None)

#@ ellcurves i8530_1
R.<x, y, z> = QQ[]
C = Curve(x^3 + y^3 - z^3)
C
C.affine_patch(2)

#@ ellcurves i11394_1
AffineSpace(3,QQ).is_projective()
ProjectiveSpace(3,QQ).is_projective()

#@ ellcurves i17903_1
L = EllipticCurve('37a').lseries()
L.taylor_series(10)

#@ ellcurves i18400_1
P = ProjectiveSpace(2,GF(2))
P.point_set().list()

#@ ellcurves i37109_1
F = GF(7)
R.<x> = PolynomialRing(F)
f = x^6 + x + 1
H = HyperellipticCurve(f)
J = H.jacobian()
H.count_points()
H.zeta_function().numerator()(1) # order of the Jacobian
len(set(tuple(J.random_element()) for _ in range(2000)))

#@ ellcurves i37109_2
F = GF(163)
R.<x> = PolynomialRing(F)
f = x^6 + x^2 + 1
H = HyperellipticCurve(f)
J = H.jacobian()
Ps = H.points()
Ds = [J(P) for P in Ps]
sum(choice(Ds) for _ in range(7))

#@ ellcurves i42045_1
E = EllipticCurve([1,1])
E.isogeny(None, E, 1)

#@ ellcurves i42045_2
from sage.schemes.elliptic_curves.ell_curve_isogeny import compute_isogeny_kernel_polynomial as compute
F = GF(67)
E1 = EllipticCurve(F, [0, 11])
E2 = EllipticCurve(F, [0, 7])
compute(E1, E2, 7, algorithm="bruteforce")
compute(E1, E2, 7, algorithm="stark")

#@ ellcurves i42045_3
from sage.schemes.elliptic_curves.ell_curve_isogeny import compute_isogeny_kernel_polynomial as compute
F = GF(53)
E1 = EllipticCurve(F, [43, 52])
E2 = EllipticCurve(F, [25, 37])
compute(E1, E2, 5, algorithm="bruteforce")
compute(E1, E2, 5, algorithm="stark")

#@ groups i17620_1
g1 = groups.permutation.PGL(2,2)
g2 = groups.matrix.GO(3,2)
g2.is_isomorphic(g1)

#@ groups i18462_1
groups.presentation.KleinFour().cayley_graph()

#@ linalg i12514_1
matrix([ [2, 1], [1, 2.0]]).eigenvectors_right()

#@ linalg i12514_3
matrix(RDF, [ [2, 1], [1, 2]]).eigenvectors_right()

#@ linalg i14972_2
R.<x> = QQ[]                      
y = var('y')                        
(matrix(R,2,2,[x,1,1,x]).charpoly()*(1 + y))            
(matrix(R,2,2,[x,1,1,x]).charpoly('t')*(1 + y))

#@ linalg i15565_1
M = MatrixSpace(QQ, 2, 2)
polygen(M, 'x') + 1
MatrixSpace(M, 2, 3).an_element()

#@ linalg i18520_1
u = vector([1,2])
S = linear_transformation(QQ^2, QQ^2, [[1,0],[0,1]])
T = linear_transformation(QQ^2, QQ^2, [[1,0],[0,1]])
good = ((S+T)(u) == S(u) + T(u))
B  = [vector([0,1]), vector([1,0])]
V = (QQ^2).subspace_with_basis(B)
R = T.restrict_domain(V)
bad = ((S+R)(u) == S(u) + R(u))
ugly = (S+R).matrix()
good, bad, ugly

#@ linalg i20493_3
MS2 = MatrixSpace(GF(2), 1000)
[MS2.random_element().rank() for i in range(5)]

#@ linalg i21317_1
MS=MatrixSpace(ZZ,2,2)
vector([MS.an_element()])

#@ linalg i21629_1
matrix.diagonal((0,0,0)).norm()

#@ linalg i21629_2
matrix.diagonal((0,0,0)).norm(p='frob')

#@ linalg i23260_1
R.<x>=QQ[]
M=matrix(2,2,[x,x,0,x]);
M.hermite_form()

#@ linalg i23576_2
B = Matrix(ZZ,[1])
x*B , B*x

#@ linalg i23715_1
matrix(ZZ,2,range(4)).echelon_form(transformation=True)

#@ linalg i30468_1
A = matrix(RDF, 2, 3); A.subdivide([1], [1]); A
A.T

#@ linalg i31435_2
M1 = MatrixSpace(QQ,2)                                                    
M2 = MatrixSpace(QQ,3)                                                    
M = cartesian_product([M1,M2])                                            
2*M((M1.one(),M2.one()))

#@ linalg i34247_1
M = matrix([[1, 2], [3, 4.4]])
P = M.parent()
P
P.is_exact()

#@ linalg i40626_1
# needs sage.modules
A = matrix([[1, 2], [0, 3]])
b = vector([0, 1])
x = b / A; x
x == b * ~A
A = matrix([[1, 2], [0, 3], [1, 5]])
(b / A) * A == b

#@ linalg i41317_1
exp(Matrix([[0, 1], [1, 0]]))

#@ numtheory i10698_1
A = Qp(3,5)
Po.<X> = A[]
f = Po([3,0,-1])
K = f.root_field('a')
a = K.gen()
R.<T> = K[[]]
b = A(0).add_bigoh(-1)
b
v = [a,b,b*a,b*(1+a)]
v
R(v,4)

#@ numtheory i13439_1
R.<x> = Qp(3,3)[]
f = 3*x + 7
g = 5*x + 9
f.xgcd(f*g)[0].is_one()
R.<x> = Qp(3)[]
f = 490473657*x + 257392844/729
g = 225227399/59049*x - 8669753175
f.xgcd(f*g)[0].is_one()

#@ numtheory i13662_1
R.<x> = Zp(3,2)[]
S.<xbar> = R.quo(x^2+1)
xbar.matrix()

#@ numtheory i13662_2
R.<x> = Qp(3,5)[]
S.<xbar> = R.quo(x^2 + (O(3^2)*x) + (3+O(3^2)))
xbar^3

#@ numtheory i13662_3
R.<x> = Qp(3,5)[]
S.<xbar> = R.quo(x^2 + (O(3^2)*x) + (3+O(3^2)))
xbar^3

#@ numtheory i16342_1
K.<a> = Qq(9)
DirichletGroup(1,zeta=K(-1),base_ring=K,zeta_order=2)

#@ numtheory i16586_1
K.<a> = NumberField(x^2-2)
K.zeta_function()(7)
K.zeta_function(prec=100)(7)
K.zeta_function(prec=200)(7)

#@ numtheory i17116_1
z6 = CyclotomicField(6).gen()
z = 1 - z6
imag(z)
imag(z).parent()
z.imag()
z.imag().parent()

#@ numtheory i17197_1
var('x')
K.<sqrt3> = NumberField(x^2-3, embedding=1.732)
P = Polyhedron(lines=[(1,sqrt3)])
P
P.rays()

#@ numtheory i18106_1
a = QQbar.zeta(1009)
p = cyclotomic_polynomial(1009)
b = p(a)
b
b == 0

#@ numtheory i18639_1
K.<a> = QuadraticField(-5) 
K.ideal(0) * K.ideal(a+1,3)

#@ numtheory i23971_1
(GaussianIntegers()(1)//1).parent()

#@ numtheory i26408_1
K=Qp(3,5)
R.<a> = K[]
L.<a> = K.extension(a^2+a-1)
a[0:2]

#@ numtheory i28241_1
K = NumberField(x**2+1, 'i')
p = K.places()[0]
K.abs_val(p, 1 + 1)
K.abs_val(p, 1)

#@ numtheory i28609_2
R.<x,y,z> = Qp(2)[]
f = x  + y + z - 1
f.dict()
f.substitute(x=Qp(2)(1).add_bigoh(1)).dict()
f((Qp(2)(1).add_bigoh(1),y,z)).dict()

#@ other i11643_1
a = RealField(200)(8.987551787368175506591796875e9)
a
var('y')
b = (a * x).mul(y, hold=True)
b
c = (b / (x * y)).simplify()
c
RealField(200)(c)

#@ other i12300_1
polygon2d.options
P = polygon([[1,2], [5,6], [5,0]]); P # looks blue
polygon2d.options['rgbcolor']=(1,0,0)
P = polygon([[1,2], [5,6], [5,0]]); P # looks red
polygon2d.options
polygon2d.defaults()
polygon2d.reset()
polygon2d.options

#@ other i13811_1
a = 0
copy(a) is a

#@ other i17764_1
n = 5
M = Matrix(ZZ, n, n)
for i in range(n):
        M[i, i] = i+1

M.gram_schmidt()[0]
M.change_ring(RDF).gram_schmidt()[0]

#@ other i17891_3
RIF(-1,1)^ZZ(123456)

#@ other i25798_1
from sage.coding.source_coding.huffman import Huffman
a = {'120': 1, '167': 1, '17': 1, '75': 1, '98': 2, '99': 1}
b = a.copy()
H1 = Huffman(a)
H2 = Huffman(b)
H1.encoding_table() == H2.encoding_table()

#@ other i30239_1
M = Manifold(3, 'M', start_index=1)
X.<x,y,z> = M.chart()
omega = M.diff_form(1, 'omega')
omega[:] = [0, 0, 0]
omega(X.frame()[1])
M.zero_scalar_field()

#@ other i30498_1
set([libgap(2)]) == set([2])

#@ other i36425_1
from sage.misc.citation import get_systems
get_systems('integrate(x^2, x)')

#@ other i38295_1
Fq = GF(2)
K.<z> = Fq.extension(2)
A.<T> = Fq[]
phi = DrinfeldModule(A, [z, z, 1])
phi(z)
phi.morphism()
phi.morphism()(z)

#@ other i38295_2
Fq = GF(25)
K.<z> = Fq.extension(6)
A.<T> = Fq[]
phi = DrinfeldModule(A, [z, z^2])
phi(z)

#@ other i42531_1
A = matrix(QQ, [[1, 2], [3, 4]], sparse=True)
E = A.echelon_form()
E.is_mutable()
E[0, 0] = 0
A.echelon_form()

#@ plotting i9611_1
f = {0:1} 
for n in range(100): f[n+1] = sqrt(2.0)**f[n] 
line([(n,f[n]) for n in range(50,100)])

#@ plotting i19087_1
polar_plot(sec(x),(x,-pi/8,pi/8),ticks=[.1,None],aspect_ratio='auto')

#@ polynomials i5075_2
C = pAdicField(11)
D.<s> = PolynomialRing(C)
y = O(11)
y
z = y*s
z

#@ polynomials i6473_1
R.<a,b,c,d>=PolynomialRing(QQ,order="lex")
ideal(a^16,a-b^16,b-c^16,c-d^15).interreduced_basis()

#@ polynomials i9548_1
Infinity * I

#@ polynomials i10708_1
P.<x,y> = PolynomialRing(QQ,order='neglex')
P.ideal(x).dimension()
P.ideal(x-1).dimension()

#@ polynomials i11858_1
PS = ZZ[['t']]
PS( [1,2,3,4] )
PS( (1,2,3,4) )

#@ polynomials i11983_1
F.<a>=GF(9)
R.<x,y>=F[]
a*x+1

#@ polynomials i13153_1
Q.<q> = QQ[[]]
F = Q.fraction_field()
S.<s> = F[[]]
I = S.ideal(s^2 - q)
I.reduce(s^2)
I.reduce(q)
T.<sb> = S.quotient(I)
T(q) == T(s)^2

#@ polynomials i13227_1
R.<x> = CC[[]]
x.subs(x = x**2)

#@ polynomials i14624_1
M = PolynomialRing(QQ['a'].fraction_field(), ['x','y'])
x,y = M.gens()
a = M(M.base_ring().gen())
a.quo_rem(x)

#@ polynomials i15865_1
g = FractionField(PolynomialRing(QQ, ['x']))
parent(g.zero().numerator())

#@ polynomials i19130_3
x.subs({x:RDF(1)}).parent()

#@ polynomials i20282_2
P.<x> = PolynomialRing(RR)
pol = (x-1)^2*(x-2)^2*(x-3)
pol.is_squarefree() # computed using GCD
pari(pol).issquarefree # should return 0
pari(pol).polsturm()

#@ polynomials i20722_1
R = PolynomialRing(GF(4), ('x', 'y'))
x, y = R.gens()
I = R.ideal([x^2 + y^2, x + y^3])
S = R.quotient(I, 'ab')
a, b = S.gens()
c, d, e = a + b^2, a*b, b^2
c*(d + e) == c*d + c*e

#@ polynomials i24950_1
R = Zmod(2).cartesian_product(Zmod(2))
PolynomialRing(R,'x')

#@ polynomials i24950_2
S = ZZ['s']; S
S.cartesian_product(S)

#@ polynomials i24965_4
x = SR.var('x')
R.<y0, y1> = ZZ[]
x.subs(x=y0/y1)

#@ polynomials i26318_2
R.<x,y,z> = PolynomialRing(QQ,order='lex')
I = R.ideal([y+z])
I.reduce(x)
I.reduce(y)
I.reduce(x+y)

#@ polynomials i27869_1
R.<a,b,c,d> = ZZ[]
RR = R.quotient(a*d-b*c-1)
a,b,c,d = RR.gens()
m = matrix(2, [a,b,c,d])
m.det()
m.is_unit()
m.inverse_of_unit()

#@ polynomials i28362_2
R = ZZ['x']
V = R**3
V.submodule([V.an_element()])

#@ polynomials i28618_1
cm = get_coercion_model()
cm.bin_op(Qp(7)['x'].one(), ZZ.one(), operator.truediv).parent()

#@ polynomials i32138_1
P.<t>=QQ[]
F = Frac(P)
R.<X,Y,Z> = F[]
G = sage.rings.ideal.Katsura(R).groebner_basis(); G
G.is_groebner()

#@ polynomials i32327_1
R.<x,y,z> = QQ[]
f = x^3 + y^2
f.subs({x^3: 2})
f.subs({-1: z})

#@ polynomials i33986_1
R = LaurentPolynomialRing(QQ,'x,y')
f = (R.gen(0)**40000/R.gen(0)**39999); f
f.subs({R.gen(0):R.gen(0)**2})

#@ polynomials i36458_2
A = GF(2)['T']
L.<s> = LazyLaurentSeriesRing(GF(2))
mor = Hom(A, L)(1/s)
L.over(mor)

#@ polynomials i37047_1
R.<x,y,t> = LazyPowerSeriesRing(QQ)
g = [R(0), y, t]
g[0].parent()
I.<FESDUMMY> = InfinitePolynomialRing(QQ)
P.<x,y,t> = I[]
c = P(FESDUMMY[1])
c(g)

#@ polynomials i37370_1
R.<x,y> = GF(11)[]
I = [x^2+1, x+y]
J = [x]
1 in R.ideal(I + J)
1 in R.quotient(I).ideal(J)

#@ polynomials i40301_1
R.<x, y> = QQ[]
F = FreeModule(R, 1)
G = F.submodule([F([0])])
vec = F([1])
vec in G

#@ symbolic i6862_2
x.conjugate()
x.conjugate().simplify()

#@ symbolic i9555_1
sqrt(x).series(x,0)
sqrt(x).series(x,1)
sqrt(x).series(x,2)

#@ symbolic i9555_2
(log(x) + x).series(x,0)
(log(x) + x).series(x,1)
(log(x) + x).series(x,2)

#@ symbolic i10073_1
I.log(hold=True).simplify()
var('I')
I.log(hold=True).simplify()
restore('I')
I.log(hold=True).simplify()

#@ symbolic i10169_2
s = 0.001*x^2+0.01*x+0.1*sin(1.01*x)+1
s.operands()
s.operator()(*s.operands())

#@ symbolic i10311_1
var('z')
g1 = z^5 - (2 - I)*z^4 - (34 + 13*I)*z^3 + (22 - 51*I)*z^2 \

solve([g1], z)

solve([g1, I == I], z)

solve([g1, z == z], z)

#@ symbolic i10897_1
QQbar(sqrt(2))*vector(QQbar, [1,2])
vector(QQbar, [sqrt(2), 2*sqrt(2)])
sqrt(2)*vector(QQbar, [1,2])

#@ symbolic i11493_1
integrate(x^(0.5)*e^(-x-x^2),x,0,infinity).n()
integrate(x^(1/2)*e^(-x-x^2),x,0,infinity).n()

#@ symbolic i12145_1
integral( x / (exp(x) - 1) , (x,0,oo))

#@ symbolic i12145_2
integral( x / (exp(x) - 1) , (x,0,oo))

#@ symbolic i12152_1
a, b, t = var('a b t')
f(a,b,t) = sin(t)^2/(a + b*cos(t))^2
integrate(f(3/2,1,t), (t,0,2*pi))

#@ symbolic i12809_1
var('x y')
solve(cos(x)*sin(y)==1/2, x+y==0,x,y)

#@ symbolic i13071_1
integrate(sin(x), x)
integrate(sin(x)*exp(x), x)
integrate(sin(x)*exp(x)/x, x)

#@ symbolic i14277_1
f = x*(x+1)
g = x^2 + x
bool(f == g)
bool([f] == [g])
bool(matrix([f]) == matrix([g]))

#@ symbolic i14693_1
R.<t> = PowerSeriesRing(QQ)
p = R([1,2,3])
SR(p).variables()
diff(SR(p))

#@ symbolic i15395_3
value_1 = 1-golden_ratio
value_2 = -golden_ratio^(-1)
bool(value_1 == value_2)

#@ symbolic i15733_1
function('f', latex_name = 'blub')
eq = solve((ln(f(x))==x).diff(x), f(x))[0]
eq
eq.subs(f(x) == 42)

#@ symbolic i15733_2
function('f')
eq = solve((ln(f(x))==x).diff(x), f(x))[0]
eq.subs(f(x) == 42)

#@ symbolic i17109_2
integrate(arctan(x), x, -oo, oo)

#@ symbolic i17428_1
e = SR('a*f(x)+g(x)')
e
e.limit(x=0)
e.limit(x=0).limit(a=0)
de = diff(e,SR('x'))
de
de.limit(x=0)
de.limit(x=0).limit(a=0)

#@ symbolic i17504_1
z = sage.symbolic.function_factory.function('z',nargs=1)
z_eq = ( z(x) == x/(1-x) )
z_eq.substitute_function( z, (x^2).function(x) )
x_expr = solve( z_eq, x )[0].rhs()
x_expr
x_expr.substitute_function( z, (x^2).function(x) )

#@ symbolic i17608_1
integral(sec(x), x, -pi/4, pi/4)

#@ symbolic i18006_1
solve(3 == 586 * (1/5) ^ x, x)
solve(3 == 586 * (99557/100000) ^ x, x)

#@ symbolic i18821_1
a=numerical_integral(real(2/pi*(4*cos(x)^2-1)^(.5)*sin(x)^2),0,pi)
b=numerical_integral(imag(2/pi*(4*cos(x)^2-1)^(.5)*sin(x)^2),0,pi)
a[0]+b[0]*i

#@ symbolic i18822_1
integral(sqrt(x-1)*sqrt(1/x-1/4), x)

#@ symbolic i18902_1
(l1,l2) = var("l1 l2")
assume (l1>=0)
assume (l2>=0)
solve (l1*l2<0, [l1,l2])

#@ symbolic i19411_1
from sage.rings.asymptotic.growth_group import GrowthGroup
A = GrowthGroup('QQ^x * x^ZZ'); A
cm = sage.structure.element.get_coercion_model()
E = GrowthGroup('ZZ^x * x^QQ')
cm.record_exceptions()
cm.common_parent(A, E)

#@ symbolic i19965_1
M.<n> = AsymptoticRing(growth_group='QQ^n * n^QQ', coefficient_ring=SR)
(n.rpow(2)).parent()

#@ symbolic i19995_1
var('r')
t = (sqrt(3) + 4/(sqrt(3) + I) + I)/r^(1/2)
t.full_simplify()

#@ symbolic i19998_1
(x+1).series(x,2)
(x+1).series(x,2).operator() is None
(x+1).series(x,2).operands()

#@ symbolic i19998_2
(x+1).series(x,2) - 1
((x+1).series(x,2) - 1).simplify()

#@ symbolic i20076_1
A.<n> = AsymptoticRing('QQ^n * n^QQ', QQ)
def f(z):
    return log(1-2*z)
A.coefficients_of_generating_function(f, (1/2,), precision=5)

#@ symbolic i20097_1
n = (1/RIF(0,1)).diameter()
n
n < 1

#@ symbolic i20105_1
bool(x^2 - 1 - (x+1)*(x-1) != 0)

#@ symbolic i20436_1
p = x^10 - 10*x^8 + 35*x^6 + x^5 - 50*x^4 - 5*x^3 + 25*x^2 + 5*x - 1
p.solve(x, to_poly_solve=True)

#@ symbolic i21009_1
(1/24*((sqrt(3)*2^(2/3)*gamma(1/3) + I*2^(2/3)*gamma(1/3))/pi + 4*2^(2/3)*gamma(1/3)/(pi*(sqrt(3) + I)))/x^(1/3)).collect_common_factors()
(1/24*((I*2^(2/3)*gamma(1/3))/pi + 4*2^(2/3)*gamma(1/3)/(pi*(sqrt(3) + I)))/x^(1/3)).collect_common_factors()

#@ symbolic i21307_1
((2^x)^2/((2^(x+1))^2*binomial(2*x,x))).full_simplify()

#@ symbolic i21440_1
f1 = (2*cos(2*pi*x) - cos(4*pi*x)) / (5 - 4*cos(2*pi*x))
integrate(f1, x, 0, 1)

#@ symbolic i21665_1
A.<T> = AsymptoticRing('T^QQbar', SR)
B.<n> = AsymptoticRing('QQbar^n*n^QQbar', SR)
C.<p> = AsymptoticRing('n^QQbar', SR)
e1 = T^QQbar(sqrt(2))
e1.subs(T=p)
e1.subs(T=n)

#@ symbolic i21788_3
a = 1/(1006987929*pi - 3163545880)
b = 1/3/(333362599*pi - 1047289492)
bool(a<b)

#@ symbolic i21862_3
(x^2 + x == 0).factor()

#@ symbolic i21862_4
(x^2 + x > 0).factor()

#@ symbolic i22018_1
solve(sqrt(x^3)!=0, x)

#@ symbolic i22204_1
from sage.rings.polynomial.plural import g_Algebra
M1 = matrix([[0,1,1],[0,0,1],[0,0,0]])
M2 = matrix([[0,1,1],[0,0,1],[0,0,0]])
g_Algebra(QQ, M1, M2, ['x','y','z'])

#@ symbolic i23964_2
f = sin(x*I)+I*x^2+cos(exp(I))
f.subs(I=0)

#@ symbolic i24211_2
arctan2(sin(x), cos(x)).simplify_full()

#@ symbolic i24299_1
sinh(CIF(1))
asinh(CIF(1))

#@ symbolic i24299_2
asin(CIF(0.6))

#@ symbolic i25340_1
dilog(CIF(RIF(4,4.1),RIF(4,4.1)))

#@ symbolic i25340_2
arccosh(CIF(RIF(4,4.1),RIF(4,4.1)))

#@ symbolic i25340_3
arccosh(CIF(RIF(4,4.1),RIF(4,4.1))).real() + RIF(3.4)

#@ symbolic i25520_1
A = matrix(QQbar,3,3,[[-2,-8,-12],[1,4,4],[0,0,1]])
k = SR.var('k')
B = A^k
B
[B.subs(k=i) == A^i for i in range(20)]
B.subs(k=0)

#@ symbolic i27274_1
find_local_maximum(lambda p: log(p) - 0.5, 0, 1)

#@ symbolic i27475_1
f = function('a', latex_name=r'\alpha')(x)
latex(f)
latex(f.simplify()) # OK
g = function('b', latex_name=r'\beta')(x)
latex(g)
latex(g.simplify())

#@ symbolic i27897_1
sqrt(abs(1+I)^2 + 14)

#@ symbolic i27959_1
N(exp_polar(1))
N(exp_polar(pi))
N(exp_polar(I))
N(exp_polar(I*pi))
N(exp_polar(-I*pi))

#@ symbolic i28434_3
B(x) = matrix([[x, 0], [0, 0]])
B(12)

#@ symbolic i29059_2
var('x,y,z')
assume(x<1,x>-1) # Complains otherwise
integral(integral(integral(1, (z, 0, sqrt((1-x^2-2*y^2)/3))), (y,0,sqrt((1-x^2)/2))), (x, 0, 1))

#@ symbolic i29075_1
a = sin(1/2*arctan2(0, sqrt(3)-1)); a
b = a.simplify(); b
bool(a), bool(b)  # correct
bool(b == 0), bool(b != 0)  # correct
bool(a == 0), bool(a != 0)

#@ symbolic i30326_3
var("a, b")
var("j, m", domain="integer")
Ex=sum(binomial(m,j)*a^j*b^(m-j),j,0,m,hold=True)
Ex.subs(m==3)
Ex.subs(m==3).unhold()
latex(Ex.subs(m==3))

#@ symbolic i31411_1
var("q, jt")
A=q^(2/3)+q**(2/5)
B=product(1 -q**jt, jt, 1 , 31)*q**(1 /24 )
bool((A*B).expand()==(A*B.expand()).expand())
(((A*B).expand())/(A*B.expand()).expand()).factor()

#@ symbolic i32255_2
solve([], [], algorithm="sympy", solution_dict=True)

#@ symbolic i32255_3
solve([], [x], algorithm="sympy")

#@ symbolic i32255_4
solve([x, x], [], algorithm="sympy")

#@ symbolic i32256_1
solve([x], [x], algorithm="sympy")       # correct
solve([x, x], [x], algorithm="sympy")

#@ symbolic i32259_1
solve([x], [x], solution_dict=True)

#@ symbolic i32259_3
solve([x], [x], solution_dict=True, algorithm="sympy")

#@ symbolic i33245_1
integrate(e^x/(x^2+1), x, -pi, pi)

#@ symbolic i33245_2
integrate(e^x/(x^2+1), x,0, 1)

#@ symbolic i33281_1
s,q,n,a = var("s,q, n, a")
k_n = n*pi/a
assume(q, "real")
integrand = q * ((q^2+k_n^2))^((1-s)/2)
integrate(integrand, q, algorithm="sympy")

#@ symbolic i33994_1
asy = asymptotic_expansions.SingularityAnalysis('n', alpha=1/2, beta=2, normalized=False, precision=6); asy
asy.parent().change_parameter(coefficient_ring=CBF)(asy)

#@ symbolic i34140_1
a = var("a")
assume(a == 0)
limit(a/x + 1, x=0)

#@ symbolic i34140_2
m = var('m');
assume(m, 'integer')
with hold:
    assume(cos((4*pi*m+pi)/2) == 0)

D = cos((4 * m + 1)*arcsin(1/sqrt(x^2 + 1)))/abs(x)
lim(D, x=0)

#@ symbolic i34300_1
function('f g'); var('x')
assume(f(x) > f(x+1)); assume(g(x) - g(x+1) > 0)
bool(f(x) > f(x+1))
bool(g(x) > g(x+1))

#@ symbolic i36222_2
integrate(sqrt(function('f')(x)), x)

#@ symbolic i36222_3
integrate(sqrt(function('f')(x)), x, 0, 1)

#@ symbolic i36494_1
latex( diff(x,t)^2 )

#@ symbolic i37849_2
42

#@ symbolic i39750_1
P.<x> = PolynomialRing(GF(2))
f = x^6 + x^4 + x^3 + x + 1
F.<a> = GF(2^6, modulus=f)
n = 63
C = codes.BCHCode(GF(2), n, 9, a)
C
C.dual_code()

