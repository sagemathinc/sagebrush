# Tate's algorithm at primes of number fields: ramified primes, primes above 2 and 3, equations that are not minimal or
# not integral.  A table for fixed curves, then laws on curves from a fixed generator.
x = polygen(QQ, 'x')
FIELDS = [x^2 + 1, x^2 - 5, x^2 + 5, x^2 - 6, x^3 - 2, x^3 - x^2 - 2*x - 8, x^4 + 1, x^4 - 2]
state = [2026]
def rnd(n):
    state[0] = (state[0]*1103515245 + 12345) % 2^31
    return (state[0] // 2^12) % n
def element(K, n):
    return sum(((rnd(2*n + 1) - n)*K.gen()^j for j in range(K.degree())), K(0))
def data(E, P):
    d = E.local_data(P)
    return str(d.kodaira_symbol()), int(d.conductor_valuation()), int(d.tamagawa_number()), int(d.discriminant_valuation())
def curve(K, P):
    while True:
        pi = [g for g in P.gens() if g.valuation(P) == 1][0]
        a = [element(K, 2)*pi^rnd(6) for j in range(5)]
        try: return EllipticCurve(K, a)
        except ArithmeticError: pass

print("a table")
for f in FIELDS:
    K = NumberField(f, 'a'); a = K.gen()
    for c in ([0, 0, 0, a, 1], [0, 0, 0, 2*a, 6*a], [a, 1, 1, 0, 6], [0, 0, 0, 16*a, 64], [1/2, 0, 1/a, 0, 3]):
        E = EllipticCurve(K, c)
        rows = sorted((int(P.norm()),) + data(E, P) for p in (2, 3) for P in K.primes_above(p))
        print(f, c, rows)

print("laws")
primes = [(NumberField(f, 'a'), p) for f in FIELDS for p in (2, 3, 5)]
types = set(); n = 0
for K, p in primes:
    for P in K.primes_above(p):
        for _ in range(1):
            E = curve(K, P); D = data(E, P); types.add(D[0]); n += 1
            # another equation of the same curve
            F = E.change_weierstrass_model(1, element(K, 3), element(K, 3), element(K, 3))
            G = EllipticCurve(K, [c*p^j for c, j in zip(E.a_invariants(), (1, 2, 3, 4, 6))])
            assert data(F, P) == D == data(G, P), (K, P, E)
            # the equation given back is minimal: no change of model lowers its discriminant
            M = E.local_data(P).minimal_model()
            assert M.is_isomorphic(E) and M.discriminant().valuation(P) == D[3] and data(M, P) == D
            # isogenous curves have the same conductor
            u, v = element(K, 3)*p^rnd(2), element(K, 3)*p^rnd(2)
            if v*(u^2 - 4*v):
                A, B = EllipticCurve(K, [0, u, 0, v, 0]), EllipticCurve(K, [0, -2*u, 0, u^2 - 4*v, 0])
                assert data(A, P)[1] == data(B, P)[1], (K, P, A)
            if v*(u^3 - 27*v):
                A, B = EllipticCurve(K, [u, 0, v, 0, 0]), EllipticCurve(K, [u, 0, v, -5*u*v, -u^3*v - 7*v^2])
                assert data(A, P)[1] == data(B, P)[1], (K, P, A)
print(n, len(types) >= 10)

# a curve over QQ and its twist against the curve over QQ(sqrt(d)): sum of f(P) deg(P) + 2 v(disc) = f(E) + f(E^d)
for d in (-1, 2, -2, 3, -3, 5, 6, -7):
    K = QuadraticField(d, 'a'); D = K.discriminant()
    for _ in range(2):
        while True:
            try: E = EllipticCurve([rnd(5) - 2, rnd(5) - 2, rnd(3), 2^rnd(4)*3^rnd(3)*(rnd(9) - 4), 2^rnd(6)*3^rnd(4)*(rnd(9) - 4)]); break
            except ArithmeticError: pass
        N = E.conductor()*E.quadratic_twist(D).conductor()
        assert E.change_ring(K).conductor().norm()*D^2 == N, (d, E)
print("base change")
