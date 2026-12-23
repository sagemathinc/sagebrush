# a symbolic expression in a univariate polynomial ring: by the names of its variables
y = var('y'); k = var('k'); g(x) = x^2 + 1
def show(f):
    try:
        v = f(); print(v, "|", v.parent())
    except (TypeError, ValueError, ArithmeticError, NotImplementedError):
        print("refused")
expressions = [x, SR(3), SR(0), (x + 1)^3, x*(x + 1), x/2, x/3 + 1/5, 2.0*x, 0.1*x, sqrt(4)*x, sqrt(2)*x, sqrt(5)*x + 1, I*x, I + 0*x, x + y, y, y^2 + 3, x + y - y,
               x^(1/2), 1/x, x^k, x^2/x, (x^2 - 1)/(x - 1), x + 1/x, pi, pi*x, sin(x), sin(x)^2 + cos(x)^2, abs(x), g, x == 1, factorial(3)*x, exp(log(x)), x^10, SR(oo), (x + 1)^20 - (x + 1)^20]
for R in (QQ['x'], ZZ['x'], GF(5)['x'], GF(9, 'a')['x'], QuadraticField(5)['x'], CyclotomicField(4)['x'], Qp(5, 4)['x'], QQ['t']):
    print(R)
    for e in expressions:
        if '5-adic' not in str(R) or str(e) != '(x^2 - 1)/(x - 1)':  # (Sage divides no polynomials over Qp)
            show(lambda: R(e))
R = Zmod(6)['x']
for e in (x + 7, 3*x, x/5, x/2, y):
    show(lambda: R(e))
R = QQ['x']
show(lambda: R([SR(2), 1])); show(lambda: R([x])); show(lambda: R({1: SR(3)}))
print(x in R, y in R, x/2 in ZZ['x'], y in GF(5)['x'], gcd(R(x^2 - 1), R(x - 1)), R(x^2 + 2*x + 1).factor())
