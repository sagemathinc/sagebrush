"""vdp1, vdp1000 (lib/_matlab_fn/__init__.py: a file for each area, loaded at its first call).

The van der Pol equation y'' - mu (1 - y^2) y' + y = 0 as the first-order system y1' = y2, y2' = mu (1 - y1^2) y2 - y1,
for mu = 1 and mu = 1000, as the pages of ode45 and ode15s state it.
"""

import _matlab as _m
from _matlab import _arr, _err
from _matlab_fn import bs

np = _m.np


def _vdp(name, mu, y):
    if type(y) not in (float, complex, np.ndarray) or _arr(y).dtype.kind not in "fc":
        raise _err(name + ": y must be a full vector of class double or single.")
    a = _arr(y)
    if a.size != 2:
        raise _err(name + ": y must have two elements, the solution and its derivative.")
    a = a.reshape((2,))
    p, q = a[:1], a[1:]
    # (stored transposed: 1-by-2 here is the 2-by-1 column)
    return _m._box(np.concatenate((q, mu * (1 - p * p) * q - p)).reshape((1, 2)))


@bs("vdp1", sparse=True)
def vdp1_(t, y):
    """The van der Pol equation with mu = 1 as a system for the ODE solvers: [y(2); (1 - y(1)^2)*y(2) - y(1)]"""
    return _vdp("vdp1", 1, y)


@bs("vdp1000", sparse=True)
def vdp1000_(t, y):
    """The van der Pol equation with mu = 1000, a stiff system: [y(2); 1000*(1 - y(1)^2)*y(2) - y(1)]"""
    return _vdp("vdp1000", 1000, y)
