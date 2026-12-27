# Number fields: polynomials over a number field, the sign of the embedding, tuples, elements of an order, residue
# fields, embedded fields in one another, change_ring, square roots, powers modulo a polynomial, conversions
x = polygen(QQ, 'x')
def r(f):
    try: return str(f()).replace("\n", "; ")
    except Exception as e: return type(e).__name__
def show(name, *fs): print(name, "|", " ; ".join(r(f) for f in fs))
K = QuadraticField(2, 'a'); a = K.gen(); R = K['y']; y = R.gen(); O = K.maximal_order(); O2 = K.order(2*a)
C5 = CyclotomicField(5); z = C5.gen(); N = NumberField(x^3 - 2, 'c'); c = N.gen(); U = NumberField(x^2 - 2, 'r'); u = U.gen()

# a polynomial over a number field defines a field over it
for f in (y^2 - 3, y^2 - 2, y - 3, y, 2*y^2 - 6, y^3 - 2, y^2 - a, y^3 - a*y + 1, C5['y'].gen()^2 - 3, C5['y'].gen()^2 - 5, U['y'].gen()^2 - 3):
    show("NumberField(%s)" % f, lambda: NumberField(f, 'b'), lambda: NumberField(f, 'b').absolute_degree(), lambda: NumberField(f, 'b').gen().norm(), lambda: NumberField(f, 'b').gen().trace(), lambda: NumberField(f, 'b') is f.base_ring().extension(f, 'b'))
show("names", lambda: NumberField(y^2 - 3, 'a'), lambda: NumberField(y^2 - 3), lambda: NumberField(y^2 - 3, names=('b',)), lambda: NumberField(y^2 - 3, 'b,c'))
show("a constant", lambda: NumberField(R(3), 'b'))
show("lists", *[lambda l=l, n=n: NumberField(l, n).absolute_degree() for l, n in (([y^2 - 3], 'b'), ([y^2 - 3, x^2 - 5], 'b,c'), ([x^2 - 5, y^2 - 3], 'b,c'))])
show("a tower", lambda: NumberField(K.extension(y^2 - 3, 'b')['z'].gen()^2 - 5, 'e').absolute_degree(), lambda: NumberField(K.extension(y^2 - 3, 'b')['z'].gen()^2 - 6, 'e'))
for F in (ZZ, QQ, RR, CC, AA, QQbar, GF(5), Zmod(6), QQ['s'], Qp(5)):
    show("over %s" % F, lambda: NumberField(F['t'].gen()^2 - 2, 'e'))
L = K.extension(y^2 - a, 'b'); b = L.gen()
show("elements", lambda: b.norm(), lambda: b.trace(), lambda: b.relative_norm(), lambda: (b + a).trace(K), lambda: b.norm(L), lambda: L(3).norm(), lambda: L(a).trace(), lambda: b.minpoly(), lambda: b.charpoly('t'), lambda: b.absolute_minpoly(), lambda: (a*b + 1).absolute_charpoly(), lambda: (a*b + 1).minpoly())
show("embedding=", lambda: NumberField(y^2 - 3, 'b', embedding=1.7), lambda: NumberField(y^2 - 3, 'b', latex_name='B'), lambda: NumberField(L['z'].gen()^2 - 3, 'e'))
print()
# the sign of the embedding
E = {"h": QuadraticField(2, 'h', embedding=RR(-1)), "i": QuadraticField(-2, 'i', embedding=CC(0, -1)), "q": QuadraticField(1/2, 'q', embedding=-1), "s": QQ[-sqrt(2)], "m": NumberField(-x^2 + 2, 'm', embedding=1.4), "n": NumberField(-x^2 + 2, 'n', embedding=-1.4), "a": K}
for n, F in E.items():
    g = F.gen(); t = F['t'].gen()
    show(n, lambda: (t + g)(RDF(0)), lambda: (t + g)(CC(0)), lambda: (t^2 + g*t + 1)(RealField(100)(2)), lambda: (RR['s'].gen() + 1)(g), lambda: (CC['s'].gen() + 1)(g), lambda: (g^2).sqrt(), lambda: g > 0, lambda: g.floor())
show("in CC", lambda: (RR['s'].gen() + 1)(QuadraticField(2, 'h', embedding=CC(-1)).gen()))
for f in (-x^2 + 2, -x^2 + x + 1, -2*x^2 + 3, -x^2 - 2, x^2 - 2, x^2 - x - 1):
    v = NumberField(f, 'v').gen()
    show(f, lambda: v < 0, lambda: v.floor(), lambda: v.ceil(), lambda: round(v), lambda: (3*v).floor(), lambda: (-v).floor(), lambda: (v^2).sqrt(), lambda: ((1 - v)^2).sqrt(), lambda: ((3 + 2*v)^2).sqrt(), lambda: sorted([v, -v, 0*v]))
print()
# tuples: a pair of integers is a quotient in a cyclotomic field
for F in (C5, CyclotomicField(4), K, N):
    show(F, *[lambda t=t: F(t) for t in ((1, 2), (1, 2, 3), (1, 2, 3, 4), (1,), (), (1, 0), [1, 2], [1, 2, 3], vector([1, 2]))])
    show("ideals", *[lambda t=t: F.ideal(*t).norm() for t in (((1, 2), 3), ((1, 2),), ([1, 2],), ([2, 4],), ([[2, 4]],), ([(2, 4)],), (2, 4))])
print()
# elements of an order
for A in (O, O2, N.maximal_order(), QuadraticField(-5).maximal_order()):
    g = A.gens()[1]; show(A, lambda: A.basis(), lambda: all(e.parent() is A for e in A.basis() + list(A.gens())), lambda: A.gen(1), lambda: A.gen(A.ngens()), lambda: [e.is_unit() for e in (A(1), A(-1), A(2), g, g + 1, A(0))])
    show("gcd", *[lambda p=p: p[0].gcd(p[1]) for p in ((A(4), A(6)), (A(4), 6), (A(0), A(-5)), (A(4), A.number_field()(6)))]); show("gcd()", lambda: gcd(A(4), A(6)), lambda: gcd(4, A(6)), lambda: gcd([A(4), A(6)]))
S5 = QuadraticField(-5); O5 = S5.maximal_order(); ON = N.maximal_order()
show("gcd, irrational", lambda: O(a).gcd(O(2)), lambda: O(7).gcd(O(3 + a)), lambda: ON(c).gcd(ON(2)), lambda: O5(2).gcd(O5(1 + S5.gen())), lambda: O2(2*a).gcd(O2(4)), lambda: O2(4).gcd(O(6)))
show("lcm, xgcd, divides", lambda: O(4).lcm(6), lambda: O(a).lcm(3), lambda: O(4).xgcd(6), lambda: O(a).xgcd(3), lambda: [O(2).divides(O(e)) for e in (0, 1, 2, 3, 4)], lambda: O(0).divides(0), lambda: O(2).divides(1/2))
show("parents", lambda: K.integral_basis()[1].parent() is O, lambda: K.coerce(O(2)).parent() is K, lambda: (O(a)^2).parent() is O, lambda: (O(a)^QQ(2)).parent() is O, lambda: (O(a)^-1).parent() is K, lambda: O.coerce(O(2)), lambda: O.coerce(K(2)), lambda: O.zero().parent() is O, lambda: O(4).conjugate().parent() is K, lambda: O(2).sqrt())
show("ideals", *[lambda I=I, e=e: (I == e, e == I, I != e) for I, e in ((K.ideal(2), O(2)), (K.ideal(2), O(-2)), (K.ideal(2), O2(2)), (K.ideal(a), O(a)), (K.prime_above(7), O(3 + a)), (K.ideal(3), O(2)))])
for q in (2, 3, 7):
    F = K.prime_above(q).residue_field(); e = F(3)
    show(F, lambda: (O(1) == F(1), F(1) == O(1), F(1) != O(1)), lambda: (O(a) == F(a), F(a) == O(a), F(0) == O(a)), lambda: F(1) + O(a), lambda: O(a) + F(1), lambda: (O(a) + F(1)).parent() is F, lambda: F(2)*O(a), lambda: F(2) - O(a), lambda: O(a) - F(2), lambda: O(3)/F(1), lambda: F(1)/O(1 + a), lambda: O(1)/F(0))
    show("others", lambda: [F.has_coerce_map_from(A) for A in (O, O2, K, ZZ)], lambda: [e in F for e in (O(1), O2(1), K(1), 1)], lambda: O2(1) == F(1), lambda: K(1) == F(1), lambda: F.gen(1), lambda: F.gen() == F.gen(0))
show("gen", lambda: GF(5).gen(1), lambda: Zmod(6).gen(1), lambda: GF(5).gen(0))
print()
# embedded fields in one another
Lp, Ln, Li = [NumberField(x^4 - 2, 'w', embedding=e) for e in (RR(1), RR(-1), CC(0, 1))]
Km = QuadraticField(2, 'a', embedding=RR(-1)); C6 = NumberField(x^6 - 2, 's', embedding=RR(1)); C3 = NumberField(x^3 - 2, 'c3', embedding=RR(1)); C8 = CyclotomicField(8)
fields = (K, Km, Lp, Ln, Li, C6, C3, C8, QuadraticField(3), U)
for A in fields:
    show("%s in" % A, lambda: [B.has_coerce_map_from(A) for B in fields], *[lambda B=B: B(A.gen()) for B in fields if B is not A])
w = Lp.gen(); s = C6.gen(); Y = Lp['y'].gen()
show("arithmetic", lambda: a + w, lambda: w*a, lambda: a/w, lambda: w^2 - a, lambda: (w^2 == a, a == w^2, w == a), lambda: (a + w).parent() is Lp, lambda: (a < w, w < a, w^2 <= a), lambda: w + O(a), lambda: a*Y, lambda: Lp['y'](y + a), lambda: Lp.coerce(a), lambda: K.coerce(w), lambda: vector([w])*a)
show("membership", lambda: [e in K for e in (w, w^2, 3*w^2 + 1, Li.gen()^2, s^3, s^2, C8.gen() + 1/C8.gen())], lambda: [e in C3 for e in (s^2, s^4 + 1, s^3)], lambda: [e in Lp for e in (a, Km.gen(), C8.gen())], lambda: w^2 in O, lambda: K(3*w^2 + 1/2), lambda: C3(s^2), lambda: Km(w^2))
show("not in each other", lambda: C8(w^2), lambda: Lp(C8.gen() + 1/C8.gen()), lambda: w^2 in C8, lambda: C8(w^2) == w^2)
print()
# change_ring keeps the variable
f = a*y^2 + 3*y - a/2; t = QQ['t'].gen()
for A in (K['z'], K['y,z'], K['z'].fraction_field(), K[['z']], K.extension(y^2 - 3, 'b'), Lp, QQbar, K.prime_above(7).residue_field()):
    show(A, lambda: f.change_ring(A), lambda: f.change_ring(A).parent().variable_name(), lambda: f.change_ring(A).base_ring() == A)
for A in (QQ['z'], ZZ['z'], K['z'], GF(5), Zmod(6), SR, QQ, ZZ, Qp(5, 5)):
    show(A, lambda: (y^2 + 3).change_ring(A), lambda: (t^2 + 3).change_ring(A), lambda: (t^2 + 3).change_ring(A).parent())
print()
# square roots
C8 = CyclotomicField(8); D = NumberField(x^4 - 2, 'd'); d = D.gen(); C12 = CyclotomicField(12)
for e in (z, z^2, z^3, (1 - z)^2, (z + z^2 + 3)^2, C5(5), C5(-1/4)*5, C8(2), C8(-2), C8(-1), C8.gen()^2, C12(3), C12(-3), CyclotomicField(3).gen()^2, CyclotomicField(4)(-1), C5(4), C5(3), CyclotomicField(105)(-15), u + 3/2, 3 + 2*u, 3 - 2*u, u - 1, U(2), U(3), c^2, (1 - c)^2, 2*c, c, d^2, (d^3 - d)^2, D(2), d, (1 - a)^2, K(2), K(3)):
    show("%s in %s" % (e, e.parent()), lambda: e.sqrt(), lambda: e.is_square(), lambda: e.sqrt(extend=False), lambda: e.sqrt(extend=False, all=True))
print()
# polynomials over a number field
A = QQbar['q']; q = A.gen()
show("powers modulo", lambda: pow(y, 0, R(1)), lambda: pow(y, 0, y), lambda: pow(y, 3, y^2 + 1), lambda: pow(y, 2, R(3)), lambda: pow(q, 0, A(1)), lambda: pow(q, 0, q), lambda: pow(y, -1, y^2 + 1), lambda: pow(y, -1, y), lambda: pow(y, 0, R(0)))
show("negative powers", lambda: y^-1, lambda: (y^-2).parent(), lambda: (a*y + 1)^-1*(a*y + 1), lambda: R(a)^-1, lambda: (R(a)^-1).parent() is R, lambda: R(0)^-1)
show("zero and arguments", lambda: R(0).monic(), lambda: A(0).monic(), lambda: R(0).lcm(y), lambda: R(0).gcd(R(0)), lambda: y(0, y=1), lambda: y(0, y=None), lambda: y(1, 2), lambda: y(None, y=1), lambda: (y + a)(z=1), lambda: y.subs(1, y=2), lambda: q(0, q=1), lambda: GF(7)['t'].gen()(0, t=1))
print()
# conversions and powers
T = NumberField([x^2 - 2, x^2 - 3], 'e,f'); TA = T.absolute_field('q'); H = NumberField(x^2 - 7, 'h'); HA = H.absolute_field('b')
show("absolute_field", lambda: H(HA.gen() + 1), lambda: HA(3*H.gen() + 1/2), lambda: T(TA.gen()), lambda: TA(T.gen()), lambda: TA(T.gen(1)), lambda: T(TA(T.gen()*T.gen(1) + 1)), lambda: HA.gen() in H, lambda: HA.gen() == H.gen())
show("residues", *[lambda e=e: K(e) for e in (GF(5)(3), Mod(5, 6), K.prime_above(7).residue_field()(4), [GF(5)(2), 1], GF(25, 'j')(2), GF(5)['t'](2))]); show("no coercion", lambda: K.coerce(GF(5)(3)), lambda: K(3) == GF(5)(3), lambda: GF(5)(3) in K, lambda: K(1) + GF(5)(3))
show("powers", lambda: a^K(0), lambda: a^K(3), lambda: K(4)^K(1/2), lambda: c^N(2), lambda: c^c, lambda: 2^K(3)); show("T.gen", *[lambda i=i: T.gen(i) for i in (0, 1, 2, -1)])
print()
# polynomials over quotients of rings of residues
P = GF(5)['t']; t = P.gen(); S = P.quotient(t^2 + t + 1, 'q'); q = S.gen(); v = S['v'].gen(); E = GF(3)['t'].quotient(GF(3)['t'].gen()^2, 'e'); w = E['w'].gen()
show("over a quotient", lambda: v + q, lambda: v*q, lambda: q*v, lambda: v/GF(5)(2), lambda: GF(5)(2)*v, lambda: v.parent()(q).monic(), lambda: v/q, lambda: (v + q)^2, lambda: v + t, lambda: (v^2 - q)(q), lambda: v == q, lambda: (w + E.gen())^2)
L = []; L.append(L)
show("lists of generators", lambda: K.ideal([[2, 4]]), lambda: K.ideal([[[2, 4]]]), lambda: K.ideal([[]]), lambda: K.ideal(L))
show("pairs", lambda: C5((ZZ(1), ZZ(2))), lambda: C5((int(-4), ZZ(6))), lambda: C5.ideal((ZZ(1), ZZ(2)), 3).norm(), lambda: C5((1, 0)), lambda: C5((1/2, 3)))
# the root that sqrt takes without an embedding, for polynomials with a negative leading coefficient
for f in (-x^3 + 2, -x^4 + 2, -2*x^3 + x + 5, x^3 - 2, 2*x^3 - 3, -x^6 + 3):
    n = NumberField(f, 'n').gen()
    show("sqrt, %s" % f, lambda: (n^2).sqrt(), lambda: (n^2).sqrt(all=True), lambda: ((n - 1)^2).sqrt(), lambda: ((2*n^2 + n)^2).sqrt(), lambda: ((3 - n^2)^2).sqrt(), lambda: (1/n^2).sqrt())
C8 = CyclotomicField(8)
for F in (U, C8, N, QuadraticField(-1, 'i')):
    show("half exponents", *[lambda b=b, e=e: F(b)^F(e) for b in (-1, -4, 4, 2, 0) for e in (1/2, 3/2)])
show("half exponents", lambda: C8(-1)^K(1/2), lambda: C8(-1)^(1/2), lambda: (C8(-1)^(1/2)).parent() is C8, lambda: CyclotomicField(5)(-1)^(1/2))
# three levels, and the polynomial's own variable
T = NumberField([x^2 - 2, x^2 - 3, x^2 - 5], 'e,f,g'); A = T.absolute_field('r')
show("absolute_field of three levels", lambda: T(A.gen()), lambda: [T(A(g)) == g for g in T.gens()], lambda: A(T(A.gen())) == A.gen(), lambda: T(A.gen()^2 + 1), lambda: T(A(3)))
L = K.extension(y^2 - 3, 'b'); t = L['t'].gen(); M = NumberField(t^2 - 5, 'w')
show("defining polynomials", lambda: M.defining_polynomial(), lambda: M.defining_polynomial() == t^2 - 5, lambda: M, lambda: L.extension(x^2 - 5, 'w').defining_polynomial(), lambda: T.defining_polynomial(), lambda: (lambda p: p.loads(p.dumps(M)) is M)(__import__("pickle")), lambda: M.gen()^2)
A4 = CyclotomicField(4); z = A4(-4)^C8(1/2)
show("half exponents of another field", lambda: (z, z.parent() is C8, z.norm(), z.charpoly()), lambda: (A4(4)^C8(1/2)).parent() is C8, lambda: (C8(-1)^A4(3/2), CyclotomicField(3)(-1)^A4(1/2)), lambda: (CyclotomicField(3)(-1)^A4(1/2)).parent(), lambda: (QuadraticField(2, 'a')(4)^C8(1/2)).parent() is C8, lambda: A4(-1)^QuadraticField(2, 'a')(1/2), lambda: (A4(4)^C8(2)).parent() is A4, lambda: A4(0)^C8(1/2))
