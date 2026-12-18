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
    """x converted as Sage converts to an Integer: an exact integer, or an
    integral float or rational; refused otherwise, with Sage's message."""
    try:
        return operator.index(x)
    except TypeError:
        pass
    if isinstance(x, float):
        if not x.is_integer() and x == x and abs(x) != float("inf"):
            raise TypeError("cannot convert non-integral float to integer")
        return int(x)
    if hasattr(x, "is_integer") and not hasattr(x, "denominator"):
        if float(x).is_integer():
            return int(x)
        raise TypeError("Attempt to coerce non-integral RealNumber to Integer")
    den = getattr(x, "denominator", None)
    if den is not None:
        den = den() if callable(den) else den
        num = x.numerator() if callable(x.numerator) else x.numerator
        if den == 1:
            return int(num)
        raise TypeError("no conversion of this rational to integer")
    raise TypeError("unable to convert %r to an integer" % (x,))
