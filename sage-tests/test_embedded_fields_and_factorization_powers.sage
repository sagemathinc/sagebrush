# Elements of embedded number fields in each other's fields, and powers of factorizations
def p(*fs):
    out = []
    for f in fs:
        try:
            r = f()
            out.append(r if isinstance(r, bool) else str(r))
        except Exception as e:
            out.append(type(e).__name__)
    print(out)

K = QuadraticField(5, 'a'); a = K.gen(); J = QuadraticField(5, 'a', embedding=-2.2); b = J.gen(); K2 = QuadraticField(2, 'c')
print("two embeddings of one field")
p(lambda: a in J, lambda: K(0) in J, lambda: b in K, lambda: J(5) in K, lambda: J(a), lambda: K(b), lambda: J(1/2*a + 3), lambda: J(a) == a, lambda: a == b, lambda: a == -b, lambda: a != -b, lambda: K == J)
p(lambda: a in J.ring_of_integers(), lambda: b/2 in K.ring_of_integers(), lambda: a in J['t'], lambda: J['t'](a), lambda: matrix(J, 1, 1, [a]), lambda: vector(J, [a]), lambda: a in [b, -b], lambda: [a] in J)
i1 = QuadraticField(-1, 'i').gen(); Im = QuadraticField(-1, 'i', embedding=-I); i2 = Im.gen()
p(lambda: i1 in Im, lambda: Im(i1), lambda: i1 == -i2, lambda: i1 == i2)
print("quadratic fields that contain each other, or don't")
Q = QuadraticField(20, 'q'); M = QuadraticField(5, 'm'); N = NumberField(QQ['x']('x^2 - 5'), 'a')
p(lambda: Q.gen() in K, lambda: a in Q, lambda: Q(a), lambda: K(Q.gen()), lambda: Q(1) in K, lambda: M.gen() in K, lambda: K(1) in M, lambda: K(Q.gen()/3 - 1))
p(lambda: K2.gen() in K, lambda: K2(1) in K, lambda: a in K2, lambda: a == K2.gen(), lambda: a in N, lambda: N.gen() in K, lambda: K(1) in N, lambda: N(0) in K)
print("quadratic and cyclotomic fields")
C3, C4, C5, C8 = [CyclotomicField(n) for n in (3, 4, 5, 8)]; z = C5.gen(); S = QuadraticField(-3, 's')
p(lambda: C5(a), lambda: C5(b), lambda: a in C5, lambda: z in K, lambda: z + 1/z in K, lambda: K(z + 1/z), lambda: C5(1) in K, lambda: K(1) in C5, lambda: a == C5(a), lambda: C5(a) == a, lambda: C5(b) == a)
p(lambda: C8(K2.gen()), lambda: C8.gen() in K2, lambda: C8(1) in K2, lambda: C8(1) in K, lambda: a in C8, lambda: C4(i1), lambda: C4(i2), lambda: C4.gen() in Im, lambda: Im(C4.gen()), lambda: C4.gen() == i2)
p(lambda: C3(S.gen()), lambda: S(C3.gen()), lambda: CyclotomicField(7)(QuadraticField(-7).gen()), lambda: CyclotomicField(12)(QuadraticField(3).gen()),
  lambda: CyclotomicField(24)(QuadraticField(6).gen())^2, lambda: CyclotomicField(24)(QuadraticField(-6).gen())^2, lambda: CyclotomicField(15)(QuadraticField(-15).gen())^2, lambda: CyclotomicField(5)(QuadraticField(45).gen()))
print("fields of fractions of polynomials over a number field or real numbers")
F = K['t'].fraction_field(); t = K['t'].gen()
p(lambda: a in F, lambda: 1/2 in F, lambda: t in F, lambda: QQ['t'].gen() in F, lambda: b in F, lambda: 1.5 in RR['t'].fraction_field(), lambda: GF(5)(1) in F)

print("powers of a factorization: of its unit too")
x = QQ['x'].gen(); y = QQ['x,y'].gen(1); g = GF(7)['x'].gen()
for G in (factor(QQ['x'](2)), factor(QQ['x'](1/2)), factor(QQ['x'](-3)), factor(-12), factor(2/3), factor(-1), factor(1)):
    p(lambda: G^2, lambda: G^3, lambda: ~G, lambda: G^0, lambda: G^-1, lambda: G^-2, lambda: G^-3, lambda: G**True, lambda: (G^2).value(), lambda: (G^3).value(), lambda: (~G).value(), lambda: (G^2).unit(), lambda: G^-3 == (~G)^3)
for G in (factor(3*(x + 1)^2), factor(ZZ['x'].gen() + 1), factor(3*g + 2), factor(2*y), factor(a*K['x'].gen()), factor(GF(7)['x'](3)), factor(K['x'](a))):
    p(lambda: G^1, lambda: G^2, lambda: G^3, lambda: (G^2).unit(), lambda: (G^2).value() == G.value()^2, lambda: (G^3).value(), lambda: G^2 == G*G)
p(lambda: K.ideal(6).factor()^2, lambda: factor(12)^(1/2))
