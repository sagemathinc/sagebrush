# subs with a polynomial: values and rings, over ZZ and QQ, dense and sparse, by keyword, dictionary and position.
def show(*fs):
    for f in fs:
        try:
            v = f(); print(v, "|", parent(v))
        except (TypeError, NotImplementedError) as e:
            print(type(e).__name__)

z = ZZ['x'].gen(); q = QQ['x'].gen(); y = QQ['y'].gen()
s = PolynomialRing(ZZ, 'x', sparse=True).gen(); t = PolynomialRing(QQ, 'x', sparse=True).gen()
for p in (z, q, s, t):
    for v in (z + 1, q/2, y - 1, s + 1, t/3):
        f = p^3 + 2*p + 5
        show(lambda: f.subs(x=v), lambda: f.subs({p: v}), lambda: f.subs(v), lambda: (p - p).subs(x=v), lambda: p.parent()(7).subs(x=v))
    show(lambda: p.subs(x=p.parent()(0)), lambda: (p^2 + 1).subs(y=z))

for p in (z, q, s, t):
    for v in (z + 1, q + 1, s + 1, t + 1):
        r = ((p + 1)^200).subs(x=v)
        print(r == (v + 1)^200, r[100], parent(r))
