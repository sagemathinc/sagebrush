"""The Grundmann-Moeller rules have degree 2s + 1, in exact arithmetic, for every n and s that the crate takes (SPEC.md, "Proved", 2).

On barycentric coordinates a polynomial of degree <= d is homogeneous of degree d = 2s + 1, and rules and simplex are symmetric, so the
monomials with exponents a_0 >= a_1 >= .., a partition of d into at most n + 1 parts, are enough.  The sum of
prod (2 b_j + 1)^a_j over |b| = k is a coefficient of a product of power series, one for each j; the factor (d + n - 2i)^d of a level's
weight cancels against the points' denominators."""
from math import factorial as f


def allowed(n, s):
    d = 2 * s + 1
    return (d + n) ** d < 2 ** 128 and 4 ** s * f(d + n) // f(n) < 2 ** 128


def times(p, a, s):
    q = [(2 * b + 1) ** a for b in range(s + 1)]
    return [sum(p[j] * q[k - j] for j in range(k + 1)) for k in range(s + 1)]


def partitions(left, most, s, product, parts, moment):
    if left == 0:
        yield product, parts, moment
    for a in range(min(left, most), 0, -1):
        if parts < 23:
            yield from partitions(left - a, a, s, times(product, a, s), parts + 1, moment * f(a))


count = 0
for s in range(1, 13):
    d = 2 * s + 1
    ns = [n for n in range(1, 23) if allowed(n, s)]
    for product, parts, moment in partitions(d, d, s, [1] + [0] * s, 0, 1):
        for n in range(1, max(ns) + 1):
            if n + 1 > parts:
                product = times(product, 0, s)  # (one more coordinate, with exponent 0)
                parts += 1
            if n + 1 == parts and n in ns:
                # sum over the levels = moment, both times 4^s (n + d)! / n!
                rule = sum((-1) ** i * product[s - i] * (f(n + d) // f(d + n - i)) * (f(s) // f(i)) for i in range(s + 1))
                assert rule == 4 ** s * f(s) * moment, (n, s)
                count += 1
print(count, "identities hold")
