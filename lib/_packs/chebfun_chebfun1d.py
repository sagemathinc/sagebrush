"""Functions on an interval as piecewise Chebyshev series, over the kernels of engine/algo-chebfun-chebfun1d.

    p = chebfun(lambda x: np.sin(x) ** 2, (0, 10))    # finds the degree by itself
    p(1.5), p.roots(), p.max(), p.integral(), p.deriv(), p.integ(), p * p + 1, p.norm(1)

A series is sum c_k T_k(t), t = (2 x - a - b)/(b - a), on each piece [a, b]; c_0 is not halved, so a piece is
numpy.polynomial.Chebyshev(c, domain=[a, b]).  Where this differs from NumPy: a point outside the domain is a ValueError and is
not extrapolated; sums and products leave out trailing coefficients below 2^-52 of their size; integ() is 0 at the left end.

What is approximated is only known at samples: a narrow spike or a close pair of kinks between them is missed without a
word.  roots() are those of the series, not of the function: where the function only touches 0, the series may have none, most of all far
from 0 (min() and max() show the small value there), and with count 2 it may be a minimum that rounding can't tell from 0.
engine/algo-chebfun-chebfun1d/SPEC.md says what is proved and what is measured.
"""

from operator import index
from typing import NamedTuple

import numpy as np
import _algos

__all__ = ["chebfun", "ChebyshevSeries", "NotResolved", "Roots", "cheb2poly", "poly2cheb", "cheb2leg", "leg2cheb"]

_AREA = "chebfun"
_ERRORS = {-10: "the interval must satisfy a < b, be finite and not too short for doubles",
           -11: "eps must be at least 2**-52 and less than 1",
           -12: "max_len must be from 17 to 2**30 + 1",
           -13: "max_pieces must be larger than the number of breakpoints",
           -14: "the breakpoints must increase inside the interval and not be too close together",
           -15: "the function isn't finite everywhere",
           -16: "a point is outside the domain",
           -17: "the domains differ",
           -18: "too many coefficients"}
_ARITHMETIC = {-19: (OverflowError, "a result or a partial sum is too large for a double"),
               -20: (ArithmeticError, "the eigenvalue iteration for the roots did not converge"),
               -21: (ArithmeticError, "the absolute value of the series could not be approximated")}


def _call(kernel, arrays, numbers, functions=()):
    got = _algos.call(_AREA, kernel, arrays, numbers, functions)
    if type(got) is int:
        if got in _ERRORS:
            raise ValueError(_ERRORS[got])
        kind, said = _ARITHMETIC.get(got, (ValueError, "there must be at least one coefficient"))
        raise kind(said)
    return got


class NotResolved(ArithmeticError):
    """The function needs more coefficients or pieces than allowed; `best` is the attempt, which is not accurate."""

    def __init__(self, message, best):
        super().__init__(message)
        self.best = best


class Roots(NamedTuple):
    """Roots or groups of roots, ascending.  `lo` and `hi` enclose a root of the series if `certified`; `count` estimates how many there
    are, with multiplicity; `flat`: the series is numerically zero from lo to hi, and count is 0."""
    x: np.ndarray
    lo: np.ndarray
    hi: np.ndarray
    count: np.ndarray
    certified: np.ndarray
    flat: np.ndarray


class _Complex(Exception):
    pass


def _numbers(a, what):
    """an array of real or complex numbers, float64 or complex128"""
    a = np.asarray(a)
    if a.dtype.kind not in "biufcO":
        raise TypeError(f"{what} must be numbers, not {a.dtype}")
    if a.dtype.kind == "O":
        try:
            return a.astype(np.float64)
        except TypeError:
            return a.astype(np.complex128)
    return a.astype(np.complex128 if a.dtype.kind == "c" else np.float64)


def _pairs(a):
    """the numbers of an array in a row, a complex one as two"""
    a = np.ascontiguousarray(a).reshape(-1)
    return np.ascontiguousarray(np.stack([a.real, a.imag], axis=1)).reshape(-1) if a.dtype.kind == "c" else a


def _joined(a, is_complex):
    if not is_complex:
        return a
    z = np.empty(a.size // 2, np.complex128)
    z.real, z.imag = a[::2], a[1::2]
    return z


def _sampled(f, args, vectorized, from_complex, to_complex):
    """f as the kernel calls it: rows of one number (two if complex) in, a number (two) for each out"""
    def values(X):
        x = _joined(X.reshape(-1), from_complex)
        if vectorized:
            y = np.asarray(f(x.copy(), *args))
            if y.shape != x.shape:
                raise ValueError(f"the function returned shape {y.shape} for {x.shape}: it must give a value for each point "
                                 "of an array (or pass vectorized=False)")
        else:
            y = np.asarray([f(v, *args) for v in x.tolist()])
            if y.shape != x.shape:
                raise ValueError("the function must return one number for each point")
        y = _numbers(y, "the function's values")
        if y.dtype.kind == "c" and not to_complex:
            raise _Complex
        bad = ~np.isfinite(y)
        if bad.any():
            raise ValueError(f"the function is not finite at {x[bad][0].item()!r}")
        return _pairs(y.astype(np.complex128) if to_complex else y)
    return values


def _finish(run, eps, max_len, max_pieces, split):
    """`run` for real values, and again from the start for complex ones if the function gives such"""
    try:
        got, is_complex = run(False), False
    except _Complex:
        got, is_complex = run(True), True
    p = ChebyshevSeries._of(got[:5], is_complex)
    if not got[5][0]:
        more = "a larger max_pieces" if split else "split=True (for kinks and jumps), a larger max_len"
        raise NotResolved(f"the function is not resolved to {eps:.3g} with {len(p)} coefficients in {p._counts.size} "
                          f"piece{'s' * (p._counts.size > 1)}: try {more} or a larger eps", p)
    return p


def _options(eps, max_len, split, max_pieces, breakpoints):
    if breakpoints is not None:
        breakpoints = np.ascontiguousarray(_real(breakpoints, "breakpoints")).reshape(-1)
    count = 0 if breakpoints is None else breakpoints.size
    eps, max_len = float(eps), index(max_len)
    max_pieces = max(1000, count + 1) if max_pieces is None else index(max_pieces)
    if not 17 <= max_len <= 2 ** 30 + 1:
        raise ValueError(_ERRORS[-12])
    if max_pieces <= count:
        raise ValueError(_ERRORS[-13])
    # (no more pieces than a memory of any size holds)
    return breakpoints if count else None, (eps, max_len, bool(split), min(max_pieces, 2 ** 31))


def _real(a, what):
    a = _numbers(a, what)
    if a.dtype.kind == "c":
        raise TypeError(f"{what} must be real")
    return a


def _domain(domain):
    d = _real(domain, "domain")
    if d.shape != (2,):
        raise ValueError("domain must be a pair (a, b)")
    return d.tolist()


def chebfun(f, domain=(-1.0, 1.0), *, eps=2.0 ** -52, max_len=65537, split=False, max_pieces=None, breakpoints=None,
            vectorized=True, args=()):
    """Approximate f on [a, b] to about eps times its largest value by a Chebyshev series whose length is found by sampling.

    f(x, *args) gets an array of points and gives a value for each, real or complex; with vectorized=False it gets one float at a time.
    split=True: put breakpoints where f isn't smooth; `breakpoints`: where it is known not to be.  max_len: the most
    coefficients of a piece without splitting; max_pieces: the most pieces with it (default 1000, or more if so many breakpoints
    are given).  Raises NotResolved if that isn't enough, with the attempt as its `best`, and ValueError where f isn't finite.
    """
    a, b = _domain(domain)
    breakpoints, options = _options(eps, max_len, split, max_pieces, breakpoints)

    def run(to_complex):
        # array: breakpoints; numbers: the rows of BUILD in engine/algos-chebfun/src/chebfun1d.rs; gives a series and whether it is resolved
        return _call("chebfun_build", (breakpoints,), (a, b, *options, to_complex),
                     (_sampled(f, args, vectorized, False, to_complex),))
    return _finish(run, *options[:2], options[3], split)


class ChebyshevSeries:
    """A piecewise Chebyshev series on [a, b]: from chebyshev_series(), or ChebyshevSeries(coef, domain) from the coefficients of one piece."""

    __array_ufunc__ = None  # (so that NumPy leaves `number * p` to __rmul__)

    def __init__(self, coef, domain=(-1.0, 1.0)):
        c = _numbers(coef, "coefficients")
        if c.ndim != 1 or c.size == 0:
            raise ValueError("coef must be a row of at least one coefficient")
        if not np.isfinite(c).all():
            raise ValueError("the coefficients must be finite")
        a, b = _domain(domain)
        # (as check_interval in the crate)
        if not (np.isfinite(a) and np.isfinite(b) and a < b and b / 2 - a / 2 >= max(max(abs(a), abs(b)) * 2.0 ** -41, 2.0 ** -961)):
            raise ValueError(_ERRORS[-10])
        self._complex = c.dtype.kind == "c"
        flat = _pairs(c.copy())
        self._set((np.array([a, b]), np.array([c.size], np.uint32), flat, np.array([2.0 ** -52]),
                   np.array([2.0 ** -52 * np.abs(flat).max()])))

    def _set(self, arrays):
        self._arrays = tuple(arrays)
        self._ends, self._counts, self._flat, _, _ = self._arrays

    @classmethod
    def _of(cls, arrays, is_complex):
        p = cls.__new__(cls)
        p._complex = is_complex
        p._set(arrays)
        return p

    def _as_complex(self):
        if self._complex:
            return self
        ends, counts, c, tol, err = self._arrays
        return ChebyshevSeries._of((ends, counts, _pairs(c.astype(np.complex128)), tol, err), True)

    @property
    def domain(self):
        return self._ends[[0, -1]]

    @property
    def breakpoints(self):
        """the interior ones"""
        return self._ends[1:-1].copy()

    @property
    def pieces(self):
        """a (a, b, coefficients) for each piece"""
        c, to = _joined(self._flat, self._complex), np.cumsum(self._counts.astype(np.int64)).tolist()
        ends = self._ends.tolist()
        return [(ends[i], ends[i + 1], c[to[i] - n:to[i]].copy()) for i, n in enumerate(self._counts.tolist())]

    @property
    def coef(self):
        """the coefficients of a series of one piece"""
        if self._counts.size > 1:
            raise ValueError("a series of several pieces: see its pieces")
        return self.pieces[0][2]

    def __len__(self):
        """how many coefficients there are in all pieces"""
        return self._flat.size // (1 + self._complex)

    def __repr__(self):
        a, b = self.domain.tolist()
        return f"<ChebyshevSeries on [{a:g}, {b:g}]: {len(self)} coefficients, {self._counts.size} piece{'s' * (self._counts.size > 1)}>"

    def _points(self, x):
        x = _real(x, "points")
        return x, np.ascontiguousarray(x).reshape(-1)

    def __call__(self, x):
        """Values at x, of x's shape.  At a breakpoint: that of the piece on the right."""
        x, row = self._points(x)
        y = _joined(_call("chebfun_eval", (*self._arrays, row), (self._complex,))[0], self._complex)
        return y.reshape(x.shape) if x.ndim else y[0]

    def eval_bound(self, x):
        """(values, bounds): the rounding error of each value as one of this real series is proved to be at most its bound, apart
        from that of mapping x to [-1, 1]"""
        self._only_real("eval_bound")
        x, row = self._points(x)
        return tuple(y.reshape(x.shape) if x.ndim else y[0] for y in _call("chebfun_bound", (*self._arrays, row), ()))

    def _only_real(self, what):
        if self._complex:
            raise TypeError(f"{what} is for real series")

    def _constant(self, value):
        return ChebyshevSeries([value], self.domain)

    def _combine(self, other, op):
        p, q = self, other
        if not isinstance(q, ChebyshevSeries):
            if np.ndim(q) != 0 or isinstance(q, (str, bytes)) or q is None:
                return NotImplemented
            q = self._constant(q)
        if p._complex != q._complex:
            p, q = p._as_complex(), q._as_complex()
        if (p.domain != q.domain).any():
            raise ValueError(_ERRORS[-17])
        # how much the two have on the pieces of the union of their breakpoints, for the bound on the memory
        left = np.union1d(p._ends[:-1], q._ends[:-1])
        both = sum(s._counts.astype(np.float64)[np.searchsorted(s._ends[:-1], left, side="right") - 1] for s in (p, q))
        got = _call("chebfun_combine", (*p._arrays, *q._arrays), (op, p._complex, left.size, both.sum(), both.max()))
        return ChebyshevSeries._of(got, p._complex)

    def _change(self, op, factor=0.0):
        z = complex(factor)
        p = self._as_complex() if z.imag != 0 or isinstance(factor, (complex, np.complexfloating)) else self
        return ChebyshevSeries._of(_call("chebfun_change", p._arrays, (op, p._complex, z.real, z.imag)), p._complex)

    def __add__(self, other):
        return self._combine(other, 0)

    __radd__ = __add__

    def __sub__(self, other):
        return self._combine(other, 1)

    def __rsub__(self, other):
        return (-self)._combine(other, 0)

    def _factor(self, other):
        """a number as one factor, or None"""
        if isinstance(other, ChebyshevSeries) or np.ndim(other) != 0 or isinstance(other, (str, bytes)) or other is None:
            return None
        z = _numbers(other, "a factor")[()]
        if not np.isfinite(z):
            raise ValueError("the factor must be finite")
        return z

    def __mul__(self, other):
        z = self._factor(other)
        return self._combine(other, 2) if z is None else self._change(2, z)

    __rmul__ = __mul__

    def __truediv__(self, other):
        z = self._factor(other)
        if z is None:
            return NotImplemented
        if z == 0:
            raise ZeroDivisionError("division of a series by zero")
        # (each coefficient divided, and not multiplied by a rounded inverse)
        p = self._as_complex() if np.iscomplexobj(z) else self
        ends, counts, c, tol, err = p._arrays
        with np.errstate(over="ignore", invalid="ignore"):
            c = _pairs(_joined(c, p._complex) / z)
            err = np.minimum(err / abs(z), np.finfo(float).max)
        if not np.isfinite(c).all():
            raise OverflowError(_ARITHMETIC[-19][1])
        return ChebyshevSeries._of((ends, counts, c, tol, err), p._complex)

    def __neg__(self):
        return self._change(2, -1.0)

    def __pos__(self):
        return self

    def __pow__(self, n):
        try:
            n = index(n)
        except TypeError:
            return NotImplemented
        if n < 0:
            raise ValueError("a negative power: compose with a function, p.compose(lambda y: y**-1.0)")
        if n == 0:
            return self._constant(1.0)
        r, square = None, self
        while True:
            if n & 1:
                r = square if r is None else r * square
            n >>= 1
            if n == 0:
                return r
            square = square * square

    def compose(self, h, *, eps=2.0 ** -52, max_len=65537, split=False, max_pieces=None, breakpoints=None, vectorized=True, args=()):
        """h(p(x)) as a new series; the options are those of chebyshev_series()"""
        breakpoints, options = _options(eps, max_len, split, max_pieces, breakpoints)

        def run(to_complex):
            return _call("chebfun_compose", (*self._arrays, breakpoints), (*options, self._complex, to_complex),
                         (_sampled(h, args, vectorized, self._complex, to_complex),))
        return _finish(run, *options[:2], options[3], split)

    def _measure(self, op):
        return _call("chebfun_measure", self._arrays, (op, self._complex))[0]

    def integral(self):
        """over the whole domain"""
        re, im = self._measure(0)
        return np.complex128(complex(re, im)) if self._complex else re

    def integ(self):
        """The antiderivative that is 0 at the left end."""
        return self._change(0)

    def deriv(self, m=1):
        """The m-th derivative of each piece; a jump between pieces gives nothing."""
        m = index(m)
        if m < 0:
            raise ValueError("the order of the derivative must not be negative")
        p = self
        for _ in range(m):
            p = p._change(1)
        return p

    def norm(self, ord=2):
        """The norm of the function on its domain: ord 1, 2 (the root of the integral of |p|**2) or np.inf (the largest |p|)."""
        op = {1: 1, 2: 2, np.inf: 3}.get(ord if np.ndim(ord) == 0 else None)
        if op is None:
            raise ValueError("ord must be 1, 2 or inf")
        return self._measure(op)[0]

    def min(self):
        """(x, value) of the least value"""
        self._only_real("min")
        x, y, _, _ = self._measure(4)
        return x, y

    def max(self):
        """(x, value) of the largest value"""
        self._only_real("max")
        _, _, x, y = self._measure(4)
        return x, y

    def roots(self):
        """The roots in the domain, as Roots; of a complex series the points where both parts are numerically zero.  Where the
        series jumps, its value is that on the right: a zero that only the left side reaches there is no root."""
        at, count, kind = _call("chebfun_roots", self._arrays, (self._complex,))
        return Roots(at[:, 0].copy(), at[:, 1].copy(), at[:, 2].copy(), count.astype(np.int64), (kind & 1) != 0, (kind & 2) != 0)


def _converted(c, op):
    c = _real(c, "coefficients")
    if c.ndim != 1 or c.size == 0:
        raise ValueError("coefficients must be a row of at least one number")
    if not np.isfinite(c).all():
        raise ValueError("the coefficients must be finite")
    return _call("chebfun_convert", (np.ascontiguousarray(c),), (op,))


def cheb2poly(c):
    """(a, bounds): sum c_k T_k(t) = sum a_k t^k, lowest degree first, the rounding error of each a_k at most its bound"""
    return tuple(_converted(c, 0))


def poly2cheb(a):
    """(c, bounds): sum a_k t^k = sum c_k T_k(t), lowest degree first, the rounding error of each c_k at most its bound"""
    return tuple(_converted(a, 1))


def cheb2leg(c):
    """Legendre coefficients (P_k(1) = 1) of sum c_k T_k"""
    return _converted(c, 2)[0]


def leg2cheb(c):
    """Chebyshev coefficients of sum c_k P_k"""
    return _converted(c, 3)[0]
