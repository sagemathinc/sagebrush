# vectors over ZZ or QQ with a number field scalar (audit B1356 P1 item 2), against Sage
def t(label, fn):
    try:
        r = fn(); print(label, "|", r, "|", r.base_ring())
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
x = polygen(QQ, 'x')
for nm, K in [("C5", CyclotomicField(5)), ("C3", CyclotomicField(3)), ("C4", CyclotomicField(4)), ("C2", CyclotomicField(2)), ("Q-1", QuadraticField(-1,'i')), ("Q2", QuadraticField(2,'a')), ("NF2 noemb", NumberField(x^2-2,'b')), ("NF3", NumberField(x^3-3,'c'))]:
    g = K.gen()
    t(nm+" vQQ/g", lambda: vector(QQ,[1,2])/g)
    t(nm+" vQQ*g", lambda: vector(QQ,[1,2])*g)
    t(nm+" g*vQQ", lambda: g*vector(QQ,[1,2]))
    t(nm+" vZZ/g", lambda: vector(ZZ,[1,2])/g)
    t(nm+" vQQ/K(2)", lambda: vector(QQ,[1,2])/K(2))
    t(nm+" vQQ/0", lambda: vector(QQ,[1,2])/K(0))
    t(nm+" vQQ*0", lambda: vector(QQ,[1,2])*K(0))
    t(nm+" empty*g", lambda: vector(QQ,[])*g)
    w = vector(QQ,[1,2])*g
    t(nm+" M*w", lambda: matrix(QQ,2,[1,1/2,3,4])*w)
    t(nm+" w*M", lambda: w*matrix(QQ,2,3,[1,1/2,3,4,0,1]))
    t(nm+" w+vQQ", lambda: w + vector(QQ,[1,2]))
    print(nm, w.dict(), latex(w), w == g*vector(ZZ,[1,2]), w/g == vector(QQ,[1,2]))
# a list, tuple or string is converted, never coerced
K.<a> = QuadraticField(2)
def u(label, fn):
    try: print(label, "|", fn())
    except Exception as e: print(label, "| ERR", type(e).__name__)
for nm, o in [("list", [1,2]), ("tuple", (1,2)), ("string", "2"), ("vector", vector(QQ,[1,2]))]:
    u(nm+" +", lambda: a + o); u(nm+" -", lambda: a - o); u(nm+" /", lambda: a / o); u(nm+" ==", lambda: (a == o, K(2) == o))
    if nm != "vector":
        u(nm+" *", lambda: a * o); u(nm+" r*", lambda: o * a)
u("K(list)", lambda: (K([1,2]), K("2")))
# a relative field
y = polygen(K, 'y'); L.<r> = K.extension(y^2 - 3)
t("relative v*r", lambda: vector(QQ,[1,2])*r)
t("relative r*v", lambda: r*vector(ZZ,[1,2]))
t("relative v/r", lambda: vector(QQ,[1,2])/r)
# matrices over QQ with vectors over fields of characteristic 0, and of characteristic p
for F in (RDF, RR, AA, CDF, GF(5)):
    t("%s M*v" % F, lambda: matrix(QQ,2,[1,1/2,3,4])*vector(F,[1,2]))
    t("%s v*M" % F, lambda: vector(F,[1,2])*matrix(QQ,2,[1,1/2,3,4]))
# a vector of number field elements is over their field, so it meets QQ^2 times a scalar
K.<a> = QuadraticField(5); L.<b> = NumberField(x^3 - 2); C.<z> = CyclotomicField(12); D.<w> = CyclotomicField(3)
t("inferred a", lambda: vector([a, 1]))
t("inferred a, 1/2", lambda: vector([1/2, a]))
t("inferred b", lambda: vector([b, b^2]))
t("inferred cyclotomic", lambda: vector([w, z]))
t("vQQ*a + [a, a]", lambda: vector(QQ,[1,2])*a + vector([a, a]))
t("[a, a] - vZZ*a", lambda: vector([a, a]) - vector(ZZ,[1,2])*a)
u("[a, 1]*[1, a]", lambda: vector([a, 1])*vector([1, a]))
t("M*[a, 1]", lambda: matrix(K, 2, [1, 2, 3, a])*vector([a, 1]))
# the whole interface of a vector over a number field: what vectors over SR could do, and its place beside
# SR, AA, QQbar, relative extensions and matrices (the review of #9716)
x = var('x'); s = var('s')
def w(label, fn):
    try: r = fn(); print(label, "|", r, "|", r.base_ring() if hasattr(r, "dot_product") else parent(r) if hasattr(r, "parent") else type(r).__name__)
    except Exception as e: print(label, "| ERR", type(e).__name__)
def put(v, i, x):
    v = copy(v); v[i] = x; return v
K.<a> = QuadraticField(2); v = vector([a, 1]); q = vector(QQ, [1, 2]); long = vector([a, 1, 2, 3])
N.<n0> = NumberField(x^2 - 2); vn = vector([n0, 1]); C3.<b> = NumberField(x^3 - 2); vb = vector([b, 1, b^2])
z3, z4, z5, z6, z12 = [CyclotomicField(i).gen() for i in (3, 4, 5, 6, 12)]; vz = vector([z5, 1, 0])
y = polygen(K, 'y'); L = K.extension(y^2 - 3, 'r'); r = L.gen(); vr = q*r; i0 = QuadraticField(-1, 'i').gen(); vi = vector([i0, 2])
# mutable vectors are unhashable, in every ring; rows, columns, bases and eigenvectors are immutable
for nm, u in [("K", v), ("N", vn), ("Q(z5)", vz), ("L", vr), ("GF(7)", vector(GF(7), [1, 2])), ("Zmod(6)", vector(Zmod(6), [1, 2])), ("RDF", vector(RDF, [1, 2])), ("QQbar", vector(QQbar, [1, 2]))]:
    w("hash " + nm, lambda: hash(u)); w("dict " + nm, lambda: {u: 1})
    f = copy(u); f.set_immutable(); g = copy(u); g.set_immutable()
    print(nm, len({f, g}), {f: 5}[g], hash(f) == hash(g), f.is_immutable(), f.is_mutable(), copy(f).is_mutable(), (f + f).is_mutable(), (2*f).is_mutable())
    w("set frozen " + nm, lambda: put(f, 0, 1)); f = copy(u); f.set_immutable()
    try: f[0] = 1
    except Exception as e: print("frozen", type(e).__name__)
    try: f[:] = [1, 2]
    except Exception as e: print("frozen slice", type(e).__name__)
for nm, M in [("GF(7)", matrix(GF(7), 2, [1, 2, 2, 4])), ("K", matrix(K, 2, [1, a, 2, 2*a]))]:
    print(nm, len({t for t in M.rows()}), len({t for t in M.columns()}), {M[0]: 1}, len(set(M.kernel().basis())), len(set(M.right_kernel().basis())))
    w("row hash", lambda: hash(M.row(0))); w("column hash", lambda: hash(M.column(0)))
print({t: 1 for t in (GF(5)^2).basis()}, {matrix(GF(7), 2, [1, 2, 2, 4]).eigenvectors_right()[0][1][0]: 1}, {(GF(7)^2).zero(): 0})
w("set of a space", lambda: set(GF(3)^2))
# slices
for nm, u in [("K", long), ("N", vector([n0, 1, 2, 3])), ("GF(7)", vector(GF(7), [1, 2, 3, 4])), ("Zmod(6)", vector(Zmod(6), [1, 2, 3, 4])), ("QQbar", vector(QQbar, [1, 2, 3, 4])), ("RDF", vector(RDF, [1, 2, 3, 4])), ("RR", vector(RR, [1, 2, 3, 4]))]:
    for i, e in [(slice(None), [4, 3, 2, 1]), (slice(0, 2), [5, 6]), (slice(None, None, 2), (5, 6)), (slice(None, None, -1), [5, 6, 7, 8]), (slice(1, 3), vector(QQ, [8, 9])), (slice(2, 1), []), (slice(9, 12), []), (slice(0, 2), [5]), (slice(0, 2), [5, 6, 7]), (slice(1, 3), 5), (slice(0, 2), [1, {}])]:
        w("%s %s %s" % (nm, i, e), lambda: put(u, i, e))
w("generator", lambda: put(long, slice(0, 2), (t for t in [5, 6]))); w("reversed", lambda: put(long, slice(None), long[::-1]))
w("v[0]=sqrt(2)", lambda: put(v, 0, sqrt(2) + 1)); w("v[0]=sqrt(3)", lambda: put(v, 0, sqrt(3))); w("v[-1]", lambda: put(v, -1, 1/2)); w("v[5]", lambda: put(v, 5, 1)); w("None", lambda: put(v, 0, None))
print(long[1:3], long[::-1], long[-1], v[0:1].base_ring())
# beside SR
S0 = matrix(SR, 2, [0, 0, 0, 1]); Ss = matrix(SR, 2, [s, 2, 3, 4]); vs = vector(SR, [s, 1])
for nm, u in [("K", v), ("Q(i)", vi), ("N", vn), ("L", vr)]:
    print(nm, u == vector(SR, [1, 1]), vector(SR, [1, 1]) == u, u != vector(SR, [1, 1]), u == vector(SR, [s, 1]))
    w(nm + " S0*u", lambda: S0*u); w(nm + " u*S0", lambda: u*S0); w(nm + " Ss*u", lambda: Ss*u); w(nm + " u*Ss", lambda: u*Ss)
    w(nm + " +", lambda: u + vs); w(nm + " -", lambda: vs - u); w(nm + " *", lambda: u*vs); w(nm + " dot", lambda: vs.dot_product(u))
    w(nm + " wrong size", lambda: matrix(SR, 1, 3, [1, 2, 3])*u)
for nm, u in [("K", v), ("Q(i)", vi)]:
    w(nm + " *s", lambda: u*s); w(nm + " s*", lambda: s*u); w(nm + " /s", lambda: u/s); w(nm + " *sqrt3", lambda: u*sqrt(3)); w(nm + " pi*", lambda: pi*u)
same = lambda p, t: all(bool(c == d) for c, d in zip(p, t)) and p.base_ring() is SR
for u, t in [(vector([z3, 1]), vector(SR, [(I*sqrt(3) - 1)/2, 1])), (vector([z12^3, 1]), vector(SR, [I, 1]))]:
    print(same(S0*u, S0*t), same(u*S0, t*S0), same(Ss*u, Ss*t), same(u*Ss, t*Ss), same(u + vs, t + vs), same(vs - u, vs - t), bool(u*vs == t*vs), u == t, t == u, u == vs)
print(v == vector(SR, [a, 1]), vector(SR, [a, 1]) == v, v == vector(SR, [sqrt(2), 1]), v == vector([sqrt(3), 1]), vector(SR, [a, 1]), vector([a, s]), matrix(SR, 1, 2, [a, 1]))
print(vi == vector(SR, [I, 2]), vector([z3, 1]) == vector(SR, [(-1 + sqrt(-3))/2, 1]), vn == vector(SR, [sqrt(2), 1]))
w("cross SR", lambda: vector([a, 1, 0]).cross_product(vector(SR, [s, 1, 2]))); w("solve SR", lambda: matrix(SR, 2, [1, 2, 3, 4]).solve_right(v)); w("v/SR", lambda: v/matrix(SR, 2, [1, 2, 3, 4]))
w("K matrix SR", lambda: matrix(K, 2, [a, 2, 3, 4])*vs); w("SR K matrix", lambda: vs*matrix(K, 2, [a, 2, 3, 4])); w("SR*a", lambda: vector(SR, [a, 1])*a)
# AA and QQbar
for F in (AA, QQbar):
    w("%s +" % F, lambda: v + vector(F, [1, 2])); w("%s *" % F, lambda: v*F(2)); w("%s r*" % F, lambda: F(3)*v); w("%s vi" % F, lambda: vi + vector(F, [1, 2])); w("%s M" % F, lambda: matrix(F, 2, [1, 2, 3, 4])*v); w("%s vn" % F, lambda: vn + vector(F, [1, 2]))
print(v == vector(AA, [sqrt(2), 1]), v == vector(QQbar, [sqrt(2), 1]), v == vector(AA, [1, 1]), vi == vector(QQbar, [I, 2]))
# relative fields
w("q*r + q", lambda: q*r + q); w("q + q*r", lambda: q + q*r); w("(q*r)*q", lambda: (q*r)*q); w("vr + v", lambda: vr + v); w("v - vr", lambda: v - vr); w("v*vr", lambda: v*vr); w("vr*v", lambda: vr*v)
w("v*r", lambda: v*r); w("r*v", lambda: r*v); w("v/r", lambda: v/r); w("vr*a", lambda: vr*a); w("a*vr", lambda: a*vr); w("vr/a", lambda: vr/a); w("vr/r", lambda: vr/r); w("vr/0", lambda: vr/L(0))
w("[r, 1]", lambda: vector([r, 1])); w("[a, r]", lambda: vector([a, r])); w("vr + [r, 1]", lambda: vr + vector([r, 1])); w("[r, 1] + v", lambda: vector([r, 1]) + v)
w("K M*vr", lambda: matrix(K, 2, [a, 2, 3, 4])*vr); w("vr*K M", lambda: vr*matrix(K, 2, [a, 2, 3, 4])); w("ZZ M*vr", lambda: matrix(ZZ, 2, [1, 2, 3, 4])*vr); w("vr*QQ M", lambda: vr*matrix(QQ, 2, [1/2, 2, 3, 4]))
print(vr == q, q == vr, vr == v, v == vr, vr == q*r, vector([r, 0])*0 == vector([a, 0])*0, vr == vector(SR, [1, 2]), vr == vector([z3, 1]), vr == vb[:2])
# other number fields, equal as numbers or not
h = QuadraticField(8, 'h').gen(); t3 = QuadraticField(3, 't').gen(); g5 = QuadraticField(5, 'g').gen()
print(v == vector([t3, 1]), v == vector([h/2, 1]), v == vector([h, 1]), v == vector([-h/2, 1]), v == vb[:2], v == vn, vn == v, v == vi, vz[:2] == vi)
print(vector([z4, 1]) == vector([i0, 1]), vector([z4, 1]) == vector([-i0, 1]), vector([g5, 1]) == vector([-2*z5^3 - 2*z5^2 - 1, 1]), vector([-g5, 1]) == vector([-2*z5^3 - 2*z5^2 - 1, 1]), vector([z3, 1]) == vector([z12^4, 1]))
w("K + Q(sqrt3)", lambda: v + vector([t3, 1])); w("K + cubic", lambda: v + vb[:2]); w("K + N", lambda: v + vn); w("v*t3", lambda: v*t3); w("v*b", lambda: v*b); w("v + GF(7)", lambda: v + vector(GF(7), [1, 2]))
# the field of cyclotomic entries does not depend on their order
for e in [[z3, z4, z12], [z12, z4, z3], [z4, z12, z3], [z3, z4], [z4, z3], [z3, z5], [z5, z4, z3, 1/2], [z3, z6], [z6, z3], [z6, z4]]:
    w("cyclotomic %s" % e, lambda: vector(e))
# inferred matrices beside such vectors
for nm, e in [("K", a), ("N", n0), ("cubic", b), ("Q(z5)", z5), ("L", r)]:
    M = matrix([[e, 1], [1, e]]); u = vector([e, 1])
    w(nm + " M*u", lambda: M*u); w(nm + " u*M", lambda: u*M); w(nm + " solve", lambda: M.solve_right(u)); w(nm + " u/M", lambda: u/M); print(M[0] == u, u == M.row(0), u == M.column(0), M.rows()[0] == u)
    w(nm + " row + u", lambda: M[0] + u); w(nm + " u*row", lambda: u*M.row(1))
w("matrix([v, q])*v", lambda: matrix([v, q])*v); w("QQ solve", lambda: matrix(QQ, 2, [1, 2, 3, 4]).solve_right(vn))
# polynomials over the field
X = polygen(QQ, 'x')
for nm, f in [("v*x", lambda: v*X), ("x*v", lambda: X*v), ("v*y", lambda: v*y), ("y*v", lambda: y*v), ("v/y", lambda: v/y), ("v + [y, 1]", lambda: v + vector([y, 1])), ("v*[y, 1]", lambda: v*vector([y, 1])), ("[[y, 1], [1, y]]*v", lambda: matrix([[y, 1], [1, y]])*v), ("a*x", lambda: a*X), ("x - a", lambda: X - a), ("a - x", lambda: a - X), ("x/a", lambda: X/a), ("(x - 1)(1)", lambda: (X - v[1])(1))]: print(nm, "|", f())
# order
print(sorted([vector([a, 2]), v, vector([a, 0]), vector([1, a])]), v < vector([a, 2]), v > vector([a, 2]), v <= v, v < v, v < q, q < v)
# an entry that is a rational number
for nm, u in [("K", v), ("Q(i)", vi/2)]:
    e = u[1]
    print(nm, e + sqrt(3), e*s, s + e, s^e, e < 5, e > 0, 5 > e, float(e), int(e), complex(e), RR(e), CC(e), QQ(e), ZZ(e), AA(e), e.n(), n(e, digits=5), abs(-e), e in ZZ, e in QQ, u[0] in QQ, floor(e), ceil(e), round(e), sqrt(e), sin(e), e.is_integer(), e.denominator(), '%d %s %.2f' % (e, e, e))
    print(e == 1.0, e == s, bool(e == SR(1)), factorial(4*e), binomial(4*e, 2), QQ['t']([e, 2]), vector(QQ, [e, 2]), matrix(ZZ, 1, 2, [e, 2]), e*X, X + e, e/X)
for nm, u in [("N", vn), ("cubic", vb), ("L", vector([r, 1]))]:
    e = u[1]; print(nm, float(e), int(e), RR(e), QQ(e), ZZ(e), e.n(), e in ZZ, u[0] in QQ, floor(e), round(e), e.is_integer())
print((v[1] + 1.5), (2.5*v[1]), v[1]*RDF(2), v[1] + AA(2), v[1]*QQbar(I), v[1] < 1.5)
# the generator as a number
print(SR(a), a*sqrt(3), s + a, bool(a == sqrt(2)), bool(sqrt(2) == a), a < 3/2, a > 1, abs(1 - a), sorted([a, K(1), -a]), max(v), min(v), floor(3*a), round(a), sqrt(K(2)), sqrt(K(3)), K(sqrt(8)), AA(a), QQbar(z5), i0.parent()(I))
# the entry of a vector is an element of the field, with the methods a number has
def p(label, fn):
    try: u = fn(); print(label, "|", u)
    except Exception as e: print(label, "| ERR", type(e).__name__)
N3.<n3> = NumberField(x^3 - 2); I3 = QuadraticField(-3).gen(); L1 = L(3); e = vector([a, 3])[1]
for F in (N, K, N3, CyclotomicField(5), L):
    p("rounding", lambda: ([round(F(t)) for t in (5/2, -5/2, 7/2, 1/3, -2/3, 0)], [floor(F(t)) for t in (5/2, -5/2, 3, 0)], [ceil(F(t)) for t in (5/2, -5/2, 3, 0)]))
    p("quotients", lambda: (F(7)//2, 7//F(2), F(3).is_unit(), F(0).is_unit(), F(1).is_one(), F(3).is_one(), F(9/4).is_square(), F(9/4).is_square(root=True), int(F(1/2)), QQ(F(1/3)), Rational(F(1/3)), Integer(F(3))))
    p("gcd", lambda: (gcd(F(4), 6), gcd(6, F(4)), gcd([F(4), 6]), gcd(F(0), 0), lcm(F(4), 6), lcm(F(1/2), F(1/3)), xgcd(F(4), 6), xgcd(F(1/2), 4), xgcd(6, F(4))))
    p("Integer(1/2)", lambda: Integer(F(1/2))); p("ZZ(1/2)", lambda: ZZ(F(1/2))); p("//0", lambda: F(7)//0)
print(round(3*a), round(-3*a), (3*a).round(), floor(-a), ceil(-a), ceil(3*a), abs(a - 2), (a - 2).abs(), N3(-3).abs(), (1 - a).sign())
print(a.conjugate(), I3.conjugate(), (1 + z5).conjugate(), n0.conjugate(), a//2, a//a, n3//2, 2//n3, gcd(a, 2), lcm(a, 2), lcm(K(0), 2), xgcd(a, 2), gcd(K(4), y))
print(K(2).is_square(root=True), (3 + 2*a).is_square(root=True), [t.is_square() for t in (K(3), a, N3(2), n3, CyclotomicField(5)(5), I3)], is_square(K(2)), a.divides(K(3)), K(0).divides(a))
print(factor(e), factor(K(1/3)), factor(K(1)), is_prime(e), is_prime(K(7)), xgcd(e, 2), gcd(e, 6), max([1, 2, e]), sum([e, 1]), srange(e, 5), e//1, {3: 5}[e], hash(e) == hash(3))
# such an entry beside rational functions, polynomials in several variables and power series over QQ
P.<X1, Y1> = QQ[]; U = PowerSeriesRing(QQ, "u").gen()
print(e*(1/X), 1/X + e, (1/X)/e, e*(1/X1), (X1/Y1)*e, e*X1, X1 - e, X1/e, e*U, e + U, e/U)
# an expression beside a field without an embedding, and a relative one: never a common parent; rational constants convert
var("xx")
K.<a> = QuadraticField(2); Yk = polygen(K, "Yk"); L.<r> = K.extension(Yk^2 - 3); N.<b> = NumberField(polygen(QQ)^2 + 3); Xq = polygen(QQ, "Xq"); Xk = polygen(K, "Xk")
def q(label, fn):
    try: print(label, "|", fn())
    except Exception as e: print(label, "| ERR")
for nm, e in (("r", r), ("L1", L(1)), ("b", b), ("b^2", b^2), ("N1", N(1))):
    for s in (xx, xx + 1, sqrt(2), SR(3), SR(1), SR(I), pi):
        q("%s %s" % (nm, s), lambda: (bool(e == s), bool(s == e), bool(e != s), bool(s != e), e in [s], s in [e]))
        q("+", lambda: e + s); q("-", lambda: s - e); q("*", lambda: e*s); q("r*", lambda: s*e); q("/", lambda: e/s); q("r/", lambda: s/e)
        q("conv", lambda: e.parent()(s))
# a vector over or times a polynomial or a rational function: each entry's, in Frac(K[X])
for nm, v in (("r", vector([r, 1])), ("a", vector([a, 1])), ("b", vector([b, 1])), ("wr", vector(QQ, [1, 2])*r)):
    for s in (Xq, Xq^2 + 1, 1/(Xq + 1)):
        q("v%s %s" % (nm, s), lambda: (v/s, v*s, s*v))
q("over", lambda: (b/Xq + 1/Xq, vector([r, 1])/Xk, b == 1/Xq, 1/Xq == b, N(3) == 3*Xq/Xq))
# round to digits, in RDF; gcd and lcm of a list fold from 0 or 1; an element beside a rational number
for nm, e in (("v0", vector([a, 1])[0]), ("3a", 3*a), ("12a", 12*a), ("-a", -a), ("K5/2", K(5/2)), ("K-25", K(-25)), ("N7/3", N(7/3)), ("L7/3", L(7/3))):
    q("round " + nm, lambda: [round(e, d) for d in (0, 1, 2, 3, -1, -2)] + [round(e), round(e, 1).parent()])
for nm, l in (("a2", [a, 2]), ("va23", vector([a, 2, 3])), ("2a", [2, a]), ("23a", [2, 3, a]), ("K4", [K(4)]), ("K-4", [K(-4)]), ("a", [a]), ("K0", [K(0)]), ("a0", [a, 0]), ("46K8", [4, 6, K(8)]), ("1/2 a", [1/2, a]), ("b2", [b, 2]), ("r2", [r, 2]), ("L46", [L(4), 6])):
    q("gcd, lcm " + nm, lambda: (gcd(l), lcm(l), gcd(l).parent() is lcm(l).parent()))
q("two", lambda: (gcd(K(4), QQ(6)), gcd(QQ(6), K(4)), lcm(K(4), QQ(6)), gcd(a, 1/2), lcm(a, 1/2), gcd(K(0), QQ(0)), lcm(L(4), QQ(6))))
P2.<b2> = NumberField(polygen(QQ)^2 - 2)
q("lists", lambda: (bool(pi == b2), b2 in [pi, 1], [pi, 1] == [b2, 1], bool(SR(3) == P2(3)), [b2, pi].index(pi), [pi, r] == [r, pi], r in [pi, 1]))
M = QuadraticField(-1, "i4")
q("rational first", lambda: (lcm([2/3, M(3)]), lcm([2/3, M(5)]), gcd([2/3, M(3)]), lcm([M(3), 2/3]), lcm([2/3, 3/4, M(5)]), gcd([2/3, M(0)]), lcm([1/2, M(1/2)])))
# a rational element in a field of p bits: every digit; equal there, on either side; a relative field has no map
R1, C1, K1, Cy, L1 = RealField(100), ComplexField(100), QuadraticField(2, "a1"), CyclotomicField(5), K.extension(Yk^2 - 3, "r1")
for nm, F in (("K", K1), ("C5", Cy), ("L", L1)):
    q("in 100 bits " + nm, lambda: (R1(F(1/3)), C1(F(1/3)), C1(1, F(1/3)), R1(F(10^20 + 1)), vector(R1, [F(1/3), 1]), matrix(R1, [[F(1/3), 1]]), R1["t"]([F(1/3), 1]), RealField(30)(F(1/3))))
    q("equal " + nm, lambda: [(P(1/3) == F(1/3), F(1/3) == P(1/3), P(1/3) != F(1/3), P(1/7) == F(1/3), F(3) == P(3), P(3) == F(3)) for P in (R1, C1, RR, CC, RDF, CDF)])
q("arithmetic", lambda: (vector(R1, [1, 2])/K1(3), K1(1/3)*vector(C1, [1, 2]), matrix(R1, [[1, 2]])*K1(1/3), R1(1/7) - K1(1/3), K1(1/3)/R1(7), R1(2)^K1(1/3), K1(1/3) < R1(1/3 + 2^-90)))
# (only a number field's elements are read as rationals: a p-adic number has no map to the reals)
q("p-adic", lambda: RealField(100)(Qp(5)(1/3)))
q("p-adic, complex", lambda: ComplexField(100)(Qp(5)(1/3)))
q("p-adic, a part", lambda: ComplexField(100)(1, Qp(5)(1/3)))
q("p-adic, equal", lambda: (RealField(100)(3) == Zmod(7)(3), RealField(100)(3) == K1(3)))
