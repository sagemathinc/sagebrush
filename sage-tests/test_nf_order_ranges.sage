# Polynomials over number fields and ranges of number field elements, with and without a real embedding.  Without
# one Sage calls two elements that differ by more than a rational number each greater than the other, so a range
# is counted: (stop - start)/step must be rational.
from itertools import islice
def show(*fs):
    r = []
    for f in fs:
        try: r.append(f())
        except Exception as e: r.append(type(e).__name__)
    print(r)
def ops(a, b): show(lambda: a < b, lambda: a <= b, lambda: a > b, lambda: a >= b)
x = polygen(QQ, 'x')
fields = [NumberField(x^3 - 2, 'c'), NumberField(x^4 + 1, 'c'), NumberField(x^3 - 2, 'c', embedding=1.26), QuadraticField(-1, 'c'), QuadraticField(-5, 'c'), QuadraticField(2, 'c'), CyclotomicField(3, 'c'), CyclotomicField(5, 'c'), NumberField(x^2 - x + 1, 'c'), NumberField(x^2 - 2, 'c'), NumberField(x^2 - 2, 'c', embedding=-1.4)]
for K in fields:
    c = K.gen(); R = K['t']; t = R.gen(); print(K)
    for a, b in [(c*t, t), (t, c*t), (c*t, t^2), (c*t, c*t + c), (t + c, t + 1), (t, c), (c, t), (t, 1), (R(c), 2*c), (c*t^2 + t, c*t^2 + c), (R(c), R(2*c)), (t - c, t + c), (QQ['t'].gen(), c), (c, QQ['t'].gen()), (c, ZZ['t'].gen()^2)]: ops(a, b)
    show(lambda: sorted([c*t, t, R(c), t^2, -c*t]), lambda: max(c*t, t), lambda: max(t, c*t), lambda: min(c*t, t))
    show(lambda: srange(R(0), 3*t, t), lambda: srange(R(0), 3*c*t, c*t), lambda: srange(t, c*t), lambda: srange(K(0), t, t), lambda: (t^2 + c)[c], lambda: (t^2 + c)[K(2)], lambda: (t^2 + c)[:c])
    show(lambda: srange(K(0), 3*c, c), lambda: srange(c), lambda: srange(-c), lambda: srange(K(0), c, 1/2), lambda: srange(c, 0, -1/2), lambda: srange(3*c, 0*c, -c), lambda: srange(K(0), 7/2*c, c))
    show(lambda: [c, 2*c..4*c], lambda: [c, 2*c..9/2*c], lambda: [c..c+3], lambda: [c..c + 7/2], lambda: [1..c], lambda: [1..3*c], lambda: [c..5], lambda: [c..1], lambda: [c + 3..c], lambda: [K(1)..K(4)], lambda: [3*c, 2*c..0])
    show(lambda: srange(c, c + 3), lambda: srange(K(4), 1, -1), lambda: srange(c, c), lambda: srange(0, 5, c - c + 2), lambda: srange(K(3)), lambda: list(islice((c..), 3)), lambda: list(islice((c, 2*c..), 3)))
K = NumberField(x^2 + 5, 'c'); O = K.maximal_order(); c = O(K.gen()); t = K['t'].gen()
show(lambda: srange(O(0), 3*c, c), lambda: [c, 2*c..4*c], lambda: c < t, lambda: t > c)
show(lambda: len(srange(K(0), K(10^30), K(3*10^29))), lambda: srange(K(0), K(10^30)/3 + 1/10^30, K(10^30)/3))
show(lambda: srange(c, c + 1, 0), lambda: srange(CC(0), K.gen()), lambda: srange(K.gen(), K.gen() + t), lambda: srange(0, 3*K.gen()*x, K.gen()*x))
