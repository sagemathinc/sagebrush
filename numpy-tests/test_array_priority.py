# NumPy's legacy deferral of ndarray operators (binop_should_defer): an operand without __array_ufunc__ whose
# __array_priority__ (read as a float; none, or one that doesn't convert, is -1e6) is above an ndarray's 0.0 gets the
# forward operator: NotImplemented, so Python asks its reflected method, whether or not it has one. The in-place
# operators defer too; reflected methods never do. Every printed line is one t() case.
import numpy as np


def t(label, f):
    try:
        r = f()
        print(label, repr(r).replace("\n", "\\n"))
    except Exception as e:
        # (a TypeError's message is Python's or NumPy's wording: the type only)
        print(label, type(e).__name__ if isinstance(e, TypeError) else type(e).__name__ + ": " + str(e))


class W:
    def __init__(self, v):
        self.v = v

    def __array__(self, dtype=None, copy=None):
        return np.array(self.v)

    def __repr__(self):
        return "W()"


class P(W):
    __array_priority__ = 1

    def __radd__(self, other):
        return 7

    def __rsub__(self, other):
        return 8

    def __rmatmul__(self, other):
        return 9

    def __eq__(self, other):
        return "P.__eq__"

    def __lt__(self, other):
        return "P.__lt__"

    def __gt__(self, other):
        return "P.__gt__"


class Low(P):
    __array_priority__ = -5


class Text(P):
    __array_priority__ = "high"


class NoOps(W):
    __array_priority__ = 1


class OnInstance(W):
    def __init__(self, v):
        W.__init__(self, v)
        self.__array_priority__ = 2.5

    def __radd__(self, other):
        return "OnInstance.__radd__"


class FromFloat(W):
    class _P:
        def __float__(self):
            return 3.0

    __array_priority__ = _P()

    def __radd__(self, other):
        return "FromFloat.__radd__"


a = lambda: np.array([1, 2])
t("review-B3632-row7", lambda: np.array([1]) + P([1]))
t("add", lambda: a() + P([1, 1]))
t("sub", lambda: a() - P([1, 1]))
t("matmul", lambda: a() @ P([1, 1]))
t("mul-without-the-operator", lambda: a() * P([1, 1]))
t("eq", lambda: a() == P([1, 1]))
t("lt-reflected-gt", lambda: a() < P([1, 1]))
t("flat-reflected-gt", lambda: a().flat < P([1, 1]))
t("flat-low-priority", lambda: a().flat < Low([2, 1]))
t("ne-default", lambda: a() != P([1, 1]))
t("iadd", lambda: (lambda x: (x.__iadd__(P([1, 1])), x.tolist()))(a()))
t("iadd-statement", lambda: (lambda x: [x := x, exec("x += P([1, 1])", {"x": x, "P": P}, ns := {}), ns["x"]][2])(a()))
t("reflected-radd", lambda: a().__radd__(P([1, 1])))
t("low-priority", lambda: a() + Low([1, 1]))
t("text-priority", lambda: a() + Text([1, 1]))
t("no-operators", lambda: a() + NoOps([1, 1]))
t("no-operators-eq", lambda: a() == NoOps([1, 2]))
t("instance-priority", lambda: a() + OnInstance([1, 1]))
t("float-protocol-priority", lambda: a() + FromFloat([1, 1]))
t("plain-wrapper", lambda: a() + W([1, 1]))
t("scalar-operand", lambda: np.float64(1.5) + P([1, 1]))
t("python-list", lambda: a() + [1, 1])


# (a review's cases: NumPy reads the priority as PyFloat_AsDouble does, never parsing a str or bytes, and clears an
# error from the lookup or the conversion: no priority, so the operation is the array's)
class Raising(P):
    @property
    def __array_priority__(self):
        raise ValueError("no priority")


class Indexed(P):
    class _I:
        def __index__(self):
            return 2

    __array_priority__ = _I()


t("review-str-priority", lambda: a() + type("S", (P,), {"__array_priority__": "2"})([1, 1]))
t("review-bytes-priority", lambda: a() + type("B", (P,), {"__array_priority__": b"2"})([1, 1]))
t("review-bytearray-priority", lambda: a() + type("BA", (P,), {"__array_priority__": bytearray(b"2")})([1, 1]))
t("review-str-priority-matmul", lambda: a() @ type("S", (P,), {"__array_priority__": "2"})([1, 1]))
t("review-raising-priority", lambda: a() + Raising([1, 1]))
t("review-raising-priority-eq", lambda: a() == Raising([1, 2]))
t("review-index-priority", lambda: a() + Indexed([1, 1]))
