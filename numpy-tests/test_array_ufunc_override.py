# NumPy's __array_ufunc__ override protocol (NEP 13): an operand or output whose type defines __array_ufunc__ takes a
# ufunc call or method, (ufunc, method, *inputs, **kwargs), with the inputs positional and every other given argument
# a keyword (out= a tuple); overriding types are asked a subclass before its superclass, then left to right, inputs then
# outputs; all NotImplemented is a TypeError; __array_ufunc__ = None refuses ufuncs. ndarray operators go through the
# ufunc for such an operand, and defer to its reflected method where it is None. Every printed line is one t() case.
import numpy as np


def t(label, f):
    try:
        r = f()
        print(label, repr(r).replace("\n", "\\n"))
    except Exception as e:
        msg = str(e)
        # (the message names the operands' reprs, with addresses: its words up to them are compared)
        if "returned NotImplemented" in msg:
            msg = msg.split("(")[0] + "(... ): " + msg.rsplit("): ", 1)[1]
        print(label, type(e).__name__ + ":", msg)


def kind(x):
    return type(x).__name__ if not isinstance(x, np.ndarray) else "ndarray%s" % (x.tolist(),)


class A:
    """records what it is asked"""

    def __array_ufunc__(self, ufunc, method, *inputs, **kwargs):
        kw = {k: (tuple(kind(o) for o in v) if k == "out" else v) for k, v in sorted(kwargs.items())}
        return (type(self).__name__, ufunc.__name__, method, tuple(kind(i) for i in inputs), kw)

    def __repr__(self):
        return type(self).__name__ + "()"


class B(A):
    pass


class Declines(A):
    def __array_ufunc__(self, ufunc, method, *inputs, **kwargs):
        return NotImplemented


class Other:
    def __array_ufunc__(self, ufunc, method, *inputs, **kwargs):
        return ("Other", method)

    def __repr__(self):
        return "Other()"


class NoUfuncs:
    __array_ufunc__ = None

    def __radd__(self, other):
        return "NoUfuncs.__radd__"

    def __repr__(self):
        return "NoUfuncs()"


arr = lambda: np.array([1, 2, 3])

# (the probe: each call and method, positional and keyword arguments normalized)
t("call-unary", lambda: np.exp(A()))
t("call-binary-left", lambda: np.add(A(), 1))
t("call-binary-right", lambda: np.add(arr(), A()))
t("call-kwargs", lambda: np.add(A(), 1, dtype=float, where=True, casting="unsafe"))
t("call-out-kw", lambda: np.add(arr(), arr(), out=A()))
t("call-out-tuple", lambda: np.add(arr(), arr(), out=(A(),)))
t("call-out-positional", lambda: np.add(arr(), arr(), A()))
t("call-out-array-input-override", lambda: np.add(A(), 1, out=arr()))
t("reduce", lambda: np.add.reduce(A()))
t("reduce-positional", lambda: np.add.reduce(A(), 0))
t("reduce-keywords", lambda: np.add.reduce(A(), axis=None, keepdims=True))
t("reduce-out", lambda: np.add.reduce(arr(), out=A()))
t("accumulate", lambda: np.add.accumulate(A(), 0, float))
t("outer", lambda: np.multiply.outer(arr(), A()))
t("at", lambda: np.add.at(A(), [0], 1))
t("at-unary", lambda: np.negative.at(A(), [0]))
# (the order: a subclass before its superclass, wherever it is; otherwise left to right)
t("order-subclass-right", lambda: np.add(A(), B()))
t("order-subclass-left", lambda: np.add(B(), A()))
t("order-left-to-right", lambda: np.add(Other(), A()))
t("order-left-to-right-2", lambda: np.add(A(), Other()))
t("order-input-before-out", lambda: np.add(Other(), 1, out=A()))
# (NotImplemented from one: the next is asked; from all: NumPy's TypeError)
t("declines-then-next", lambda: np.add(Declines(), Other()))
t("all-decline", lambda: np.add(Declines(), 1))
t("all-decline-reduce", lambda: np.add.reduce(Declines()))
# (__array_ufunc__ = None: ufuncs refuse it; an ndarray operator defers to its reflected method; in place refuses)
t("none-call", lambda: np.add(arr(), NoUfuncs()))
t("none-operator", lambda: arr() + NoUfuncs())
t("none-operator-inplace", lambda: (lambda a: a.__iadd__(NoUfuncs()))(arr()))
# (ndarray operators through the ufunc)
t("operator-add", lambda: arr() + A())
t("operator-radd", lambda: A() + arr() if hasattr(A, "__add__") else np.ndarray.__radd__(arr(), A()))
t("operator-mul", lambda: arr() * A())
t("operator-less", lambda: arr() < A())
t("operator-eq", lambda: arr() == A())
t("operator-iadd", lambda: (lambda a: a.__iadd__(A()))(arr()))
# (plain operands are not affected)
t("plain-add", lambda: np.add(arr(), 1))
t("plain-out", lambda: (lambda o: (np.add(arr(), arr(), out=o), o)[1])(np.zeros(3, dtype=int)))
t("plain-reduce", lambda: np.add.reduce(arr()))
t("plain-scalar", lambda: np.add(np.float64(1.5), 2))
t("plain-list", lambda: np.add([1, 2], (3, 4)))
t("plain-operator", lambda: arr() + np.int64(2))
