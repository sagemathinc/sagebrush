"""Associative arrays of Magma mode, loaded on first use: values kept by an index of any one universe, with the rules
and the words of Magma 2.18-5."""

import _magma as _m
from _magma import MagmaError, MSet, _AssocBase, _DELETE, _Fraction, _bad_types


def _keep(universe=None):
    return MSet((), "set", universe)


class _MStrings:
    """Strings(): the structure of the strings."""

    def __repr__(self):
        return "String structure"

    def _cat(self):
        return "MonStg"

    def _magma_contains(self, x):
        return isinstance(x, str)

    def _magma_coerce(self, x):
        return x if isinstance(x, str) else _m._NOCOERCE


_STRINGS = _MStrings()


def Strings(*args):
    if args:
        raise _bad_types("Strings", args)
    return _STRINGS


def _clash(pos):
    # (two indexes become equal in the larger universe, 1 and 6 in GF(5): Magma keeps the value of one of them, and
    # which one depends on its own order of the indexes)
    return MagmaError("an index in whose universe two indexes of the array are equal is not supported yet", ":=", True, pos)


class MAssoc(_AssocBase):
    """keys: the set of the indexes, which knows their universe; vals: the values, by the set's own keys."""

    __slots__ = ("keys", "vals", "strings")
    _magma_block = True  # (printed on a line of its own after other values, as Magma's)

    def __init__(self, keys=None, vals=None, strings=False):
        # (strings: declared, or once an index was one)
        self.strings = strings
        self.keys = _keep() if keys is None else keys
        self.vals = {} if vals is None else vals

    def _copy(self, depth=0):
        return MAssoc(_m._own(self.keys, None, depth + 1), {k: _m._own(v, None, depth + 1) for k, v in self.vals.items()}, self.strings)

    def _null(self):
        return not self.strings and not self.keys.items and _m._fixed_universe(self.keys) is None and getattr(self.keys, "_wit", None) is None

    def _find(self, x, where, pos):
        """x as an index of this universe, for a read."""
        s = self.keys
        if s.items and type(x) is type(s.items[0]) in (int, str):
            if isinstance(s.universe, MSet) and x not in s.universe:
                raise MagmaError("Object is not in the set", where, False, pos)
            return s._item_key(x)
        if self.strings:
            if isinstance(x, str):
                return s._item_key(x)
            raise MagmaError("Illegal coercion", where, False, pos)
        try:
            return s._item_key(_m._lift("Include", s, x))
        except MagmaError:
            whole = isinstance(x, _Fraction) and _m.Universe(s) is _m._ZZ
            inside = isinstance(s.universe, (MSet, _m.MSeq, _m.MRange))
            raise MagmaError("Rational argument is not a whole integer" if whole else "Object is not in the set" if inside else
                             "Illegal coercion", where, False, pos) from None

    def _place(self, x, pos):
        """x as an index, for a write: a new one, or one outside the universe, can make the universe larger."""
        s = self.keys
        if isinstance(s.universe, (MSet, _m.MSeq, _m.MRange)) and _m._member_of(s.universe, x) is _m._NOCOERCE:
            self._widen(s.universe, x, pos)
            s = self.keys
        if s.items and type(x) is type(s.items[0]) in (int, str):
            s.add(x)
            return s._item_key(x)
        if isinstance(x, str) and (self.strings or self._null()):
            self.strings = True
            s.add(x)
            return s._item_key(x)
        if self.strings:
            raise MagmaError("No over-structure for index and index universe", ":=", False, pos)
        try:
            y = x if self._null() else _m._lift("Include", s, x)
            if s.items:
                s.add(y)
                return s._item_key(y)
            u = s.universe
        except MagmaError:
            y = x
            if s.universe is not None and not isinstance(s.universe, (MSet, _m.MSeq, _m.MRange)) and _m._eq_kind(x) != "elt":
                raise MagmaError("No over-structure for index and index universe", ":=", False, pos) from None
            u = None
        try:
            # (over the universe that holds them all: the indexes so far converted, in their order)
            new = _m._set([*s.items, y], universe=u)
        except MagmaError:
            raise MagmaError("No over-structure for index and index universe", ":=", False, pos) from None
        if len(new.items) != len(s.items) + 1:
            raise _clash(pos)
        self.vals = {new._item_key(b): self.vals[s._item_key(a)] for a, b in zip(s.items, new.items)}
        self.keys = new
        return new._item_key(new.items[-1])

    def _widen(self, declared, x, pos):
        """The declared indexes a set or sequence, x not among them: from here on over the universe of that set, or over
        one that holds x too, as Magma's."""
        bad = MagmaError("No over-structure for index and index universe", ":=", False, pos)
        first = next((y for y in _m._iter(declared) if y is not _m._UNDEF), None)
        if isinstance(first, str) != isinstance(x, str) and first is not None:
            raise bad
        try:
            s = _m._set([*self.keys.items, *(() if first is None else (first,)), x])
            try:
                u = None if isinstance(x, str) else _m.Universe(s)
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
        self.strings = isinstance(x, str)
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
        k = self._place(x, pos)
        self.vals[k] = new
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
        return _m.Universe(self.keys)

    def __repr__(self):
        if self._null():
            return "Null Associative Array"
        return "Associative Array with index universe " + _m._inline(self._universe())

    def __hash__(self):
        raise MagmaError("Invalid set universe (no hashing algorithm)", "{ ... }", True)


def AssociativeArray(*args):
    if len(args) > 1:
        raise _bad_types("AssociativeArray", args)
    if not args:
        return MAssoc()
    R = args[0]
    if R is _STRINGS:
        return MAssoc(strings=True)
    if not (_m._is_struct(R) or isinstance(R, (_m._MFinField, _m.MSeq, _m.MRange, MSet)) or R is _m._ZZ or R is _m._QQ):
        raise _bad_types("AssociativeArray", args)
    if isinstance(R, (MSet, _m.MSeq)) and not len(R) and _m._fixed_universe(R) is not None:
        R = _m._fixed_universe(R)  # ({ GF(7) | }: no element to be in, so its universe)
    return MAssoc(_m._set([], universe=R))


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
    if k in A.vals:
        A = A._copy()
        _m._remember(A.keys)
        A.keys.remove(A.keys.keys[k])
        del A.vals[k]
    return A
