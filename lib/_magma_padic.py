"""Precision and substitution in univariate series for Magma mode."""

import _magma as m
import _sage_ffsub as _ffsub


def _refuse(name, what):
    raise m._Refusal(f"{name} {what} is not supported yet", "'%s'" % name)


def _finite(name, f):
    if not isinstance(f, m._MSeries) or f.value._prec is None:
        _refuse(name, "without a series of finite precision")
    return f.value


def AbsolutePrecision(f):
    return _finite("AbsolutePrecision", f)._prec


def RelativePrecision(f):
    x = _finite("RelativePrecision", f)
    return x._prec - x._v


def _admit(name, R, n, x, y=None, degree=None):
    # n bounds the stored span. Coefficient growth also depends on the
    # highest power taken, which can be quite different from that span.
    paid = [_ffsub.WORK]
    R.admit(paid, n, x, y, power=2 * (n if degree is None else degree))
    if isinstance(R.base, m._MFinField):
        # Two Horner evaluations and a division per doubling for reversion.
        # In substitution the exponent gaps sum to degree. Allow for
        # powering, multiplying into the running power and scaling each term.
        products = 8 * n**3 if degree is None else 4 * degree * n**2
        _ffsub.charge(paid, products * _ffsub.w(R.base.p),
                       lambda: m._Refusal("This series calculation exceeds the configured field work and is not supported yet",
                                          "'%s'" % name))


def Reversion(f):
    x = _finite("Reversion", f)
    if f.R.laurent or x._v != 1 or not x._c:
        _refuse("Reversion", "without a power series of valuation one")
    if f.R.base is m._ZZ and abs(x._c[0]) != 1:
        _refuse("Reversion", "with a nonunit linear coefficient")
    _admit("Reversion", f.R, x._prec, x)
    return m._MSeries(f.R, x.reverse())


def Composition(f, g):
    x = _finite("Composition", f)
    if not isinstance(g, m._MSeries) or f.R is not g.R or f.R.laurent:
        _refuse("Composition", "outside one power series ring")
    y = g.value
    if y._v <= 0 or not y._c or x._prec <= 0:
        _refuse("Composition", "without a known leading term of positive degree in the inner series")
    # O(t^N) becomes O(t^(N*w)). A lone constant needs no intervening
    # zeros, even temporarily when adding it to that error term.
    w = y._v
    cut = x._prec * w
    if not x._c or x._v == 0 and len(x._c) == 1:
        return m._MSeries(f.R, f.R.ring(x._coef(0)).add_bigoh(cut))

    # Each positive power begins at a multiple of w. _compose_over cuts
    # the inner series to relative precision at most cut-w, possibly
    # earlier. Reserve this whole width for the native power operation,
    # which may use it as scratch space. Linear substitution and powers
    # of a monomial only copy or scale the stored coefficients.
    degree = x._v + len(x._c) - 1
    width = cut - w
    if y._prec is not None:
        width = min(width, y._prec - w)
    if degree == 1 or len(y._c) == 1:
        width = min(width, len(y._c))
    # The partial sums can span gaps between different powers. Also
    # include the copy of the original input made before truncation.
    span = min(cut, (degree - x._v) * w + width)
    _admit("Composition", f.R, max(span, len(y._c)), y, x, degree)
    return m._MSeries(f.R, x(y))


AREAS = ["power and Laurent series"]
TAKES = {}
PARAMS = {}
HELP = {
    "AbsolutePrecision": ("The exponent of the error term of a series.",
                          "> P<t> := PowerSeriesRing(Rationals()); AbsolutePrecision(t^3+O(t^8));\n8",
                          "The first unknown coefficient is at degree eight."),
    "RelativePrecision": ("The absolute precision of a series minus its valuation.",
                          "> P<t> := PowerSeriesRing(Rationals()); RelativePrecision(t^3+O(t^8));\n5",
                          "The known coefficients from degrees three through seven occupy five places."),
    "Reversion": ("The inverse under substitution of a power series of valuation one.",
                  "> P<t> := PowerSeriesRing(Rationals()); Reversion(t+2*t^2+O(t^4)) eq t - 2*t^2 + 8*t^3 + O(t^4);\ntrue",
                  "Adding twice the square of this result gives t modulo t^4."),
    "Composition": ("Substitute g for the variable of f.",
                    "> P<t> := PowerSeriesRing(Rationals()); Composition(1+2*t+O(t^3),t^2) eq 1 + 2*t^2 + O(t^6);\ntrue",
                    "Substitution of t^2 doubles each exponent."),
}
