"""tests/gamma_late_reference.txt: ln Gamma(a, z) by mpmath, where the terms of Legendre's continued fraction fall below
a double's rounding, rise again and only then fall for good (|z| >= |a|, arg a near half of arg z).

    python3 gen/gamma_late_reference.py > tests/gamma_late_reference.txt

Gamma(a, z) = Gamma(a) - gamma(a, z), the latter by its series (DLMF 8.7.1), with enough digits for the cancellation.
"""

import math
import random

import mpmath as mp


def ln_gamma_inc(a, z):
    a, z = mp.mpc(*a), mp.mpc(*z)
    mp.mp.dps = 60 + int(0.9 * abs(z))
    term = total = 1 / a
    k = 0
    while k < abs(z) or abs(term) > mp.mpf(10) ** (5 - mp.mp.dps) * abs(total):
        k += 1
        term *= z / (a + k)
        total += term
    return mp.log(mp.gamma(a) - total * mp.exp(a * mp.log(z) - z))


# the first ones are where one pass that stops at the first small term was furthest off (3e-4 to 7e-9)
points = [(186.12, 334.77, 46.95, 381.73), (146.55, 189.06, 34.14, 236.98), (94.3, 114.66, 9.61, 152.02),
          (177.89, 284.53, 77.44, 336.7), (94.03, 313.95, 22.09, 328.32), (82.65, 85.93, 10.82, 120.49)]
rng = random.Random(1)
while len(points) < 60:
    m = 10 ** rng.uniform(0.5, 2.7)
    th = math.pi / 2 * (1 - 0.5 * rng.random() ** 2)
    ph = th * (0.5 + 0.9 * (rng.random() - 0.5))
    q = m * (1 + 0.5 * rng.random() ** 2) + (2 if m < 2 else 0)
    points.append(tuple(round(v, 2) for v in (m * math.cos(ph), m * math.sin(ph), q * math.cos(th), q * math.sin(th))))
for a_re, a_im, z_re, z_im in points:
    v = ln_gamma_inc((a_re, a_im), (z_re, z_im))
    print("late", a_re, a_im, z_re, z_im, mp.nstr(v.real, 25), mp.nstr(v.imag, 25))
