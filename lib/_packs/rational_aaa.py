"""scipy.interpolate.AAA for Sagebrush, over the kernels of engine/algo-rational-aaa: what the class's methods do.

Names, defaults, result types, warnings and messages are those SciPy 1.18.1 documents and shows.  The approximation is the
kernel's own; engine/algo-rational-aaa/SPEC.md derives it.  Where it differs from SciPy on purpose:

- n samples give at most (n + 1) // 2 terms.  With more there are fewer equations than weights, and SciPy's result takes the
  given values but has arbitrary poles between them.  What isn't reached so is a RuntimeWarning.
- A pole is spurious when taking its term out changes no sample by more than clean_up_tol times the largest value (SciPy: the
  geometric mean of the support values, which is 0 as soon as one of them is).  A clean-up that would cost more accuracy
  than that is not made, and the warning says so.
- Poles and zeros at infinity are left out, where SciPy lists some huge number that rounding made.
- The largest weight is positive.
"""

import warnings
from operator import index

import numpy as np
import _algos

_AREA = "rational"
_TOO_LARGE = np.finfo(np.float64).max
_ERRORS = {-11: (ValueError, "the support points, their values and the weights must be finite"),
           -12: (ValueError, "two support points are equal"),
           -13: (ValueError, "two points are too close together for the size of the points"),
           -14: (ValueError, "all weights are zero"),
           -15: (np.linalg.LinAlgError, "the weights, or weights times values, differ too much in size to compute the roots"),
           -16: (np.linalg.LinAlgError, "an iteration did not converge")}


def _call(kernel, arrays, numbers):
    got = _algos.call(_AREA, kernel, arrays, numbers)
    if type(got) is int:
        error, message = _ERRORS.get(got, (ValueError, "the kernel refused the samples"))
        raise error("AAA: " + message)
    return got


def _floats(a, is_complex):
    """an array as a kernel takes it: float64, a complex number as two"""
    if not is_complex:
        return np.ascontiguousarray(a, dtype=np.float64).reshape(-1)
    a = np.asarray(a)
    pairs = np.empty(2 * a.size)
    pairs[::2], pairs[1::2] = a.real.reshape(-1), a.imag.reshape(-1)
    return pairs


def _numbers(a, is_complex):
    if not is_complex:
        return a
    z = np.empty(a.size // 2, np.complex128)
    z.real, z.imag = a[::2], a[1::2]
    return z


def _tolerance(tol):
    """a tolerance as the kernel takes it, or NaN where no number is below it"""
    tol = float(tol * np.float64(1))  # (text and lists: a TypeError)
    return min(tol, _TOO_LARGE) if tol >= 0 else np.nan


def _terms_with_room(arrays, is_complex, terms):
    """The number of terms the memory has room for, and the refusal of `terms` if it hasn't for them.

    max_terms is 100 by default, and most approximations need far fewer: many samples aren't refused for terms that may
    never be made."""
    def room(k):
        _algos.room(_AREA, "aaa", [a.size for a in arrays], (is_complex, k, 0.0, 0.0))

    try:
        room(terms)
        return terms, None
    except MemoryError as e:
        refusal = e
    fits, not_fits = 0, terms
    while not_fits - fits > 1:
        k = (fits + not_fits) // 2
        try:
            room(k)
            fits = k
        except MemoryError:
            not_fits = k
    if fits == 0:
        raise refusal
    return fits, refusal


def fit(r, x, y, rtol, max_terms, clean_up, clean_up_tol):
    """AAA.__init__"""
    if isinstance(max_terms, (bool, np.bool_)):
        raise TypeError(f"expected a sequence of integers or a single integer, got '{max_terms}'")
    max_terms = index(max_terms)
    if max_terms < 1:
        raise ValueError("`max_terms` must be an integer value greater than or equal to one.")
    x, y = np.asarray(x), np.asarray(y)
    if y.ndim != 1:
        raise ValueError("`y` must be 1-D.")
    if x.ndim != 1:
        raise ValueError("`x` must be 1-D.")
    if x.size != y.size:
        raise ValueError(f"`x` be of size {y.size} but got size {x.size}.")
    if x.dtype.kind not in "biufc" or y.dtype.kind not in "biufc":
        raise TypeError("ufunc 'isfinite' not supported for the input types, and the inputs could not be safely coerced to any "
                        "supported types according to the casting rule ''safe''")
    if not np.all(np.isfinite(x)):
        raise ValueError("`x` must be finite.")
    if x.dtype == bool:
        raise TypeError("numpy boolean subtract, the `-` operator, is not supported, use the bitwise_xor, the `^` operator, "
                        "or the logical_xor function instead.")
    if x.size == 0:
        raise ValueError("cannot reshape array of size 0 into shape (0,newaxis)")
    finite = np.isfinite(y)
    if not finite.any():
        raise ValueError("attempt to get argmax of an empty sequence")
    dtype = np.result_type(x, y, 1.0)
    real = np.dtype(np.float32 if dtype in (np.float32, np.complex64) else np.float64)
    is_complex = dtype.kind == "c"
    if rtol is None:
        rtol = np.finfo(real).eps**0.75
    rtol, clean_up_tol = _tolerance(rtol), _tolerance(clean_up_tol)
    # (their own copies: clean_up() may come after the caller has changed the arrays)
    r._samples = [np.array(_floats(a, is_complex)) for a in (x, y)]
    # (below 0 or NaN: never reached, as with SciPy)
    never, r._rtol = rtol != rtol, 0.0 if rtol != rtol else rtol
    terms, refusal = _terms_with_room(r._samples, is_complex, min(max_terms, (x.size + 1) // 2))
    got = _algos.call(_AREA, "aaa", r._samples, (is_complex, terms, r._rtol, clean_up_tol if clean_up else np.nan))
    if got == -10:  # (one sample: a constant)
        first = int(np.argmax(finite))
        r._support = np.zeros(1, np.uint32)
        r._support_points, r._support_values = (a[first:first + 1].astype(dtype) for a in (x, y))
        r.weights, r.errors = np.ones(1, dtype), np.zeros(1, real)
        r._poles = r._residues = r._roots = None
        return
    if type(got) is int:
        error, message = _ERRORS.get(got, (ValueError, "the kernel refused the samples"))
        raise error("AAA: " + message)
    reached, cleaned, found = got[5].tolist()
    if not reached and refusal is not None:
        raise refusal
    _take(r, got, dtype)
    r.errors = got[4].astype(real)
    if never or not reached:
        warnings.warn(f"AAA failed to converge within {r.errors.size} iterations.", RuntimeWarning, stacklevel=3)
    _report(cleaned, int(found), 4)


def _is_complex(r):
    return r._support_points.dtype.kind == "c"


def _take(r, got, dtype):
    r._support = got[0]
    r._support_points, r._support_values, r.weights = (_numbers(a, dtype.kind == "c").astype(dtype) for a in got[1:4])
    r._poles = r._residues = r._roots = None


def _report(cleaned, found, level):
    """the clean-up's warning; how many poles were removed"""
    if cleaned == 1:
        warnings.warn(f"{found} Froissart doublets detected.", RuntimeWarning, stacklevel=level)
        return found
    if cleaned == 2:
        warnings.warn(f"{found} Froissart doublets detected, but kept: without them the error is larger.", RuntimeWarning,
                      stacklevel=level)
    elif cleaned == 3:
        warnings.warn("The poles could not be computed, so no Froissart doublets were looked for.", RuntimeWarning, stacklevel=level)
    return 0


def clean_up(r, tol):
    tol = _tolerance(tol)
    if tol != tol or r._support.size < 2:
        return 0
    is_complex = _is_complex(r)
    got = _call("clean", (*r._samples, r._support, _floats(r.weights, is_complex)), (is_complex, r._rtol, tol))
    _, cleaned, found = got[5].tolist()
    if cleaned == 1:
        _take(r, got, r._support_points.dtype)
    return _report(cleaned, int(found), 4)


def _form(r):
    return [_floats(a, _is_complex(r)) for a in (r._support_points, r._support_values, r.weights)]


def evaluate(r, z):
    z = np.asarray(z)
    if z.dtype.kind not in "biufc":
        raise TypeError(f"AAA: the points must be numbers, not {z.dtype}")
    dtype = np.result_type(z.dtype, r._support_points.dtype)
    is_complex = dtype.kind == "c"
    values, = _call("values", (*_form(r), _floats(z, is_complex)), (_is_complex(r), is_complex))
    return _numbers(values, is_complex).astype(dtype).reshape(z.shape)


def _roots(r, zeros):
    dtype = np.result_type(r._support_points.dtype, np.complex64)
    return [_numbers(a, True).astype(dtype) for a in _call("roots", _form(r), (_is_complex(r), zeros))]


def poles(r):
    if r._poles is None:
        r._poles, r._residues = _roots(r, False)
    return r._poles


def residues(r):
    poles(r)
    return r._residues


def roots(r):
    if r._roots is None:
        r._roots, = _roots(r, True)
    return r._roots
