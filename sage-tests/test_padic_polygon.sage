# Sage 10.10. Negative slopes of the hull give root valuations.
K = Qp(5, 5)
R = K["x"]
x = R.gen()
for f in (x, 5*x**2, x**3 + 5*x + 25, x**2 + 5*x + 125, 5*x**2 + x + 1,
          x**2 + x + K(1/5), R([25, K(0, 1), 1]), x**4 + 5*x**2 + 25):
    N = f.newton_polygon()
    print(N, N.vertices(), N.slopes(), f.newton_slopes(), f.newton_slopes(False))
    print(N(0), N(1/2), N(2), N(5), N.last_slope())
for f in (R(0), R([K(0, 2), 1]), R([25, K(0, 0), 1]), R([1, K(0, 3)])):
    try:
        print(f.newton_polygon())
    except Exception as error:
        print(type(error).__name__)
