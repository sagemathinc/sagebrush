"""Writes data/values.txt: tails and quantiles from mpmath at 60 digits or more.  Run: python3 values.py > data/values.txt"""
import random
import mpmath as m

m.mp.dps = 60
R = random.Random(20261226)
f = float


def gamma_pq(a, x):
    a, x = m.mpf(a), m.mpf(x)
    front = m.exp(a * m.log(x) - x - m.loggamma(a + 1))
    if x < a + 1:  # DLMF 8.7.1
        s, t, k = m.mpf(0), m.mpf(1), a
        while t > m.mpf(10) ** -65 * (s + 1):
            s += t
            k += 1
            t *= x / k
        p = front * s
        return p, 1 - p
    with m.workdps(90):
        q = m.gammainc(a, x, m.inf, regularized=True)
    return 1 - q, q


def beta_pq(a, b, x, y, near=0):
    """x + y = 1, both exact; from DLMF 8.17.8 on the side below the mean, or of the argument below `near`."""
    a, b, x, y = map(m.mpf, (a, b, x, y))
    if y < near or x >= near and x > (a + 1) / (a + b + 2):
        q, p = beta_pq(b, a, y, x, near)
        return p, q
    front = m.exp(a * m.log(x) + b * m.log(y) + m.loggamma(a + b) - m.loggamma(a + 1) - m.loggamma(b))
    s, t, n = m.mpf(0), m.mpf(1), 0
    while t > m.mpf(10) ** (-65 if near == 0 else -390) * (s + 1):
        s += t
        t *= x * (a + b + n) / (a + 1 + n)
        n += 1
    p = front * s
    return p, 1 - p


def put(name, args, value):
    if value > m.mpf(10) ** -300 and value < m.mpf(10) ** 300:
        print(name, *(repr(f(v)) for v in args), m.nstr(value, 25, min_fixed=0, max_fixed=0))


def shape():
    return f"{10 ** R.uniform(-3, 4):.4g}" if R.random() < .5 else str(R.randint(1, 60) / 2)


for z in [1e-9, .1, .5, 1, 1.4142135, 1.5, 2, 3, 5, 8, 12.3, 20, 30, 37]:
    put("norm_sf", [z], m.erfc(m.mpf(z) / m.sqrt(2)) / 2)
    put("norm_sf", [-z], m.erfc(-m.mpf(z) / m.sqrt(2)) / 2)
for _ in range(400):
    a = f(shape())
    x = max(1e-12, a + R.uniform(-1, 1) * R.choice([1, 5, 20, 40]) * a ** .5) if R.random() < .8 else f(10 ** R.uniform(-8, 2.8))
    df, c = 2 * a, 2 * x
    p, q = gamma_pq(a, x)
    put("chi2_cdf", [c, df], p)
    put("chi2_sf", [c, df], q)
for a in [1e5, 3.5e6, 1e8]:
    for k in [-30, -3, 0, .5, 4, 25]:
        x = f(a + k * a ** .5)
        with m.workdps(40):
            p, q = gamma_pq(a, x)
        put("chi2_cdf", [2 * x, 2 * a], p)
        put("chi2_sf", [2 * x, 2 * a], q)
for _ in range(400):
    df = f(shape())
    t = f(10 ** R.uniform(-3, 2))
    v = m.mpf(df)
    q = beta_pq(v / 2, .5, v / (v + m.mpf(t) ** 2), m.mpf(t) ** 2 / (v + m.mpf(t) ** 2))[0]
    put("t_two_sided", [t, df], q)
for _ in range(600):
    d1, d2 = f(shape()), f(shape())
    w = R.choice([.2, 1, 3]) * (2 / d1 + 2 / d2) ** .5
    x = f(m.exp(R.uniform(-1, 1) * min(w, 12)))
    r = m.mpf(d1) * m.mpf(x) / m.mpf(d2)
    p, q = beta_pq(m.mpf(d1) / 2, m.mpf(d2) / 2, r / (1 + r), 1 / (1 + r))
    put("f_cdf", [x, d1, d2], p)
    put("f_sf", [x, d1, d2], q)
# far shapes: next to 0, large, and one of each
for d1, d2, xs in [
    (1e-8, 3, [1e-3, 1, 50]), (3, 1e-8, [1e-3, 1, 50]), (1e-8, 2e-8, [.2, 1, 7]), (1e-6, 1e5, [.1, 1, 9]), (2, 1e-5, [.1, 1, 9]),
    (1e5, 1e5, [.99, 1, 1.003, 1.03]), (4, 2e7, [1e-4, .8, 3, 60, 200]), (2e7, 4, [1e-2, .8, 3, 1e4]), (3e7, .3, [2e-4, 1]), (21, 1e6, [.1, 1, 9]),
]:
    for x in map(f, xs):
        r = m.mpf(d1) * m.mpf(x) / m.mpf(d2)
        with m.workdps(400):  # (1 - p keeps 60 digits of a p next to 1)
            p, q = beta_pq(m.mpf(d1) / 2, m.mpf(d2) / 2, r / (1 + r), 1 / (1 + r), .1)
        put("f_cdf", [x, f(d1), f(d2)], p)
        put("f_sf", [x, f(d1), f(d2)], q)
for z in [5.3, 17.77, 29.123, 36.61]:  # z^2 is rounded
    put("norm_sf", [z], m.erfc(m.mpf(z) / m.sqrt(2)) / 2)
for c, df in [(1470, 19.9), (1405.5, 17.3), (1300, 2)]:  # e^-x is below the floats or among the last of them
    put("chi2_sf", [f(c), f(df)], gamma_pq(m.mpf(df) / 2, m.mpf(c) / 2)[1])
for df in [1e-8, 1e-4]:
    for c in [1e-6, .5, 1.99, 2.01, 30, 900]:
        p, q = gamma_pq(m.mpf(df) / 2, m.mpf(c) / 2)
        put("chi2_cdf", [c, df], p)
        put("chi2_sf", [c, df], q)
for x in [1e-9, .01, .3, .5, 1, 1.4, 2, 2.6, 7.7, 9.99, 10, 33.3, 1e4, 1e10]:
    v = m.loggamma(m.mpf(x))
    if v:
        print("ln_gamma", repr(f(x)), m.nstr(v, 25, min_fixed=0, max_fixed=0))
