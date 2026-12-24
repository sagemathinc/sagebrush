# The sign of the NaN that //, % and divmod give, every call the same: V8 keeps it or not by how it holds the
# operands and by how far it has compiled the loop, so each case runs many times and counts the different answers.
import numpy as np
np.seterr(all='ignore')
inf, nan = np.inf, np.nan
values = [1.5, 3., 6., -6., 0., -0., inf, -inf, nan, -nan]
pairs = [(p, q) for p in values for q in values]
x = np.array([p for p, q in pairs])
y = np.array([q for p, q in pairs])
a = np.arange(1., 7.) * 1.5

def signs(r):
    return ''.join('.' if not n else '-' if s else '+' for s, n in zip(np.signbit(r).tolist(), np.isnan(r).tolist()))

cases = [
    ('inf by integers', lambda: divmod(np.full(6, inf), np.arange(1., 7.))),
    ('integers by 0', lambda: divmod(np.arange(6.), 0)),
    ('floats by 0', lambda: divmod(a, 0)),
    ('a % 0', lambda: (a % 0,)),
    ('zeros // 0', lambda: ((a * 0) // 0,)),
    ('scalars', lambda: divmod(np.float64(6.), 0) + divmod(np.float64(0.), 0) + divmod(np.float64(inf), 2)),
    ('0.0 // 0', lambda: (np.float64(0.) // 0,)),
    ('0.0 / 0', lambda: (np.float64(0.) / 0,)),
    ('every pair, %', lambda: (x % y,)),
    ('every pair', lambda: divmod(x, y)),
    ('every pair, float32', lambda: divmod(x.astype('f4'), y.astype('f4'))),
]
for name, f in cases:
    seen = {tuple(signs(np.atleast_1d(r)) for r in f()) for _ in range(1500)}
    print(name, len(seen), *sorted(seen)[0])
