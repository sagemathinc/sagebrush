import sys
sys.tracebacklimit = 0

def row(label, fn):
    try:
        print(label, repr(fn()))
    except Exception as exc:
        print(label, type(exc).__name__)

P = Permutation([3,1,2,5,4,6])
row('7 descents', lambda: (P.descents(from_zero=True), P.descents()))
row('7 empty final descent', lambda: Permutation([]).descents(final_descent=True))
row('8 cycles', lambda: (P.cycle_tuples(use_min=False), P.cycle_tuples(singletons=False, use_min=False)))
row('9 cycle string', lambda: (Permutation([1]).cycle_string(singletons=True), P.cycle_string(singletons=True)))
row('10 empty set', lambda: Set([]).an_element())
from sage.categories.sets_cat import EmptySetError
def catches_empty_set():
    try:
        Set([]).an_element()
    except EmptySetError:
        return True
row('10 catches Sage exception', catches_empty_set)
row('10 singleton', lambda: Set([1]).an_element())
row('11 string size', lambda: Set([1]).subsets('1').cardinality())
row('11 invalid size', lambda: Set([1]).subsets(1.5).cardinality())
row('12 freeze graph', lambda: (Graph().to_undirected(immutable=True).order(), Graph().to_undirected(immutable=True).is_immutable()))

F = GF(5)
E = EllipticCurve(F, [1,1])
row('13 x infinity', lambda: E.is_x_coord(None))
row('13 x without points', lambda: E.is_x_coord(F(1)))
row('14 string coordinate', lambda: E.is_on_curve('1',1))
row('14 affine coordinate', lambda: E.is_on_curve(0,1))
row('14 projective coordinate', lambda: E.is_on_curve(0,1,0))
row('15 unchecked point', lambda: E.point([F(0),F(1),F(1)], check=False))
row('15 off-curve point', lambda: E.point([F(1),F(1),F(1)], check=False))
row('15 checked point', lambda: E.point([F(1),F(1),F(1)], check=True))
row('16 real curve', lambda: EllipticCurve(RR,[1,1]).base_ring() is RR)
row('17 complex base change', lambda: EllipticCurve([1,1]).change_ring(RR).base_extend(CC).base_ring() is CC)
row('17 complex point sum', lambda: tuple(2*EllipticCurve(CC,[0,1])(0,1)) == (CC(0), CC(-1), CC(1)))
E = EllipticCurve([0,1])
row('18 local root numbers', lambda: tuple(E.root_number(p) for p in (2,3,5)))
row('18 dual Kodaira types', lambda: (EllipticCurve([0,4]).root_number(2), EllipticCurve([-7,-2]).root_number(2), EllipticCurve('11a1').root_number(11)))
row('18 composite prime', lambda: E.root_number(4))
row('19 local Tamagawa', lambda: tuple(E.local_data(p).tamagawa_number() for p in (2,3,5)))
row('19 all bad primes', lambda: [d.tamagawa_number() for d in E.local_data()])
row('19 local valuations', lambda: (E.local_data(2).conductor_valuation(), E.local_data(2).discriminant_valuation()))
row('19 composite data', lambda: E.local_data(4))

row('20 prime self extension', lambda: GF(2).over(GF(2)).characteristic())
row('21 relative one', lambda: GF(4).over(GF(2)).one())
row('21 relative zero', lambda: GF(4).over(GF(2)).zero())
row('22 homset element', lambda: Hom(GF(2),GF(4)).an_element().codomain() is GF(4))
row('22 empty homset', lambda: Hom(GF(4),GF(8)).an_element())

R = PowerSeriesRing(ZZ,'t')
u = vector(R,[1])
row('23 mixed dot product', lambda: u.dot_product(vector(QQ,[QQ(1)/2])))
row('23 reverse dot product', lambda: vector(QQ,[QQ(1)/2]).dot_product(u))
row('23 promoted parent', lambda: u.dot_product(vector(QQ,[1])).parent().base_ring() is QQ)
row('24 list dot product', lambda: u.dot_product([1]))
row('25 empty series vector', lambda: len(R.gen()*vector(R,[])))
row('25 nonempty series vector', lambda: R.gen()*u)
row('26 empty symbolic trig', lambda: matrix(SR,0,0).simplify_trig().list())
row('26 rectangular empty trig', lambda: matrix(SR,2,0).simplify_trig().list())
row('27 positive infinity ratio', lambda: RR('+infinity').as_integer_ratio())
row('27 negative infinity ratio', lambda: RR('-infinity').as_integer_ratio())
row('27 nan ratio', lambda: RR('NaN').as_integer_ratio())
row('27 finite ratio', lambda: RR('0.5').as_integer_ratio())
for s in ('0.5', '1e400'):
    row('27 ratio entry types', lambda: all(type(a) is type(ZZ(0)) for a in RR(s).as_integer_ratio()))

from sage.misc.cachefunc import CachedFunction
def cache_rows():
    calls = []
    def f(n):
        calls.append(n)
        return n + 1
    g = CachedFunction(f)
    return g(1), g(1), calls
row('28 cached function', cache_rows)

x = PolynomialRing(QQ,'x').gen()
row('29 combine powers', lambda: ((x**2 + 3)/(x+1)**3).partial_fraction_decomposition(decompose_powers=False))
row('29 split powers', lambda: ((x**2 + 3)/(x+1)**3).partial_fraction_decomposition())
R = PolynomialRing(QQ,('x','y'))
K = R.fraction_field()
row('30 polynomial fraction', lambda: K(1).partial_fraction_decomposition())
row('30 nonconstant polynomial', lambda: K(R.gen(0) + R.gen(1)).partial_fraction_decomposition())

C = codes.GeneralizedReedSolomonCode([F(1),F(2)],1,[F(1),F(2)])
row('31 systematic positions', lambda: C.encoder('Systematic',systematic_positions=(1,)).generator_matrix().list())
row('31 invalid systematic positions', lambda: C.encoder('Systematic',systematic_positions=(2,)).generator_matrix().list())
C = codes.GeneralizedReedSolomonCode([F(1),F(2),F(3)],2,[F(1),F(2),F(3)])
row('31 positions in row order', lambda: C.encoder('Systematic',systematic_positions=(2,0)).generator_matrix().list())
F = GF(3)
C = codes.GeneralizedReedSolomonCode([F(1),F(2)],1)
row('32 polynomial generator', lambda: C.encoder('EvaluationPolynomial').generator_matrix().list())
row('32 vector generator', lambda: C.encoder('EvaluationVector').generator_matrix().list())
F = GF(7)
C = codes.GeneralizedReedSolomonCode(F.list()[1:6],2)
row('33 zero radius', lambda: C.decoder('GuruswamiSudan',tau=0).decode_to_code(vector(F,[0]*5)))
row('33 missing radius', lambda: C.decoder('GuruswamiSudan'))
B = crystals.KirillovReshetikhin(['C',2,1],1,1)
row('34 affine epsilon', lambda: B.module_generators[0].epsilon(0))
row('34 affine arrows', lambda: [(b.e(0),b.f(0),b.epsilon(0),b.phi(0)) for b in B])
A = diagonal_matrix(RR,[1])
row('35 generalized eigenvalues', lambda: A.eigenvalues(other=0*identity_matrix(RR,1)))
