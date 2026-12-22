"""Exact inputs to the weight-two presentation in both bindings."""
import operator


def _level(n):
    """The level as an exact integer: like Sage's ModularSymbols, nothing
    else names a space (not 11.5, 11/2 or 11.0)."""
    try:
        n = operator.index(n)
    except TypeError:
        raise NotImplementedError("computation of requested space of modular symbols not defined or implemented") from None
    if n <= 0:
        raise ArithmeticError("Congruence groups only defined for positive levels.")
    return n


def _integer(x):
    """x converted as Sage converts to an Integer, with Sage's errors: an
    exact integer, or an integral float, real number or rational; a real
    number's integrality is tested exactly, at its own precision."""
    try:
        return operator.index(x)
    except TypeError:
        pass
    if type(x) is float:
        # int() raises OverflowError for infinities and ValueError for NaN
        if x == x and abs(x) != float("inf") and not x.is_integer():
            raise TypeError("cannot convert non-integral float to integer")
        return int(x)
    from fractions import Fraction
    if isinstance(x, Fraction):
        raise TypeError("unable to coerce %r to an integer" % (Fraction,))
    if hasattr(x, "is_integer") and not hasattr(x, "denominator"):
        try:
            n = int(x)
            exact = x == n and x.is_integer()
        except (OverflowError, ValueError, TypeError):
            exact = False
        if exact:
            return n
        raise TypeError("Attempt to coerce non-integral RealNumber to Integer")
    den = getattr(x, "denominator", None)
    if den is not None:
        den = den() if callable(den) else den
        num = x.numerator() if callable(x.numerator) else x.numerator
        if den == 1:
            return int(num)
        raise TypeError("no conversion of this rational to integer")
    raise TypeError("unable to convert %r to an integer" % (x,))
