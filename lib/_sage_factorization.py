"""The arithmetic and the order of factorizations (FactorizationOrder, lib/_parents.py), loaded at the first
product, power or comparison of one."""

import _parents
import operator as _op
from _parents import FactorizationOrder, _Fraction as _F, _remake_factorization


def _numbers(self):
    """The value when it is an integer or a rational number, else None."""
    v = self.value() if hasattr(self, "value") else None
    return v if isinstance(v, (int, _F)) else None


def _add(self, other):
    # (a list's own + would join the pairs)
    if not hasattr(self, "value") or isinstance(other, list) and not hasattr(other, "value"):
        return NotImplemented
    return self.value() + (other.value() if isinstance(other, FactorizationOrder) else other)


def _multiply(self, other):
    # (a list's own * would repeat the pairs)
    if not hasattr(self, "value") or isinstance(other, list) and not hasattr(other, "value"):
        return NotImplemented
    w = other.value() if isinstance(other, FactorizationOrder) else other
    if isinstance(w, (int, _F)) and not w and _numbers(self) is not None:
        import sage_all
        return sage_all.Factorization([(sage_all.Integer(0), 1)] + [t for t in self if t[0]], self._unit)
    if isinstance(w, (int, _F)) and not w and self:
        return _remake_factorization(type(self), [(self[0][0] * 0, 1)] + [t for t in self if t[0]], self.__dict__)
    if _numbers(self) is None or not isinstance(w, (int, _F)) or not w:
        v = self.value() * w
        return v.factor() if hasattr(v, "factor") else NotImplemented
    import sage_all
    e = dict(self)
    G = other if isinstance(other, FactorizationOrder) else sage_all.factor(w)
    for p, k in G:
        e[p] = e.get(p, 0) + k
    return sage_all.Factorization(sorted((p, k) for p, k in e.items() if k), self._unit * G._unit)


def _power(self, n):
    """The n-th power: of the unit and of each factor; a negative one for
    the factorization of a number.

    EXAMPLES::

        sage: factor(12)^2, factor(12)^-1, ~factor(-2/3), factor(12) * factor(12)^-1
        (2^4 * 3^2, 2^-2 * 3^-1, -1 * 2^-1 * 3, 1)
        sage: F = factor(QQ['x'](2)); F^2, F^3, ~F, (F^2).value(), F^0, factor(-1)^-2
        (4, 8, 1/2, 4, 1, 1)
        sage: R.<x> = QQ[]; (2*x + 2).factor()^2, ((2*x + 2).factor()^2).value()
        ((4) * (x + 1)^2, 4*x^2 + 8*x + 4)
    """
    if not isinstance(n, int) or not hasattr(self, "value") and n < 1:
        return NotImplemented
    n, u = int(n), self._unit
    if _numbers(self) is not None:
        import sage_all
        if n < 0 and isinstance(u, int) and u not in (1, -1):
            u = sage_all.QQ(u)
        return sage_all.Factorization([(p, k * n) for p, k in self] if n else [], (u if n % 2 else 1) if u in (1, -1) else u ** n)
    if n < 1:
        return NotImplemented
    state = dict(self.__dict__, _unit=u ** n)
    if state.get("_cv") is not None:
        state["_cv"] **= n
    return _remake_factorization(type(self), [(p, k * n) for p, k in self], state)


def _invert(self):
    r = _power(self, -1)
    if r is NotImplemented:
        raise TypeError("the inverse of this factorization is not available in sagebrush")
    return r


def _order(self, other, op):
    if not isinstance(other, FactorizationOrder):
        if isinstance(other, list):
            # (a list's own comparison would answer)
            raise TypeError("'%s' not supported between instances of '%s' and '%s'"
                            % (op, type(self).__name__, type(other).__name__))
        return None
    if hasattr(self, "_order_ideals") or hasattr(other, "_order_ideals"):
        if type(self) is not type(other):
            raise TypeError("'%s' not supported between factorizations of an ideal and of a number" % op)
        return self._order_ideals(other)
    a, b = self.value(), other.value()
    if any(not isinstance(v, (int, _F)) and _parents._layer(v)[0] is None for v in (a, b)):
        # (real and complex numbers)
        return -1 if self._ordered(other, _op.lt, op) else 1 if self._ordered(other, _op.gt, op) else 0
    if not all(isinstance(v, (int, _F)) for v in (a, b)):
        P, Q = _parents.parent_of(a), _parents.parent_of(b)
        if P is not Q:
            # (in the ring where the two meet)
            c, d = _parents._characteristic(a), _parents._characteristic(b)
            try:
                if c != d and not any(isinstance(v, int) or P.base_ring() is _parents._ZZ[0] for v, P in ((a, P), (b, Q))):
                    raise TypeError
                a, b = (a - b) + b, (b - a) + a
            except TypeError:
                raise TypeError("unsupported operand parent(s) for %s: '%s' and '%s'" % (op, P, Q)) from None
    r = _compare_values(a, b)
    if not r:
        try:
            r = (self._unit > other._unit) - (self._unit < other._unit)
        except TypeError:
            pass  # (units without an order, equal values)
    return r


def _compare_values(a, b):
    """-1, 0 or 1: how two numbers, or two polynomials of one ring, compare:
    polynomials in one variable by degree, then by the coefficients from the
    leading one."""
    if any(_parents._is_a(v, _parents._SEVERAL) or not (isinstance(v, (int, _F)) or hasattr(v, "list")) for v in (a, b)) or all(
            isinstance(v, (int, _F)) for v in (a, b)):
        return (a > b) - (a < b)
    K = _parents.parent_of(a)
    K = getattr(K, "_base", None)
    a, b = ([v] if isinstance(v, (int, _F)) else list(v.list())[::-1] for v in (a, b))
    if len(a) != len(b):
        return -1 if len(a) < len(b) else 1
    for s, t in zip(a, b):
        if s != t:
            if _parents._is_a(s, _parents._NUMBER_FIELD):
                from _sage_nfpoly import _element_key
                return -1 if _element_key(K)(s, t) < 0 else 1
            return -1 if s < t else 1
    return 0
