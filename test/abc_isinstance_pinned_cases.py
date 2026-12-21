# isinstance(x, SomeABC) when x.__class__ raises: CPython 3.14.10's C _abc reads __class__ with
# PyObject_GetOptionalAttr (gh-153772), so an AttributeError falls back to type(x) and any other exception
# propagates; earlier 3.14.x (PyObject_GetAttr) raised the AttributeError.  Compared by abc-isinstance.test.ts with
# rows recorded from CPython 3.14.10, not with the local python3, which may be an older 3.14.x.
import abc


class A(abc.ABC):
    pass


class Unavailable:
    @property
    def __class__(self):
        raise AttributeError("unavailable")


class UnavailableSub(A):
    @property
    def __class__(self):
        raise AttributeError("unavailable")


class Boom:
    @property
    def __class__(self):
        raise KeyError("boom")


class BoomSub(A):
    @property
    def __class__(self):
        raise KeyError("boom")


def show(label, f):
    try:
        r = f()
        r = f"{type(r).__name__} {r!r}"
    except BaseException as e:
        r = "!! " + type(e).__name__
    print(f"{label} | {r}")


show("isinstance with __class__ raising AttributeError, unrelated class, ABC", lambda: isinstance(Unavailable(), A))
show("isinstance with __class__ raising AttributeError, ABC subclass", lambda: isinstance(UnavailableSub(), A))
show("isinstance with __class__ raising KeyError, unrelated class, ABC", lambda: isinstance(Boom(), A))
show("isinstance with __class__ raising KeyError, ABC subclass", lambda: isinstance(BoomSub(), A))
