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
# (defining polynomials whose integral model is scaled, over QQ)
t = polygen(QQ,'t')
def go(s, f):
    try: print(s, f())
    except Exception as e: print(s, type(e).__name__, str(e)[:80])
for m in [2*t^2-3, t^2+1/3, 3*t^2-t+1, t^3-1/2, 2*t^3+t+1, t^2-2]:
    K = NumberField(m,'a'); a = K.gen(); R1 = PolynomialRing(K,1,'g'); g = R1.gen(0)
    R2 = PolynomialRing(K,2,'x,y'); x,y = R2.gens()
    U = PolynomialRing(K,'u'); u = U.gen()
    print(m)
    go('A', lambda: (g^2+4*a*g+a^2).factor())
    go('B', lambda: (2*g+a).factor())
    go('C', lambda: ((g-a)*(g+a+1)*(2*g+1/3)).factor())
    go('D', lambda: ((x-a*y)*(x+a*y+1)).factor())
    go('E', lambda: ((x-a*y)^2*(a*x+y)).factor())
    go('F', lambda: (a*x*y+a).factor())
    go('G', lambda: ((u-a)*(u+a+1)*(2*u+1/3)).factor())
    go('H', lambda: (x^2-a*y^2).factor())
    go('I', lambda: ((x-a*y)*(x+1)).gcd((x-a*y)*(y+a)))
    go('J', lambda: ((x-a*y)*(x+1)).lcm((x-a*y)))
# (a finite field over a subfield)
Fs = []
for n, (q, r) in enumerate([(25,5),(16,4),(9,3),(49,7),(64,8)]):
    try: Fs.append(GF(q,'a').over(GF(r) if r in (5,3,7) else GF(r,'c')))
    except Exception as e: print(q, r, type(e).__name__)
for F in Fs:
    print(F)
    for z in (F(0), F(1), F.gen()):
        for w in (float(0), complex(0), float(-0.0), float(1), complex(1), float('nan'), float('inf'), 0, 1, QQ(0), RR(0), CC(0), 'a', None):
            go(repr(w), lambda: (z==w, w==z, z!=w, w!=z))
    go('Q', lambda: (PolynomialRing(F,'u,v')(0)==complex(0),))
