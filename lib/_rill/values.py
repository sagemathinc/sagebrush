"""Rill's values (design/rill.md §4): R's vectors, NULL, symbols and calls.

A1.1 holds what the parser and the first evaluator need: atomic vectors
(logical, integer, double, complex, character) with attributes, NULL,
symbols, calls and the empty argument.  A1.2 adds coercion and the rest of
R's vector semantics here, and §8.3's ownership rule lives in this module
only, so every transition can be audited in one place.

NA is None in a vector's data, in every type; a double's NaN is a float
NaN, distinct from NA, as in R.  A complex element with one part missing (R
4.5.3: complex(real = NA, imaginary = 1), as.complex(NA) whose imaginary part
is 0) is a PartNA, a complex whose missing part is NaN and named in .na (not a
NaN payload, which the runtime doesn't keep in every state); with both parts
missing it is None, R's NA_complex_.  cplx_parts() gives the parts with None
for a missing one, cplx_of() builds an element back.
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


def has_class(v, name):
    cls = v.attrs.get("class") if isinstance(v, RVector) and v.attrs else None
    return cls is not None and name in cls.data


def plain(v):
    """Whether v has no attribute but names, which an argument may always have: m[1, 2] of a labelled matrix has one."""
    return not v.attrs or set(v.attrs) == {"names"}


# class -> a function (session, vector, digits or None) that gives (what stands over the vector's numbers, the text of each),
# for the classes of the packages loaded so far whose vectors a data frame keeps as they are: "units" -> "[m/s]", ["1 [m/s]"]
KEPT = {}
# class -> a function (session, vector, first) that gives the vector as numbers of the kind the vector first has, or an
# error: for putting pieces together under one set of attributes: "units" -> the numbers in first's units
ALIKE = {}


def _of_kept(v):
    cls = v.attrs.get("class") if isinstance(v, RVector) and v.attrs else None
    return cls is not None and len(cls.data) == 1 and cls.data[0] in KEPT


def kept(v):
    """Whether v is a vector of a class in KEPT, not a matrix."""
    return _of_kept(v) and "dim" not in v.attrs


def shown(sess, v, digits=None):
    return KEPT[v.attrs["class"].data[0]](sess, v, digits)


def alike(sess, v, first):
    return ALIKE[first.attrs["class"].data[0]](sess, v, first)


def headings(sess, vectors):
    """What stands over the numbers of each vector or matrix of a class in KEPT among these, once each: ["[km]", "[m]"]."""
    return sorted({shown(sess, RVector(v.type, [], v.attrs))[0] for v in vectors if _of_kept(v)})


def one_heading(sess, vectors, what):
    """Refuse `what`, whose result is plain numbers, for vectors in different units: they would stand side by side."""
    units = headings(sess, vectors)
    if len(units) > 1:
        from .eval import NotSupported
        raise NotSupported("%s with values in different units, %s," % (what, " and ".join(units)))


def text_size(v):
    """The characters in v's attributes, of which the text over its numbers and beside them is made."""
    n, rest = 0, list(v.attrs.values())
    while rest:
        a = rest.pop()
        if hasattr(a, "chars"):
            n += a.chars()          # (a package's list that is written shorter than it is long: units, m^1000000)
        elif isinstance(a, RList):
            rest += a.data + list((a.attrs or {}).values())
        elif isinstance(a, RVector) and a.type == "character":
            n += sum(8 + len(s or "") for s in a.data)
    return n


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
    (name or None, value) pair; attrs, a formula's or a terms object's attributes (formula.py), or None."""
    __slots__ = ("fn", "args", "attrs")

    def __init__(self, fn, args, attrs=None):
        self.fn = fn
        self.args = args
        self.attrs = attrs

    def __repr__(self):
        return "Lang(%r, %r)" % (self.fn, self.args)


def head_of(e):
    """The head of call e as text, a name or a string before its bracket ("f"(1) is f(1), and the constant
    NA_character_ the name NA, R 4.5.3); None for any other head, and for what is no call.  Whatever reads a tree
    without running it asks here."""
    fn = e.fn if isinstance(e, Lang) else None
    if isinstance(fn, RVector) and fn.type == "character":
        return "NA" if fn.data[0] is None else fn.data[0]
    return fn.name if isinstance(fn, Sym) else None


class ShownCall(Lang):
    """A call a builtin makes to a function, evaluated as itself (fn, args) but named as R's own code makes it,
    shown: lapply's call of a function is FUN(X[[i]], ...) in an error's header and its frame FUN on the "Calls:"
    line (R 4.5.3, a black box: "Error in FUN(X[[i]], ...) : x", "Calls: lapply -> FUN")."""
    __slots__ = ("shown",)

    def __init__(self, fn, args, shown):
        Lang.__init__(self, fn, args)
        self.shown = shown


def call(name, *args):
    return Lang(sym(name), [(None, a) for a in args])


class REnv:
    """An R environment value. The global environment has no closure frame."""
    __slots__ = ("frame",)

    def __init__(self, frame=None):
        self.frame = frame

    def __repr__(self):
        return "R_GlobalEnv" if self.frame is None else "REnv"

    @property
    def label(self):
        """What search() shows for an environment on the search path; None for one that never had a place there."""
        return getattr(self.frame, "label", None)

    @label.setter
    def label(self, text):
        self.frame.label = text


GLOBAL_ENV = REnv()


class SpecialFrame:
    """The frame of base's environment or the empty environment (envs.py): no bindings of its own that Rill keeps,
    and never one code is evaluated in."""
    __slots__ = ("name",)

    def __init__(self, name):
        self.name = name


BASE_ENV = REnv(SpecialFrame("base"))
EMPTY_ENV = REnv(SpecialFrame("R_EmptyEnv"))


class RClosure:
    """A user function and the lexical frame in which it was defined."""
    __slots__ = ("definition", "signature", "enclosing")
    type = "closure"

    def __init__(self, definition, signature, enclosing):
        self.definition = definition
        self.signature = signature
        self.enclosing = enclosing


class RBuiltin:
    """A reference to an implemented builtin, for use as a callback."""
    __slots__ = ("name",)

    def __init__(self, name):
        self.name = name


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


# ---------------------------------------------------------------- a complex element's missing parts

class PartNA(complex):
    """A complex element one of whose parts R holds as NA: that part NaN here, and named in na ("r" or "i")."""
    __slots__ = ("na",)


def cplx_parts(z):
    """A complex element's two parts, None for a missing one (NA_complex_: both)."""
    if z is None:
        return None, None
    if type(z) is PartNA:
        return (None if z.na == "r" else z.real), (None if z.na == "i" else z.imag)
    return z.real, z.imag


def cplx_of(x, y):
    """The complex element of parts x and y, None for a missing one: None, R's NA_complex_, when both are."""
    if x is None or y is None:
        if x is None and y is None:
            return None
        z = PartNA(float("nan") if x is None else x, float("nan") if y is None else y)
        z.na = "r" if x is None else "i"
        return z
    return complex(x, y)


def cplx_na(z):
    """A complex element R prints, formats and coerces as NA: NA_complex_ or a part that is NA."""
    return z is None or type(z) is PartNA
