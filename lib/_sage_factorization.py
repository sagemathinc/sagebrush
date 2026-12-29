"""The arithmetic and the order of factorizations (FactorizationOrder, lib/_parents.py), loaded at the first
product, power or comparison of one."""

import _parents
import operator as _op
from _parents import FactorizationOrder, _Fraction as _F, _remake_factorization


def _add(self, other):
    # (a list's own + would join the pairs)
    if not hasattr(self, "value") or isinstance(other, list) and not hasattr(other, "value"):
        return NotImplemented
    return self.value() + (other.value() if isinstance(other, FactorizationOrder) else other)


def _multiply(self, other, sign=1):
    import sage_all
    if hasattr(self, "_order_ideals"):
        v = other.value() if isinstance(other, FactorizationOrder) else other
        return (self.value() * v ** sign).factor()
    if isinstance(other, FactorizationOrder):
        terms = list(other)
        u = other.unit()
    elif isinstance(other, (list, str, bytes)):
        return NotImplemented
    else:
        terms, u = [(other, 1)], 1
    if not self.is_commutative() or (isinstance(other, FactorizationOrder) and not other.is_commutative()):
        if isinstance(other, FactorizationOrder) and u != other.universe().one():
            terms.insert(0, (u, 1))
        if sign < 0:
            terms = [(p, -e) for p, e in reversed(terms)]
        return sage_all.Factorization(list(self) + terms, self.unit())
    if sign < 0:
        u = _inverse_unit(u)
    pairs = list(self) + [(p, e * sign) for p, e in terms]
    # Promote a scalar factor to a constant in the polynomial ring.
    rings = [p.parent() for p, e in pairs if _parents._is_a(p, _parents._POLYNOMIALS + _parents._SEVERAL)]
    if rings and all(r == rings[0] for r in rings):
        pairs = [(rings[0](p) if isinstance(p, (int, _F)) else p, e) for p, e in pairs]
    return sage_all.Factorization(pairs, self.unit() * u)


def _inverse_unit(u):
    if isinstance(u, int):
        import sage_all
        return sage_all.QQ(1) / u
    return 1 / u


def _power(self, n):
    """Scale commuting exponents or repeat an ordered product."""
    if not isinstance(n, int):
        return NotImplemented
    n = int(n)
    if not self.is_commutative():
        import sage_all
        if not n:
            return sage_all.Factorization([])
        if n == 1:
            return self
        terms = list(self)
        identity = self.universe().one()
        if self.unit() != identity:
            terms.insert(0, (self.unit(), 1))
        if n < 0:
            terms = [(p, -e) for p, e in reversed(terms)]
        if len(terms) == 1:
            p, e = terms[0]
            terms = [(p, e * abs(n))]
        else:
            terms *= abs(n)
        return sage_all.Factorization(terms, identity)
    unit = self.unit()
    u = _inverse_unit(unit) ** (-n) if n < 0 else unit ** n
    state = dict(self.__dict__, _unit=u)
    if state.get("_cv") is not None:
        state["_cv"] **= n
    return _remake_factorization(type(self), [(p, int(e) * n) for p, e in self if n] if n != 1 else list(self), state)


def _invert(self):
    result = _power(self, -1)
    if result and type(result[0][0]).__name__ == "Expression":
        list.reverse(result)
    result.sort()
    return result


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
