# Symbolic expressions beside polynomials and fractions: the coefficient ring decides (SR's own symbols, AA and QQbar's
# irrational numbers, a number field without an embedding), // converts its right operand, and I takes no fraction as a power.
def P(f):
    try:
        r = f()
        print(repr(r), '|', parent(r))
    except (TypeError, NotImplementedError, ValueError) as e:
        print('refused')
v = var('x'); p = var('p')
# over SR a symbol is a coefficient, never the generator
X = SR['x'].gen()
for f in (lambda: bool(v*(1/X) == 1), lambda: (p*(1/X))(2), lambda: p*(1/X), lambda: v + 1/X, lambda: bool(p*X/X == p), lambda: bool(v == 1/X), lambda: (p + 1/X)*X, lambda: sqrt(2)*(1/X), lambda: X/X == p/p, lambda: p^(1/X)):
    P(f)
for A in (AA, QQbar):
    x = A['x'].gen(); a = A(2).sqrt(); c = A(2)^(1/3); R = x.parent()
    # equality with an algebraic constant, of any degree
    for f in (lambda: bool(a*x/x == sqrt(2)), lambda: bool(sqrt(2) == a*x/x), lambda: bool(R(a) == sqrt(2)), lambda: bool(sqrt(2) == R(a)), lambda: bool(R(a) == sqrt(3)), lambda: bool(a*x/x != sqrt(2)), lambda: bool(c*x/x == 2^(1/3)), lambda: bool(2^(1/3) != R(c)), lambda: bool(a*x/x == p), lambda: bool(a*x/x == pi), lambda: bool(R(0) == SR(0)), lambda: bool(R(2) == SR(2))):
        P(f)
    # conversion to SR, and arithmetic there
    for f in (lambda: SR(1/(x + a)), lambda: SR(x + a), lambda: SR(1 + a*x^2), lambda: SR((x + a)/(x - a)), lambda: SR(1/(x + a)).variables()):
        P(f)
    e = p*(1/(x + a)); print(parent(e), e.variables(), abs(e.subs(x=1, p=1).n() - 0.414213562373095) < 1e-12)
    P(lambda: x//sqrt(2)); P(lambda: x//(1 + sqrt(2)))
# a number field without an embedding is not in SR, nor is its zero
x = NumberField(polygen(QQ, 'z')^2 + 1, 'j')['x'].gen()
for f in (lambda: p + (x - x), lambda: (x - x) + p, lambda: bool(SR(0) == x - x), lambda: bool(x - x == SR(0)), lambda: p*(x/x), lambda: p + (1/x - 1/x), lambda: bool(p == x - x), lambda: x//SR(2), lambda: x//sqrt(2)):
    P(f)
x = GF(5)['x'].gen()
P(lambda: p + (x - x)); P(lambda: bool(SR(0) == x - x))
# f//c for a symbolic c: converted into f's ring
x = QQ['x'].gen()
for c in (SR(2), SR(1/2), v, v + 1, v^2, 2*v, p, p*v, 1/v, sqrt(2), sqrt(2)*v, pi, sin(v)):
    P(lambda: (3*x^2 + 5)//c)
x = ZZ['x'].gen()
for c in (SR(2), SR(-3), SR(1/2), v, v + 1, p, sqrt(2)):
    P(lambda: (-7*x^2 + 5)//c)
for K, cs in ((CyclotomicField(8), (SR(2), sqrt(2), 1 + sqrt(2), sqrt(-2), sqrt(2)*I + 1/2, sqrt(3), p, pi)), (CyclotomicField(12), (sqrt(3), sqrt(-3), sqrt(2))), (QuadraticField(2, 'w'), (sqrt(2), 1 + sqrt(8), sqrt(3), p)), (NumberField(polygen(QQ, 'z')^3 - 2, 'c', embedding=1.26), (2^(1/3), 4^(1/3), 2^(1/3) + 1, sqrt(2)))):
    x = K['x'].gen()
    for c in cs:
        P(lambda: (x^2 + 3)//c)
# I and 2*I + 1 are elements of Q(i): no fraction is a power of theirs; a symbolic base takes one
for K in (QQ, QQbar, CyclotomicField(8)):
    x = K['x'].gen()
    for b in (I, 2*I + 1, p, SR(2)):
        P(lambda: b^(1/x))
# products and quotients that are equal, their radicals written over different numbers
p, q = var('p q')
for K in (AA, QQbar):
    x = K['x'].gen()
    for d in (2*x + K(sqrt(2)), K(sqrt(2))*x + 1, 3*x + K(sqrt(1/2)), 2*x + K((1 + sqrt(5))/2), 2*x^2 + K(sqrt(3))*x + 1):
        print(bool(p*(1/d) == p/d), bool(SR(1/d) == 1/SR(d)), bool(p*(1/d) == p/(d + 1)), bool(p*(x/d) - p*x/d == 0))
print(bool(p/(2*q + sqrt(2)) == 1/2*p/(q + sqrt(1/2))), bool(p/(2*q + sqrt(2)) == 1/2*p/(q + sqrt(1/3))))
print(bool(p*q/(q + sqrt(6)) == p*q*(q - sqrt(2)*sqrt(3))/(q^2 - 6)), bool(sqrt(6)*q == sqrt(2)*sqrt(3)*q), bool(sqrt(6)*q == sqrt(2)*sqrt(5)*q))
print(bool(6^(1/3)*q == 2^(1/3)*3^(1/3)*q), bool(sqrt(-6)*q == sqrt(-2)*sqrt(3)*q), bool(sqrt(-6)*q == sqrt(-2)*sqrt(-3)*q), bool(sqrt(q + sqrt(1/2)) == sqrt(q + sqrt(2)/2)))
