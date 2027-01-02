"""A qr object made from the definition, for the tests of solve()."""
import math

from rill_stub import RList, chr_ as C, dbl as D, int_ as I
from test_cases import mat as columns


def qr(m, n, p, cols):
    """A qr object made from the definition: reflections I - u u'/u_1, u_1 kept apart (see BASIS Q1)."""
    a = [[float(e) for e in m[j * n:(j + 1) * n]] for j in range(p)]; aux = [0.0] * p
    for j in range(min(n - 1, p)):
        if not any(a[j][j:]): continue
        size = math.copysign(math.hypot(*a[j][j:]), a[j][j] or 1.0); u = [e / size for e in a[j][j:]]; u[0] += 1
        for c in a[j:]:
            f = math.fsum(x * y for x, y in zip(u, c[j:])) / u[0]; c[j:] = [e - f * g for e, g in zip(c[j:], u)]
        a[j][j + 1:] = u[1:]; aux[j] = u[0]
    if n <= p: aux[n - 1] = abs(a[n - 1][n - 1])
    top = max(abs(a[j][j]) for j in range(min(n, p)))
    rank = sum(abs(a[j][j]) > 1e-9 * top for j in range(min(n, p)))
    return RList([columns([e for c in a for e in c], n, p, dn=[None, cols] if cols else None), I([rank]), D(aux), I(range(1, p + 1))], {"names": C(["qr", "rank", "qraux", "pivot"]), "class": C(["qr"])})
