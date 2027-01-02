"""Finite-field operations in Magma mode, using the shared field arithmetic."""

import _magma as _m


def _unavailable(name):
    raise _m._Refusal("%s for this argument is not supported yet." % name,
                      "'%s'" % name, True, _m._call_pos(name))


def _field(name, F):
    if not isinstance(F, _m._MFinField):
        _unavailable(name)
    return F


def _ordinary(name, x):
    if not _m._is_ff(x) or _m._ffwrap(x.parent()).tower_base is not None:
        _unavailable(name)


def AbsoluteTrace(x):
    _ordinary("AbsoluteTrace", x)
    return _m._ff_absolute("Trace", x)


def AbsoluteNorm(x):
    _ordinary("AbsoluteNorm", x)
    return _m._ff_absolute("Norm", x)


def Frobenius(x):
    _ordinary("Frobenius", x)
    return x if x.parent().degree() == 1 else x.frobenius()


def IsPrimeField(F):
    return _field("IsPrimeField", F).n == 1


def One(F):
    return _field("One", F).K(1)


def IsIdempotent(x):
    if not _m._is_ff(x):
        _unavailable("IsIdempotent")
    return x * x == x


AREAS = ["finite fields"]
PARAMS = {}
TAKES = {name: {str: {0}, bool: {0}} for name in _m._PIECES[__name__].split()}

HELP = {
    "AbsoluteTrace": (
        "Sum of the conjugates of a GF element over its prime field.",
        "> AbsoluteTrace(GF(25)!4);\n3",
        "Both conjugates are 4, and 8 reduces to 3 modulo 5."),
    "AbsoluteNorm": (
        "Product of the conjugates of a GF element over its prime field.",
        "> AbsoluteNorm(GF(25)!3);\n4",
        "Both conjugates are 3, and 9 reduces to 4 modulo 5."),
    "Frobenius": (
        "Raise an element of GF(q) to the characteristic of its field.",
        "> F<a> := GF(8); Frobenius(a) eq a^2;\ntrue",
        "The characteristic of the field with eight elements is two."),
    "IsPrimeField": (
        "Whether a finite field has degree one over its prime field.",
        "> IsPrimeField(GF(49));\nfalse",
        "The degree of the field with 49 elements over GF(7) is two."),
    "One": (
        "The multiplicative identity of a finite field.",
        "> One(GF(13));\n1",
        "Multiplication by 1 preserves each residue modulo 13."),
    "IsIdempotent": (
        "Whether a finite field element equals its square.",
        "> IsIdempotent(GF(11)!4);\nfalse",
        "The square of 4 reduces to 5 modulo 11."),
}
