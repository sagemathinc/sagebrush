"""The seeded families of real (a, b, c, x), one 4 x n array NAME.npy each, in the current directory."""
import sys
import numpy as np

SEED = 91429


def families(n):
    rng = np.random.default_rng(SEED)
    u = lambda lo, hi: rng.uniform(lo, hi, n)
    ten = lambda lo, hi: 10.0 ** u(lo, hi)
    sign = lambda: rng.choice([-1.0, 1.0], n)
    whole = lambda lo, hi: rng.integers(lo, hi + 1, n).astype(float)
    box = lambda r=10: [u(-r, r), u(-r, r), u(-r, r)]
    near = lambda: sign() * 10.0 ** -whole(1, 15)
    short = lambda r=10: np.round(u(-r, r) * 1024) / 1024
    f = {}
    f["box"] = [*box(), u(-1, 1)]
    f["speed"] = [*box(5), u(-0.9, 0.9)]
    f["far"] = [*box(), u(-50, -1)]
    f["near1"] = [*box(), 1 - ten(-15, -0.5)]
    f["near-1"] = [*box(), -1 + sign() * ten(-15, -1)]
    f["half"] = [*box(), 0.5 + sign() * ten(-15, -1.3)]
    a, b, m = short(), short(), whole(-8, 8)
    f["s-integer"] = [a, b, a + b + m, 1 - ten(-12, -0.3)]
    a, b, m = u(-10, 10), u(-10, 10), whole(-8, 8)
    f["s-near"] = [a, b, a + b + m + near(), 1 - ten(-12, -0.3)]
    a, m = short(), whole(-8, 8)
    f["ab-integer"] = [a, a + m, u(-10, 10), -ten(0, 6)]
    a, m = u(-10, 10), whole(-8, 8)
    f["ab-near"] = [a, a + m + near(), u(-10, 10), -ten(0, 6)]
    f["poly"] = [-whole(1, 200), u(-10, 10), u(-10, 10), u(-1, 1)]
    f["poly-out"] = [-whole(1, 200), u(-10, 10), u(-10, 10), sign() * ten(0, 2)]
    f["large"] = [sign() * ten(0, 3), sign() * ten(0, 3), sign() * ten(0, 3), u(-1, 1)]
    f["large-far"] = [sign() * ten(0, 3), sign() * ten(0, 3), sign() * ten(0, 3), -ten(0, 2)]
    f["c-pole"] = [u(-10, 10), u(-10, 10), -whole(0, 10) + near(), u(-3, 1)]
    f["x-extreme"] = [*box(), np.where(rng.random(n) < 0.5, -ten(6, 300), sign() * ten(-300, -3))]
    t = u(-1, 1)
    k = np.arange(n) % 8
    h, one = np.full(n, 0.5), np.ones(n)
    p, deg = u(-10, 10), whole(0, 60)
    f["elementary"] = [
        np.choose(k, [one, h, h, p, -deg, h, -h, one]),
        np.choose(k, [one, h, one, p + 0.75, deg + 1, h, h, one]),
        np.choose(k, [2 * one, 1.5 * one, 1.5 * one, p + 0.75, one, one, one, 1.5 * one]),
        np.choose(k, [t, t * t, -t * t, t, (1 - t) / 2, t, t, t * t])]
    # large negative parameters, integers and half-integers: judged by plain relative error like the rest, though the
    # condition numbers can be huge
    any_x = lambda: np.where(rng.random(n) < 0.5, u(-1, 1), -ten(-1, 3))
    halves = lambda r: whole(-2 * r, 2 * r) / 2
    f["halves"] = [halves(12), halves(12), halves(12), any_x()]
    f["halves-80"] = [halves(80), halves(80), halves(80), any_x()]
    f["tenths"] = [whole(-100, 100) / 10, whole(-100, 100) / 10, whole(-100, 100) / 10,
                   np.where(rng.random(n) < 0.5, whole(-99, 99) / 100, -whole(1, 500) / 10)]
    f["neg-abc"] = [u(-400, -10), u(-400, -10), u(-400, -10), any_x()]
    a = u(-400, -10)
    f["neg-near"] = [a, a + u(-20, 20), a + u(-20, 20), any_x()]
    f["neg-c"] = [u(-50, 50), u(-50, 50), u(-400, -10), any_x()]
    a = -whole(10, 400)
    f["int-ab"] = [a, -whole(1, 400), a - whole(1, 20), any_x()]
    a = -whole(10, 400)
    f["int-ab-c"] = [a, -whole(1, 400), a + whole(-20, 20) + 0.5, any_x()]
    f["rising"] = [ten(2, 3), u(-350, -20), u(-5, 5), u(-0.9, 0.9)]
    return f


if __name__ == "__main__":
    n = int(sys.argv[1]) if len(sys.argv) > 1 else 2000
    for name, cols in families(n).items():
        np.save(name + ".npy", np.array(cols, dtype=float))
