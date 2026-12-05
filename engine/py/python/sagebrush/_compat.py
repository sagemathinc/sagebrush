"""What the package uses of Python 3.12's standard library, on 3.10 and 3.11
(the floor is 3.10).  Imported first, by the package's __init__.

fractions.Fraction gains the methods of 3.11's and 3.12's that the Sage layer
uses (Rational._from_coprime_ints, Fraction's is_integer, and 3.11's __int__:
without it int() of a Fraction on 3.10 takes __index__, which the Sage
layer's Rational refuses for a non-integer, where 3.11+ truncates), as they
are defined there, and only where they are missing: on 3.12+ nothing is set, so that path is the
standard library's own, unchanged.  Remove this module once the floor is 3.12.
"""

from fractions import Fraction

if not hasattr(Fraction, "_from_coprime_ints"):
    def _from_coprime_ints(cls, numerator, denominator, /):
        obj = super(Fraction, cls).__new__(cls)
        obj._numerator = numerator
        obj._denominator = denominator
        return obj
    Fraction._from_coprime_ints = classmethod(_from_coprime_ints)
if not hasattr(Fraction, "is_integer"):
    def is_integer(self):
        return self._denominator == 1
    Fraction.is_integer = is_integer
if "__int__" not in Fraction.__dict__:
    import operator

    def __int__(a, _index=operator.index):
        """int(a)"""
        if a._numerator < 0:
            return _index(-(-a._numerator // a._denominator))
        else:
            return _index(a._numerator // a._denominator)
    Fraction.__int__ = __int__
