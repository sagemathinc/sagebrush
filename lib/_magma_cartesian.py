"""Cartesian products in Magma mode: car< >, CartesianProduct and CartesianPower, their elements and parts, loaded on
first use.  The product itself is lib/_magma.py's _MPairUniverse, a tuple's universe."""

import _magma as _m
from _magma import MList, MRange, MSeq, MSet, MTuple, MagmaError, _MPairUniverse, _arg_error, _bad_types, _int


def _part(R):
    """Whether R can be a part of a product: a set, a sequence or a structure."""
    return (isinstance(R, (MSet, MSeq, MRange, _MPairUniverse, _m._MFinField, _m._MResRing, _m._MFFPolyRing, _m._MMRing, _m._MVectorSpace))
            or _m._is_struct(R) or _m._is_perm_group(R) or type(R).__name__ == "_MStrings")


def product(parts, where, pos=None):
    for k, R in enumerate(parts):
        if not _part(R):
            if hasattr(R, "_magma_contains") or hasattr(R, "_magma_coerce"):
                raise MagmaError("a Cartesian product with this structure is not supported yet", where, True, pos)
            raise MagmaError("Argument %d is not a structure" % (k + 1), where, True, pos)
    return _MPairUniverse(tuple(parts))


def CartesianProduct(*args):
    if len(args) == 1 and isinstance(args[0], MSeq) and not len(args[0]):
        raise _arg_error("CartesianProduct", "Sequence must contain structures only")
    if len(args) == 1 and isinstance(args[0], (MSeq, MTuple)) and all(_part(R) for R in args[0]):
        return _MPairUniverse(tuple(args[0]))
    if len(args) == 2 and all(_part(R) for R in args):
        return _MPairUniverse(args)
    raise _bad_types("CartesianProduct", args)


def CartesianPower(*args):
    if len(args) != 2 or not _part(args[0]) or not _int(args[1]):
        raise _bad_types("CartesianPower", args)
    if args[1] < 0:
        raise _arg_error("CartesianPower", "Argument 2 (%d) should be >= 0" % args[1])
    return _MPairUniverse((args[0],) * args[1])


def refused(C, x):
    """The error of C!x."""
    if isinstance(x, MTuple) and len(x) == len(C.rings) and any(isinstance(R, (MSet, MSeq, MRange)) for R in C.rings):
        return MagmaError("Illegal coercion", "'!'", False)
    return MagmaError("Illegal coercion\nLHS: SetCart\nRHS: %s" % ("<>" if isinstance(x, MTuple) else "[%s]" % _m._ext_type(x[0]) if isinstance(x, (MSeq, MRange)) and len(x) else _m._ext_type(x)), "'!'", False)


def Rep(*args, name="Rep"):
    """An element of a collection: the first one of a set, the last of a sequence, as Magma's."""
    if len(args) != 1 or not isinstance(args[0], (MSet, MSeq, MRange, _MPairUniverse, _m._MFinField)):
        raise _bad_types(name, args)
    S = args[0]
    if isinstance(S, (MSeq, MRange)) and _m._more().size(S):
        return S[-1] if isinstance(S, MSeq) else S.b
    if isinstance(S, MSet) and S.kind == "multi" and S.items:
        return MSet(S.items).ordered()[0]
    for x in _m._iter(S):
        return x
    raise _arg_error(name, "Argument 1 is not non-empty")


def Prune(*args):
    """A sequence, a list, a tuple or a string without its last element."""
    if len(args) != 1 or not isinstance(args[0], (MSeq, MRange, MList, MTuple, str)):
        raise _bad_types("Prune", args)
    s = args[0]
    if isinstance(s, MTuple):
        if not len(s):
            raise _arg_error("Prune", "Length of argument 1 must be greater than 0")
        return MTuple(s[:-1])
    if isinstance(s, str):
        return s[:-1]
    if not (s.size() if isinstance(s, MRange) else len(s)):
        raise _arg_error("Prune", "Argument 1 is not non-empty" if isinstance(s, MList) else "Sequence argument 1 must be non-empty")
    if isinstance(s, MList):
        return MList(list(s)[:-1])
    if isinstance(s, MRange):
        return MSeq([], _m._ZZ) if s.size() == 1 else MRange(s.a, s.b - s.c, s.c)
    return _m._index(s, MRange(1, len(s) - 1))


def _infinite(R):
    return _m._type_name(R) in _m._NO_ITERATION or R is _m._ZZ or R is _m._QQ


def card(C):
    n = 1
    for k, R in enumerate(C.rings):
        if _infinite(R):
            raise MagmaError("Component %d is not known to be finite" % (k + 1), "'#'", True)
        n *= R.size() if isinstance(R, MRange) else _m._card(R)
    return n


def elements(C):
    """The elements, the last part running fastest: made one at a time."""
    parts = [R if isinstance(R, MRange) else list(_m._iter(R)) for R in C.rings]
    sizes = [R.size() if isinstance(R, MRange) else len(R) for R in parts]
    if not all(sizes):
        return
    at = [0] * len(parts)
    now = [R[0] for R in parts]
    while True:
        yield MTuple(now)
        k = len(parts) - 1
        while k >= 0 and at[k] == sizes[k] - 1:
            at[k], now[k] = 0, parts[k][0]
            k -= 1
        if k < 0:
            return
        at[k] += 1
        now[k] = parts[k][at[k]]


def NumberOfComponents(*args):
    if len(args) != 1 or not isinstance(args[0], _MPairUniverse):
        raise _bad_types("NumberOfComponents", args)
    return len(args[0].rings)


def Component(*args):
    if len(args) != 2 or not isinstance(args[0], _MPairUniverse) or not _int(args[1]):
        raise _bad_types("Component", args)
    return part(*args, "'Component'")


def part(C, i, where, pos=None):
    """The i-th part of the product C."""
    if not 1 <= i <= len(C.rings):
        raise MagmaError("Index 1 (%d) should be in the range [1 .. %d]" % (i, len(C.rings)), where, True, pos)
    return C.rings[i - 1]
