# Series beside polynomials in two levels, QQ['x']['y'], and their fractions, on both sides: a series in the
# polynomial's own variable y, and rings whose two levels are in the other order, which aren't exchanged.
def show(n, f):
    try:
        r = f()
        print(n, "|", r, "|", parent(r))
    except Exception as e:
        print(n, "|", type(e).__name__)

R.<x> = QQ[]; S.<y> = R[]
Y = PowerSeriesRing(R, 'y').gen(); Q = PowerSeriesRing(QQ, 'y').gen()
f = 1/(x + y)
show("Y + f", lambda: Y + f)
show("f + Y", lambda: f + Y)
show("Y - f", lambda: Y - f)
show("Y * f", lambda: Y * f)
show("f * Y", lambda: f * Y)
show("Y * (y/x)", lambda: Y * (y/x))
show("(y/x) * Y", lambda: (y/x) * Y)
show("Y + y/x", lambda: Y + y/x)
show("y/x + Y", lambda: y/x + Y)
show("Y / (1 + y)", lambda: Y / (1 + y))
show("Y + y", lambda: Y + y)
show("Q + f", lambda: Q + f)
show("f + Q", lambda: f + Q)
show("Y + 1/x", lambda: Y + 1/x)

T = QQ['x']['y']; U = QQ['y']['x']; w = U[['w']].gen()
x = T(QQ['x'].gen()); y = T.gen()
show("w * y", lambda: w * y)
show("y * w", lambda: y * w)
show("w + y", lambda: w + y)
show("w * x", lambda: w * x)
show("w * vector([y, 1])", lambda: w * vector([y, 1]))
show("vector([y, x]) * w", lambda: vector([y, x]) * w)
s = PolynomialRing(QQ['x'], 'y')[['w']].gen()
show("s * vector([y, x])", lambda: s * vector([y, x]))
show("s * y", lambda: s * y)
show("s + y/x", lambda: s + y/x)
z = QQ['x'][['w']].gen()
show("z * vector([y, 1])", lambda: z * vector([y, 1]))
