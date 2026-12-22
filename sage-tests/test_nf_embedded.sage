# Number fields with an embedding (QuadraticField, CyclotomicField,
# embedding=...) meet RR, CC, AA, QQbar, SR and each other by it.
def show(*fs):
    for f in fs:
        try:
            r = f(); print(r, '|', parent(r))
        except (TypeError, ValueError) as e:
            print(type(e).__name__)
y = polygen(QQ)
r = QuadraticField(2, 'r').gen(); j = QuadraticField(-3, 'j').gen(); f = QuadraticField(5, 'f').gen()
z5 = CyclotomicField(5).gen(); z15 = CyclotomicField(15).gen(); z8 = CyclotomicField(8).gen(); z3 = CyclotomicField(3).gen()
c = NumberField(y^3 - 2, 'c', embedding=1.26).gen(); e = NumberField(y^2 - 2, 'e', embedding=-1.4).gen()
a = NumberField(y^2 + 5, 'a').gen()
# conversions
R = RealField(100)
show(lambda: R(r), lambda: R(c^2 + 1/3), lambda: R(e), lambda: ComplexField(80)(j), lambda: ComplexField(80)(z5), lambda: R(z5), lambda: R(a), lambda: R(a^2))
show(lambda: AA(r), lambda: AA(z5), lambda: QQbar(z5), lambda: QQbar(j), lambda: QQbar(a), lambda: QQbar(a^2), lambda: SR(r), lambda: SR(e), lambda: SR(j), lambda: SR(z3), lambda: SR(c), lambda: SR(a))
print(QQbar(r) == r, r == QQbar(r), CDF(z5) == z5, z5 == CC(z5), r == RR(r), r == RR(1), r == AA(1), AA(r) > r, bool(r == sqrt(2)), bool(SR(r) == r))
# arithmetic
show(lambda: r + R(2), lambda: R(2)*r, lambda: R(1) - r, lambda: j + R(2), lambda: 2*R(3)/z8^2, lambda: a + R(1))
show(lambda: r + AA(2), lambda: AA(2)*r, lambda: QQbar(2)*z5, lambda: r + sqrt(3), lambda: pi*r, lambda: 1/SR(j), lambda: a + SR(1), lambda: a*QQbar(1))
show(lambda: r < 3/2, lambda: r < AA(3), lambda: r < R(1), lambda: r > SR(pi), lambda: e < 0, lambda: 2^r, lambda: (1/2)^j, lambda: r^R(5/2), lambda: 2^a)
# fields meeting fields
print(z5 == z15^3, z15^3 == z5, z5 == z15, r == z8 + z8^7, e == -r, j == 2*z3 + 1, f == r, CyclotomicField(15).has_coerce_map_from(CyclotomicField(5)), CyclotomicField(5).has_coerce_map_from(CyclotomicField(15)), CyclotomicField(8).has_coerce_map_from(QuadraticField(2)))
show(lambda: z5 + z15, lambda: z3*z8, lambda: r + e, lambda: e + r, lambda: r*z8, lambda: f + z15, lambda: z5 - f, lambda: r + f, lambda: a + r, lambda: r + c, lambda: CyclotomicField(15)(f), lambda: CyclotomicField(5)(z15^3), lambda: CyclotomicField(24)(r))
# vectors and matrices
show(lambda: vector([r, 1]) + vector(R, [1, 1]), lambda: vector([r, 1])*vector([e, 2]), lambda: vector([r, 1]) + vector([pi, 1]), lambda: matrix([[z5, 1]]) - matrix([[z15^3, 0]]), lambda: matrix(R, [[1, 2]])*vector([r, 1]), lambda: vector([a, 1]) + vector(R, [1, 1]))
print(vector([z5, 1]) == vector([z15^3, 1]), vector([r, 1]) == vector(QQbar, [sqrt(2), 1]), matrix([[r, 1], [1, 0]]) == matrix(AA, [[sqrt(2), 1], [1, 0]]))
# roots, conjugates, parts, rounding
show(lambda: (3 + 2*r).sqrt(), lambda: sqrt(3 + 2*r), lambda: (3 + 2*r).sqrt(all=True), lambda: r.sqrt(extend=False), lambda: (z5 + 1)^2 == ((z5 + 1)^2).sqrt()^2, lambda: ((a + 3)^2).sqrt(), lambda: a.sqrt(), lambda: sqrt(z3))
print((3 + 2*r).is_square(root=True), r.is_square(), a.is_square(), ((c + 1)^2).is_square(root=True), (r - r).is_square())
show(lambda: (3 + a).conjugate(), lambda: z5.conjugate(), lambda: r.conjugate(), lambda: (3 + a).real(), lambda: j.imag(), lambda: (r + 1).imag(), lambda: z3.real())
print((10*r).floor(), floor(-r), ceil(10*r), round(7/2 - r), (r - 1).sign(), (1 - r).sign(), c.floor(), (10^20*c).floor(), (10^20*e).floor())
show(lambda: j.sign(), lambda: z5.floor(), lambda: j.floor())
print(r in SR, 3 in SR, 'x' in SR, a in SR, r in AA, j in AA, j in QQbar, a in QQbar, r in RR, j in RR)
show(lambda: RIF(r), lambda: RIF(z5), lambda: log(r), lambda: exp(r), lambda: cos(r))
# scalars with symbolic and real matrices and vectors; a field without an
# embedding stays apart, a rational element of it too
K = NumberField(y^2 + 5, 'a'); V = vector([sqrt(2), 1]); S = matrix(SR, [[1, 2]]); A = matrix([[r, 1], [0, 2]])
show(lambda: V*r, lambda: r*V, lambda: V/r, lambda: S*r, lambda: r*S, lambda: S/r, lambda: matrix(SR, [[1]]) + r, lambda: r - matrix(SR, [[1]]))
show(lambda: A*sqrt(2), lambda: pi*A, lambda: A + SR(pi), lambda: A*AA(2), lambda: QQbar(3)*A, lambda: A*e, lambda: A*z5, lambda: A*a, lambda: vector([r, 1])*z8, lambda: A*matrix(SR, [[1], [pi]]), lambda: A*matrix(CyclotomicField(8), [[1], [z8]]))
show(lambda: K(3)*sqrt(2), lambda: K(3) + QQbar(1), lambda: AA(1)*K(3), lambda: R(1)*K(3), lambda: K(3)*r, lambda: matrix(RR, [[1]])*K(3), lambda: matrix(QQbar, [[1]])*K(3), lambda: matrix(SR, [[1]])*K(3), lambda: vector(SR, [1])*K(3), lambda: vector(RR, [1])*K(3), lambda: matrix(RR, [[1]]) + K(3))
