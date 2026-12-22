"""Nanoseconds per element of whole array calls, with the CLI or CPython."""
import time

import numpy as np
from scipy.special import hyp1f1, hyperu

FAMILIES = {'Mcentral': ((-10, 10), (.1, 10), (-10, 10)), 'Mleft': ((.1, 10), (.1, 20), (-500, -20)), 'Mright': ((.1, 10), (.1, 20), (20, 500)),
    'Mlarge': ((10, 200), (10, 200), (-50, 50)), 'Mosc': ((-60, -10), (.1, 5), (1, 60)), 'Mpoles': ((-5, 5), (-20, 0), (-10, 10)),
    'Ucentral': ((-5, 10), (-5, 10), (.01, 10)), 'Uright': ((-5, 10), (-5, 10), (10, 500)), 'Usmall': ((.1, 5), (-3, 5), (-8, -1))}
N = 200000
rng = np.random.default_rng(5)
for name, limits in FAMILIES.items():
    f = hyp1f1 if name[0] == 'M' else hyperu
    a, b, x = [rng.uniform(lo, hi, N) for lo, hi in limits]
    if name == 'Usmall':
        x = 10.**x
    f(a[:2000], b[:2000], x[:2000])
    times = []
    for _ in range(3):
        start = time.perf_counter()
        f(a, b, x)
        times.append(time.perf_counter() - start)
    print('%-9s %8.1f' % (name, min(times) / N * 1e9), flush=True)
