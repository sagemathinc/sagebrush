# The order of univariate polynomials (by degree, then the coefficients from the
# leading one down; 0 counts as a constant), and of the elements of finite and
# complex fields that it needs.  Each table entry is a < b, a <= b, a > b, a >= b.

def show(label, f):
    try:
        print(label, "|", f())
    except Exception as e:
        print(label, "|", type(e).__name__)

def four(a, b):
    return "".join(str(int(bool(v))) for v in (a < b, a <= b, a > b, a >= b))

def table(label, V):
    for i, a in enumerate(V):
        show("%s %d" % (label, i), lambda: " ".join(four(a, b) for b in V))

for name, R in [("QQ", QQ['t']), ("ZZ", ZZ['t']), ("GF5", GF(5)['t']), ("GF9", GF(9, 'a')['t']), ("RR", RR['t']), ("CC", CC['t']), ("RDF", RDF['t']), ("K", QuadraticField(2, 'a')['t']), ("Z6", Zmod(6)['t'])]:
    t = R.gen()
    table(name, [R(0), R(1), R(2), R(-1), t, -t, 2*t, t - 1, t + 1, 1 - t, t^2, -t^2, t^2 - 1, t^2 - 4, t^2 + t, 2*t^2 - 1])

# finite fields: Sage's three implementations (q below 2^16; even q; odd q)
p = next_prime(2^70)
n = next(n for n in range(2, 99) if kronecker(n, p) == -1)
for name, k in [("GF4", GF(4, 'b')), ("GF9", GF(9, 'b')), ("GF5^6", GF(5^6, 'b')), ("GF2^20", GF(2^20, 'b')), ("GF3^12", GF(3^12, 'b')), ("GFp^2", GF(p^2, 'b', modulus=GF(p)['x']([-n, 0, 1])))]:
    b = k.gen()
    table(name, [k(0), k(1), k(-1), b, b + 1, -b, b^2, b^2 + b, b^3 + 1] + [b^i + b^(3*i + 1) + i for i in range(6)])
show("sorted", lambda: (sorted(GF(9, 'a')), sorted(GF(8, 'a')), max(GF(9, 'a'))))

# complex fields: the real part, then the imaginary part
for name, C in [("CC", CC), ("C100", ComplexField(100)), ("CDF", CDF)]:
    table(name, [C(0), C(1), C(-1), C(0, 1), C(0, -1), C(1, 1), C(1, -2), C(2)])
C100 = ComplexField(100)
for i, (a, b) in enumerate([(CC(1, 2), 1), (1, CC(1, 2)), (CC(1), RR(1)), (CC(1, 2), RDF(1)), (CDF(1, 2), CC(1, 2)), (CC(1, 2), 2.5r), (2.5r, CC(1, 2)), (CC(1, 2), 1jr), (1jr, CC(1, 2)), (CC(1, 2), QQ(1/2)), (QQ(3/2), CC(1, 2)), (3/2, CDF(1, 2)), (CC(1, 2), C100(1, 2)), (C100(1, 3), CC(1, 2)), (CC(1/3), C100(1/3)), (CC(1, 2), I), (CC(1, 2), 'a'), (CC(1, 2), GF(5)(1)), (RR(2)^2000, CC(1, 2)), (CC(1, 2), RR(2)^2000), (CC(1, 2), ComplexField(30)(1, 3)), (3/2, 1jr)]):
    show("complex %d" % i, lambda: four(a, b))
show("sorted complex", lambda: sorted([CC(1, 1), CC(0, 3), CC(1, -1)]))
show("relation", lambda: CC(1, 2) < pi)

# operands from different parents meet in the common one, or are refused
Z = ZZ['t']; t = Z.gen(); Q = QQ['t']; q = Q.gen(); G = GF(5)['t']; g = G.gen()
L = GF(9, 'a'); a = L.gen(); h = L['t'].gen(); r = RR['t'].gen()
K = QuadraticField(2, 'a'); k = K['t'].gen()
T = QQ['s']['t']; T1 = T.gen(); s = T(QQ['s'].gen()); P = Zp(3)['t']; x = P.gen()
B = QQbar['t'].gen(); A = AA['t'].gen(); m = QQ['x,y'].gen(0); D = RDF['t'].gen(); W = ZZ['w'].gen()
for i, (u, v) in enumerate([(t, q), (t, q + 1), (q/2, t), (t, 1), (1, t), (t, RR(1.5)), (2.5, t), (t, r), (r, q), (g, 1), (6, g), (g, t), (t + 7, g), (g, q), (Q(1), G(2)), (h, g), (a*h, g), (h, a), (a, h), (r, 3), (3, r), (k, 1), (k, q), (1/2, k), (K.gen(), k), (k, K.gen()*k), (T1, s), (s, T1), (s*T1, T1), (T1, 1), (x, 3*x), (x, 1), (P(1), P(3)), (B, 2*B), (B, A), (A, 2), (m, q), (2*D, D), (D, r), (t, W), (t, 't'), (t, [1]), (t, float('nan')), (t, 1jr), (Q(1/2), Z(1)), (Q(3), 2), (Z(2), QQ(5/2)), (g, 1/2), (GF(3)['t'].gen(), g)]):
    show("mixed %d" % i, lambda: four(u, v))
show("symbolic", lambda: (t < SR.var('t'), q/2 >= SR.var('y')))
show("sorted ZZ", lambda: sorted([t^2, t, -t, Z(3), Z(0), t + 1, 2*t, Z(-1)]))
show("sorted pairs", lambda: sorted([(1, t^2), (1, t), (0, t^3)]))
show("max", lambda: (max(t, t^2, 3), min([t, t^2]), max(q/2, q/3)))
show("vectors", lambda: (vector([t, 1]) < vector([t, 2]), [t, 1] < [t, 2]))
show("factorizations", lambda: (factor(t^2 - 1) < factor(t^2 - 4), factor(Z(12)) < factor(t), factor(k^2 - 2) < factor(k^2 - 3)))
show("factorizations of two rings", lambda: factor(Q(1)) < factor(G(2)))
for f in [Q(1), Q(-1), Q(2), Q(3/4), q, 2*q, -3*q^2 + 3]:
    show("unit", lambda: (factor(f), parent(factor(f).unit()), parent(factor(f).value()), factor(f).unit()/2))
# counting needs the real line: no range up to a polynomial, an element of a finite field or a nonreal number
for v in [t, g, k, r, m, a, CC(1, 2), CDF(1, 2), C100(1, -1), CC(-2), Z(-3)]:
    show("srange", lambda: (srange(v), srange(7, v)))
    show("xsrange", lambda: (list(xsrange(v)), list(xsrange(7, v))))
show("srange", lambda: (srange(Z(3)), srange(7, CC(1)), len(srange(CC(3)))))
