"""The 20-point Gauss-Legendre rule of lib/_sage_ec.py (_GAUSS20), computed
from its definition.

The rule integrates every polynomial of degree at most 39 over [-1, 1]
exactly. Its nodes are the roots of the Legendre polynomial

    P(x) = 1/(2^n n!) d^n/dx^n (x^2 - 1)^n,   n = 20,

and the weight of a node is the integral over [-1, 1] of the polynomial of
degree n - 1 that is 1 at that node and 0 at the others. All of it is done in
rational arithmetic: each root is bisected to 2^-200, and only the last step
rounds to a double. The rule is symmetric, so the table has the positive
nodes, largest first, each with its weight.

    python3 scripts/gen-gauss-legendre.py           print the table
    python3 scripts/gen-gauss-legendre.py --check   fail if lib/_sage_ec.py has another one
"""
import ast
import sys
from fractions import Fraction
from math import comb
from pathlib import Path

N = 20
BITS = 200


def legendre(n):
    """The coefficients of P, constant first, times a constant."""
    c = [0] * (2 * n + 1)
    for k in range(n + 1):
        c[2 * k] = (-1) ** (n - k) * comb(n, k)
    for _ in range(n):
        c = [i * a for i, a in enumerate(c)][1:]
    return c


def value(c, x):
    r = Fraction(0)
    for a in reversed(c):
        r = r * x + a
    return r


def positive_roots(c, n):
    """The n/2 positive roots (n even), largest first, each to 2^-BITS."""
    grid = 16
    while True:  # (all roots are simple and in (-1, 1): refine until each has its own cell)
        at = [value(c, Fraction(i, grid)) for i in range(grid + 1)]
        cells = [i for i in range(grid) if at[i] * at[i + 1] < 0]
        if len(cells) == n // 2:
            break
        grid *= 2
    roots = []
    for i in reversed(cells):
        lo, hi, sign = Fraction(i, grid), Fraction(i + 1, grid), at[i] > 0
        while hi - lo > Fraction(1, 2 ** BITS):
            mid = (lo + hi) / 2
            if (value(c, mid) > 0) == sign:
                lo = mid
            else:
                hi = mid
        roots.append((lo + hi) / 2)
    return roots


def weight(x, others):
    """The integral over [-1, 1] of the product of (t - y)/(x - y), y in others."""
    p, scale = [Fraction(1)], Fraction(1)
    for y in others:
        p = [(p[i - 1] if i else 0) - (y * p[i] if i < len(p) else 0) for i in range(len(p) + 1)]
        scale *= x - y
    return sum(2 * a / (i + 1) for i, a in enumerate(p) if i % 2 == 0) / scale


def table(n=N):
    roots = positive_roots(legendre(n), n)
    nodes = roots + [-x for x in roots]
    return tuple((float(x), float(weight(x, [y for y in nodes if y != x]))) for x in roots)


def main():
    rule = table()
    if sys.argv[1:] == ["--check"]:
        source = Path(__file__).parent.parent / "lib" / "_sage_ec.py"
        for node in ast.parse(source.read_text()).body:
            if isinstance(node, ast.Assign) and getattr(node.targets[0], "id", None) == "_GAUSS20":
                if ast.literal_eval(node.value) == rule:
                    return print("lib/_sage_ec.py has the rule")
        sys.exit("lib/_sage_ec.py: _GAUSS20 is not the rule; run python3 scripts/gen-gauss-legendre.py")
    print("_GAUSS20 = (")
    for x, w in rule:
        print("    (%r, %r)," % (x, w))
    print(")")


if __name__ == "__main__":
    main()
