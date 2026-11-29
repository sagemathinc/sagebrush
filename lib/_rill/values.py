"""Rill's values (design/rill.md §4): R's vectors, NULL, symbols and calls.

A1.1 holds what the parser and the first evaluator need: atomic vectors
(logical, integer, double, complex, character) with attributes, NULL,
symbols, calls and the empty argument.  A1.2 adds coercion and the rest of
R's vector semantics here, and §8.3's ownership rule lives in this module
only, so every transition can be audited in one place.

NA is None in a vector's data, in every type; a double's NaN is a float
NaN, distinct from NA, as in R.  A complex element with one part missing (R
4.5.3: complex(real = NA, imaginary = 1), as.complex(NA) whose imaginary part
is 0) holds R's NA there as R does, a NaN whose low word is 1954 (na_part()),
which arithmetic carries along as the hardware carries a NaN's payload; with
both parts missing it is None, R's NA_complex_.
"""

TYPES = ("logical", "integer", "double", "complex", "character")


class RNull:
    """R's NULL (one object)."""
    __slots__ = ()

    def __repr__(self):
        return "NULL"


NULL = RNull()


class RVector:
    """An atomic vector: its type, its elements (None is NA) and its attributes."""
    __slots__ = ("type", "data", "attrs")

    def __init__(self, type, data, attrs=None):
        self.type = type
        self.data = data
        self.attrs = attrs

    def __len__(self):
        return len(self.data)

    def __repr__(self):
        return "RVector(%s, %r)" % (self.type, self.data)


class RList:
    """A list (R's generic vector): its elements, each a value (an RVector, an RList or NULL), and its attributes
    (A3's lists: names only).  A class of its own, not an RVector type, so every builtin written for atomic
    vectors refuses a list instead of reading it as one."""
    __slots__ = ("data", "attrs")
    type = "list"

    def __init__(self, data, attrs=None):
        self.data = data
        self.attrs = attrs

    def __len__(self):
        return len(self.data)

    def __repr__(self):
        return "RList(%r)" % (self.data,)


def lgl(data, attrs=None):
    return RVector("logical", data, attrs)


def int_(data, attrs=None):
    return RVector("integer", data, attrs)


def dbl(data, attrs=None):
    return RVector("double", data, attrs)


def cplx(data, attrs=None):
    return RVector("complex", data, attrs)


def chr_(data, attrs=None):
    return RVector("character", data, attrs)


# ---------------------------------------------------------------- a complex element's missing parts

_NA_HOLDER = []


def na_part():
    """R's NA as a double: the NaN whose low word is 1954 (struct, loaded only when a complex part is missing; from
    its bytes rather than a 64-bit integer, and kept inside a complex: a float stored in a list can lose a NaN's
    payload in the compiled runtime)."""
    if not _NA_HOLDER:
        import struct
        _NA_HOLDER.append(complex(struct.unpack("<d", b"\xa2\x07\x00\x00\x00\x00\xf8\x7f")[0], 0.0))
    return _NA_HOLDER[0].real


def is_na_part(x):
    """x is R's NA (rather than another NaN): a NaN whose low word is 1954, as arithmetic leaves it."""
    if x == x:
        return False
    import struct
    return struct.unpack("<II", struct.pack("<d", x))[0] == 1954


def cplx_parts(z):
    """A complex element's two parts, NA_complex_ (None) as NA in both."""
    return (na_part(), na_part()) if z is None else (z.real, z.imag)


def cplx_of(x, y):
    """The complex element of parts x and y: None, R's NA_complex_, when both are NA."""
    return None if is_na_part(x) and is_na_part(y) else complex(x, y)


def cplx_na(z):
    """A complex element R prints, formats and coerces as NA: NA_complex_ or a part that is NA."""
    return z is None or is_na_part(z.real) or is_na_part(z.imag)


class Sym:
    """A symbol (R's "name"); one object per name."""
    __slots__ = ("name",)
    _table = {}

    def __init__(self, name):
        self.name = name

    def __repr__(self):
        return "Sym(%s)" % self.name


def sym(name):
    s = Sym._table.get(name)
    if s is None:
        s = Sym._table[name] = Sym(name)
    return s


class Lang:
    """A call: its function (usually a symbol) and its arguments, each a
    (name or None, value) pair."""
    __slots__ = ("fn", "args")

    def __init__(self, fn, args):
        self.fn = fn
        self.args = args

    def __repr__(self):
        return "Lang(%r, %r)" % (self.fn, self.args)


def call(name, *args):
    return Lang(sym(name), [(None, a) for a in args])


class Missing:
    """The empty argument, as in x[, 1] or f(a = )."""
    __slots__ = ()

    def __repr__(self):
        return "MISSING"


MISSING = Missing()


class Formals:
    """A function's formal arguments: (name, default or MISSING) pairs.  The
    parser puts it first in a `function` call, as R's pairlist of formals."""
    __slots__ = ("items",)

    def __init__(self, items):
        self.items = items

    def __repr__(self):
        return "Formals(%r)" % (self.items,)


class Placeholder:
    """The pipe placeholder `_` (R 4.2), legal only as a named argument in a
    pipe's right-hand side; R shows it as "_" in its errors."""
    __slots__ = ("line", "col")

    def __init__(self, line, col):
        self.line = line
        self.col = col

    def __repr__(self):
        return "Placeholder"
