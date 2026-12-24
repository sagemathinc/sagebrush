# I, an element of Q(I), beside polynomials and fractions of polynomials (Sage 10.10).
def T(f):
    try:
        r = f(); return r, parent(r)
    except Exception as e:
        return type(e).__name__
x = QQ['x'].gen(); y = QQ['y'].gen(); z = ZZ['y'].gen(); w = GF(7)['y'].gen()
R.<u,v> = QQ[]
K.<i> = QuadraticField(-1); q = K['y'].gen()
L.<a> = NumberField(x^2 - 2); l = L['y'].gen()
# comparisons are True or False
for f in (1/y, y/y, 1/z, z/z, u/v, u/u, 1/w, w/w, 1/q, (i*q)/q, q/q, 1/l, y, z, q, q - q + i, y - y, y - y + 1):
    print(f, [(c == f, f == c, c != f, f != c) for c in (I, 1 + 2*I, I^2, I*0, 1 + 0*I)])
print(I in [1/y], I in [y/y], [1/y, I].index(I), [u/v, z, I, y].index(I), [y, z, 1/z].count(I), {I: 1}.get(1/y))
print(I^2 == -y/y, -(z/z) == I^2, I*I in [u/v, -(u/u)])
# arithmetic
for f in (1/y, 1/z, 1/q, q, u/v):
    for c in (I, 1 + 2*I, I^2, I*0):
        print(f, c, T(lambda: f + c), T(lambda: c - f), T(lambda: f*c), T(lambda: c/f))
        print(T(lambda: f/c), T(lambda: c + f), T(lambda: f - c), T(lambda: c*f))
for f in (1/w, 1/l):
    print(f, T(lambda: f + I), T(lambda: I*f), T(lambda: f - (1 + 2*I)))
# no order with a Python complex number
for b in (complex(1, 2), complex(1, 0)):
    print(T(lambda: i < b), T(lambda: b > i), T(lambda: I < b), T(lambda: a <= b), i == b, a != b)
# a leading minus sign of the numerator is in brackets over a number field and QQbar
for B in (K, L, QQ, AA, QQbar):
    s = B['y'].gen()
    print([n/d for n in (-1, -s, -s/2, s - 1, 2*s) for d in (s + 3, s^2)])
# over QQbar (and I^2 over AA)
S.<r,t> = QQbar[]
y = QQbar['y'].gen()
for f in (1/y, y/(y + 1), y, 1/r, r/t):
    for c in (I, 1 + 2*I, I^2, QQbar(I)):
        print(f, c, T(lambda: f + c), T(lambda: c + f), T(lambda: f*c), T(lambda: c*f))
        print(T(lambda: f - c), T(lambda: c - f), T(lambda: f/c), T(lambda: c/f), f == c, c == f)
print(sum([1/y, I]), sum([I, 1/y]), sum([1/r, I]), prod([I, 1/y, I]), I in [1/y, 1/r], I in [y/y*I, 1/y], I in [I*(r/r)])
f = 1/AA['y'].gen()
print(T(lambda: f + I^2), T(lambda: I^2*f))
# polynomials over the parent of I: its base ring is that field, and QuadraticField(-1, 'I') is another one, with maps both ways
G = parent(I); t = G['t'].gen(); Q = QuadraticField(-1, 'I'); q = Q['t'].gen(); c = (I*t)[1]; j = Q.gen()
print(G['t'].base_ring() == G, parent(t[1]) == G, (t + I).base_ring() == G, G == Q, Q == G, G['t'] == Q['t'], Q['t'].base_ring() == G)
print((t^2 + 1)(I), (t^2 + 1).subs(t=I), (t + I)(1 + I), (t + I)(t + 1), (I*t^2 + t)(I/2), (q^2 + 1)(I), (x^2 + 1)(I), (t^2 + 1)(j), (t + I)(q))
print(c == I, I == c, hash(c) == hash(I), {I: 1}.get(c), [c].index(I), c*I, c - I, c + sqrt(2), c + j, j*c, c == j, j in G, c in Q)
print(q + t, t*q, q == t, t - q, q + c, t + j, gcd(q^2 + 1, t - I), G['t'](q + 1), Q['t'](t + I), (t^2 + 1).factor(), (t^2 + 1).roots(), G['t']([I, 1]), G['t']([j, 1]))
print(T(lambda: (l^2 + 1)(I)), T(lambda: (GF(7)['y'].gen() + 1)(I)), (QQbar['y'].gen() + 1)(I))
# that field, its copies as a base ring or a parent and those of its elements: equal, with one hash; quotients both ways
B = G['t'].base_ring(); z = (t^2 + 1)(I)
for F in (B, parent(z), parent(c), parent(I/2), Frac(G['t']).base_ring()):
    print(G == F, F == G, hash(G) == hash(F), len({G, F}), {G: 7}.get(F), {F: 7}.get(G), F in {QQ, G}, F in [QQ, G], len({G['t'], F['t'], PolynomialRing(G, 't')}), len({MatrixSpace(G, 2), MatrixSpace(F, 2)}))
print(len({G, Q}), {G: 1, Q: 2}[B], {G: 1, Q: 2}[Q], len({G, B, Q, QQbar, QQ, QuadraticField(-1, 'i')}))
for a in (I, 1 + 2*I, c, j, j/2 - 1, Q(3), I*0):
    for f in (t, q, t + I, q^2 + j, 1/t, 1/q):
        print(T(lambda: a/f), T(lambda: f/(a + 5)), T(lambda: a*f), T(lambda: a - f))
C4.<w> = CyclotomicField(4); C8.<e> = CyclotomicField(8); y = C8['y'].gen()
print(T(lambda: w/y), T(lambda: (w + 1)/(y + e)), T(lambda: QuadraticField(5).gen()/y))
# polynomials in several variables, fractions, floats, symbols, vectors and matrices over the parent of I
K = parent(I); a, b = K['a,b'].gens(); t = K['t'].gen(); x, y = var('x,y'); V = vector(K, [1, I])
print(a + b, a + I, I + a, I in K['a,b'], a + 3, 2*a, a^2, (a + b)^2, a/2, 1/a, gcd(a^2 - b^2, a - b), (a + 2*b).monomials(), (a*b + I)(I, 2), (a - I)*(a + I))
print(T(lambda: t + 1.5), T(lambda: 1.5*t), T(lambda: t(1.5)), T(lambda: (t^2 + 1)(1.5)), T(lambda: t + CC(1,2)), T(lambda: (t + I)(0.5r)), t == 1.5, T(lambda: (a + I)(1.5, 2)))
for c in (x, x*y, x + I, sin(x), sqrt(2), pi):
    for f in (1/t, 1/(t + I), t, 1/a):
        print(T(lambda: c*f), T(lambda: f*c), T(lambda: f/c), T(lambda: c/f), bool(f == c), T(lambda: f - c) if c in (x, x*y, x + I) else None)
for c in (1.5, RDF(2), CC(1,2), 0.5r):
    for f in (1/t, (t + I)/t):
        print(T(lambda: c*f), T(lambda: f + c), T(lambda: f/c) if parent(c) is not float else None, f == c)
for f in (matrix(K, 2, [1, I, -I, 2]), matrix(K, [[1, 2], [3, 4]]), identity_matrix(K, 2), MatrixSpace(K, 2)([1,2,3,4]), matrix([[t, I], [1, t]]), matrix([[a, I], [1, b]])):
    print(f.parent())
    print(f, f.det(), I*f, f*2 - f, f^2, f.transpose(), f == f*1, f == 1.5, f*vector(f.base_ring(), [1, 2]), sep='\n')
print(T(lambda: matrix(K, 2, [1, I, -I, 2])*x), T(lambda: matrix(K, [[1, 2], [3, 4]]) + 1.5), T(lambda: matrix([[t, I], [1, t]])*a), T(lambda: matrix(QQ, [[1, 2], [3, 4]]) + V), sep='\n')
print(matrix(K, [[1, I], [2, 3]]).inverse(), matrix(K, [[1, I], [2, 3]]).charpoly(), sep='\n')
print(T(lambda: I*V), T(lambda: V.norm()), V.norm(1), T(lambda: V*x), T(lambda: V + vector(RDF, [1, 0])), V*V, V == vector([1, I]), T(lambda: vector([t, I])*2))
for K2 in (QuadraticField(-1, 'j'), CyclotomicField(4), CyclotomicField(8), QuadraticField(2)):
    g = K2.gen()
    print(T(lambda: g*t), T(lambda: t + g), T(lambda: g/t), g in K['t'], T(lambda: K2['t'].gen()*t), K2['t'].gen() == t)
for c in (QQbar(I), QQbar(3)):
    print(T(lambda: c*t), T(lambda: t - c), T(lambda: t/c), c in K['t'], c in K, T(lambda: (t^2 + 1)(c)))
print(K(QQbar(I)/2 + 1), QuadraticField(2)(AA(2).sqrt()/3), T(lambda: QuadraticField(2)['t'].gen() + RR['t'].gen()), T(lambda: 1/QuadraticField(2)['t'].gen() - x))
print(T(lambda: 1/CC['t'].gen() + 1), T(lambda: ~RDF['t'].gen()), K(3 + 4*I).real(), K(3 + 4*I).imag(), K(3 + 4*I).log())
