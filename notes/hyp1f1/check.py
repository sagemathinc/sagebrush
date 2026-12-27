"""Compare hyp1f1 and hyperu of the built runtime with python-flint's balls.

python3 notes/hyp1f1/check.py ROWS [SEED], from the repository root. Prints
raw relative errors, SciPy's for the same rows, and the refusals."""

import json
import math
import random
import subprocess
import sys
from fractions import Fraction
from multiprocessing import Pool

import numpy as np
import scipy.special
from flint import arb, ctx, fmpq

R = random.Random(int(sys.argv[2]) if len(sys.argv) > 2 else 5150)
U = R.uniform


def lu(a, b):
    return math.exp(U(math.log(a), math.log(b)))


def sg():
    return R.choice((-1, 1))


def nudge(v):
    k = R.random()
    if k < 0.3:
        return v
    if k < 0.6:
        for _ in range(R.randint(1, 4)):
            v = math.nextafter(v, sg() * math.inf)
        return v
    return v + sg() * lu(1e-15, 1e-2)


def rows(k, scale):
    s = sg if k == 'M' else (lambda: 1)
    F = [
        ('box10', 30000, lambda: (U(-10, 10), U(-10, 10), s() * U(0, 30))),
        ('box30', 30000, lambda: (U(-30, 30), U(-30, 30), s() * U(0, 100))),
        (
            'grid',
            15000,
            lambda: (R.randint(-60, 60) / 2, R.randint(-60, 60) / 2, s() * R.randint(1, 400) / 4),
        ),
        (
            'quarter',
            10000,
            lambda: (R.randint(-400, 400) / 4, R.randint(-400, 400) / 4, s() * R.randint(1, 1600) / 16),
        ),
        (
            'intint',
            10000,
            lambda: (
                float(-R.randint(0, 80)),
                float(R.randint(-100, 80)),
                s() * R.choice([0.01, 0.1, 0.25, 0.5, 1, 2, 3, 5, 7.5, 10, 20, 40, 80, lu(1e-6, 200)]),
            ),
        ),
        ('box100', 15000, lambda: (U(-100, 100), U(-100, 100), s() * lu(1e-3, 300))),
        (
            'nearint',
            15000,
            lambda: (nudge(R.randint(-40, 40)), nudge(R.randint(-40, 40)), s() * lu(1e-4, 200)),
        ),
        ('neara', 10000, lambda: (nudge(R.randint(-60, 20)), U(-60, 60), s() * lu(1e-2, 300))),
        ('nearb', 10000, lambda: (U(-40, 40), nudge(R.randint(-60, 60)), s() * lu(1e-6, 100))),
        (
            'neardiff',
            10000,
            lambda: (lambda a: (a, nudge(a + R.randint(-40, 40)), s() * lu(1e-3, 300)))(U(-50, 50)),
        ),
        ('b<<0', 15000, lambda: (U(-60, 60), -lu(20, 2000), s() * lu(0.1, 2000))),
        ('b<<0 near', 5000, lambda: (U(-60, 60), nudge(float(-R.randint(20, 600))), s() * lu(0.1, 600))),
        ('wide', 10000, lambda: (sg() * lu(1, 1e4), sg() * lu(1, 1e4), s() * lu(1e-3, 1e4))),
        ('a<<0', 6000, lambda: (-lu(50, 1e4), U(-20, 50), s() * lu(0.01, 1e4))),
        ('a>>0', 6000, lambda: (lu(50, 1e4), U(-20, 50), s() * lu(0.01, 1e4))),
        ('tiny x', 6000, lambda: (U(-30, 30), U(-30, 30), s() * lu(1e-307, 1e-2))),
        ('tiny a', 2000, lambda: (sg() * lu(1e-320, 1e-2), U(-30, 60), s() * lu(1e-6, 200))),
        ('tiny b', 2000, lambda: (U(-30, 30), sg() * lu(1e-320, 1e-2), s() * lu(1e-6, 200))),
        ('x large', 7000, lambda: (U(-60, 60), U(-60, 60), s() * lu(20, 1e6))),
        (
            'turning',
            4000,
            lambda: (lambda a, b: (a, b, abs(2 * b - 4 * a) * U(0.5, 1.5)))(-lu(1, 1000), U(0.1, 200)),
        ),
    ]
    if k == 'U':
        F += [('flip', 2000, lambda: (lambda a: (a, a + U(-3, 3), lu(1e-3, 100)))(-lu(1, 300)))]
    else:
        F += [('kummer', 2000, lambda: (lambda b: (b + U(-60, 60), b, -lu(1, 3000)))(U(0.1, 400)))]
    out = [(n, *map(float, f())) for n, c, f in F for _ in range(round(c * scale))]
    return [r for r in out if r[3] and all(map(math.isfinite, r[1:]))]


def reference(row):
    k, a, b, x = row

    def pole(v):
        return v <= 0 and v == int(v)

    if k == 'M' and pole(b) or k == 'M' and pole(a) and abs(a) < 400:
        if pole(b) and not (pole(a) and b <= a):
            return 'inf'
        s = t = Fraction(1)
        for j in range(int(-a)):
            t = t * (Fraction(a) + j) * Fraction(x) / ((Fraction(b) + j) * (j + 1))
            s += t
        ctx.prec = 200
        return arb(fmpq(s.numerator, s.denominator)).str(30, radius=False)
    ctx.prec = 200
    while ctx.prec <= 60000:
        z = arb(x)
        y = z.hypgeom_1f1(arb(a), arb(b)) if k == 'M' else z.hypgeom_u(arb(a), arb(b))
        if y.is_finite() and (y.is_zero() or y.rel_accuracy_bits() > 100):
            return y.str(30, radius=False)
        ctx.prec *= 2
    return None


def error(y, ref):
    top = Fraction(sys.float_info.max)
    if ref == 'inf':
        return 0.0 if y == math.inf else math.inf
    t = Fraction(ref)
    if math.isnan(y):
        return math.nan
    if abs(t) > top:
        return 0.0 if y == (math.inf if t > 0 else -math.inf) else math.inf
    if math.isinf(y):
        return math.inf
    d = abs(Fraction(y) - t)
    if d <= Fraction(2) ** -1074:
        return 0.0
    return min(1e300, d / abs(t)) if t else math.inf


KERNEL = """
const K = require("./dist/src/runtime/hyp1f1"), r = JSON.parse(require("fs").readFileSync(0, "utf8"));
console.log(JSON.stringify(r.map(([k, a, b, x]) => String((k === "M" ? K.hyp1f1 : K.hyperu)(a, b, x)))));
"""

if __name__ == '__main__':
    for k in 'MU':
        z = [(k, *r[1:]) for r in rows(k, int(sys.argv[1]) / 220000)]
        with Pool() as pool:
            ref = pool.map(reference, z, chunksize=16)
        out = json.loads(
            subprocess.run(
                ['node', '-e', KERNEL], input=json.dumps(z), capture_output=True, text=True, check=True
            ).stdout
        )
        with np.errstate(all='ignore'):
            sp = (scipy.special.hyp1f1 if k == 'M' else scipy.special.hyperu)(*np.array([r[1:] for r in z]).T)
        known = [i for i, r in enumerate(ref) if r is not None]
        for name, y in ('Sagebrush', [float(v) for v in out]), ('SciPy', sp.tolist()):
            e = [(error(y[i], ref[i]), i) for i in known]
            nan = [i for v, i in e if v != v]
            e = sorted((float(v), i) for v, i in e if v == v)
            print(
                k,
                name,
                len(known),
                'rows, median %.1e, 99%% %.1e, max %.1e,'
                % (e[len(e) // 2][0], e[len(e) * 99 // 100][0], e[-1][0]),
                ', '.join('%d above %g' % (sum(v > t for v, _ in e), t) for t in (1e-13, 1e-10, 1e-8)),
                ', NaN or refused',
                len(nan),
            )
            if name == 'Sagebrush':
                for i in [e[-1][1], *nan]:
                    print('  ', *z[i], 'reference', ref[i], 'here', out[i])
