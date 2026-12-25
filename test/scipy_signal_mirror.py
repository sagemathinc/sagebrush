"""The symmetric IIR filters where SciPy 1.18.1 is wrong.

Run with "record" (CPython with SciPy 1.18.1 and mpmath), it writes scipy_signal_mirror.out:
- symiirorder1 rows are SciPy's own values for a contiguous copy of the signal, its first sum cut
  at the caller's precision as always. SciPy's values for the strided signal itself depend on
  memory outside it.
- symiirorder2 and cspline2d rows are the definition: the filter run over the signal mirrored at
  both ends, in 70-digit arithmetic.
Without an argument, it prints the library's values for the signals as written."""
import sys
import numpy as np


def exact2(x, r, omega):
    """The filter forward, then backward, from the periodic state of the mirrored signal."""
    from mpmath import mp, mpf
    mp.dps = 70
    r = mpf(float(r))
    # (the double nearest pi stands for pi: the C code compares with it)
    w = mp.pi if float(omega) == np.pi else mpf(float(omega))
    a2, a3 = 2 * r * mp.cos(w), -r * r
    c = 1 - a2 - a3
    e = [mpf(float(v)) for v in x]
    e = e + e[::-1]

    def run(e, p, q, c):
        out = []
        for v in e:
            p, q = c * v + a2 * p + a3 * q, p
            out.append(p)
        return p, q, out

    for _ in range(2):
        if any(mp.isnan(v) for v in e):
            return np.full(len(x), np.nan)
        # state -> A state + b over one period; its fixed point
        b0, b1, _ = run(e, mpf(0), mpf(0), c)
        p0, p1, _ = run(e, mpf(1), mpf(0), mpf(0))
        q0, q1, _ = run(e, mpf(0), mpf(1), mpf(0))
        det = (1 - p0) * (1 - q1) - q0 * p1
        p, q = ((1 - q1) * b0 + q0 * b1) / det, ((1 - p0) * b1 + p1 * b0) / det
        e = run(e, p, q, c)[2][::-1]
    return np.array([float(v) for v in e[: len(x)]])


if sys.argv[1:] == ["record"]:
    from scipy.signal import symiirorder1

    def order1(x, *args):
        return symiirorder1(np.array(x, order="C"), *args)

    def order2(x, r, omega, precision=None):
        return np.array([exact2(v, r, omega) for v in np.atleast_2d(x)]).reshape(x.shape).astype(x.dtype)

    def spline2(x, lamb):
        from scipy.signal._spline_filters import compute_root_from_lambda
        r, w = compute_root_from_lambda(lamb)
        return order2(order2(x, r, w).T, r, w).T
else:
    from scipy.signal import symiirorder1 as order1, symiirorder2 as order2, cspline2d as spline2

base = np.arange(32.)
noise = np.array([(k * k * 37 + 11 * k) % 101 / 8 - 6 for k in range(400)])
rows = [
    "order1(base[::2], 1., .5, .125)",
    "order1(base[::-1], 1., .5, 1e-9)",
    "order1(base.reshape(16, 2).T, 1., .5, .125)",
    "order1(np.asfortranarray(base.reshape(2, 16)), 2., .25, 1e-6)",
    "order2(np.arange(50.), .5, np.pi)",
    "order2(np.arange(50.), .5, 0.)",
    "order2(np.arange(50.), .5, 1.)",
    "order2(np.arange(50., dtype='f4'), .5, 1.)",
    "order2(np.arange(32.), .5, 1., .01)",
    "order2(np.ones(320, 'f4'), .95, 3.1)",
    "order2(noise, .9, np.pi)[[0, 1, 200, -2, -1]]",
    "order2(noise, .9, .3)[[0, 1, 200, -2, -1]]",
    "order2(noise.astype('f4'), .9, .3)[[0, 1, 200, -2, -1]]",
    "order2(noise, .9, 3.141592)[[0, 1, 200, -2, -1]]",
    "order2(np.arange(1., 6.), 0., 1.)",
    "order2(np.r_[1., 2., np.nan, np.arange(20.)], .1, 1.)[-3:]",
    "order2(noise, .95, 1e6, 1e-6)[[0, 1, 200, -2, -1]]",
    "order2(noise, .99, 1., 1.)[[0, 1, 200, -2, -1]]",
    "order2(noise[:60].reshape(2, 30), -.3, .7)[:, [0, 1, -2, -1]]",
    # Poles next to 1 and -1, where 1 - 2 r cos(omega) + r**2 cancels
    "order2(np.ones(5, 'f4'), .9999999925, 0.)",
    "order2(np.ones(5), 1 - 1e-12, 0., 1.)",
    "order2(np.ones(5), -1 + 1e-12, np.pi, 1.)",
    "order2(np.ones(40), 1 - 1e-7, 1e-7, 1.)[[0, 20, -1]]",
    "order2(np.arange(300.), .9999999925, 0., 1.)[[0, 1, 150, -2, -1]]",
    "order2(noise, 1 - 1e-6, 1e-6, 1.)[[0, 1, 200, -2, -1]]",
    "order2(noise, 1 - 1e-6, 1e-3, 1.)[[0, 1, 200, -2, -1]]",
    "order2(noise, .95, 3.1, 1.)[[0, 1, 200, -2, -1]]",
    "order2(noise, -.95, 1e-6, 1.)[[0, 1, 200, -2, -1]]",
    "order2(noise, -1 + 1e-6, np.pi - 1e-6, 1.)[[0, 1, 200, -2, -1]]",
    "spline2(np.arange(400.).reshape(20, 20), 1.)[:2, :3]",
    "spline2(np.arange(1024.).reshape(32, 32), 1.)[-2:, -3:]",
]
for expression in rows:
    y = eval(expression)
    digits = 5 if y.dtype == np.float32 else 9
    print(">>>", expression, y.dtype, y.shape)
    print(" ".join("%.*e" % (digits, v) for v in y.ravel().tolist()))
