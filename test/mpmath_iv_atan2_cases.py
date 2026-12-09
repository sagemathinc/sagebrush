from random import Random

from mpmath import iv, mp

mp.dps = 80
iv.prec = 53


def bounds(y, x):
    angle = iv.atan2(iv.mpf(y), iv.mpf(x))
    lo, hi = mp.mpf(angle.a), mp.mpf(angle.b)
    assert lo <= hi, (y, x, angle)
    return lo, hi


# Sage 10.10 RealField(220) scalar angles, reproducible away from the origin.
pi = mp.mpf("3.1415926535897932384626433832795028841971693993751058209749445923")
quarter = mp.mpf("0.78539816339744830961566084581987572104929234984377645524373614808")
third_quadrant = mp.mpf("-2.0344439357957027354455779231009658441271217539736731742984053849")
rows = [
    ([-1, 0], [-1, -1], -pi, pi),
    ([-1, 1], [-2, -1], -pi, pi),
    ([0, 1], [-1, -1], 3 * quarter, pi),
    ([0, 0], [-1, -1], pi, pi),
    ([-2, -1], [-1, -1], -3 * quarter, third_quadrant),
    ([1, 2], [1, 2],
     mp.mpf("0.46364760900080611621425623146121440202853705428612026381093308872"),
     mp.mpf("1.1071487177940905030170654601785370400700476454014326466765392074")),
    ([-6, -1], [7, 10],
     mp.mpf("-0.70862627212767027038633871267249021294268115266730433093830900339"),
     mp.mpf("-0.099668652491162027378446119878020590243278322504314648015508776810")),
    ([-1, 0], [0, 1], -pi / 2, 0),
    # The origin contributes 0 by mpmath's scalar convention.
    ([0, 0], [-1, 0], 0, pi),
    ([0, 1], [-1, 0], 0, pi),
    ([0, 0], [0, 0], 0, 0),
]
for y, x, low, high in rows:
    lo, hi = bounds(y, x)
    assert lo <= low <= high <= hi, (y, x, lo, hi, low, high)
    assert low - lo < mp.mpf("1e-14") and hi - high < mp.mpf("1e-14"), (y, x, lo, hi, low, high)

# Each random rectangle is sampled at corners and interior points, including
# any axes in it. Use substantially higher precision for the scalar angles.
rng = Random(3113)
for _ in range(200):
    y = sorted([rng.randint(-16, 16), rng.choice([0, rng.randint(-16, 16)])])
    x = sorted([rng.randint(-16, 16), rng.choice([0, rng.randint(-16, 16)])])
    lo, hi = bounds(y, x)
    ys = [y[0], (y[0] + y[1]) / 2, y[1]]
    xs = [x[0], (x[0] + x[1]) / 2, x[1]]
    if y[0] < 0 < y[1]:
        ys.append(0)
    if x[0] < 0 < x[1]:
        xs.append(0)
    for yp in ys:
        for xp in xs:
            angle = mp.atan2(yp, xp)
            assert lo <= angle <= hi, (y, x, yp, xp, lo, hi, angle)

# Sage 10.10 RealField(400), at arguments small enough for the scalar
# approximation to lose the correction to atan(t) = t - t**3/3 + ... .
iv.prec = 120
lo, hi = bounds([1, 2], [2**100, 2**101])
low = mp.mpf("3.944304526105059027058642826413931148366032175545115023851394448774751445928e-31")
high = mp.mpf("1.577721810442023610823457130565572459346412870218046009540556552236534253940e-30")
assert lo <= low <= high <= hi, (lo, hi, low, high)

print("12 pinned atan2 rows and 200 random rectangles")
