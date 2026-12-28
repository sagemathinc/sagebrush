"""Writes tests/nodes.txt: single Gauss-Legendre nodes and weights of rules too large to compute whole.

    python3 tests/nodes.py > tests/nodes.txt        (minutes; one line a node: n, k, z, weight)

Integers of BITS bits after the point.  Independent of src/: the start is McMahon's expansion of a Bessel zero for the
angle, Newton's method runs on Legendre's recurrence in these integers, and the weight is 2 (1 - z^2)/(n P_(n-1)(z))^2.  Checked
is that P_n changes its sign within 2^-150 of the node; that it is the k-th one follows from the start, which is much nearer to it
than half the distance of two nodes."""
import math
import sys
from fractions import Fraction
from multiprocessing import Pool

BITS = 320
ONE = 1 << BITS


def legendre(n, x):
    p, q = x, ONE
    for k in range(2, n + 1):
        t = x * p >> BITS
        p, q = t + (t - q) * (k - 1) // k, p
    return p, q


def node(job):
    n, k = job
    b = (k + 0.75) * math.pi
    j = b + 1 / (8 * b) - 124 / (3 * (8 * b) ** 3) + 120928 / (15 * (8 * b) ** 5)  # zero k + 1 of J_0
    half = j / (n + 0.5) / 2
    # cos(2 h) = 1 - 2 sin(h)^2, so that nothing is lost next to 1
    x = ONE - 2 * int(Fraction(math.sin(half)) ** 2 * ONE)
    if 2 * k + 1 == n:
        x = 0
    for _ in range(9):
        p, q = legendre(n, x)
        if x == 0 and n % 2:
            break
        step = p * (ONE - (x * x >> BITS)) // (n * (q - (x * p >> BITS)))
        x -= step
        if abs(step) < 1 << BITS - 90:  # the next error is below its square times n^2
            break
    p, q = legendre(n, x)
    e = 1 << BITS - 150
    if x:
        assert (legendre(n, x - e)[0] < 0) != (legendre(n, x + e)[0] < 0), job
    s2 = ONE - (x * x >> BITS)
    w = Fraction(2 * s2 * ONE, (n * q) ** 2)
    return "%d %d %r %r" % (n, k, float(Fraction(x, ONE)), float(w))


if __name__ == "__main__":
    jobs = [(n, k) for n in (4097, 10001, 100000) for k in (0, 1, 7, n // 5, (n - 1) // 2)]
    jobs += [(1000000, 0), (1000000, 499999), (1 << 24, 0)]
    if len(sys.argv) > 1:
        jobs = [j for j in jobs if j[0] <= int(sys.argv[1])]
    with Pool(2) as pool:
        for line in pool.imap(node, jobs):
            print(line, flush=True)
