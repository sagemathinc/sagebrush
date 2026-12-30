# Primary components, associated and minimal primes in any dimension. The ideals are made here as intersections of known
# primary ideals, or their primes are worked out by hand; each decomposition is checked by its definition.
def check(name, I, primes, components=None):
    Q = I.primary_decomposition()
    P = I.associated_primes()
    J = Q[0]
    for q in Q[1:]:
        J = J.intersection(q)
    fine = [J == I, len(Q) == (components or len(primes)), len(P) == len(Q)]
    fine.append(all(p.is_prime() for p in P))
    fine.append(all(q.radical() == p for q, p in zip(Q, P)))
    fine.append(all(any(p == t for p in P) for t in primes))
    low = [p for p in primes if not any(q != p and all(g in p for g in q.gens()) for q in primes)]
    M = I.minimal_associated_primes()
    fine.append(len(M) == len(low) and all(any(m == p for p in low) for m in M))
    print(name, all(fine) or fine, len(Q))

R.<x,y,z> = QQ[]
# the points (t^4, t^5, t^7): the equations are the minors of (x^2, y^2, z; y, z, x), and modulo them and x the monomials
# 1, y, y^2, z are left, as many as the order of t^4, so there are no others
curve = R.ideal(x^3 - y*z, y^3 - x^2*z, z^2 - x*y^2)
line = R.ideal(x, y)
check('line and curve', R.ideal(x^3 - y*z, y^3 - x^2*z), [line, curve])
cusp = R.ideal(y^2 - x^3, z)
point = R.ideal(x - 1, y - 1, z - 1)
check('line, curve, fat point', R.ideal(x^2, y).intersection(cusp).intersection(point^2), [line, cusp, point])
origin = R.ideal(x, y, z)
check('no embedded origin', curve.intersection(R.ideal(x^2, y^2, z)), [curve])   # (x^2, y^2, z) contains the curve's ideal
check('embedded origin', curve.intersection(origin^3), [curve, origin])
check('square of the curve', curve^2, [curve, origin])
check('two planes', R.ideal((x + y + 1)^2*(x - z)), [R.ideal(x + y + 1), R.ideal(x - z)])
check('conjugate lines', R.ideal(x^2 - 2, y^2 - 2), [R.ideal(x^2 - 2, y - x), R.ideal(x^2 - 2, y + x)])
check('conjugate planes meet', R.ideal(x^2 + y^2, x*z), [R.ideal(x, y), R.ideal(x^2 + y^2, z)])
S.<a,b> = QQ[]
check('conic and a point on it', S.ideal(a^2 + b^2 - 1).intersection(S.ideal((a - 1)^2, b)), [S.ideal(a^2 + b^2 - 1), S.ideal(a - 1, b)])
print(S.ideal(S(0)).is_prime(), S.ideal(S(1)).is_prime(), S.ideal(a^2 + 1).is_prime(), S.ideal(a^2 - b^2).is_prime(), S.ideal(a^2).is_prime())
print(S.ideal(S(0)).minimal_associated_primes(), S.ideal(S(1)).minimal_associated_primes())

# radicals: powers of a curve and of a plane, no component of which is in the other
plane = R.ideal(x + y + 1)
print((curve^2).intersection(plane^2).radical() == curve.intersection(plane))

# number fields: components that are conjugate over QQ
K.<i> = QuadraticField(-1)
T.<u,v,w> = K[]
check('Q(i) 1', T.ideal(u^2 + v^2, u*w), [T.ideal(u, v), T.ideal(u + i*v, w), T.ideal(u - i*v, w)], 3)
check('Q(i) 2', T.ideal(u^2 + 1, v^2 + 4), [T.ideal(u - s*i, v - 2*t*i) for s in (1, -1) for t in (1, -1)])
print(T.ideal(u^2 + 1).is_prime(), T.ideal(u^2 - i, v).is_prime(), T.ideal(u^2 + v^2 + w^2).is_prime())

# finite fields
for q in (2, 3, 7, 4, 9):
    F = GF(q, 'c')
    U.<r,s,t> = F[]
    A = U.ideal(r^3 - s*t, s^3 - r^2*t, t^2 - r*s^2)
    B = U.ideal(r - 1, s)
    check('GF(%d) 1' % q, A.intersection(B^2), [A, B])
    C = U.ideal(r^2, s*t)
    check('GF(%d) 2' % q, C, [U.ideal(r, s), U.ideal(r, t)])
    G = U.ideal(r^q - r, s^q - s, t)          # every point of the plane over the field
    if q < 4:
        check('GF(%d) points' % q, G, [U.ideal(r - m, s - n, t) for m in F for n in F])
# a prime whose field isn't separable over every coordinate: r^p = s
for p in (2, 3):
    U.<r,s,t> = GF(p)[]
    check('GF(%d) not separable' % p, U.ideal(r^p - s, t^p - s*(s + 1)^p), [U.ideal(r^p - s, t - r*(s + 1))])
    print(U.ideal(r^p - s, t^p - s^2*r).is_prime())
