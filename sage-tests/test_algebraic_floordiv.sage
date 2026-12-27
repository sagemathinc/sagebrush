# // by a constant polynomial of another ring: the constant is converted into the base ring
def show(f):
    try:
        r = f()
        print(r, '|', parent(r))
    except (TypeError, ZeroDivisionError, ValueError) as e:
        print(type(e).__name__)

K = QuadraticField(2, 'a')
for A in (AA, QQbar):
    p = A['x'].gen()^2 + 3*A['x'].gen() + 1
    for B in (ZZ, QQ, K, AA, QQbar):
        for v in 'xy':
            print(A, 'by', B, v)
            R = B[v]
            show(lambda: p // R(2))
            show(lambda: p // R(1))
            show(lambda: p // R(0))
            show(lambda: p // (R.gen() + 1))
# a constant with no image in the base ring
x = AA['x'].gen()
show(lambda: (x^2 + 1) // QQbar['y'](QQbar(I)))
show(lambda: (x^2 + 1) // QQbar['y'](QQbar(I)^2))
show(lambda: (x^2 + 2) // K['y'](K.gen()))
# constants of rings in several variables, over SR, towers and rational functions; the zero dividend
rings = (QQ['y,z'], PolynomialRing(QQ, 1, 'w'), SR['y'], ZZ['t']['y'], QQ['t'].fraction_field()['y'], QQ['y'].fraction_field(), K['y,z'])
for A in (AA, QQbar):
    x = A['x'].gen(); z = A['x'](0)
    for R in rings:
        print(A, 'by', R)
        for d in (R(2), R(0), R.gen(0)):
            show(lambda: x // d)
            show(lambda: z // d)
    for d in (ZZ['y'](0), 0, QQ(0), A['x'](0), RR['y'](2), GF(7)['y'](2), GF(7)['y'](0), RR(0)):
        show(lambda: z // d)
        show(lambda: x // d)
# a relative number field keeps its answers
t = QQ['t'].gen()
L = K.extension(t^2 - 3, 'b')
show(lambda: L['x'](0) // K['x'].gen())
show(lambda: L['x'].gen() // L['x'](2))
