"""Packed vectors: an integer, logical, double or character RVector's data held in an `array` instead of a list of
Python objects, for long vectors (a dataset's columns, and what indexing and arithmetic derive from them).

A Packed reads exactly as the list it replaces: an element is None for NA, a bool for a logical, an int, a float
or a str otherwise, and a slice is a Packed again.  It is read-only (Rill never writes a vector's data in place: each writer
copies first) and has no list operators: `==`, `+` and `*` on it are identity or TypeError, never a silent
list-like answer, so a caller that needs a list says list(x.data).

Storage: integer and logical in array('i') with NA as INT_MIN (R's own NA_integer_; Rill keeps integers within
+-INT_MAX, so no value is mistaken for it); double in array('d') with NA in a separate mask, since the runtime
doesn't keep a NaN's payload in every state and R's NA must stay distinct from NaN; character dictionary-encoded,
array('i') codes into a pool of interned strings with NA as -1.  Nothing packs a vector by itself: the dataset loader
builds packed columns, indexing keeps a packed vector packed (take), and arithmetic, comparison and logic keep a
packed operand's numeric or logical result packed (pack_like); every other string operation gives a plain list.
"""
import array

INT_NA = -2147483648
_KIND = {"integer": "i", "logical": "l", "double": "d", "character": "s"}
_NUMERIC = ("integer", "logical", "double")


class Packed:
    __slots__ = ("kind", "values", "na", "pool")

    def __init__(self, kind, values, na=None, pool=None):
        self.kind = kind        # "i", "l", "d" or "s"
        self.values = values    # array('i') (codes, for "s") or array('d')
        self.na = na            # doubles: a bytearray, 1 where NA; None when there is none
        self.pool = pool        # "s": the strings the codes index, shared by every slice and take

    def __len__(self):
        return len(self.values)

    def __getitem__(self, i):
        if isinstance(i, slice):
            return Packed(self.kind, self.values[i], None if self.na is None else self.na[i], self.pool)
        v = self.values[i]
        if self.kind == "s":
            return None if v < 0 else self.pool[v]
        if self.kind == "d":
            return None if self.na is not None and self.na[i] else v
        if v == INT_NA:
            return None
        return v != 0 if self.kind == "l" else v

    def __iter__(self):
        # (element by element through indexing: the runtime's array iterator would first copy every element into a
        # list, an unreserved temporary as long as the vector, where CPython's is lazy)
        vals, n = self.values, len(self.values)
        if self.kind == "s":
            pool = self.pool
            return (None if vals[i] < 0 else pool[vals[i]] for i in range(n))
        if self.kind == "d":
            na = self.na
            if na is None:
                return (vals[i] for i in range(n))
            return (None if na[i] else vals[i] for i in range(n))
        if self.kind == "l":
            return (None if vals[i] == INT_NA else vals[i] != 0 for i in range(n))
        return (None if vals[i] == INT_NA else vals[i] for i in range(n))

    def __reversed__(self):
        return iter(self[::-1])

    def __contains__(self, value):
        return any(e is value or e == value for e in self)

    def count(self, value):
        return sum(1 for e in self if e is value or e == value)

    def index(self, value, start=0, stop=2147483647):
        # (list.index's bounds: integers or objects with __index__, never None; negative ones counting from the end,
        # out-of-range ones clipped)
        start, stop, _ = slice(_bound(start), _bound(stop)).indices(len(self))
        for i in range(start, stop):
            e = self[i]
            if e is value or e == value:
                return i
        raise ValueError("%r is not in packed data" % (value,))

    def __repr__(self):
        return "Packed(%s, %r)" % (self.kind, list(self))

    def buffers(self):
        """(values, na) for a kernel that reads the data without unpacking it: values a read-only memoryview of the
        array (format "i" for integer, logical and character codes, "d" for double); na a read-only memoryview of
        the double NA mask (1 where NA), or None when there is none.  Integer and logical NA is INT_NA in values,
        a string's NA is code -1; a double's NA has an unspecified value in values (read the mask).  The views are
        read-only, with no copy made; like any memoryview's, their .obj is the storage itself, which a kernel
        must not write (the views are for reading only: nothing in Rill writes through .obj)."""
        return (memoryview(self.values).toreadonly(),
                None if self.na is None else memoryview(self.na).toreadonly())

    @property
    def nbytes(self):
        return self.values.itemsize * len(self.values) + (len(self.na) if self.na is not None else 0)

    def take(self, positions):
        """The elements at `positions` (0-based; None, or a position past the end, is NA), packed."""
        n = len(self.values)
        vals = self.values
        if self.kind == "d":
            out = _zeros("d", len(positions))
            na = bytearray(len(positions))
            src = self.na
            has_na = False
            for j, p in enumerate(positions):
                if p is None or p >= n or (src is not None and src[p]):
                    na[j] = 1
                    has_na = True
                else:
                    out[j] = vals[p]
            return Packed("d", out, na if has_na else None)
        na_code = -1 if self.kind == "s" else INT_NA
        out = _zeros("i", len(positions))
        for j, p in enumerate(positions):
            out[j] = na_code if p is None or p >= n else vals[p]
        return Packed(self.kind, out, None, self.pool)


def _bound(b):
    """A list.index bound as an int: an int or an object with __index__ (None, a float or a string is a TypeError)."""
    # (as CPython's integer-index protocol: an int, a subclass too, is its own value, whatever __index__ it overrides;
    # another object's __index__ must return an int, never None or another index object)
    if isinstance(b, int):
        return int.__index__(b)
    if b is None or not hasattr(type(b), "__index__"):
        raise TypeError("slice indices must be integers or have an __index__ method")
    r = type(b).__index__(b)
    if not isinstance(r, int):
        raise TypeError("__index__ returned non-int (type %s)" % type(r).__name__)
    return int.__index__(r)


def _zeros(code, n):
    """An n-element array of zeros, made at its own size (no n-byte temporary, which mem's packed sizes don't count)."""
    return array.array(code, [0]) * n


def from_list(rtype, data):
    """data (a list of Rill elements, None for NA) packed for an RVector of type rtype."""
    kind = _KIND[rtype]
    if kind == "s":
        codes, pool, seen = _zeros("i", len(data)), [], {}
        for j, e in enumerate(data):
            if e is None:
                codes[j] = -1
            else:
                k = seen.get(e)
                if k is None:
                    k = seen[e] = len(pool)
                    pool.append(e)
                codes[j] = k
        # (a tuple: the pool is shared by every slice and take, so nothing may change it)
        return Packed("s", codes, None, tuple(pool))
    if kind == "d":
        na = bytearray(len(data))
        out = _zeros("d", len(data))
        has_na = False
        for j, e in enumerate(data):
            if e is None:
                na[j] = 1
                has_na = True
            else:
                out[j] = e
        return Packed("d", out, na if has_na else None)
    out = _zeros("i", len(data))
    for j, e in enumerate(data):
        out[j] = INT_NA if e is None else int(e)
    return Packed(kind, out)


def packable(rtype):
    """Whether an operation's result of this type is kept packed: numeric and logical only (a string operation's
    result is a plain list)."""
    return rtype in _NUMERIC


def pack(v):
    """RVector v with its data packed (v itself if its type has no packed form, or it is packed already)."""
    from .values import RVector
    if v.type not in _KIND or isinstance(v.data, Packed):
        return v
    return RVector(v.type, from_list(v.type, v.data), v.attrs)


def pack_like(result, *operands):
    """result packed when any operand's data is packed (a long numeric result stays compact downstream)."""
    from .values import RVector
    if isinstance(result, RVector) and packable(result.type) and not isinstance(result.data, Packed) \
            and any(isinstance(o, RVector) and isinstance(o.data, Packed) for o in operands):
        return pack(result)
    return result
