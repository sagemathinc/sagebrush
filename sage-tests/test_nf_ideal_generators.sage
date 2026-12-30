# The generator printed for an ideal: over QQ(i) one of four associates; an ideal given by one generator keeps it in products,
# quotients and powers. Expected output: asked of Sage. Then the support of an element.
x = polygen(QQ, "x")
K.<i>=QuadraticField(-1)
print([(x,y)+tuple(K.ideal(K([x,y]).norm(),K([x,y])).gens_reduced()[0].list()) for x in range(0,9) for y in range(1,9)])
print([(x,y)+tuple(K.ideal([K([x,y])*K(2+i),K([x,y])*K(3+i)*5,K([x,y])]).gens_reduced()[0].list()) for x in range(0,5) for y in range(1,5)])
print([(p,)+tuple(tuple(P.gens_reduced()[0].list()) for P in K.primes_above(p)) for p in prime_range(120)])
print([(p,q)+tuple((K.primes_above(p)[0]*K.primes_above(q)[-1]).gens_reduced()[0].list()) for p in [2,5,13,17,29] for q in [2,3,5,13,37,41]])
print([(x,y)+tuple((K.ideal(K([x,y]))*K.ideal(2+i)).gens_reduced()[0].list()) for x in range(-3,4) for y in range(-3,4) if x or y])
print([(x,y)+tuple(K.ideal(K([x,y])).gens_reduced()[0].list()) for x in range(-2,3) for y in range(-2,3) if x or y])
print((K.ideal(432-64*i)), K.ideal(1+i)^8*K.ideal(27-4*i), K.ideal(1+i)^8*K.ideal(4+27*i), prod([P^e for P,e in K.ideal(432-64*i).factor()]))
print([(x,y)+tuple((K.ideal(K([x,y]).norm(),K([x,y]))*K.ideal(K([y,x+1]).norm(),K([y,x+1]))).gens_reduced()[0].list()) for x in range(1,9) for y in range(1,9)])
def rows(K, w): return [(repr((K.ideal(x)*K.ideal(y))), repr(K.ideal(x)/K.ideal(y)), repr(K.ideal(x)^3), repr(K.ideal(y)^-2)) for x in w for y in w if x != y]
K.<i> = QuadraticField(-1)
P5, P13 = K.primes_above(5)[0], K.primes_above(13)[0]
print([repr(K.ideal(g)*P) for g in (2+i, 3, 1-4*i, i, -7) for P in (P5, P13, K.primes_above(3)[0], K.ideal(17, 4+i))])
print(rows(K, [2+i, 3, -1-4*i]))
print(K.ideal(-3), K.ideal(-3)*K.ideal(1), K.ideal(1)*K.ideal(-2-i), P5/P5, K.ideal(3)^0, K.ideal(-3)^1, K.primes_above(3)[0]*K.primes_above(7)[0])
K.<b> = QuadraticField(2)
print(rows(K, [K(-3), 1-2*b, -b]))
K.<a> = NumberField(x^3 + 7*x + 7)
def primes(z): return sorted((P.norm(), P.residue_class_degree()) for P in z.support())
print(primes(a/3), primes(K(1)), primes(1 + a))
try:
    K(0).support()
except ArithmeticError as e:
    print(e)
K.<c> = NumberField(x^3 - 2*x + 5)
print(primes(c/6))
print(K.ideal(0)*K.ideal(2), K.ideal(0)^2, K.ideal(0)^0)
J = K.ideal(1 - 2*c)
print(all(J^e*J^-e == 1 and (J^e).norm() == J.norm()^e for e in range(-6, 7)))
# powers of the unit ideal, at once for every exponent
K.<i> = QuadraticField(-1)
print(K.ideal(1)^(10^12), K.ideal(i)^(10^12), K.ideal(i)^(10^12 + 1), K.ideal(-1)^-(10^12 + 1), K.ideal(1/2)^3)
K.<b> = QuadraticField(2)
print(K.ideal(1 + b)^3, K.ideal(1 + b)^(10^9), K.ideal(1 + b)^-(10^9), K.ideal(-1)^(10^9 + 1), K.ideal(1 + b)^-2 == 1)
