# A series over series beside a polynomial in two levels: z of k[x][z] is a variable over the series.
LY = LaurentSeriesRing(QQ, 'y'); PY = PowerSeriesRing(QQ, 'y')
U = QQ['x']['z']; z = U.gen(); u = U(QQ['x'].gen())
for R in (PowerSeriesRing(LY, 'x'), PowerSeriesRing(PY, 'x')):
    x = R.gen(); y = R(R.base_ring().gen())
    print(x == u, u == x, x != u, u != x, x == z, z == x)
    for r in (x + u, u + x, x - u, x*u, x + z, z + x, x*z, z*x, y*z, (x + y)*(z + u), x + O(x^3) + z, (1 + x*y)*(z*u + 1)):
        print(r, '|', parent(r))
# y of k[x][y] beside a series in y over k[[x]], as before
s = PowerSeriesRing(PowerSeriesRing(QQ, 'x'), 'y').gen(); y = QQ['x']['y'].gen()
print(s == y, s + y)
# two different variables x: Sage refuses the sum
V = QQ['x']['y']; v = V(QQ['x'].gen()); x = LaurentSeriesRing(LY, 'x').gen()
for f in (lambda: x + v, lambda: v + x, lambda: x*v, lambda: x - V.gen()):
    try: print(f())
    except TypeError: print('TypeError')
print(x == v, v == x)
