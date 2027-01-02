"""Associative arrays of Magma mode, loaded on first use: values kept by an index of any one universe, with the rules
and the words of Magma 2.18-5."""

import _magma as _m
from _magma import MagmaError, MSet, _AssocBase, _DELETE, _Fraction, _bad_types


def _keep(universe=None):
    return MSet((), "set", universe)


class _MStrings:
    """Strings(): the structure of the strings, a monoid: 1 in it is the empty one."""

    _collects = True

    def __repr__(self):
        return "String structure"

    def _cat(self):
        return "MonStg"

    def _magma_contains(self, x):
        if type(x) is not str:
            raise MagmaError("Bad argument types", "'in'", True)
        return True

    def _magma_coerce(self, x):
        if type(x) is str:
            return x
        if _m._int(x) and x == 1:
            return ""
        raise MagmaError("Illegal coercion\nLHS: MonStg\nRHS: %s" % ("[%s]" % _m._elt_type(x) if isinstance(x, (_m.MSeq, _m.MRange)) else _m._ext_type(x)), "'!'", False)


_STRINGS = _MStrings()


def Strings(*args):
    if args:
        raise _bad_types("Strings", args)
    return _STRINGS


def _declared(s):
    """The set or sequence that the indexes s are declared to be from, or None."""
    return s.universe if isinstance(s.universe, (MSet, _m.MSeq, _m.MRange)) else None


def _sample(u):
    """An element of the structure u, or None."""
    if isinstance(u, _m._MPairUniverse):
        parts = [_sample(R) for R in u.rings]
        return None if None in parts else _m.MTuple(parts)
    if _m._is_perm_group(u):
        return u._identity()
    try:
        return _m._coerce(u, 0)
    except MagmaError:
        return None


def _name(U):
    """The structure U as Magma prints it in an array: a field or an order by the variable that holds it."""
    if isinstance(U, _m._MResRing):
        return "IntegerRing(%d)" % U.m
    if isinstance(U, _m._MFinField):
        return _m._gf_name(U)
    if _m._is_perm_group(U):
        return _m._groups().map_name(U).replace("$", _m._global_name(U) or "$", 1)
    named = isinstance(U, (_m._NFField, _m.RealField_, _m._MOrder))
    return named and _m._global_name(U) or _m._inline(U)


def _clash(pos):
    # (two indexes become equal in the larger universe, 1 and 6 in GF(5): Magma keeps the value of one of them, and
    # which one depends on its own order of the indexes)
    return MagmaError("an index in whose universe two indexes of the array are equal is not supported yet", ":=", True, pos)


class MAssoc(_AssocBase):
    """keys: the set of the indexes, which knows their universe; vals: the values, by the set's own keys; tag: one object
    for an array and its copies until one of them is written into, as Magma's cmpeq tells them apart (None: a null one)."""

    __slots__ = ("keys", "vals", "strings", "tag", "_held")
    _magma_block = True  # (printed on a line of its own after other values, as Magma's)

    def __init__(self, keys=None, vals=None, strings=False, tag=None):
        self.tag = tag
        # (strings: declared, or once an index was one)
        self.strings = strings
        self.keys = _keep(_STRINGS if strings else None) if keys is None else keys
        self.vals = {} if vals is None else vals

    def _copy(self, depth=0):
        return MAssoc(_m._own(self.keys, None, depth + 1), {k: _m._own(v, None, depth + 1) for k, v in self.vals.items()}, self.strings, self.tag)

    def _null(self):
        return not self.strings and not self.keys.items and _m._fixed_universe(self.keys) is None and getattr(self.keys, "_wit", None) is None

    def _find(self, x, where, pos):
        """x as an index of this universe, for a read."""
        s, U = self.keys, _declared(self.keys)
        if U is not None and _m._member_of(U, x) is _m._NOCOERCE:
            raise MagmaError("Object is not in the %s" % ("set" if isinstance(U, MSet) else "sequence"), where, False, pos)
        if s.items and type(x) is type(s.items[0]) in (int, str, _m._Cat):
            return s._item_key(x)
        try:
            return s._item_key(_m._lift("Include", s, x))
        except MagmaError:
            # (a vector, by its space; a curve is itself alone)
            rep = s.items[0] if s.items else getattr(s, "_wit", None)
            if isinstance(rep, _m._MVector):
                try:
                    return s._item_key(_m._coerce(_m.Parent(rep), x))
                except MagmaError:
                    pass
            elif _m._is_curve(x) and _m._is_curve(rep):
                return s._item_key(x)
            whole = isinstance(x, _Fraction) and _m.Universe(s) is _m._ZZ
            raise MagmaError("Rational argument is not a whole integer" if whole else "Illegal coercion", where, False, pos) from None

    def _place(self, x, pos):
        """x as an index, for a write: a new one, or one outside the universe, can make the universe larger."""
        s = self.keys
        rep = s.items[0] if s.items else getattr(s, "_wit", None)
        if rep is None and _declared(s) is not None:
            rep = next((y for y in _m._iter(_declared(s)) if y is not _m._UNDEF), None)
        if not self._null() and _m._is_curve(rep) != _m._is_curve(x):
            # (curves are indexes beside curves only)
            raise MagmaError("No over-structure for index and index universe", ":=", False, pos)
        if _declared(s) is not None and _m._member_of(s.universe, x) is _m._NOCOERCE:
            self._widen(s.universe, x, pos)
            s = self.keys
        if s.items and type(x) is type(s.items[0]) in (int, str, _m._Cat):
            s.add(x)
            return s._item_key(x)
        if _m._is_curve(x) and s.items and s._item_key(x) in self.vals:
            return s._item_key(x)  # (a curve is itself alone)
        if type(x) is str and self._null():
            self.strings = True
            s = self.keys = _keep(_STRINGS)
        try:
            y = x if self._null() else _m._lift("Include", s, x)
            if s.items:
                s.add(y)
                return s._item_key(y)
            new = _m._set([y], universe=s.universe)
        except MagmaError:
            new = self._larger(x, pos)
        if len(new.items) != len(s.items) + 1:
            raise _clash(pos)
        self.vals = {new._item_key(b): self.vals[s._item_key(a)] for a, b in zip(s.items, new.items)}
        self.keys = new
        return new._item_key(new.items[-1])

    def _larger(self, x, pos):
        """The indexes and x over the universe that holds them all: the indexes so far converted, in their order."""
        s, bad = self.keys, MagmaError("No over-structure for index and index universe", ":=", False, pos)
        items = list(s.items)
        if not items:
            # (all removed, or none yet: the universe stands, by an element of it)
            items = [getattr(s, "_wit", None)]
            if items[0] is None:
                items = [_sample(_m._fixed_universe(s))]
            if items[0] is None:
                raise MagmaError("an index outside this universe is not supported yet", ":=", True, pos)
        if self.strings or type(x) is str or isinstance(x, _m._Cat) != isinstance(items[0], _m._Cat):
            raise bad
        try:
            new = _m._set([*items, x])
            if s.items:
                return new
            y = new.items[-1]
            try:
                return _m._set([y], universe=_m.Universe(new))
            except MagmaError as e:
                if "supported" not in str(e):
                    raise
                return _m._set([y])  # (a set of sets: known by its elements)
        except MagmaError as e:
            if "supported" in str(e):
                raise
            raise bad from None

    def _widen(self, declared, x, pos):
        """The declared indexes a set or sequence, x not among them: from here on over the universe of that set, or over
        one that holds x too, as Magma's."""
        bad = MagmaError("No over-structure for index and index universe", ":=", False, pos)
        first = next((y for y in _m._iter(declared) if y is not _m._UNDEF), None)
        if (type(first) is str) != (type(x) is str) and first is not None:
            raise bad
        try:
            s = _m._set([*self.keys.items, *(() if first is None else (first,)), x])
            try:
                u = _STRINGS if type(x) is str else _m.Universe(s)
            except MagmaError as e:
                if "supported" not in str(e):
                    raise
                u = None  # (a set of sets: known by its elements)
            new = _m._set(self.keys.items, universe=u)
        except MagmaError as e:
            if "supported" in str(e):
                raise
            raise bad from None
        if len(new.items) != len(self.keys.items):
            raise _clash(pos)
        self.strings = type(x) is str
        self.vals = {new._item_key(b): self.vals[self.keys._item_key(a)] for a, b in zip(self.keys.items, new.items)}
        self.keys = new

    def _magma_index(self, x, pos=None):
        if self._null():
            raise MagmaError("Illegal null indexed set", "'[]'", True, pos)
        k = self._find(x, "'[]'", pos)
        if k not in self.vals:
            raise MagmaError("Value for given index is not set", "'[]'", True, pos)
        return self.vals[k]

    def _assign(self, x, path, val, pos):
        if len(path) == 1:
            new = val if val is _DELETE else _m._own(val)
        else:
            try:
                old = self.vals[self._find(x, ":=", pos)]
            except (MagmaError, KeyError):
                raise MagmaError("Index not present", ":=", False, pos) from None
            new = _m._assign_path(old, path[1:], val)
        k = self._place(_m._own(x), pos)  # (a copy, as of a value: the program may write into x afterwards)
        self.vals[k] = new
        self.tag = object()
        return self

    def _magma_card(self):
        return len(self.keys)

    def __len__(self):
        return len(self.keys)

    def _universe(self):
        if self._null():
            raise MagmaError("Illegal null set", "'Universe'", True)
        if self.strings:
            return _STRINGS
        s = self.keys
        if not s.items and _m._fixed_universe(s) is None:
            s = _m._set([s._wit])  # (all removed)
        return _m.Universe(s)

    def __repr__(self):
        if self._null():
            return "Null Associative Array"
        return "Associative Array with index universe " + _name(self._universe())

    def __hash__(self):
        raise MagmaError("Invalid set universe (no hashing algorithm)", "{ ... }", True)


def AssociativeArray(*args):
    if len(args) > 1:
        raise _bad_types("AssociativeArray", args)
    if not args:
        return MAssoc()
    R = args[0]
    if R is _STRINGS:
        return MAssoc(strings=True, tag=object())
    if not (_m._is_struct(R) or isinstance(R, (_m._MFinField, _m._MResRing, _m._MPairUniverse, _m._MVectorSpace, _m._MOrder, _m.MSeq, _m.MRange, MSet)) or R is _m._ZZ or R is _m._QQ
            or _m._is_perm_group(R)):
        if isinstance(R, (_m._MFFPolyRing, _m._MFFVecSpace) + ((_m._AbGroup,) if _m._AbGroup else ())) or _m._is_curve(R):
            raise MagmaError("an array with this structure for its indexes is not supported yet", "'AssociativeArray'", True)
        raise _bad_types("AssociativeArray", args)
    if isinstance(R, (MSet, _m.MSeq)) and not len(R) and _m._fixed_universe(R) is not None:
        R = _m._fixed_universe(R)  # ({ GF(7) | }: no element to be in, so its universe)
    return MAssoc(_m._set([], universe=_m._own(R)), tag=object())


def Keys(*args):
    if len(args) != 1 or not isinstance(args[0], MAssoc):
        raise _bad_types("Keys", args)
    return _m._own(args[0].keys)


def defined(A, x):
    if A._null():
        return _m._multi([False, _m._NOVAL])
    k = A._find(x, "'IsDefined'", None)
    return _m._multi([True, A.vals[k]]) if k in A.vals else _m._multi([False, _m._NOVAL])


def IsDefined(*args):
    """Whether an array has a value at the index, and the value; whether a sequence or list has an entry at a place."""
    if len(args) == 2 and isinstance(args[0], MAssoc):
        return defined(*args)
    if len(args) != 2 or not isinstance(args[0], (_m.MSeq, _m.MRange, _m.MList)) or not _m._int(args[1]):
        raise _bad_types("IsDefined", args)
    s, i = args
    if i < 1:
        raise _m._arg_error("IsDefined", "Argument 2 (%d) should be >= 1" % i)
    if isinstance(s, _m.MRange):
        return i <= s.size()
    return i <= len(s) and s[i - 1] is not _m._UNDEF


def remove(A, x):
    if A._null():
        return A
    k = A._find(x, "'Remove'", None)
    A = A._copy()
    A.tag = object()
    if k in A.vals:
        s, old = A.keys, A.keys.keys[k]
        _m._remember(s)
        s.remove(old)
        del A.vals[k]
        if not A.vals and not A.strings and _m._fixed_universe(s) is None and getattr(s, "_wit", None) is None:
            s._wit = old  # (the last one: the universe stands, as Magma's, by a tuple, a boolean, a set, a vector or a curve too)
    return A
