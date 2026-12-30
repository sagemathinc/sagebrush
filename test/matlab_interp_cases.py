"""Tests of lib/_matlab_interp.py."""

import math
import random
import sys
import time
from fractions import Fraction as F

from _matlab_interp import linear, ppval

nan = float('nan')
inf = float('inf')
U = F(1, 2 ** 53)
TINY = F(1, 2 ** 1074)
MAX = sys.float_info.max
rng = random.Random(20261227)


def same(a, b):
    if isinstance(a, (list, tuple)):
        return len(a) == len(b) and all(same(p, q) for p, q in zip(a, b))
    if isinstance(a, complex) or isinstance(b, complex):
        return (isinstance(a, complex) and isinstance(b, complex)
                and same(a.real, b.real) and same(a.imag, b.imag))
    return a == b or (a != a and b != b)


def expect(got, want):
    assert same(got, want), (got, want)


def refuses(f, *args):
    try:
        f(*args)
    except ValueError as e:
        assert str(e)
        return
    raise AssertionError(('not refused', args))


def exact_line(x, v, q):
    """(exact value, error scale |a| + |s||b-a|) for sorted x, q not a sample."""
    if q < x[0]:
        i, j = 0, 1
    elif q > x[-1]:
        i, j = len(x) - 1, len(x) - 2
    else:
        i = max(k for k in range(len(x)) if x[k] <= q)
        j = i + 1
        if abs(v[i]) > abs(v[j]):
            i, j = j, i
    s = (F(q) - F(x[i])) / (F(x[j]) - F(x[i]))
    rise = s * (F(v[j]) - F(v[i]))
    return F(v[i]) + rise, abs(F(v[i])) + abs(rise)


def test_page_examples_linear():
    x, v, xq = [1, 2, 3, 4, 5], [12, 16, 31, 10, 6], [0, 0.5, 1.5, 5.5, 6]
    expect(linear(x, [v], xq, None), [[nan, nan, 14, nan, nan]])
    expect(linear(x, [v], xq, 'extrap'), [[8, 10, 14, 4, 2]])
    # The page's constant 27 (shown there with "pchip"; only the outside applies).
    x = [-3, -2, -1, 0, 1, 2, 3]
    got = linear(x, [[3 * t * t for t in x]], [-4, -2.5, -0.5, 0.5, 2.5, 4], 27)
    expect(got, [[27, 19.5, 1.5, 1.5, 19.5, 27]])
    # The page's inputs without printed output, against exact arithmetic.
    v = [0, 1.41, 2, 1.41, 0, -1.41, -2, -1.41, 0]
    got = linear(range(1, 10), [v], [k + 0.5 for k in range(1, 9)], None)[0]
    for k in range(8):
        assert abs(got[k] - (v[k] + v[k + 1]) / 2) < 1e-15
    x = list(range(1, 11))
    v = [complex(5 * t, t * t) for t in x]
    xq = [1 + k / 4 for k in range(37)]
    for q, y in zip(xq, linear(x, [v], xq, None)[0]):
        k = min(int(q), 9)
        assert abs(y - complex(5 * q, k * k + (q - k) * (2 * k + 1))) < 1e-13


def test_linear_random():
    worst = F(0)
    for trial in range(400):
        n = rng.randint(2, 9)
        spread = rng.choice([1, 40, 300])
        number = lambda: rng.uniform(-1, 1) * 10.0 ** rng.randint(-spread, spread)
        x = sorted({number() for _ in range(n + 2)})
        if len(x) < 2:
            continue
        columns = [[number() for _ in x] for _ in range(2)]
        xq = [number() for _ in range(6)]
        for _ in range(6):
            k = rng.randrange(len(x) - 1)
            xq.append(rng.uniform(x[k], x[k + 1]))
        xq += x
        shuffled = list(range(len(x)))
        rng.shuffle(shuffled)
        got = linear([x[i] for i in shuffled],
                     [[c[i] for i in shuffled] for c in columns], xq, 'extrap')
        expect(got, linear(x, columns, xq, 'extrap'))
        for c, ys in zip(columns, got):
            for q, y in zip(xq, ys):
                if q in x:
                    assert y == c[x.index(q)]
                    continue
                true, scale = exact_line(x, c, q)
                if abs(true) >= F(MAX) * (1 - 8 * U):
                    assert abs(y) > MAX / 2 and (y > 0) == (true > 0)
                    continue
                error = max(abs(F(y) - true) - 2 * TINY, F(0))
                assert error <= F(601, 100) * U * scale, (x, c, q, y)
                worst = max(worst, error / U / scale if scale else F(0))
    print('  linear: worst error', round(float(worst), 2), 'u (bound 6)')


def test_linear_monotone():
    for trial in range(600):
        x0 = rng.uniform(-2, 2)
        x1 = x0 + 10.0 ** rng.uniform(-14, 1)
        v0 = rng.uniform(-2, 2)
        v1 = rng.choice([rng.uniform(-2, 2), -v0 * (1 + 3 * 2.0 ** -52),
                         v0 * (1 + rng.randint(1, 5) * 2.0 ** -52)])
        qs = {x0, x1}
        for base in (x0, x1, (x0 + x1) / 2, rng.uniform(x0, x1)):
            up = down = base
            for _ in range(8):
                up, down = math.nextafter(up, inf), math.nextafter(down, -inf)
                qs |= {up, down}
        qs = sorted(qs)
        ys = linear([x0, x1], [[v0, v1]], qs, 'extrap')[0]
        if v0 > v1:
            ys = [-y for y in ys]
        assert all(p <= q for p, q in zip(ys, ys[1:])), (x0, x1, v0, v1)
    # Across the change to separate exponents (subnormal ratio).
    qs = [2.0 ** -40 * (1 + k / 50) for k in range(-40, 60)]
    ys = linear([0.0, 2.0 ** 982], [[0.0, 2.0 ** 1000]], qs, None)[0]
    assert all(p < q for p, q in zip(ys, ys[1:]))
    expect(linear([1, 2], [[0.1, 0.1]], [1.1, 1.7, 9], 'extrap'), [[0.1] * 3])


def test_linear_extremes():
    # Every difference too large; then the product, but not the sum.
    for x, v, qs in [([-MAX, MAX], [-MAX, MAX], [0.0, MAX / 2, -MAX / 3, 1.0]),
                     ([0.0, 1.0], [-MAX, MAX], [0.5, 0.75, 0.1]),
                     ([0.0, 1.0], [MAX, 0.0], [1.5, 1.9]),
                     ([0.0, 1.0], [MAX, -MAX / 2], [1.25])]:
        for q, y in zip(qs, linear(x, [v], qs, 'extrap')[0]):
            true, scale = exact_line(x, v, q)
            assert abs(F(y) - true) <= F(601, 100) * U * scale, (x, v, q, y)
    expect(linear([0, 2.0 ** -1074], [[0, 2.0 ** -1040]], [1.0], 'extrap'), [[2.0 ** 34]])
    expect(linear([0, 1], [[0, MAX]], [3.0, -3.0], 'extrap'), [[inf, -inf]])
    # Subnormal ratio, ordinary result.
    y = linear([0, 1e308], [[0, 1e308]], [1e-15], None)[0][0]
    assert abs(y - 1e-15) < 1e-30


def test_linear_special_values():
    x = [0, 1, 2, 3, 4]
    v = [1, inf, inf, -inf, nan]
    expect(linear(x, [v], [0, 0.5, 1, 1.5, 2, 2.5, 3, 3.5, 4], None),
           [[1, inf, inf, inf, inf, nan, -inf, nan, nan]])
    expect(linear(x, [v], [-1, 5], 'extrap'), [[-inf, nan]])
    expect(linear(x, [v], [nan, -1, inf, -inf], 7), [[nan, 7, 7, 7]])
    expect(linear(x, [v], [inf, -inf], None), [[nan, nan]])
    expect(linear([2, 1], [[1 + 2j, 3]], [1, 1.5, 0, nan], None),
           [[3 + 0j, 2 + 1j, complex(nan, 0), complex(nan, 0)]])
    expect(linear([2, 1], [[1 + 2j, 3], [5, 6]], [0], 4), [[4 + 0j], [4.0]])
    expect(linear([1, 2], [[inf + 0j, 1j]], [1.5], None), [[complex(inf, 0.5)]])
    expect(linear([1, 2], [], [1], None), [])
    expect(linear([1, 2], [[3, 4]], [], None), [[]])
    refuses(linear, [1], [[1]], [1], None)
    refuses(linear, [], [[]], [1], None)
    refuses(linear, [1, 2, 1], [[1, 2, 3]], [1], None)
    refuses(linear, [0.0, -0.0], [[1, 2]], [0], None)
    refuses(linear, [1, nan], [[1, 2]], [1], None)
    refuses(linear, [1, inf, inf], [[1, 2, 3]], [1], None)
    refuses(linear, [1, 2j], [[1, 2]], [1], None)
    refuses(linear, [1, 2], [[1, 2, 3]], [1], None)
    refuses(linear, [1, 2], [[1, 2]], [1j], None)
    refuses(linear, [1, 2], [[1, 2]], [1], 'other')
    refuses(linear, [1, 2], [[1, 2]], [1], 1j)


def test_page_examples_ppval():
    # The pages plot these; the values follow from the printed polynomials.
    breaks = [0, 4, 10, 15]
    coefs = [[0, 1, -1, 1, 1], [0, 0, 1, -2, 53], [-1, 6, 1, 4, 77]]
    f = [lambda h: h ** 3 - h ** 2 + h + 1,
         lambda h: h ** 2 - 2 * h + 53,
         lambda h: -h ** 4 + 6 * h ** 3 + h ** 2 + 4 * h + 77]
    for k in range(-20, 160):
        x = k / 8
        i = 0 if x < 4 else 1 if x < 10 else 2
        expect(ppval(breaks, coefs, 5, 1, [x]), [[f[i](x - breaks[i])]])
    cc, minus = [-1 / 4, 1, 0], [1 / 4, -1, 0]
    xs = [-8 + k / 8 for k in range(129)]
    got = ppval([-8, -4, 0, 4, 8], [cc, minus, cc, minus], 3, 1, xs)
    for x, y in zip(xs, got):
        i = min(int((x + 8) // 4), 3)
        h = x + 8 - 4 * i
        expect(y, [(-1) ** i * (h - h * h / 4)])
    # unmkpp page: x^2 + x + 1 on [0 3]
    expect(ppval([0, 3], [[1, 1, 1]], 3, 1, [-2, 0, 3, 5]), [[3], [1], [13], [31]])


def test_ppval_random():
    for trial in range(250):
        pieces, order = rng.randint(1, 5), rng.randint(1, 6)
        dims = rng.choice([1, 3, [2], [2, 3], [1, 2, 2]])
        size = math.prod(dims if isinstance(dims, list) else [dims])
        breaks = sorted(rng.sample(range(-50, 50), pieces + 1))
        breaks = [b + rng.random() for b in breaks]
        is_complex = trial % 3 == 0
        number = lambda: (complex(rng.gauss(0, 9), rng.gauss(0, 9)) if is_complex
                          else rng.gauss(0, 9))
        coefs = [[number() for _ in range(order)] for _ in range(pieces * size)]
        xq = breaks + [rng.uniform(-70, 70) for _ in range(6)]
        for x, ys in zip(xq, ppval(breaks, coefs, order, dims, xq)):
            i = max([k for k in range(pieces) if breaks[k] <= x], default=0)
            h = F(x) - F(breaks[i])
            assert len(ys) == size
            for j in range(size):
                row = coefs[i * size + j]
                parts = [(lambda c: complex(c).real, complex(ys[j]).real),
                         (lambda c: complex(c).imag, complex(ys[j]).imag)]
                for part, y in parts:
                    terms = [F(part(c)) * h ** (order - 1 - k)
                             for k, c in enumerate(row)]
                    # Horner 2(k-1) roundings, plus one per power of h.
                    bound = 3 * order * U * sum(abs(t) for t in terms)
                    assert abs(F(y) - sum(terms)) <= bound * F(101, 100)
                if x in breaks[:-1]:
                    assert ys[j] == row[-1]


def test_ppval_special_values():
    expect(ppval([0, 1, 2], [[1], [2], [3], [4]], 1, 2, [-9, 0, 1, 2, 9, nan]),
           [[1, 2], [1, 2], [3, 4], [3, 4], [3, 4], [nan, nan]])
    expect(ppval([0, 1], [[1j, 0], [1, 2]], 2, 2, [2, nan]),
           [[2j, 4 + 0j], [complex(nan, 0)] * 2])
    expect(ppval([0, inf], [[2, 1]], 2, 1, [5]), [[11]])
    expect(ppval([MAX, inf], [[0, 0, 7], [0, 2.0 ** -9, 0]], 3, 2, [-MAX]),
           [[7, -MAX / 256]])
    expect(ppval([0, 1], [[inf, 1]], 2, 1, [0, 1]), [[nan], [inf]])
    expect(ppval([0, 1], [[1]], 1, 1, []), [])
    refuses(ppval, [0], [], 1, 1, [0])
    refuses(ppval, [0, 0], [[1]], 1, 1, [0])
    refuses(ppval, [0, nan], [[1]], 1, 1, [0])
    refuses(ppval, [1, 0], [[1]], 1, 1, [0])
    refuses(ppval, [0, 1], [[1], [2]], 1, 1, [0])
    refuses(ppval, [0, 1], [[1, 2]], 1, 1, [0])
    refuses(ppval, [0, 1], [[1]], 0, 1, [0])
    refuses(ppval, [0, 1], [[1]], 1, 0, [0])
    refuses(ppval, [0, 1], [[1]], 1, -1, [0])
    refuses(ppval, [0, 1], [[1]], 1, 1, [1j])


def test_linear_infinite_points():
    # Infinite queries: slope of the end line, or its constant.
    ends = [-inf, inf]
    expect(linear([1, 2, 3], [[1, 2, 5], [5, 2, 1], [4, 4, 9], [1, 7, 7]],
                  ends, 'extrap'),
           [[-inf, inf], [inf, -inf], [4, inf], [-inf, 7]])
    expect(linear([1, 2], [[1, 1 + 2 ** -52]], ends, 'extrap'), [[-inf, inf]])
    expect(linear([1, 2], [[1 + 3j, 2 + 3j]], [inf], 'extrap'), [[complex(inf, 3)]])
    expect(linear([1, 2], [[1, nan], [inf, 1], [inf, inf]], ends, 'extrap'),
           [[nan, nan], [inf, -inf], [nan, nan]])
    expect(linear([1, 2], [[1, 2]], ends, None), [[nan, nan]])
    expect(linear([1, 2], [[1, 2]], ends, 7), [[7, 7]])
    # Infinite sample points.
    expect(linear([inf, 0, 1], [[9, 3, 5]], [0.5, 1, 2, MAX, inf, -1, -inf], 'extrap'),
           [[4, 5, 5, 5, 9, 1, -inf]])
    expect(linear([-inf, 0, 1], [[9, 3, 5]], [-inf, -MAX, 0, 2, inf], 'extrap'),
           [[9, 3, 3, 7, inf]])
    expect(linear([0, inf], [[3, 8]], [-inf, -1, 0, 1, inf], 'extrap'), [[3, 3, 3, 3, 8]])
    expect(linear([0, inf], [[3, 8]], [-inf, -1, 1], None), [[nan, nan, 3]])
    expect(linear([-inf, inf], [[3, 8], [4, 4]], [-inf, 0, inf], None),
           [[3, nan, 8], [4, 4, 4]])


def test_ppval_limits():
    ends = [-inf, inf]
    for row in ([2, 0, 1], [-2, 9, 1], [2, 1], [-3, 5], [0, 0, 7], [0, -1, 4],
                [0, 0], [1, 0, 0, 0], [0, 0, 2, 0, 0], [inf, 1], [1, -inf],
                [inf, 1, inf], [inf, inf, 0], [nan, 1], [1, nan], [0, inf]):
        got = ppval([0, 1], [row], len(row), 1, ends)
        # The limit agrees with the value far out.
        far = ppval([0, 1], [row], len(row), 1, [-1e300, 1e300])
        if any(c != 0 for c in row[:-1]):
            far = [[y * 1e300 for y in ys] for ys in far]
        expect(got, far)
    # First and last pieces differ; two components.
    expect(ppval([0, 1, 2], [[1, 0], [0, 5], [-1, 0], [0, 6]], 2, 2, ends),
           [[-inf, 5], [-inf, 6]])
    expect(ppval([0, 1], [[1 - 1j, 2], [0, 3j]], 2, 2, ends),
           [[complex(-inf, inf), 3j], [complex(inf, -inf), 3j]])


def test_ppval_breaks_and_dims():
    # Repeated breaks at the start, inside and at the end.
    for breaks, rows, xq, want in [
            ([0, 0, 1], [[1, 100], [1, 2]], [-1, 0, 1, inf], [1, 2, 3, inf]),
            ([0, 1, 1, 2], [[1, 0], [1, 100], [1, 5]], [0.5, 1, 2], [0.5, 5, 6]),
            ([0, 1, 1], [[1, 0], [1, 100]], [0.5, 1, 3, inf], [0.5, 1, 3, inf]),
            ([0, 0, 0, 1], [[1, 8], [1, 9], [1, 2]], [-1, 0], [1, 2]),
            ([0, inf, inf], [[1, 2], [1, 100]], [5, inf], [7, inf]),
            ([-inf, 0, inf], [[1, 2], [1, 3]], [-inf, -5, 0, 4, inf],
             [nan, nan, 3, 7, inf]),
            ([-inf, inf], [[1, 2]], [-inf, 0, inf], [nan] * 3)]:
        expect(ppval(breaks, rows, 2, 1, xq), [[y] for y in want])
    expect(ppval([0, 0, 1], [[1], [2], [3], [4]], 1, 2, [0]), [[3, 4]])
    refuses(ppval, [1, 1], [[1]], 1, 1, [1])
    for dims in (0, [], [2, 0]):
        expect(ppval([0, 1], [], 2, dims, [0, nan, inf]), [[], [], []])


def test_size():
    n = 100000
    x = list(range(n))
    rng.shuffle(x)
    q = [rng.uniform(0, n - 1) for _ in range(n)]
    begin = time.time()
    got = linear(x, [[2 * t for t in x]], q, None)[0]
    assert all(abs(y - 2 * t) < 1e-9 for t, y in zip(q, got))
    ys = ppval(list(range(n + 1)), [[1, k] for k in range(n)], 2, 1, q)
    assert all(abs(y[0] - t) < 1e-9 for t, y in zip(q, ys))
    took = time.time() - begin
    assert took < 20
    print('  100000 points and queries, both functions:', round(took, 2), 's')


for name, test in list(globals().items()):
    if name.startswith('test_'):
        test()
        print('ok', name)
