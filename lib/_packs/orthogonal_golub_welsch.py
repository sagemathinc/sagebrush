"""Gauss, Gauss-Radau and Gauss-Lobatto rules (engine/algo-orthogonal-golub-welsch): behind the larger rules of
scipy.special.roots_* and numpy.polynomial's *gauss, and for any measure given by its recurrence.

The nodes and weights are those of the exact rule to about the last digit, where SciPy's and NumPy's lose digits, or all
of a weight, as n grows.  A weight below the smallest double is 0; its logarithm is there all the same.
"""

from collections import namedtuple
from operator import index

import numpy as np
import _algos

# nodes, ascending; weights; what rounding took from the nodes; ln(weights), always finite; ln of the total mass; how
# many weights are 0, subnormal or infinite; the total mass
Rule = namedtuple("Rule", "nodes weights node_tails log_weights log_mass out_of_range mass")

_WEIGHTS = {"jacobi": 0, "laguerre": 1, "hermite": 2, "meixner-pollaczek": 3, "gegenbauer": 4}
# the pack's largest parameters (MAX_JACOBI and MAX_PARAMETER in its src/lib.rs, with the reasons)
_LARGEST = (1e10, 1e12, 1e12, 1e12, 1e10)


def _refusal(got):
    i, kind = divmod(-10 - got, 16)
    if kind in (7, 8, 9):
        return np.linalg.LinAlgError([
            f"the coefficients span too wide a range (index {i})",
            f"nodes {i - 1} and {i} are too close to be told apart",
            "no convergence: nodes too close to be told apart"][kind - 7])
    return ValueError([
        "too few nodes for this rule", "too many nodes", "a and b must have the same length",
        f"an input isn't finite (index {i})", f"b[{i}] must be positive", "a parameter of the weight is out of range",
        "a prescribed node must be outside the interval of the measure or at its end, and the two in ascending order"][kind])


def _call(kernel, arrays, numbers, ends, log_mass):
    ends = [float(x) for x in ends]
    if len(ends) > 2:
        raise ValueError("at most two nodes can be prescribed")
    if log_mass is not None:
        log_mass = float(log_mass)
    got = _algos.call("orthogonal", kernel, arrays,
                      (*numbers, len(ends), *(ends + [0.0, 0.0])[:2], 0 if log_mass is None else 2, log_mass or 0.0))
    if type(got) is int:
        raise _refusal(got)
    nodes, weights, tails, logs, (log_mass, out, mass) = got
    return Rule(nodes, weights, tails, logs, float(log_mass), int(out), float(mass))


def rule(weight, n, p=0.0, q=0.0, ends=(), log_mass=None):
    """The n-point rule of a named weight: "jacobi" (1-x)^p (1+x)^q, "laguerre" x^p e^-x, "gegenbauer" (1-x^2)^(p-1/2),
    "hermite" |x|^(2p) e^(-x^2) or "meixner-pollaczek" (lambda = p, phi = q).  `ends`: no prescribed node (Gauss), one (Radau) or two (Lobatto), at the
    ends of the interval or beyond.  `log_mass`: the logarithm of the sum the weights shall have, else the weight's own."""
    kind, p, q = _WEIGHTS[weight], float(p), float(q)
    if max(p, q if kind == 0 else p) > _LARGEST[kind]:
        raise NotImplementedError(f"a {weight} rule with a parameter above {_LARGEST[kind]:g}: its nodes or its total "
                                  "mass can't be computed to a double's digits")
    return _call("golub-welsch", (), (kind, p, q, index(n)), ends, log_mass)


def rule_from_recurrence(a, b, ends=(), log_mass=None):
    """The rule with len(a) nodes of the measure whose monic orthogonal polynomials satisfy
    q_(j+1) = (x - a[j]) q_j - b[j] q_(j-1), b[0] the total mass (not looked at if `log_mass` is given)."""
    a, b = (np.ascontiguousarray(np.asarray(x, dtype=np.float64)) for x in (a, b))
    if a.ndim != 1 or b.ndim != 1:
        raise ValueError("a and b must be one-dimensional")
    return _call("golub-welsch-recurrence", (a, b), (), ends, log_mass)


def classical(weight, n, p=0.0, q=0.0, mass=None):
    """(x, w) for scipy.special and numpy.polynomial, which also have "hermite_e", e^(-x^2/2).  `mass`: the sum of the
    weights where the caller has it in single precision, as SciPy does for single-precision parameters."""
    r = rule(weight.removesuffix("_e"), n, p, q, log_mass=None if mass is None else 0.0)
    x, w = r.nodes, r.weights if mass is None else r.weights * mass
    return (x * np.sqrt(2.0), w * np.sqrt(2.0)) if weight == "hermite_e" else (x, w)
