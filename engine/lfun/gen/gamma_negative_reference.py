"""Generate tests/gamma_negative_reference.txt: Gamma(a, z) for Re a < 0 by mpmath at 60 digits.

    python3 -I engine/lfun/gen/gamma_negative_reference.py > engine/lfun/tests/gamma_negative_reference.txt

Codex EN09 F2: with Re a < 0 the series Gamma(a) - gamma(a, z) cancelled far beyond what the switch to
the continued fraction was measured for (at Re a = 1/2). These points cover -150 < Re a < 0 and
|Im a| < 60, away from the poles of Gamma(a) (|a + m| > 1/4), with z = r e^(i theta), Re z >= 0, and
r from 0.05 |a| to 3 |a|; plus the audit's witness Gamma(-40 - 5i, 30i). Each line gives the inputs as
shortest round-trip decimals and a logarithm of the value (any branch: the test compares
exponentials); the test measures the error against |Gamma(a, z)| itself.
"""
import cmath
import math
import random

import mpmath

mpmath.mp.dps = 60
random.seed(20261129)


def emit(a, z):
    v = mpmath.gammainc(mpmath.mpc(a.real, a.imag), mpmath.mpc(z.real, z.imag))
    lv = mpmath.log(v)
    print("neg", repr(a.real), repr(a.imag), repr(z.real), repr(z.imag), mpmath.nstr(lv.real, 25), mpmath.nstr(lv.imag, 25))


print("# Gamma(a, z) for Re a < 0 by mpmath %s at 60 digits: neg a_re a_im z_re z_im ln_re ln_im" % mpmath.__version__)
emit(complex(-40.0, -5.0), complex(0.0, 30.0))
n = 0
while n < 400:
    re = -random.choice([0.3, 1, 3, 10, 30, 100]) * random.uniform(0.5, 1.5)
    a = complex(re, random.uniform(-60, 60))
    if abs(a + round(-a.real)) <= 0.25:
        continue
    r = abs(a) * 10 ** random.uniform(-1.3, 0.5)
    th = random.uniform(-math.pi / 2, math.pi / 2)
    z = r * cmath.exp(1j * th)
    if z.real < 0:
        z = complex(0.0, z.imag)
    emit(complex(float(f"{a.real:.6g}"), float(f"{a.imag:.6g}")), complex(float(f"{z.real:.6g}"), float(f"{z.imag:.6g}")))
    n += 1
