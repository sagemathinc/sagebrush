"""scipy.special's classical orthogonal polynomials over the kernels of engine/algo-polynomials-orthopoly: the values of the
fifteen eval_* ufuncs, and the objects legendre, jacobi, ... make (orthopoly1d).

The objects' arguments, checks, messages and weight functions are those of SciPy 1.18.1's scipy/special/_orthogonal.py
(BSD 3-Clause, see NOTICE.md).  Their coefficients are computed directly, each to the nearest double, not from the roots.
"""

import numpy as np
import _algos

# (in the order of `family` in engine/algos-polynomials/src/orthopoly.rs)
_FAMILIES = ("legendre", "sh_legendre", "chebyt", "chebyu", "chebyc", "chebys", "sh_chebyt", "sh_chebyu", "jacobi", "sh_jacobi",
             "gegenbauer", "laguerre", "genlaguerre", "hermite", "hermitenorm")
_NO_PARAMETER = np.zeros(1)


def _largest(a):
    a = np.abs(a[np.isfinite(a)])
    return float(a.max()) if a.size else 0.0


def evaluate(family, dtype, arrays, columns, monic=False):
    """The family's function in the loop of `dtype` ("f", "d", "F" or "D"): arrays are the degree, the parameters and x, columns
    the same broadcast.  Raises NotImplementedError where the kernel has no value."""
    x = columns[-1]
    whole = bool(np.can_cast(arrays[0].dtype, "l", "safe"))
    # (one number stays one: the kernel keeps what it computes for a degree; a column is copied in the loop's own type first)
    single = {"F": "f", "D": "d"}.get(dtype, dtype)
    given = []
    for a, column in zip(arrays[:-1], columns[:-1]):
        a = a.reshape(-1) if a.size == 1 else column
        if not (a is not column and whole and a.dtype is arrays[0].dtype):
            a = a.astype(single)
        given.append(np.ascontiguousarray(a, dtype=np.float64).reshape(-1))
    n = given[0]
    largest = _largest(n)
    if whole and largest > 2.0 ** 53:
        # (as doubles two such degrees may be one)
        raise NotImplementedError("scipy.special.eval_%s: a degree above 2^53" % family)
    if family == "legendre":
        # (P_(-n-1) = P_n, with its sign at a zero)
        n = np.where((n < 0) & (n > -2.0 ** 53) & (n == np.floor(n)), -1 - n, n)
    finite = n[np.isfinite(n)]
    other = bool(((finite < 0) | (finite != np.floor(finite))).any())
    parameters = given[1:] + [_NO_PARAMETER] * (3 - len(given))
    x = x.astype(dtype)
    parts = [np.ascontiguousarray(x.real, dtype=np.float64).reshape(-1), np.ascontiguousarray(x.imag, dtype=np.float64).reshape(-1)] \
        if dtype in "FD" else [np.ascontiguousarray(x, dtype=np.float64).reshape(-1), None]
    # arrays and numbers: EVAL in engine/algos-polynomials/src/orthopoly.rs
    re, im, bad, why = _algos.call("polynomials", "orthopoly", (n, *parameters, *parts),
                                   (_FAMILIES.index(family), whole, monic, largest, other, *map(_largest, parameters)))
    if bad[0]:
        i = int(bad[0]) - 1
        at = [a[0 if a.size == 1 else i].item() for a in given] + [x.reshape(-1)[i].item()]
        raise NotImplementedError("scipy.special.eval_%s(%s): %s" % (family, ", ".join(map(repr, at)), bytes(why.tolist()).decode()))
    if dtype in "FD":
        values = np.empty(re.shape, dtype=np.complex128)
        values.real, values.imag = re, im
        re = values
    return re.astype(dtype).reshape(x.shape)


# ---------------------------------------------------------------- the objects

def _exp_x(x):
    return np.exp(-x)


# (each family's weight function by its parameters, its interval, and the name of its quadrature rule in scipy.special)
_WEIGHTS = {
    "legendre": lambda: lambda x: 1.0,
    "sh_legendre": lambda: lambda x: 0.0 * x + 1.0,
    "chebyt": lambda: lambda x: 1.0 / np.sqrt(1 - x * x),
    "chebyu": lambda: lambda x: np.sqrt(1 - x * x),
    "chebyc": lambda: lambda x: 1.0 / np.sqrt(1 - x * x / 4.0),
    "chebys": lambda: lambda x: np.sqrt(1 - x * x / 4.0),
    "sh_chebyt": lambda: lambda x: 1.0 / np.sqrt(x - x * x),
    "sh_chebyu": lambda: lambda x: np.sqrt(x - x * x),
    "jacobi": lambda a, b: lambda x: (1 - x) ** a * (1 + x) ** b,
    "sh_jacobi": lambda p, q: lambda x: (1.0 - x) ** (p - q) * x ** (q - 1.0),
    "gegenbauer": lambda a: lambda x: (1 - x) ** (a - 0.5) * (1 + x) ** (a - 0.5),
    "laguerre": lambda: _exp_x,
    "genlaguerre": lambda a: lambda x: np.exp(-x) * x ** a,
    "hermite": lambda: lambda x: np.exp(-x * x),
    "hermitenorm": lambda: lambda x: np.exp(-x * x / 2.0),
}
_INF = float("inf")
_LIMITS = {"chebyc": (-2, 2), "chebys": (-2, 2), "laguerre": (0, _INF), "genlaguerre": (0, _INF), "hermite": (-_INF, _INF), "hermitenorm": (-_INF, _INF)}


class orthopoly1d(np.poly1d):
    """What scipy.special.legendre(n), jacobi(n, alpha, beta) and the like return: a numpy.poly1d that is evaluated by the
    family's function, with `weights` (rows of a root, its weight, and that over the weight function), `weight_func`, `limits`
    and `normcoef`, the square root of the integral of the weight times the polynomial's square."""

    def __init__(self, family, n, parameters, monic, coeffs, normcoef):
        np.poly1d.__init__(self, coeffs)
        self.coeffs = coeffs  # (with a leading coefficient that is 0, or below the doubles)
        self._made = family, n, parameters, monic
        self.weight_func = _WEIGHTS[family](*parameters)
        self.limits = _LIMITS.get(family) or ((0, 1) if family.startswith("sh_") else (-1, 1))
        self.normcoef = normcoef

    def __getattr__(self, name):
        # (the roots take much longer than the rest, so they are computed when they are asked for)
        if name != "weights" or "_made" not in self.__dict__:
            raise AttributeError("'%s' object has no attribute '%s'" % (type(self).__name__, name))
        from scipy import special
        family, n, parameters, _ = self._made
        if n == 0:
            self.weights = np.array([])
        else:
            x, w = getattr(special, "roots_" + family)(int(n), *parameters)
            self.weights = np.array([(a, b, b / self.weight_func(a)) for a, b in zip(x, w)])
        return self.weights

    def __call__(self, v):
        if isinstance(v, np.poly1d):
            return np.poly1d.__call__(self, v)
        family, n, parameters, monic = self._made
        if not monic:
            from scipy import special
            # (SciPy gives eval_gegenbauer the degree as a float: float32 in, float32 out)
            return getattr(special, "eval_" + family)(float(n) if family == "gegenbauer" else int(n), *parameters, v)
        x = np.asarray(v)
        if x.dtype.kind not in "biufc":
            raise TypeError("ufunc 'eval_%s' not supported for the input types, and the inputs could not be safely "
                            "coerced to any supported types according to the casting rule ''safe''" % family)
        arrays = [np.asarray(int(n)), *(np.asarray(float(p)) for p in parameters), x]
        return evaluate(family, "D" if x.dtype.kind == "c" else "d", arrays, arrays, True)[()]


def polynomial(family, n, parameters, monic):
    """The orthopoly1d of scipy.special's function `family`."""
    if family == "gegenbauer":
        if not np.isfinite(parameters[0]) or parameters[0] <= -0.5:
            raise ValueError("`alpha` must be a finite number greater than -1/2")
    if family == "genlaguerre" and parameters[0] <= -1:
        raise ValueError("alpha must be > -1")
    if n < 0:
        raise ValueError("n must be nonnegative.")
    if family == "sh_jacobi" and n != 0 and (parameters[0] - parameters[1] <= -1 or parameters[1] <= 0):
        raise ValueError("(p - q) must be greater than -1, and q must be greater than 0.")
    if int(n) != n:
        raise ValueError("n must be a positive integer.")
    if family == "jacobi" and n != 0 and (parameters[0] <= -1 or parameters[1] <= -1):
        raise ValueError("alpha and beta must be greater than -1.")
    if n > 2 ** 53:
        raise NotImplementedError("scipy.special.%s: a degree above 2^53" % family)
    try:
        numbers = [float(p) for p in parameters] + [0.0, 0.0]
    except TypeError:  # (a complex parameter, which SciPy lets by where n = 0)
        numbers = [float("nan")] * 2
    # (numbers: DATA in engine/algos-polynomials/src/orthopoly.rs)
    got = _algos.call("polynomials", "orthopoly-data", (), (_FAMILIES.index(family), bool(monic), int(n), 0, *numbers[:2]))
    if type(got) is int:
        if got != -10:
            raise NotImplementedError("scipy.special.%s: a coefficient that needs more work than Sagebrush has" % family)
        if n != 0:
            raise ValueError("array must not contain infs or NaNs")
        got = np.ones(1), [np.float64("nan")]  # (the polynomial 1; its weight has no integral)
    return orthopoly1d(family, n, parameters, bool(monic), got[0], np.float64(got[1][0]))
