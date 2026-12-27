# QQ[a] for an algebraic number a: the number field it generates, embedded
# at a (the sagebook, p. 211: L.<a> = QQ[sqrt(2-sqrt(3))] was a polynomial
# ring in "sqrt(-sqrt(3) + 2)")
print(QQ[sqrt(2)]); print(QQ[sqrt(2-sqrt(3))]); print(QQ[I]); print(QQ[2^(1/3)]); print(QQ[sqrt(2)+sqrt(3)]); print(QQ[pi]); print(QQ['x'])
try:
    QQ[sqrt(4)]
except ValueError as e:
    print('ValueError', e)
L.<a> = QQ[sqrt(2-sqrt(3))]; print(a^4 - 4*a^2 + 1, a.minpoly())
K.<b> = QQ[sqrt(2)]; print(b^2, b.parent() is K, K.degree())
M.<c> = QQ[2^(1/3)]; print(c^3, M.discriminant())
# an algebraic number from QQbar or AA generates the same field (a
# polynomial ring "in 1.414213562373095?" before)
print(QQ[QQbar(sqrt(2))]); print(QQ[AA(sqrt(2))]); print(QQ[QQbar(2^(1/3))])
# a field embedded at a negative root keeps its generator's name (the correctness review's
# CORR-EC1-2: latex printed +sqrt(2) for QQ[-sqrt(2)])
K = QQ[-sqrt(2)]; print(K); print(latex(K.gen()), latex(1 + K.gen()))
M = QQ[-I]; print(M); print(latex(M.gen()))
# round to a number of digits, and an interval exponential at high precision
def attempt(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__)
for a in [QQbar(3).sqrt(), QQbar(QQ(5)/2), AA(3).sqrt(), QQbar(0), QQbar(2).sqrt() + QQbar(-1).sqrt()]:
    for n in [1, 2, -1, 20]:
        attempt(lambda: round(a, n))
    attempt(lambda: round(a))
for F in [RealIntervalField(20), RealIntervalField(100), RealIntervalField(8000)]:
    for q in [1, -1, QQ(1)/3, 700, -700]:
        r = F(q).exp()
        print(r.lower() < r.upper(), r.absolute_diameter() <= 2*r.upper()/2^F.prec(), hash(r.lower().sign_mantissa_exponent()) == hash(RealField(F.prec(), rnd="RNDD")(F(q).lower()).exp().sign_mantissa_exponent()))
