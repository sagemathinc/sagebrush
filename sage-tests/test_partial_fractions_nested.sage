# Partial fractions over nested rings (#26799): the whole part and the parts add up to the fraction
y = QQ['x']['y'].gen()
print((1/(3*y)).partial_fraction_decomposition())
print((1/(2*y*(y + 1))).partial_fraction_decomposition())
print(((y + 1)/(2*y + 4)).partial_fraction_decomposition())
print(((y + 2)/(y + 4)/2).partial_fraction_decomposition())
print((1/(4*y^2)).partial_fraction_decomposition())
print((5/(3*(y + 1)^2)).partial_fraction_decomposition())
for K in RR, RealField(100), QQ, AA, GF(7), QuadraticField(2, 'a'):
    for inner in ('x', 'x,z') if K is not AA and K.characteristic() == 0 else ('x',):
        R = K[inner]['y']; y = R.gen(); x = R(R.base_ring().gen(0)); print(R)
        for f in (1/(3*y), (y + 3)/(2*y + 4), 1/(4*y^2), 5/(3*(y + 1)^2), (x + 2)/(3*y*(y + 1)), (y + 3*x)/(5*y + 10), (x*y + 1)/(y + 2)) + ((-1/y, (y + 1)/(2*y + 4)) if inner == 'x' else ()):
            q, parts = f.partial_fraction_decomposition()
            print(q, *parts, sep=' ; ')
y = RR['x']['y'].gen(); print((1/(2*y + 1)).partial_fraction_decomposition(), ((0.5*y + 1)/(0.5*y + 2)).partial_fraction_decomposition(), (1/(2.0*QQ['x']['y'].gen())).partial_fraction_decomposition())
# random numerators and denominators: the sum at x = 3 and a few values of y, exact over exact fields
import random
random.seed(int(26799))
def value(f, a, b):
    n, d = f.numerator(), f.denominator()
    at = lambda p: sum((c(*([a]*c.parent().ngens()))*b^i for i, c in enumerate(p.list())), 0*a)
    return at(n)/at(d)
for K in QQ, GF(101), QuadraticField(2, 'a'), AA, RR, CC, RDF, RealField(100):
    for inner in ('x', 'x,z') if K is not AA else ('x',):
        R = K[inner]['y']; y = R.gen(); x = R(R.base_ring().gen(0)); good = answered = 0
        for _ in range(12):
            c = [random.randrange(-5, 6) for _ in range(6)]
            n = c[0]*y^2 + c[1]*x*y + c[2]*x + 1; d = (c[3] or 3)*(y + c[4])*(y + c[5])
            f = n/d
            try: q, parts = f.partial_fraction_decomposition()
            except (NotImplementedError, ArithmeticError): continue
            answered += 1
            F = f.parent(); a, b = K(3), K(17); u = sum((value(p, a, b) for p in parts), value(F(q), a, b)); v = value(f, a, b)
            good += u == v if K.is_exact() else abs(u - v) < K(1)/10^10
        print(K, inner, good == answered, answered)
