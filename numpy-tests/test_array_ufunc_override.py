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

    def __gt__(self, other):
        return "NoUfuncs.__gt__", kind(other)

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
# (flatiter operators pass the whole C-order array, direct ufunc calls pass the iterator)
flat = np.array([[1, 2], [3, 4]]).T.flat
next(flat)
t("flat-operator", lambda: flat < A())
t("flat-reflected", lambda: flat < NoUfuncs())
t("flat-ufunc-left", lambda: np.less(flat, A()))
t("flat-ufunc-right", lambda: np.equal(A(), flat))
t("flat-ufunc-add", lambda: np.add(flat, A()))
t("flat-cursor", lambda: flat.index)
# (plain operands are not affected)
t("plain-add", lambda: np.add(arr(), 1))
t("plain-out", lambda: (lambda o: (np.add(arr(), arr(), out=o), o)[1])(np.zeros(3, dtype=int)))
t("plain-reduce", lambda: np.add.reduce(arr()))
t("plain-scalar", lambda: np.add(np.float64(1.5), 2))
t("plain-list", lambda: np.add([1, 2], (3, 4)))
t("plain-operator", lambda: arr() + np.int64(2))


# (a review's cases: an override returning an operand's array is no temporary to reuse; exact 64-bit scalars keep
# their loops; where= takes part; NumPy's order; object and str arrays' operators; out= and sig= as NumPy hands them;
# invalid calls refused before any override; the hook looked up on the type; NotImplemented and None as NumPy)
class Ret:
    def __array_ufunc__(self, u, m, *xs, **kw):
        return xs[0]

    def __radd__(self, b):
        return b


class Kw:
    def __array_ufunc__(self, u, m, *xs, **kw):
        return sorted(kw)


class Q:
    __array_ufunc__ = A.__array_ufunc__


class Static:
    __array_ufunc__ = staticmethod(lambda *xs, **kw: len(xs))


class GivesNoValue:
    def __array_ufunc__(self, *a, **kw):
        return np._NoValue


def refused(f):
    # (an invalid call refused before any override is asked: what is compared is that it raises, Sagebrush's own
    # messages for these calls differing from NumPy's)
    def run():
        try:
            return ("answered", f())
        except Exception:
            return "refused"
    return run


def borrowed():
    b = arr() + 1
    c = (b + Ret()) + 2
    return b.tolist(), c.tolist(), b is c


def instance_hook():
    p = A()
    p.__array_ufunc__ = lambda *a, **kw: "instance"
    return np.add(p, 1)


w = np.int64(2 ** 60 + 1)
t("review-borrowed-array", borrowed)
t("review-wide-add", lambda: np.add(w, 1))
t("review-wide-negative", lambda: np.negative(w))
t("review-wide-uint", lambda: np.subtract(np.uint64(2 ** 63 + 1), 1))
t("review-where-reduce", lambda: np.add.reduce(arr(), where=A()))
t("review-where-none-reduce", lambda: np.add.reduce(arr(), where=NoUfuncs()))
t("review-where-call", lambda: np.add(arr(), arr(), where=A()))
t("review-order-out-subclass", lambda: np.add(A(), Q(), out=B()))
t("review-order-at", lambda: np.add.at(A(), Q(), B()))
t("review-object-eq", lambda: np.array([1, 2], object) == A())
t("review-str-eq", lambda: np.array(["a", "b"]) == A())
t("review-out-positional-none", lambda: np.add(Kw(), 1, None))
t("review-out-tuple-none", lambda: np.add(Kw(), 1, out=(None,)))
t("review-out-ellipsis", lambda: np.add(Kw(), 1, out=...))
t("review-reduce-out-none", lambda: np.add.reduce(Kw(), out=None))
t("review-sig", lambda: np.add(Kw(), 1, sig="ii->i"))
t("review-one-operand", refused(lambda: np.add(A())))
t("review-out-twice", refused(lambda: np.add(A(), 1, arr(), out=arr())))
t("review-sig-and-dtype", lambda: np.add(A(), 1, signature="ii->i", dtype=float))
t("review-unary-reduce", refused(lambda: np.exp.reduce(A())))
t("review-at-without-values", refused(lambda: np.add.at(A(), [0])))
t("review-outer-one", refused(lambda: np.add.outer(A())))
t("review-unknown-keyword", refused(lambda: np.add(A(), 1, unknown=True)))
t("review-instance-hook", instance_hook)
t("review-staticmethod-hook", lambda: np.add(Static(), 1))
t("review-novalue-result", lambda: np.add(GivesNoValue(), 1) is np._NoValue)
t("review-reflected-none", lambda: arr().__radd__(NoUfuncs()))
t("review-decline-names-out", lambda: np.add(1, 2, out=Declines()))


# Priority alone defers to a reflected operator, but never outranks a ufunc override.
class Priority:
    __array_priority__ = 15.0

    def __array__(self, dtype=None, copy=None):
        return np.array([4, 5, 6], dtype=dtype)

    def __radd__(self, other):
        return "reflected"

    def __gt__(self, other):
        return "greater"


class Both(Priority, A):
    pass


for x in (Priority(), Both()):
    t("priority-add", lambda: arr() + x)
    t("priority-reflected", lambda: arr().__rsub__(x))
    t("priority-inplace", lambda: arr().__iadd__(x))
    t("priority-less", lambda: arr() < x)
    t("priority-matmul", lambda: arr().__matmul__(x))


class BadPriority(Priority):
    @property
    def __array_priority__(self):
        raise ValueError("priority unavailable")


p = Priority()
p.__array_priority__ = 0
t("priority-instance", lambda: arr() + p)
t("priority-unreadable", lambda: arr() + BadPriority())


# (matmul is a ufunc: np.matmul and @ ask an overriding operand or out=, as the other ufuncs and operators do)
t("matmul-call", lambda: np.matmul(A(), arr()))
t("matmul-right", lambda: np.matmul(arr(), A()))
t("matmul-out", lambda: np.matmul(arr(), arr(), out=A()))
t("matmul-out-positional", lambda: np.matmul(arr(), arr(), A()))
t("matmul-operator", lambda: arr() @ A())
t("matmul-reflected", lambda: arr().__rmatmul__(A()))
t("matmul-declines", lambda: np.matmul(Declines(), arr()))
t("matmul-none-operator", lambda: arr() @ NoUfuncs())
t("matmul-plain", lambda: np.matmul(np.array([[1, 2]]), np.array([[3], [4]])))
# (a review's cases: an output NumPy refuses before asking any override is refused as before)
t("matmul-out-two-entries", lambda: np.matmul(arr(), arr(), out=(A(), A())))
t("matmul-out-empty-tuple", lambda: np.matmul(A(), arr(), out=()))
t("matmul-positional-ellipsis", lambda: np.matmul(A(), arr(), ...))
t("matmul-keyword-ellipsis", lambda: np.matmul(A(), arr(), out=...))
t("matmul-out-one-none", lambda: np.matmul(A(), arr(), out=(None,)))
