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
for i, (a, b) in enumerate([(CC(1, 2), 1), (1, CC(1, 2)), (CC(1), RR(1)), (CC(1, 2), RDF(1)), (CDF(1, 2), CC(1, 2)), (CC(1, 2), 2.5r), (2.5r, CC(1, 2)), (CC(1, 2), 1jr), (1jr, CC(1, 2)), (CC(1, 2), QQ(1/2)), (QQ(3/2), CC(1, 2)), (3/2, CDF(1, 2)), (CC(1, 2), C100(1, 2)), (C100(1, 3), CC(1, 2)), (CC(1/3), C100(1/3)), (CC(1, 2), 'a'), (CC(1, 2), GF(5)(1)), (RR(2)^2000, CC(1, 2)), (CC(1, 2), RR(2)^2000), (CC(1, 2), ComplexField(30)(1, 3)), (3/2, 1jr)]):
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

# ranges: the number of steps is found first, so none of them runs on
from itertools import islice
P = Zmod(6)['t']; k9 = GF(9, 'a')['t']; C20 = ComplexField(20); S = QQ['s']['t']; y = QQ['x,y'].gen(0)

def steps(*a):
    L = list(islice(xsrange(*a), 7))
    return L, [parent(v) for v in L[:1]], len(srange(*a))

ranges = [
    (P(0),P(5),P(2)), (CC(2^53),CC(2^53+4)), (CC['t'](CC(1,1)),), (0,3,CC(0)), (0,3,QQ['t'](0)), (0,3*t,t),
    (CC(0),CC(0,3),CC(0,1)), (CC(3),), (Z(3),), (q/2,3*q,q/2), (0,3*t,2*t), (0,-3*t,t), (3*t,0,-t), (t,t+3),
    (t,t+3,1/2), (0,t^2,t), (t^2,), (GF(5)['t'](3),), (GF(5)['t'].gen(),),
    (0,GF(5)['t'].gen()*3,GF(5)['t'].gen()), (GF(9,'a').gen(),), (GF(9,'a')(2),), (1,CC(4),1/2),
    (CC(0),CC(1),CC(0.25)), (C100(3),), (CDF(3),), (CDF(0),CDF(0,2),CDF(0,1)), (CC(5),0,-2), (RR['t'](2),),
    (RR['t'](0),3*RR['t'].gen(),RR['t'].gen()), (QQ['x,y'].gen(0),), (QQ['x,y'](3),),
    (0,3*QQ['x,y'].gen(0),QQ['x,y'].gen(0)), (QuadraticField(2,'d')['t'](3),),
    (QuadraticField(2,'d')['t'].gen(),), (Z(3),1), (QQbar['t'](3),), (CC(RR('NaN')),), (CC(3),t),
    (0,CC(1,1),CC(1,1)), (Zp(3)['t'](3),), (QQ['s']['t'](3),), (CC(0),CC(3.000001)), (CC(0),CC(2.9999999)),
    (0,3,CC(-1)), (0,7/2,Z(1)), (0, 5r, CC(2)),
]
for i, v in enumerate(ranges):
    show("range %d" % i, lambda: steps(*v))
g = GF(5)['t'].gen(); w = QuadraticField(2, 'd')['t'].gen(); p = Zp(3)['t'].gen()
ellipses = [
    lambda:[1..t], lambda:[t,t+1..2*t], lambda:list(islice(ellipsis_iter(1,Ellipsis,t),9)), lambda:[1..a],
    lambda:srange(k9(a)), lambda:srange(S(QQ['s'].gen())), lambda:[t..t+3], lambda:[t,2*t..5*t],
    lambda:[0,t..4*t], lambda:[5*t,3*t..0], lambda:[1..Z(4)], lambda:[1..CC(4)], lambda:[1..CC(4,1)],
    lambda:[CC(0),CC(0,1)..CC(0,3)], lambda:[1,CC(1.5)..3], lambda:[1..C100(3)], lambda:[1..CDF(3)],
    lambda:[y..y+2], lambda:[1..y], lambda:[g..g+3], lambda:[g..g+7], lambda:[0..GF(5)['t'](3)], lambda:[1..r],
    lambda:[1..w], lambda:[w..w+2], lambda:[1..p], lambda:[t,t..5], lambda:[t+2..t], lambda:[1,3..Z(8)],
    lambda:[1..3,t..t+2], lambda:[1..t,5], lambda:list(islice((t..),4)), lambda:list(islice((1..t),4)),
    lambda:list(islice((t,2*t..),4)), lambda:list((1,3..Z(9))), lambda:[a..a+2], lambda:[a..],
    lambda:[1..Zmod(6)['t'](4)], lambda:[CC(1)..CC(3.0000001)], lambda:[1..CC(2.9999999)], lambda:[t,t+1/2..t+2],
    lambda:[1..5], lambda:[1,3..10], lambda:[1.5..4], lambda:[5,4..1],
]
for i, f in enumerate(ellipses):
    show("ellipsis %d" % i, f)
    show("ellipsis %d parents" % i, lambda: sorted(set(str(parent(v)) for v in f())))

# only operands with a coercion between their parents compare; with a symbolic one the answer is a relation
d = QuadraticField(2, 'd'); dt = d['t'].gen(); k9 = GF(9, 'a'); T = QQ['s']['t'].gen()
pairs = [
    (p,QQ['s'].gen()), (p,GF(3)['t'].gen()), (GF(5)['t'].gen(),Qp(3)(1)), (dt,k9['t'].gen()),
    (k9['t'].gen(),[1]), (T,'2'), (T,QQ['z'](1)), (T,pi), (T,SR(2)), (dt,SR(2)), (QQbar['t'].gen(),SR(2)),
    (t,SR(2)), (RR['t'].gen(),SR(2)), (RR['t'].gen(),pi), (p,SR(2)), (GF(5)['t'].gen(),SR(2)), (CC(1),SR(I)),
    (CC(1),sqrt(-1)), (C100(1),sqrt(-1)), (CDF(1),pi), (C100(1),pi), (CC(1),pi), (C100(1),complex(1,2)),
    (C20(1),complex(1,2)), (CDF(1),complex(1,2)), (CC(1),complex(1,2)), (complex(1,2),C100(1)),
    (k9.gen(),Zmod(9)(1)), (Zmod(9)(1),k9.gen()), (k9.gen(),Zmod(6)(1)), (k9.gen(),Zmod(5)(1)),
    (GF(3^12,'c').gen(),Zmod(27)(5)), (CC(0),QQ(1)/2^2000), (CC(0),QQ(2)^2000), (QQ(2)^2000,CC(0)),
    (CC(0),2^2000), (C100(0),QQ(2)^2000), (CDF(0),QQ(1)/2^2000), (CDF(0),2^2000), (CC(0),C100(2)^2000),
    (C100(2)^2000,CC(0)), (C100(2)^2000,CDF(0)), (CDF(0),C100(2)^2000), (CC(1,1),RealField(20)(1)),
    (RealField(20)(1),CC(1,1)), (CDF(1,1),RealField(20)(1)), (CC(1,1),C20(1,1)), (C20(1,1),CDF(1,1)),
    (C100(1,1),RDF(1)), (C100(1,1),1.5r), (CC(1),QQbar(2).sqrt()), (CC(1),AA(2)), (CC(1),CC['t'].gen()),
    (CC(1),QQ['t'](2)), (CC(1),Z(1)), (CC(1),[1]), (C100(1),[1]), (CDF(1),[1]), (CDF(1),QQ['t'](2)),
    (CC(1),Zmod(5)(1)), (p,Zp(3)(3)), (p,Qp(3)(1/3)), (p,1/3), (p,Zp(5)(1)), (T,1/2),
    (T,QQ['s'].gen()), (QQ['s'].gen(),T), (dt,d.gen()), (dt,QuadraticField(3,'e').gen()), (k9['t'].gen(),1/2),
    (QQbar['t'].gen(),1/2), (QQbar['t'].gen(),QQbar(2).sqrt()), (QQbar['t'].gen(),[1]), (dt,QQ['z'](1)), (dt,q),
    (t,QQ['z'](1)), (RR['t'].gen(),CC(1)), (RR['t'].gen(),QQ['z'](1)), (RR['t'].gen(),[1]), (t,CC(1,1)),
    (Zmod(6)['t'].gen(),GF(3)['t'].gen()), (Zmod(6)['t'].gen(),Zmod(4)(1)), (GF(3)['t'].gen(),k9.gen()),
    (T, SR.var('z')), (T, oo), (QQbar['t'].gen(), sqrt(2)), (AA['t'].gen(), sqrt(2)), (dt, sqrt(2)), (p, sqrt(2)), (p, 1.5),
    (p, CC(1)), (t, oo), (dt, oo), (CC(1), oo), (C100(1), oo), (GF(5)['t'].gen(), sqrt(2)),
]
for i, (u, v) in enumerate(pairs):
    show("pair %d" % i, lambda: (u < v, u <= v, u > v, u >= v, v < u, v <= u, v > u, v >= u))
show("range by I", lambda: (srange(CC(0), CC(0, 2), I), [CC(0), I..CC(0, 3)]))
