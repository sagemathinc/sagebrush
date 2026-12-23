"""noquote(), and what a value of class "noquote" gives in Rill's builtins, as R 4.5.3 (rill-tests/noquote/, R as a black
box; the manual's page "noquote").  Loaded at the first such value.

- noquote(obj, right = FALSE) is obj with the class "noquote", named "right" when right is true; a value that has the
  class already keeps it as it is.  It prints as obj does with its strings unquoted (print's escapes kept, NA as <NA>)
  and left-justified, right-justified for the class named "right"; print's own quote and right count before both.
- KEEPS: the builtins whose result has the class when their x has; those in STRINGS_ONLY for strings alone; c()'s class isn't named "right".
- PLAIN: those that see the plain value, and give what they give for it.
Every other builtin refuses the value (s3.checked), as it does a class of the user's own; so are noquote() of a list or
of a value with another class, and this class beside another one or on a value with other attributes.
"""

from . import mem
from .eval import NotSupported
from .values import PLAIN_ATTRS, RVector, chr_

KEEPS = frozenset(("[", "c", "rev", "sort", "head", "tail", "t", "unlist", "names<-", "dim<-", "dimnames<-", "[<-",
                   "[[<-", "toupper", "tolower", "trimws", "substr", "substring", "sub", "gsub"))
STRINGS_ONLY = frozenset(("toupper", "tolower", "trimws", "substr", "substring", "sub", "gsub"))
PLAIN = frozenset((
    "[[", "==", "!=", "<", ">", "<=", ">=", "%in%", "match", "is.na", "nchar", "as.character", "as.vector", "as.numeric",
    "as.integer", "as.logical", "paste", "paste0", "order", "duplicated", "unique", "rep", "sum", "max", "min", "any",
    "all", "which", "cat", "table", "factor", "format", "strsplit", "startsWith", "endsWith", "seq_along", "dim", "nrow",
    "ncol", "rownames", "colnames", "dimnames", "union", "setdiff", "intersect", "is.element", "as.list",
    "lengths", "grepl", "sprintf", "cbind", "rbind", "mean"))
# (the value is the first argument, not the one matched to x)
_BY_POSITION = frozenset(("[", "c", "names<-", "dim<-", "dimnames<-", "[<-", "[[<-"))
# (R's methods for these see a vector where the plain matrix's rows would count)
NO_DIM = frozenset(("unique", "duplicated"))


def is_noquote(v):
    return isinstance(v, RVector) and bool(v.attrs) and "class" in v.attrs and list(v.attrs["class"].data) == ["noquote"]


def _bare(v):
    """v without the class."""
    if v.attrs.keys() - PLAIN_ATTRS != {"class"}:
        raise NotSupported('a value of class "noquote" with other attributes')
    return RVector(v.type, v.data, {k: a for k, a in v.attrs.items() if k != "class"} or None)


def noquote(sess, call, args):
    given = dict(args)
    x, right = given["obj"], given.get("right")
    if is_noquote(x):
        return x
    named = False
    if right is not None:
        if not (isinstance(right, RVector) and right.type in ("logical", "integer", "double") and not right.attrs
                and len(right.data) == 1 and right.data[0] is not None and right.data[0] == right.data[0]):
            raise NotSupported("noquote(right =) other than TRUE or FALSE")
        named = bool(right.data[0])
    if not isinstance(x, RVector) or x.attrs and x.attrs.keys() - PLAIN_ATTRS:
        raise NotSupported("noquote() of a list or of a value with a class or attributes of its own")
    return _with_class(x, RVector("character", ["noquote"], {"names": chr_(["right"])} if named else None))


def _with_class(x, cls, order=()):
    """x with class cls; its attributes in the order of those named in order, then its own."""
    attrs = {**(x.attrs or {}), "class": cls}
    return RVector(x.type, x.data, {k: attrs[k] for k in [*[k for k in order if k in attrs],
                                                          *[k for k in attrs if k not in order]]})


def _first(name, args):
    """The argument whose class the result has: the formal x (substring()'s text), c()'s and the replacements' first."""
    if name not in _BY_POSITION:
        return next((v for k, v in args if k in ("x", "text")), None)
    if name != "c" and args[0][0] not in (None, "x"):
        raise NotSupported('%s() with another argument before the value of class "noquote"' % name)
    return args[0][1]


def apply(sess, f, name, args, e):
    """Builtin name of args, one of them of class "noquote": the arguments to give it, or its value (None: neither,
    the value is treated as one with a class of the user's own)."""
    if name not in KEEPS and name not in PLAIN:
        return None
    if name in PLAIN and name not in ("paste", "paste0", "cat") and any(
            getattr(v, "attrs", None) and "class" in v.attrs and not is_noquote(v) for _, v in args):
        # (a method of the other's class may not take this one: a Date == noquote("a") is an error, R 4.5.3)
        raise NotSupported('%s() of a value with a class and one of class "noquote"' % name)
    first = None if name in PLAIN else _first(name, args)
    plain = [(k, _bare(v) if is_noquote(v) else v) for k, v in args]
    if not is_noquote(first):
        if first is not None and getattr(first, "attrs", None) and "class" in first.attrs:
            # (its method may convert the others by their class: c.Date has none for this one, R 4.5.3)
            raise NotSupported('%s() of a value with a class and one of class "noquote"' % name)
        if name in NO_DIM:
            plain = [(k, RVector(v.type, v.data) if is_noquote(w) and "dim" in w.attrs else v)
                     for (k, v), (_, w) in zip(plain, args)]
        return plain
    if name in STRINGS_ONLY and first.type != "character":
        return plain
    if name == "unlist" or name == "[" and len(args) < 2:
        return first
    if name == "c":
        # (c() sees the names alone, not a matrix's extents)
        plain = [(k, RVector(v.type, v.data, {"names": v.attrs["names"]} if "names" in (v.attrs or ()) else None)
                  if is_noquote(w) else v) for (k, v), (_, w) in zip(plain, args)]
    out = sess._apply(f, e, plain)
    if not isinstance(out, RVector) or out.attrs and out.attrs.keys() - PLAIN_ATTRS:
        raise NotSupported('%s() of a value of class "noquote" here' % name)
    return _with_class(out, chr_(["noquote"]) if name == "c" else first.attrs["class"],
                       first.attrs if name.endswith("<-") else ())


def show(sess, v, digits, width, max_print, given):
    """Print v; given: print()'s other arguments."""
    from . import fmt
    from .base import _print_reservation
    from .strings import _trim_value
    given = dict(given)
    quote = "quote" in given and _trim_value(given["quote"])
    right = _trim_value(given["right"]) if "right" in given else "names" in (v.attrs["class"].attrs or ())
    x = _bare(v)
    if len(x.data) > (sess.options["max.print"] if max_print is None else max_print):
        raise NotSupported('printing a value of class "noquote" longer than max.print')
    if "names" in (x.attrs or ()) and "dim" in x.attrs:
        raise NotSupported('printing a matrix of class "noquote" with names')
    opts = fmt.Options(sess.options["digits"] if digits is None else digits, sess.options["scipen"],
                       sess.options["width"] if width is None else width)
    with _print_reservation(x), mem.reserve(len(x.data), "character", extra_bytes=10 * mem.text_extra(x, "character")):
        if x.type == "character" and not quote:
            x = RVector("character", ["<NA>" if s is None else fmt.escape_string(s, "") for s in x.data], x.attrs)
        if x.attrs and "dim" in x.attrs and len(x.attrs["dim"].data) == 2:
            from .mat import print_matrix
            done = print_matrix(x, sess.write_out, opts, quote, right)
        elif right and x.attrs and "dim" in x.attrs:
            done = None
        else:
            done = fmt.print_value(x, sess.write_out, opts, quote, right)
        if done is None:
            raise NotSupported("printing this value")


ENTRIES = {"noquote": noquote}
