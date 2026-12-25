# The primary decompositions of ideals in a local order: the components
# through the origin, as the other ones are the whole ring there.
import time
start = time.time()
def gens(L):
    return sorted(str(list(J.gens())) for J in L)

for order in ('neglex', 'negdeglex', 'negdegrevlex'):
    R = PolynomialRing(QQ, 'x,y', order=order); x, y = R.gens()
    for g in ([(1+x)*(x+y), (1+y)*(x+y)], [(1+x)*x^2, (1+x)*x*y], [x*(x-1)], [x-1], [(x-1)*(y-1)],
              [x^2-x, y^2-y], [x*y*(1+x+y)], [R(1)], [R(0)], [x^2+y^2, x*y*(1+x)], [(x^2+1)*y],
              [(x^2-2)*(y^2-3)*x], [x^2*(1+y)^2, x*y*(1+y)]):
        I = R.ideal(g)
        P = I.associated_primes(); Q = I.primary_decomposition()
        print(order, gens(P), gens(Q), any(J.is_one() for J in P + Q))
        # their intersection is the ideal
        if Q:
            J = Q[0]
            for K in Q[1:]:
                J = J.intersection(K)
            print(J == I)
R = PolynomialRing(QQ, 'x,y,z', order='negdegrevlex'); x, y, z = R.gens()
for g in ([x*z, y*z], [x^2, y^2, x*z], [x*(x-1), y*(y+1)],
          [x+y^2, y*(1+x), z*(z-1)*(z-2)], [y^2-x^3-x^2]):
    I = R.ideal(g)
    print(gens(I.associated_primes()), gens(I.primary_decomposition()))
F = PolynomialRing(GF(5), 'a,b,c', order='negdegrevlex'); a, b, c = F.gens()
for g in ([a*(a+1), b*(b+2)*c], [3*a^2*(1+b)]):
    print(gens(F.ideal(g).associated_primes()), gens(F.ideal(g).primary_decomposition()))
# (the first ideal once took minutes)
print(time.time() - start < 60)
# The systems of a triangular decomposition and the points of a variety
# lie outside the localization, so a local order is refused.
R = PolynomialRing(QQ, 'x,y', order='neglex'); x, y = R.gens()
I = R.ideal(x*(x-1), y)
for f in (I.triangular_decomposition, lambda: I.transformed_basis('fglm'), I.variety):
    try:
        print(f())
    except TypeError:
        print("TypeError")
