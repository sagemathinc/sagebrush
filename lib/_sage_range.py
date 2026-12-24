"""The values of srange, xsrange and [a..b] in every ring but the integers
(_sage_lang has those), loaded on first use."""

import math as _math
from fractions import Fraction as _Fraction


def common_values(vals):
    """vals (numbers, ring elements) in their common parent, as Sage puts the
    endpoints and the step of a range in one ring first: [0..1, step=1/2] is
    in QQ, [0..RDF(1)] in RDF.  Unchanged where sagebrush has no common
    parent for them."""
    from sage_all import parent
    try:
        parents = [parent(v) for v in vals]
        # (one parent already, the usual case; a RealNumber of a literal's
        # parent is RR, so a literal keeps its digits there)
        if all(p is parents[0] or p == parents[0] for p in parents[1:]):
            return vals
        zero = parents[0](0)
        for p in parents[1:]:
            zero = zero + p(0)
        P = parent(zero)
        return [v if p is P or p == P else P(v) for v, p in zip(vals, parents)]
    except (TypeError, ValueError, AttributeError, NotImplementedError):
        return vals


def _is_inexact(v):
    # (a float, RR, RDF, RealField(p), CC, CDF, ComplexField(p))
    return isinstance(v, (float, complex)) or type(v).__name__ in ("RealNumberMP", "_RealLiteralMP", "ComplexNumberMP", "_WideComplex")


def _check_finite(v):
    # an infinite or NaN endpoint or step: Sage's errors (a loop to +infinity never ends)
    if type(v) is int:
        return
    if type(v).__name__ == "Expression":
        if repr(v) in ("+Infinity", "-Infinity", "Infinity"):
            raise OverflowError("cannot convert float infinity to integer")
    elif _is_inexact(v):
        for t in ((v.real, v.imag) if type(v) is complex else (v.real(), v.imag()) if hasattr(v, "imag") and callable(v.imag) else (v,)):
            if t != t:
                raise ValueError("Calling ceil() on infinity or NaN")
            if t - t != 0:
                if type(t).__name__ == "RealNumber":
                    # (RR's, of at most 53 bits, Sage says so)
                    raise ValueError("Calling ceil() on infinity or NaN")
                raise OverflowError("cannot convert float infinity to integer")


def _is_residue(v):
    from _sage_ffmat import _residue
    return not isinstance(v, (int, _Fraction)) and _residue(v)


def _inexact_steps(start, end, step):
    """(end - start)/step as an exact rational."""
    q = (end - start) / step
    if isinstance(q, complex) or type(q).__name__ in ("ComplexNumberMP", "_WideComplex"):
        re, im = (q.real, q.imag) if type(q) is complex else (q.real(), q.imag())
        if im != 0:
            raise ValueError("no steps of %s lead from %s to %s" % (step, start, end))
        q = re
    _check_finite(q)
    return _Fraction(q.exact_rational() if hasattr(q, "exact_rational") else float(q))


def _inexact_constant(q):
    """The exact value of a floating-point constant expression, else None."""
    from _sage_expr import _inexact, _py_number
    v = _py_number(q._s)
    if v is None or not _inexact(v) or isinstance(v, complex) or type(v).__name__ == "ComplexNumberMP":
        return None
    _check_finite(v)
    return _Fraction(v.exact_rational() if hasattr(v, "exact_rational") else float(v))


def _to_the_end(x, end, step, q, include_endpoint, tolerance):
    # q is (end - x)/step, exactly
    n = round(q)
    hit = abs(q - n) <= tolerance
    for _ in range(n if hit else _math.ceil(q)):
        yield x
        x = x + step
    if hit and n >= 0 and include_endpoint:
        yield end


def steps(start, end, step, include_endpoint, tolerance=1e-5):
    """start, start + step, ... up to end, with end itself only for
    include_endpoint, and only if it is hit.  In an inexact ring it is hit
    when (end - start)/step is within the tolerance of an integer, and is
    then the last value itself, as Sage documents for srange: 0.1 + 0.1 + 0.1
    is not 0.3, and [0..0.3, step=0.1] has 4 elements."""
    if step == 0:
        raise ValueError("step argument must not be zero")
    for v in (start, end, step):
        _check_finite(v)
    x = start
    if any(map(_is_inexact, (start, end, step))) and all(_is_inexact(v) or isinstance(v, (int, _Fraction)) for v in (start, end, step)):
        # (some of them exact only for srange(coerce=False))
        q = _inexact_steps(start, end, step)
        yield from _to_the_end(start, end, step, q, include_endpoint, tolerance)
        return
    try:
        up = bool(step > 0)
        if not (start < end or start > end or start == end) or _is_residue(start):
            # (symbols, and residues, whose < is no order of the ring)
            raise TypeError
    except TypeError:
        # (a ring with no order: the number of steps t, t + 1, ..., t + 3 takes
        # has to be an integer in QQ[t]; among symbolic expressions 0, 2*x, 4*x
        # end before 5*x, as for real numbers)
        from sage_all import ZZ, ceil
        try:
            q = (end - start) / step
        except TypeError:
            raise TypeError("a range from %r to %r by steps of %r is not defined" % (start, end, step)) from None
        if type(q).__name__ == "Expression":
            c = _inexact_constant(q)
            if c is not None:
                # (0.5*x, x, ...: the end is hit as in an inexact ring, and is the last value itself)
                yield from _to_the_end(start, end, step, c, include_endpoint, tolerance)
                return
        try:
            try:
                n = int(ZZ(q))
            except (TypeError, ValueError):
                # (a constant fraction, 3*t/t)
                n = int(ZZ(q.numerator().constant_coefficient() / q.denominator().constant_coefficient()))
            if q != n:
                raise ValueError
            hit = True
        except (TypeError, ValueError, AttributeError, ZeroDivisionError):
            hit, n = False, None
            if type(q).__name__ == "Expression" and not q.variables():
                try:
                    n = int(ceil(q))
                except (TypeError, ValueError, ArithmeticError):
                    pass
            if n is None:
                raise TypeError("no whole number of steps of %s leads from %s to %s" % (step, start, end)) from None
        for _ in range(n + (1 if include_endpoint and hit else 0)):
            yield x
            x = x + step
        return
    while (x < end) if up else (x > end):
        yield x
        x = x + step
    if include_endpoint and x == end:
        yield x
