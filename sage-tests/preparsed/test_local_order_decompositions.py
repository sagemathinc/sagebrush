# Generated from ../test_local_order_decompositions.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_0 = Integer(0); _sage_const_3 = Integer(3); _sage_const_5 = Integer(5); _sage_const_60 = Integer(60)# The primary decompositions of ideals in a local order: the components
# through the origin, as the other ones are the whole ring there.
import time
start = time.time()
def gens(L):
    return sorted(str(list(J.gens())) for J in L)

for order in ('neglex', 'negdeglex', 'negdegrevlex'):
    R = PolynomialRing(QQ, 'x,y', order=order); x, y = R.gens()
    for g in ([(_sage_const_1 +x)*(x+y), (_sage_const_1 +y)*(x+y)], [(_sage_const_1 +x)*x**_sage_const_2 , (_sage_const_1 +x)*x*y], [x*(x-_sage_const_1 )], [x-_sage_const_1 ], [(x-_sage_const_1 )*(y-_sage_const_1 )],
              [x**_sage_const_2 -x, y**_sage_const_2 -y], [x*y*(_sage_const_1 +x+y)], [R(_sage_const_1 )], [R(_sage_const_0 )], [x**_sage_const_2 +y**_sage_const_2 , x*y*(_sage_const_1 +x)], [(x**_sage_const_2 +_sage_const_1 )*y],
              [(x**_sage_const_2 -_sage_const_2 )*(y**_sage_const_2 -_sage_const_3 )*x], [x**_sage_const_2 *(_sage_const_1 +y)**_sage_const_2 , x*y*(_sage_const_1 +y)]):
        I = R.ideal(g)
        P = I.associated_primes(); Q = I.primary_decomposition()
        print(order, gens(P), gens(Q), any(J.is_one() for J in P + Q))
        # their intersection is the ideal
        if Q:
            J = Q[_sage_const_0 ]
            for K in Q[_sage_const_1 :]:
                J = J.intersection(K)
            print(J == I)
R = PolynomialRing(QQ, 'x,y,z', order='negdegrevlex'); x, y, z = R.gens()
for g in ([x*z, y*z], [x**_sage_const_2 , y**_sage_const_2 , x*z], [x*(x-_sage_const_1 ), y*(y+_sage_const_1 )],
          [x+y**_sage_const_2 , y*(_sage_const_1 +x), z*(z-_sage_const_1 )*(z-_sage_const_2 )], [y**_sage_const_2 -x**_sage_const_3 -x**_sage_const_2 ]):
    I = R.ideal(g)
    print(gens(I.associated_primes()), gens(I.primary_decomposition()))
F = PolynomialRing(GF(_sage_const_5 ), 'a,b,c', order='negdegrevlex'); a, b, c = F.gens()
for g in ([a*(a+_sage_const_1 ), b*(b+_sage_const_2 )*c], [_sage_const_3 *a**_sage_const_2 *(_sage_const_1 +b)]):
    print(gens(F.ideal(g).associated_primes()), gens(F.ideal(g).primary_decomposition()))
# (the first ideal once took minutes)
print(time.time() - start < _sage_const_60 )
# The systems of a triangular decomposition and the points of a variety
# lie outside the localization, so a local order is refused.
R = PolynomialRing(QQ, 'x,y', order='neglex'); x, y = R.gens()
I = R.ideal(x*(x-_sage_const_1 ), y)
for f in (I.triangular_decomposition, lambda: I.transformed_basis('fglm'), I.variety):
    try:
        print(f())
    except TypeError:
        print("TypeError")