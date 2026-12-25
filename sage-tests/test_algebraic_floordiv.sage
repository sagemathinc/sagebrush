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
