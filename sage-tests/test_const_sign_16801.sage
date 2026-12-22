# A constant's sign decided exactly when the double enclosure can't (#16801):
# what follows from an assumption uses it (p - q*sqrt(2) with p^2 - 2*q^2 = 1
# and p, q near 10^7, and 8*4^(1/4)*sqrt(2) - 16, which is 0), while is_real()
# stays as weak as Sage's for a power of such a constant.
x = var('x')
p, q = 22619537, 15994428
rows = []
for a, r in [(x > p, x > q*sqrt(2)), (x < q*sqrt(2), x < p), (x >= p, x > q*sqrt(2)),
             (x > 8*4^(1/4)*sqrt(2), x > 16), (x > 16, x >= 8*4^(1/4)*sqrt(2)), (x > q*sqrt(2), x > p)]:
    assume(a)
    rows.append(bool(r))
    forget()
print(rows)
d = SR(p) - q*sqrt(2)
e = q*sqrt(2) - SR(p)
print((d^(1/2)).is_real(), (e^(1/2)).is_real(), (d^(1/3)).is_real(), (d^x).is_real())
print(bool(d > 0), bool(e < 0), bool(8*4^(1/4)*sqrt(2) == 16), bool(sqrt(2) + sqrt(3) == sqrt(5 + 2*sqrt(6))))
