# rewritten from public sources: Lang, Algebra V, Cohen ch. 4, IEEE 754-2019 §4.3
import sys
sys.tracebacklimit = 0
x = PolynomialRing(QQ,'x').gen()
A = NumberField(x^2-2,'a')
L = A.extension(x^2-3,'l')
M = L.extension(x^2-5,'m')
# Constant inclusion has a unique inverse on its image, even at depth two.
for F,v in [(A,L(A.gen()+1)),(A,M(A.gen())),(L,M(L.gen()+1)),(A,M(L.gen()))]:
    try:
        print(v in F)
    except NotImplementedError:
        print("no section through an intermediate field")
    try:
        print(F(v))
    except ValueError:
        print("outside")
    except NotImplementedError:
        print("not available")
# Rational constants in all cyclotomic fields.
q = CyclotomicField(5)(3/7)
C = CyclotomicField(8)
print(C(q),q in C)
# Integral presentation and both structure maps.
T = A.extension(2*x^2-3,'u')
P = T.absolute_field('s')
f,g = P.structure()
print(T.absolute_generator(),T.absolute_polynomial(),f(P.gen()),g(T.absolute_generator()))
# The first difference vanishes. The next multiplier separates the roots.
y = L['y'].gen()
U = L.extension(y-L.gen()+L(A.gen()),'d')
print(U.absolute_generator(),U.absolute_polynomial())
# Rounding of an element beside a double, and the negative-real branch cut.
b = QuadraticField(2,'b').gen()
r = float(AA(2).sqrt())
print(r,b-r,r-b)
print(AA(-2)^float(1/2),QQbar(-1)^RR(-1))
print((AA(2)^float(0.1)).hex())
# Midpoints with opposite ties, a zero component and an irrational base.
R = RealField(4)
print([AA((t/16)^2)^R(1/2) for t in (17,19)])
print(AA(2).sqrt()^R(2),QQbar(1+I)^R(2))
# A constant inclusion one level higher also preserves nonrational values.
z = M['z'].gen()
N = M.extension(z-M.gen(),'t')
print([N(g) in M and M(N(g)) == g for g in M.gens()])
