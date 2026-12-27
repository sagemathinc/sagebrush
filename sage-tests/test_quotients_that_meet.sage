# Elements of quotients of polynomial rings over two rings, or modulo two polynomials, and ideals of a field of
# fractions compared with ideals of the polynomial ring: where Sage 10.10's answers are right (the others are in
# design/sage-deviations.md, "Polynomials over two rings").
def t(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__)

def grid(E):
    for m, a in E:
        for n, b in E:
            if m != n:
                P = b.parent()
                t(m + " " + n, lambda: [bool(v) for v in (a == b, a != b, a in P, a^2 + 3 in P, 5*a == 5*b, a == b + 1)])
                if a.parent().base_ring() == P.base_ring():
                    t("  sum", lambda: (a^2 + b + 5, str((a + b).parent()) == str(a.parent()), str((a + b).parent()) == str(P)))
                    t("  lift", lambda: P(a^2 + 3))

z = polygen(ZZ, 'x')
def q(B, f, n='w'):
    return B['x'].quotient(B['x'](f), n).gen()

g = z^3 + 2; h = g*(z + 1)
print("--- a modulus and its multiple, other names")
grid([("Zg", q(ZZ, g)), ("Zh", q(ZZ, h)), ("Zt", q(ZZ, g, 't')), ("Fg", q(GF(7), g)), ("Fh", q(GF(7), h)), ("Ft", q(GF(7), h, 't')),
      ("Qg", q(QQ, g)), ("Qt", q(QQ, h, 't')), ("Mg", q(Zmod(14), g)), ("Ng", q(Zmod(6), g)), ("Kg", q(GF(49, 'a'), g)), ("Kt", q(GF(49, 'a'), h, 't'))])
print("--- a common factor")
p, r = (z + 1)*(z^2 + 2), (z + 1)*(z + 3)
grid([("Zp", q(ZZ, p)), ("Zr", q(ZZ, r)), ("Fp", q(GF(7), p)), ("Fr", q(GF(7), r)), ("Qp", q(QQ, p)), ("Qr", q(QQ, r)), ("Frt", q(GF(7), r, 't'))])
print("--- finite fields")
c = z^3 + z + 1
grid([("f2", q(GF(2), c)), ("f4", q(GF(4), c)), ("f8", q(GF(8), c)), ("f16", q(GF(16), c)), ("f4t", q(GF(4), c, 't')), ("Z4", q(Zmod(4), c))])
print("--- no common factor, another variable")
i = z^2 + 1; v = GF(7)['y'].gen()
grid([("Zi", q(ZZ, i)), ("Zg", q(ZZ, g)), ("Zt", q(ZZ, h, 't'))])
grid([("Fi", q(GF(7), i, 't')), ("Fg", q(GF(7), g)), ("Zg", q(ZZ, g)), ("Fy", GF(7)['y'].quotient(v^3 + 2, 'w').gen())])

print("--- two variables")
def Q(B):
    x, y = B['x,y'].gens()
    return B['x,y'].quotient([x^2 + 1, y^3], 'u,v').gen()
E = [(str(B), Q(B)) for B in (QQ, GF(7), GF(49, 'a'), GF(2), GF(4), GF(8), GF(16))]
for m, a in E:
    for n, b in E:
        if m != n:
            t(m + ", " + n, lambda: [bool(e) for e in (a == b, a != b, a in b.parent(), a^2 + 3 in b.parent(), 5*a == 5*b, a == b + 1)])

print("--- ideals of a field")
for R in (QQ['x,y'], ZZ['x,y'], GF(7)['x,y']):
    x, y = R.gens(); K = R.fraction_field()
    F = [ideal(x, x/y), ideal(x/y, x), ideal(x/y), ideal(K(x), y), ideal(K(0))]
    J = [R.ideal(x, y), R.ideal(1), R.ideal(0), R.ideal(x), R.ideal(2), 1, 0, x, 1/x]
    print(R.base_ring(), F, [I.gens() for I in F])
    for I in F:
        print([[bool(e) for e in (I == A, I != A, A == I, I <= A, A <= I, I < A, A < I, I >= A, I > A)] for A in F + J[:5]])
        print([[bool(e) for e in (I == A, I != A, A == I)] for A in J[5:]], x/y in I, 1/x in I)
H = ideal(1/2); R = QQ['x,y']; x, y = R.gens()
print(H == ideal(1/3), H == R.ideal(1), H == R.ideal(x, y), H == ideal(x/y), H == 1, H == ideal(GF(7)(2)), H <= R.ideal(x), R.ideal(x) <= H, 2/3 in H)
S = QQ['s']; s = S.gen()
print(ideal(s/(s + 1)) == ideal(1/s), ideal(s/(s + 1)) == S.ideal(1), ideal(s/(s + 1)) == S.ideal(0), H == S.ideal(1), H == S.ideal(s))
for f in (lambda: ideal(x/y) <= "a", lambda: ideal(x/y) < GF(7)(1), lambda: ideal(x/y) == "a", lambda: ideal(x/y) == GF(7)(1)):
    t("refused", f)
