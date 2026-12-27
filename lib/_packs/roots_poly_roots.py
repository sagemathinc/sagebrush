"""The roots of a polynomial by the kernel of engine/algo-roots-poly-roots: for numpy.roots, poly1d.roots,
numpy.polynomial.polynomial.polyroots and MATLAB's roots.

Each root is refined with the polynomial itself, in twice the precision, so it doesn't carry the error of the companion
matrix's eigenvalues, which NumPy returns: (x-1)^3 has the roots 1, 1, 1 here, and there 1.0000066 and 0.9999967+-5.7e-6j.
numpy._poly_roots asks it where the eigenvalues are not good roots, and gives it their order, which is NumPy's; and above
degree 75 (complex coefficients: 16), where NumPy's order depends on its BLAS: they have another order there.  Multiple roots that are whole numbers are exact;
others, such as those of (x^2-2)^4, are as near as twice the precision brings them."""

import numpy as np
import _algos


def roots(p, order=None):
    """The roots of p, highest power first, a vector of float32, float64, complex64 or complex128 with ends that aren't 0:
    complex, or None where the kernel gives no answer (NaN or an infinity in p, a root beyond the largest double).
    order: approximate roots, in whose order they come."""
    if p.dtype.name not in ("float32", "float64", "complex64", "complex128"):
        return None
    # arrays: the coefficients and the order wanted, real and imaginary parts (engine/algos-roots/src/poly_roots.rs)
    like = (None, None) if order is None else _parts(np.asarray(order, complex))
    got = _algos.call("roots", "poly_roots", (*_parts(p), *like), ())
    if type(got) is int:
        # (no answer; for (x+4)^12 (x-5)^7 (x-1)^5 the whole roots are found from the approximate ones)
        if order is None or p.dtype.kind == "c" or not (np.isfinite(p).all() and np.isfinite(order).all()):
            return None
        z = np.array(order, complex)
        whole = _whole_roots(p, z)
        return None if whole is z else whole
    z = np.empty(len(got[0]), complex)
    z.real, z.imag = got
    return z if p.dtype.kind == "c" else _whole_roots(p, z)


def _whole_roots(p, z):
    """z, approximate roots of a real p, with p's multiple whole roots exact, found by exact division.  The kernel proves
    most of these itself, but not one of high multiplicity close to others, as in (x-1)^13 (x-3)."""
    # (the whole numbers beside an approximation: one of a high multiplicity can be off by a half)
    near = {round(x) + i for x, y in zip(z.real.tolist(), z.imag.tolist()) if abs(y) < 1.5 and abs(x) < 2.0**53 for i in (-1, 0, 1)}
    near.discard(0)
    if not near:
        return z
    # (p as whole numbers: every double is one, divided by a power of 2)
    pairs = [c.as_integer_ratio() for c in p.tolist()]
    below = max(b for _, b in pairs)
    q, found = [a * (below // b) for a, b in pairs], {}
    for k in sorted(near):
        if not _maybe_double(q, k):
            continue
        rest, m = q, 0
        while len(rest) > 1:
            t, by = 0, []
            for c in rest:
                t = t * k + c
                by.append(t)
            if by.pop():
                break
            rest, m = by, m + 1
        if m > 1:
            q, found[k] = rest, m
    if all(np.count_nonzero(z == k) == m for k, m in found.items()):
        return z
    out, left, apart = z.copy(), np.ones(len(z), dtype=bool), True
    for k, m in found.items():
        # (the m nearest ones become k)
        far = np.where(left, np.abs(z - k), np.inf)
        at = np.argsort(far, kind="stable")
        apart = apart and (m == len(z) or 10 * far[at[m - 1]] < far[at[m]])
        out[at[:m]], left[at[:m]] = k, False
    # (the others stay if they were well apart from these; else they are the roots of what is left of p, times a power of 2
    # that fits, if doubles hold it)
    size = 2 ** max(max(c.bit_length() for c in q) - 1000, 0)
    rest = [c / size for c in q]
    others = z[left]
    if not apart and len(q) > 1 and all(a * size == c * b for (a, b), c in zip(map(float.as_integer_ratio, rest), q)):
        try:
            others = roots(np.array(rest), others)
        except MemoryError:
            pass
    if others is None or sorted(others.tolist(), key=_parts_of) != sorted(others.conj().tolist(), key=_parts_of):
        return z  # (no answer, or half of a pair of conjugates)
    out[left] = others
    return out


def _parts_of(c):
    return c.real, c.imag


def _maybe_double(q, k):
    """whether k can be a double root of q: q and its derivative there, modulo a prime"""
    t = d = 0
    for c in q:
        d = (d * k + t) % 2305843009213693951
        t = (t * k + c) % 2305843009213693951
    return t == d == 0


def _parts(a):
    """the real and imaginary parts as float64, None for the imaginary part of a real array"""
    if a.dtype.kind == "c":
        return np.ascontiguousarray(a.real, dtype=np.float64), np.ascontiguousarray(a.imag, dtype=np.float64)
    return np.ascontiguousarray(a, dtype=np.float64), None
