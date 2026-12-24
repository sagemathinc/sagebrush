"""noquote(), and what a value of class "noquote" gives in Rill's builtins, as R 4.5.3 (rill-tests/noquote/, R as a black
box; the manual's page "noquote").  Loaded at the first such value.

- noquote(obj, right = FALSE) is obj with the class "noquote", named "right" when right is true; a value that has the
  class already is itself, and right isn't read.  print()'s arguments after x are quote, right, then digits.  It
  prints as obj does with its strings unquoted (print's escapes kept, NA as <NA>) and left-justified, right-justified
  for the class named "right"; print's own quote and right count before both.
- KEEPS: the builtins whose result has the class when their x has; those in STRINGS_ONLY for strings alone, and
  substring() only for a result as long as x; c()'s class isn't named "right".  The class comes after the names or
  extents, but the string functions and replacements that don't lengthen x keep the order x's attributes have, and
  names that a longer x gets come after it.
- sort() and order() compare the values with >, which complex ones refuse unless all are equal.
- PLAIN: those that see the plain value, and give what they give for it; match() and %in% see its text.
Every other builtin refuses the value (s3.checked), as it does a class of the user's own; so are noquote() of a list or
of a value with another class, and this class beside another one or on a value with other attributes.
"""

from . import mem
from .eval import NotSupported, RError
from .onneed import needed, on_need, value
from .values import NULL, PLAIN_ATTRS, RList, RVector, chr_, cplx_parts

KEEPS = frozenset(("[", "c", "rev", "sort", "head", "tail", "t", "unlist", "names<-", "dim<-", "dimnames<-", "[<-",
                   "[[<-", "toupper", "tolower", "casefold", "strtrim", "trimws", "substr", "substring", "sub", "gsub"))
STRINGS_ONLY = frozenset(("toupper", "tolower", "casefold", "strtrim", "trimws", "substr", "substring", "sub", "gsub"))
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


def _noquote(sess, call, args):
    given = dict(args)
    x = yield from needed(given, "obj", "noquote", call, True)
    if is_noquote(x):
        return x
    right = (yield from value(given["right"], "noquote", True)) if "right" in given else None
    named = False
    if right is not None:
        if not (isinstance(right, RVector) and right.type in ("logical", "integer", "double") and not right.attrs
                and len(right.data) == 1 and right.data[0] is not None and right.data[0] == right.data[0]):
            raise NotSupported("noquote(right =) other than TRUE or FALSE")
        named = bool(right.data[0])
    if isinstance(x, RVector) and x.type == "character" and x.attrs and x.attrs.keys() == {"names", "class"} and \
            x.attrs["class"].data == ["table"]:
        # (a reversed summary's text, as its named vector: "r8-rev-uses")
        x = _bare(x)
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
    if name == "noquote":
        return args
    if name not in KEEPS and name not in PLAIN:
        return None
    if name in ("sort", "order"):
        for k, v in args:
            if is_noquote(v) and v.type == "complex":
                there = [z for z in v.data if not any(e is None or e != e for e in cplx_parts(z))]
                if any(z != there[0] for z in there):
                    raise RError("invalid comparison with complex values")
    if name in PLAIN and name not in ("paste", "paste0", "cat") and any(
            getattr(v, "attrs", None) and "class" in v.attrs and not is_noquote(v) for _, v in args):
        # (a method of the other's class may not take this one: a Date == noquote("a") is an error, R 4.5.3)
        raise NotSupported('%s() of a value with a class and one of class "noquote"' % name)
    first = None if name in PLAIN else _first(name, args)
    plain = [(k, _bare(v) if is_noquote(v) else v) for k, v in args]
    if name in ("match", "%in%"):
        # (match() takes a value with a class by its text: noquote(TRUE) isn't 1, R 4.5.3)
        from .base import coerce
        with mem.reserve(sum(len(v.data) for _, v in args if is_noquote(v)), "character"):
            return [(k, RVector("character", coerce(w, "character")) if w is not v else v)
                    for (k, w), (_, v) in zip(plain, args)]
    if name == "rep" and is_noquote(x := _first(name, args)) and not x.data:
        # (an x without elements is its own value, class and all, unless length.out asks for some, R 4.5.3)
        out = sess._apply(f, e, plain)
        return out if out.data else x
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
    if name == "unlist":
        return first
    if name == "[" and len(args) < 2:
        return _with_class(plain[0][1], first.attrs["class"])
    if name == "c":
        # (c() sees the names alone, those of an array of one dimension too, not a matrix's extents)
        plain = [(k, RVector(v.type, v.data, _own_names(v)) if is_noquote(w) else v)
                 for (k, v), (_, w) in zip(plain, args)]
    out = sess._apply(f, e, plain)
    if not isinstance(out, RVector) or out.attrs and out.attrs.keys() - PLAIN_ATTRS:
        raise NotSupported('%s() of a value of class "noquote" here' % name)
    same = len(out.data) == len(first.data)
    if name == "substring" and not same:
        return out
    if name == "sort" and "dim" in first.attrs and len(first.attrs["dim"].data) == 1:
        out = _one_dimensional(out, first)
    order = ()
    if name in STRINGS_ONLY or name.endswith("<-") and same:
        order = first.attrs
    elif name in ("[<-", "[[<-") and "names" not in first.attrs:
        # (a longer x is a new vector: its names were x's, or are new ones, after the class)
        order = ("class",)
    return _with_class(out, chr_(["noquote"]) if name == "c" else first.attrs["class"], order)


def _one_dimensional(out, x):
    """sort()'s value out of x, an array of one dimension: it is one too, with its names as dimnames (the plain array's
    sort() gives them as names here)."""
    attrs = {"dim": RVector("integer", [len(out.data)])}
    if "dimnames" in x.attrs:
        if x.attrs["dimnames"].attrs or "names" not in (out.attrs or ()):
            raise NotSupported('sort() of an array of class "noquote" with these dimnames')
        attrs["dimnames"] = RList([out.attrs["names"]])
    return RVector(out.type, out.data, attrs)


def _own_names(v):
    """The names c() takes from v, as attributes."""
    attrs = v.attrs or {}
    names = attrs.get("names")
    if names is None and "dimnames" in attrs and len(attrs["dim"].data) == 1:
        names = attrs["dimnames"].data[0]
    return None if names is None or names is NULL else {"names": names}


def print_args(call, args):
    """print()'s arguments for such a value, by the formals its method has: x, quote and right, then print.default()'s
    digits for one more without a name."""
    if len(args) != len(call.args):
        raise NotSupported('print() of a value of class "noquote" with arguments passed on by ...')
    out, unnamed = [], []
    for (name, a), (tag, _) in zip(args, call.args):
        if not tag:
            unnamed.append(len(out))
        else:
            name = next((formal for formal in ("quote", "right") if formal.startswith(tag)), name)
        out.append((name, a))
    given = {name for k, (name, _) in enumerate(out) if k not in unnamed}
    formals = [formal for formal in ("x", "quote", "right", "digits") if formal not in given]
    if len(unnamed) > len(formals) or len(given) + len(unnamed) < len(out):
        raise NotSupported('print() of a value of class "noquote" with these arguments')
    for k, formal in zip(unnamed, formals):
        out[k] = (formal, out[k][1])
    return out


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


ENTRIES = {"noquote": on_need("noquote", _noquote)}
