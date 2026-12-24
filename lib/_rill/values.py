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


# the attributes of regexpr()'s and gregexpr()'s match vectors (textfns.py), and with perl = TRUE those of a pattern's
# groups too
PLAIN_MATCH = frozenset(("match.length", "index.type", "useBytes"))
MATCH_ATTRS = PLAIN_MATCH | {"capture.start", "capture.length", "capture.names"}


def unmatched(v):
    """v without its match attributes, where R drops them ([, c, unlist, as.vector); any other value is itself."""
    if isinstance(v, RVector) and v.attrs and "match.length" in v.attrs and MATCH_ATTRS.issuperset(v.attrs):
        return RVector(v.type, v.data)
    return v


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


class RPairlist(RList):
    """A pairlist: a function's formals as a value, an argument without a default the empty symbol (MISSING)."""
    __slots__ = ()
    type = "pairlist"


class RExpr:
    """An expression vector: calls, symbols and constants, unevaluated.  Not an RList, so every builtin written for
    lists refuses it instead of reading it as one."""
    __slots__ = ("data", "attrs")
    type = "expression"

    def __init__(self, data, attrs=None):
        self.data = data
        self.attrs = attrs

    def __len__(self):
        return len(self.data)

    def __repr__(self):
        return "RExpr(%r)" % (self.data,)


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


# a name's bytes at most (?name)
NAME_BYTES = 10000


def check_name(name, call):
    if len(name) > NAME_BYTES // 4 and (len(name) > NAME_BYTES or len(name.encode("utf-8", "surrogatepass")) > NAME_BYTES):
        from .eval import RError
        raise RError("variable names are limited to %d bytes" % NAME_BYTES, call)


def sym(name):
    s = Sym._table.get(name)
    if s is None:
        # (a symbol is kept as long as the process: none longer than R has)
        check_name(name, None)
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


class TaggedCall(Lang):
    """A call whose function has a name of its own, fn_tag, as substitute(list(x = a))[-1] gives one (R 4.5.3)."""
    __slots__ = ("fn_tag",)

    def __init__(self, fn, args, attrs, fn_tag):
        Lang.__init__(self, fn, args, attrs)
        self.fn_tag = fn_tag


class ShownCall(Lang):
    """A call a builtin makes to a function, evaluated as itself (fn, args) but named as R's own code makes it,
    shown: lapply's call of a function is FUN(X[[i]], ...) in an error's header and its frame FUN on the "Calls:"
    line (R 4.5.3, a black box: "Error in FUN(X[[i]], ...) : x", "Calls: lapply -> FUN")."""
    __slots__ = ("shown",)

    def __init__(self, fn, args, shown):
        Lang.__init__(self, fn, args)
        self.shown = shown


class MadeCall(Lang):
    """A call a builtin makes to run another under, which no program wrote: outer()'s of its FUN."""
    __slots__ = ()


class HiddenCall:
    """A call R's own code makes, which Rill knows only as not the program's: fn names its frame on the "Calls:" line.
    An error or a warning that names it is refused (fmt._expand)."""
    __slots__ = ("fn",)
    args = ()

    def __init__(self, name):
        self.fn = sym(name)


# a condition's handler's call, and one whose frame Rill doesn't show either: an error that lists it on the "Calls:"
# line is refused (errors._error_text)
ANONYMOUS = HiddenCall("<Anonymous>")
# (a field of an R error whose value Rill doesn't know: reading it is refused)
UNKNOWN_FIELD = HiddenCall("<field>")
HIDDEN = "a call of R's own code"
HIDDEN_CALL = HiddenCall(HIDDEN)
# in place of the frames of R's own that Rill doesn't know: an error under them is refused (errors._error_text)
UNKNOWN = "frames of R's own code"
# in place of the name of a function that R's own code calls: a "Calls:" line that would hold it isn't shown
INNER = "a function R's own code calls"


def written_args(call):
    """call's arguments as its caller wrote them, for a method's header: a call made with a closure's forwarded
    `...` keeps the `...` (R 4.5.3: f <- function(...) seq(...); f(1, 3, -1) is "Error in seq.default(...)"), the
    expanded promises never (#16660)."""
    shown = getattr(call, "shown", None) if isinstance(call, ShownCall) else None
    return (shown if shown is not None else call).args


def call(name, *args):
    return Lang(sym(name), [(None, a) for a in args])


class REnv:
    """An R environment value. The global environment has no closure frame."""
    __slots__ = ("frame",)

    def __init__(self, frame=None):
        self.frame = frame

    def __repr__(self):
        return "R_GlobalEnv" if self.frame is None else "REnv"


GLOBAL_ENV = REnv()


class SpecialFrame:
    """The frame of base's environment or the empty environment (envs.py): no bindings of its own that Rill keeps,
    and never one code is evaluated in."""
    __slots__ = ("name",)

    def __init__(self, name):
        self.name = name


class PathFrame(SpecialFrame):
    """The frame of a package's environment on the search path, "package:stats", or of Autoloads (envs.py): a marker
    too, one for each name."""
    __slots__ = ()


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


class InlineClosure(RClosure):
    """A function written in across()'s call, which dplyr computes as part of the verb's argument, the column's own name
    in its argument's place: names, its arguments', which no variable has then; column, the one it runs on when it
    assigns its argument, which isn't the data's any more then (envs.inline)."""
    __slots__ = ("names", "assigns", "column")


class RBuiltin:
    """A reference to an implemented builtin, for use as a callback."""
    __slots__ = ("name",)

    def __init__(self, name):
        self.name = name


class ExitFunction(RBuiltin):
    """The function callCC() gives its f: called, it ends that callCC() with its argument's value (sysframes.leave).
    It marks where on the evaluator's stack that callCC() runs; used, whether it has been called before."""
    __slots__ = ("used",)
    NAME = "callCC()'s exit function"

    def __init__(self):
        RBuiltin.__init__(self, self.NAME)
        self.used = False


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


class BareFormals(Formals):
    """The formals of a `function` call of three parts, one without the fourth that a function literal has (its source
    reference): z <- quote(function(a) 1); z[[4]] <- NULL has length 3, R 4.5.3."""
    __slots__ = ()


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


PLAIN_ATTRS = frozenset(("names", "dim", "dimnames"))


def user_marked(v):
    """Whether v carries an attribute or a class only the user can have made (marks.py has the ones Rill makes)."""
    attrs = getattr(v, "attrs", None)
    if not attrs or attrs.keys() <= PLAIN_ATTRS or not isinstance(v, (RVector, RList)):
        return False
    from .marks import marked
    return marked(attrs)
