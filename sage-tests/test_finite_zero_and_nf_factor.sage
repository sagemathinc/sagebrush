# the zero of a polynomial ring over a finite ring beside Python's 0.0 and 0j (#22603), and factor() over a number
# field in a multivariate ring with one variable (#22758)
rings = [GF(5)['x'], GF(2)['x'], GF(25, 'a')['x'], Zmod(6)['x'], GF(5)['x,y'], GF(25, 'a')['x,y'], Zmod(6)['x,y'], PolynomialRing(GF(5), 1, 'g')]
for R in rings:
    z, o, x = R(0), R(1), R.gen(0)
    print(R)
    print([z == t for t in (float(0), float(-0.0), complex(0), float(5), float(6), float('nan'), complex(0, 1))], [t == z for t in (float(0), complex(0), float(5))], [z != t for t in (float(0), complex(0), float(1))])
    print([f == t for f in (o, x, x + 1) for t in (float(0), float(1), float(6), complex(1), complex(0))], x - x == float(0), z in [float(0)], hash(z) == hash(float(0)))
    print([z == t for t in (RDF(0), RR(0), CC(0), CDF(0), QQbar(0), 0, int(0))])

x = polygen(QQ, 'x')
for K in (QuadraticField(-1, 'I'), QuadraticField(2, 'b'), CyclotomicField(5), NumberField(x^3 - 2, 'c')):
    a = K.gen(); R = PolynomialRing(K, 1, 'g'); g = R.gen(0); u = PolynomialRing(K, 'g').gen()
    for F in (lambda g: 2*g + a, lambda g: g^2 + 1, lambda g: g^2 - 2, lambda g: (g - a)^3*(g + 1), lambda g: 3*g^3 - 6, lambda g: g^4 + g^3 + g^2 + g + 1, lambda g: g^5, lambda g: (g^2 - a)*(g^2 + a), lambda g: a*g^2/3 - a/3, lambda g: (g^2 + g + 1)^2*(g - 1/2)):
        f = F(g).factor()
        print(f, '|', prod(p^e for p, e in f)*f.unit() == F(g), sorted((p.degree(), e) for p, e in f) == sorted((p.degree(), e) for p, e in F(u).factor()))

# elements of a finite ring: only the zero equals 0.0 and 0j, in both orders
for S in (GF(5), GF(2), GF(25, 'a'), Zmod(6), GF(next_prime(2^70)), GF(101^2, 'a')):
    z, o = S(0), S(1)
    print(S, [z == t for t in (float(0), float(-0.0), complex(0), float(5), float('nan'), RDF(0), CC(0))], [t == z for t in (float(0), complex(0), float(6))], [z != t for t in (float(0), complex(0), float(1))], [o == t for t in (float(1), float(0), complex(1), complex(0))], z in [float(0)], hash(z) == hash(float(0)))
