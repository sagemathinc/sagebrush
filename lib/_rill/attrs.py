"""Rill's attribute functions (plan80 family 4, part 1): structure, attr<-, attributes, attributes<-, class<-,
oldClass, oldClass<-, unclass and is.object, as R 4.5.3 gives them (rill-tests/attr/test_1.R); and what a value
carrying attributes or a class of the user's own may reach (user_marked, USER_OK).

What R does, observed with the corpus oracle (R 4.5.3 on x86-64 glibc 2.43) as a black box:

- structure(.Data, ...) sets each named argument as an attribute, in order (.Names is names); NULL removes one.  A
  dim that doesn't fit is "dims [product 2] do not match the length of object [3]".
- attr(x, which) <- value sets or (NULL) removes one; attributes(x) is the list of them in the order they were set,
  NULL for none; attributes(x) <- list(...) replaces them all, NULL removes them all.
- class(x) <- value and oldClass(x) <- value set the class attribute (NULL removes it); oldClass(x) is it or NULL;
  unclass(x) is x without it; is.object(x) is whether x has one.
- print shows a vector's or list's attributes other than names, dim and dimnames after it, each as attr(,"name")
  and its value printed, in their order (the class among them, R's print.default).

Rill's own code reads only the attributes and classes it makes (INTERNAL_ATTRS, INTERNAL_CLASSES).  Setting one of
those through these functions is refused (names, dim and dimnames go to their own replacement functions), so a value
with any other attribute or class is the user's: user_marked.  Such a value reaches only the builtins in USER_OK,
each of which R 4.5.3 was observed to treat as Rill does; anything else refuses it (eval._apply), rather than drop or
mistake an attribute.  Rill has no S3 dispatch for a user's own methods yet, so a builtin that R would dispatch
(print, length, ...) refuses a value whose class has a method of the user's (print.myclass): user_method.
"""

from . import mem
from .eval import PLAIN, NotSupported, RError
from .frames import is_df
from .marks import CONDITION_CLASSES, INTERNAL_ATTRS, INTERNAL_CLASSES, R_METHOD_CLASSES
from .values import MISSING, NULL, Lang, RBuiltin, RClosure, REnv, RList, RVector, Sym, user_marked

# the builtins a user-marked value may reach: each checked against R 4.5.3 on one (rill-tests/attr/)
USER_OK = frozenset((
    "structure", "attr", "attr<-", "attributes", "attributes<-", "class", "class<-", "oldClass", "oldClass<-",
    "unclass", "inherits", "is.object", "print", "length", "typeof", "is.null", "is.list", "is.numeric",
    "is.character", "is.logical", "is.integer", "is.double", "invisible", "list", "names", "is.function",
    "$", "[[", "[", "c", "with", "identity"))
# the builtins whose default method sees only some of a value's attributes, each with those it sees (R 4.5.3: x[2:3]
# and x[[2]] keep names, dim and dimnames, c(x, 4) only names; every other attribute and the class are dropped),
# given the value without the rest
STRIPPING = {"[": ("names", "dim", "dimnames"), "[[": ("names", "dim", "dimnames"), "c": ("names",)}


def stripped_args(name, args):
    """args for builtin name: for one in STRIPPING, each user-marked value with only the attributes it sees."""
    seen = STRIPPING.get(name)
    if seen is None:
        return args
    if name == "[" and (len([k for k, _ in args if k is None]) < 2 or any(v is MISSING for _, v in args)):
        # (an empty index keeps every attribute, R 4.5.3's x[], which this doesn't yet)
        raise NotSupported("x[] with an empty index of a value with attributes or a class of its own")
    if name == "c" and any(_rs_class(c) for c in _classes(args[0][1])) and any(
            _classes(v) and user_marked(v) for _, v in args[1:]):
        # (c.Date, c.factor, ... convert the others by their class: c(as.Date(0), x) of a "foo" x is an error, or
        # what as.Date.foo gives, R 4.5.3)
        raise NotSupported("c() of a %s and a value with a class of its own" % _classes(args[0][1])[0])
    if name == "c" and any(user_marked(v) and "dimnames" in v.attrs and len(v.attrs["dim"].data) == 1
                           for _, v in args):
        # (a one-way array's dimnames are c()'s names, R 4.5.3)
        raise NotSupported("c() of an array with dimnames")
    out = []
    for k, v in args:
        if user_marked(v):
            kept = {a: w for a, w in v.attrs.items() if a in seen} or None
            v = RList(v.data, kept) if isinstance(v, RList) else RVector(v.type, v.data, kept)
        out.append((k, v))
    return out


def _classes(v):
    attrs = getattr(v, "attrs", None)
    if not attrs or "class" not in attrs:
        return []
    return list(attrs["class"].data)


def _rs_class(c):
    """Whether class c is R's or Rill's own (made by Rill's code, or with a method of R's), not the user's."""
    return c in INTERNAL_CLASSES or c in R_METHOD_CLASSES


def _arity(call, args, name, n):
    if len(args) != n:
        raise RError("%d argument%s passed to '%s' which requires %d" % (len(args), "" if len(args) == 1 else "s",
                                                                       name, n), call)


def _checked_value(x, what):
    if not isinstance(x, (RVector, RList)):
        raise NotSupported("%s of this kind of value" % what)
    return x


def _rebuild(x, attrs):
    attrs = attrs or None
    return RList(x.data, attrs) if isinstance(x, RList) else RVector(x.type, x.data, attrs)


def _set_class(sess, call, x, value):
    if value is NULL:
        attrs = dict(x.attrs) if x.attrs else {}
        attrs.pop("class", None)
        return _rebuild(x, attrs)
    if not (isinstance(value, RVector) and value.type == "character" and not value.attrs):
        raise NotSupported("a class that isn't a character vector")
    if not value.data:
        return _set_class(sess, call, x, NULL)
    if isinstance(x, RList) and "condition" in value.data and not any(
            c is None or _rs_class(c) and c not in CONDITION_CLASSES for c in (*value.data, *_classes(x))):
        # (a condition of the user's own: structure(class = c("mine", "condition"), list(message = m, call = NULL)))
        attrs = dict(x.attrs) if x.attrs else {}
        attrs["class"] = RVector("character", list(value.data))
        return _rebuild(x, attrs)
    if any(c is None or _rs_class(c) for c in value.data):
        raise NotSupported("setting the class %s this way" % ", ".join('"%s"' % c for c in value.data if c is not None))
    if "noquote" in value.data and (len(value.data) > 1 or isinstance(x, RList) or value.attrs):
        raise NotSupported('the class "noquote" with another one, named or on a list')
    if any(_rs_class(c) for c in _classes(x)):
        raise NotSupported("changing the class of a %s" % _classes(x)[0])
    attrs = dict(x.attrs) if x.attrs else {}
    attrs["class"] = RVector("character", list(value.data))
    return _rebuild(x, attrs)


def _set_dim(sess, call, x, value):
    """attr(x, "dim") <- value: dim<-'s checks, but x's names and other attributes kept (R 4.5.3:
    names(structure(c(a = 1, b = 2), dim = c(1, 2))) is "a" "b"; dim<- itself drops them)."""
    if isinstance(x, RList):
        raise NotSupported("a dim on a list")
    from .arrays import dim_assign
    attrs = dict(x.attrs) if x.attrs else {}
    shaped = dim_assign(sess, call, [(None, RVector(x.type, x.data)), ("value", value)])
    attrs.pop("dimnames", None)
    if value is NULL:
        attrs.pop("dim", None)
    else:
        attrs["dim"] = shaped.attrs["dim"]
    return _rebuild(x, attrs)


def _set_dimnames(sess, call, x, value):
    """attr(x, "dimnames") <- value, for a value of the kind Rill's matrices carry: a list as long as the dim, each
    element NULL or a character vector as long as its extent."""
    attrs = dict(x.attrs) if x.attrs else {}
    if value is NULL:
        attrs.pop("dimnames", None)
        return _rebuild(x, attrs)
    dim = attrs.get("dim")
    if isinstance(value, RList) and any(isinstance(e, RVector) and e.type == "character" and not e.data for e in value.data):
        # (no names for an extent are NULL, R 4.5.3: dimnames of matrix(integer(), 0, 1) set to list(character(), "k"))
        value = RList([NULL if isinstance(e, RVector) and e.type == "character" and not e.data else e for e in value.data],
                      value.attrs)
    if isinstance(value, RList) and value.attrs and (set(value.attrs) != {"names"} or None in value.attrs["names"].data):
        raise NotSupported("these dimnames set this way")
    if dim is None or not isinstance(value, RList) or len(value.data) != len(dim.data) or not all(
            e is NULL or (isinstance(e, RVector) and e.type == "character" and not e.attrs and len(e.data) == d)
            for e, d in zip(value.data, dim.data)):
        raise NotSupported("these dimnames set this way")
    attrs["dimnames"] = value
    return _rebuild(x, attrs)


def _set(sess, call, x, name, value):
    """x with attribute name set to value (NULL: removed)."""
    if name == "":
        raise RError("attempt to use zero-length variable name", call)
    if name == "names":
        from .assign import names_assign
        return names_assign(sess, call, [(None, x), ("value", value)])
    if name == "dim":
        return _set_dim(sess, call, x, value)
    if name == "dimnames":
        return _set_dimnames(sess, call, x, value)
    if name == "class":
        return _set_class(sess, call, x, value)
    if name in INTERNAL_ATTRS:
        raise NotSupported('setting the attribute "%s" this way' % name)
    if any(_rs_class(c) for c in _classes(x)):
        raise NotSupported("an attribute of the user's on a %s" % _classes(x)[0])
    attrs = dict(x.attrs) if x.attrs else {}
    if value is NULL:
        attrs.pop(name, None)
    else:
        if not isinstance(value, (RVector, RList)) or user_marked(value):
            raise NotSupported("an attribute of this kind of value")
        attrs[name] = value
    return _rebuild(x, attrs)


def _set_all(sess, call, x, items):
    """x's attributes replaced by items, (name, value) pairs, as attributes<- sets them (R 4.5.3): x's own removed,
    then the dim first, then the others in order, a name given twice keeping its first place and its last value,
    NULL removing it (attributes(x) <- list(a = 1, dim = 2) gives dim, a)."""
    if any(_rs_class(c) for c in _classes(x)):
        raise NotSupported("replacing the attributes of a %s" % _classes(x)[0])
    x = _rebuild(x, None)
    dims = [i for i, (name, _) in enumerate(items) if name == "dim"]
    if len(dims) > 1:
        if any(n == "names" for n, _ in items) and any(len(v.data) == 1 for v in
                                                       (items[i][1] for i in dims) if isinstance(v, RVector)):
            # (the names are a one-way array's dimnames for a while, and go with them)
            raise NotSupported("replacing the dim of a named array of one dimension")
        # (setting the dim again drops the dimnames set before it, structure(m, dimnames = d, dim = c(1, 2)) for a
        # matrix m as structure(m, dim = c(1, 2)), but keeps the names: R 4.5.3)
        items = [(n, v) for i, (n, v) in enumerate(items) if n != "dimnames" or i > dims[-1]]
    for name, v in items:
        if name == "dim":
            # (each one given is checked: list(dim = 3, dim = c(2, 1)) is 3's error for two values)
            x = _set(sess, call, x, "dim", v)
    for name, v in items:
        if name != "dim":
            x = _set(sess, call, x, name, v)
    return x


def _which(w):
    if not (isinstance(w, RVector) and w.type == "character" and len(w.data) == 1 and w.data[0] is not None):
        raise NotSupported("attr<- with this name")
    return w.data[0]


# (structure()'s old names for some attributes, R 4.5.3: .Dim is dim, .Label levels)
STRUCTURE_ALIASES = {".Names": "names", ".Dim": "dim", ".Dimnames": "dimnames", ".Label": "levels", ".Tsp": "tsp"}


def structure(sess, call, args):
    # (structure(class = "a", list(1)) too: .Data is the argument of that name, else the first without one)
    at = next((i for name in (".Data", None) for i, (n, _) in enumerate(args) if n == name), None)
    if at is None:
        raise NotSupported("structure() without .Data")
    x = _checked_value(args[at][1], "structure()")
    items = list(x.attrs.items()) if x.attrs else []
    for name, v in args[:at] + args[at + 1:]:
        if name is None or name == "":
            raise NotSupported("structure() with an unnamed attribute")
        items.append((STRUCTURE_ALIASES.get(name, name), v))
    if type(x) is RList and any(n == "class" and isinstance(v, RVector) and v.data == ["data.frame"] for n, v in items):
        return _framed(x, items)
    if isinstance(x, RVector) and x.type == "integer" and not x.attrs:
        factor = _factored(x, dict(items)) if len(items) == 2 else None
        if factor is not None:
            return factor
    try:
        return _set_all(sess, call, x, items)
    except RError as e:
        raise RError(e.args[0], PLAIN) from None


def _framed(x, items):
    """structure(list(...), class = "data.frame", row.names = ...), as dput() writes a data frame: its columns' names, its
    class and row names in the order given; c(NA, -n) are the automatic row names 1..n (?.row_names_info)."""
    from .frames import _auto_rows, _column_ok, _is_time_column
    given = dict(items)
    names, rows = given.get("names"), given.get("row.names")
    if set(given) != {"names", "class", "row.names"} or len(given) != len(items) or \
            not (isinstance(names, RVector) and names.type == "character" and not names.attrs and None not in names.data
                 and len(names.data) == len(x.data)) or not isinstance(rows, RVector) or rows.attrs:
        raise NotSupported("structure() of a data frame with these attributes")
    n = len(x.data[0].data) if x.data and isinstance(x.data[0], RVector) else None
    if len(rows.data) == 2 and rows.data[0] is None and rows.type in ("integer", "double") and rows.data[1] is not None \
            and abs(rows.data[1]) == n:
        # (c(NA, n) stands for the row names 1..n as if they were given, R 4.5.3)
        rows = _auto_rows(n) if rows.data[1] <= 0 else RVector("integer", list(range(1, n + 1)))
    if rows.type not in ("integer", "character") or len(rows.data) != n or None in rows.data or len(set(rows.data)) != n:
        raise NotSupported("structure() of a data frame with these row names")
    if not all((_column_ok(c) or _is_time_column(c)) and len(c.data) == n for c in x.data):
        raise NotSupported("structure() of a data frame with columns of this kind")
    given["row.names"] = rows
    return RList(x.data, given)


def _factored(x, given):
    """structure(c(1L, 2L), levels = c("a", "b"), class = "factor"), as dput() writes a factor; None for anything else."""
    levels, kind = given.get("levels"), given.get("class")
    if set(given) != {"levels", "class"} or not isinstance(kind, RVector) or \
            kind.data not in (["factor"], ["ordered", "factor"]):
        return None
    if not isinstance(levels, RVector) or levels.type != "character" or levels.attrs or None in levels.data or \
            len(set(levels.data)) != len(levels.data) or any(c is not None and not 1 <= c <= len(levels.data) for c in x.data):
        raise NotSupported("structure() of a factor with these levels or codes")
    return RVector("integer", x.data, given)


ATTR_ASSIGN_FORMALS = ("x", "which", "value")


def attr_assign(sess, call, args):
    _arity(call, args, "attr<-", 3)
    # (matched by name, then by position: R 4.5.3's `attr<-`(1, value = "v", which = "tag") sets tag)
    if args[0][0] not in (None, "x"):
        # (R takes the first argument as x whatever its name, which and value by their names)
        raise NotSupported("attr<- with another argument before x")
    if any(n == "x" for n, _ in args[1:]):
        # (R takes the first argument as x here too: `attr<-`(1, which = "tag", x = 42) is 1 with tag 42)
        raise NotSupported("attr<- with a later argument named x")
    # (a unique partial name is its formal's, attr(x, wh = "tag") <- 2, R 4.5.3)
    args = [(next((f for f in ATTR_ASSIGN_FORMALS[1:] if n and f.startswith(n)), n), v) for n, v in args]
    got = {n: v for n, v in args if n in ATTR_ASSIGN_FORMALS}
    if len(got) != len([n for n, _ in args if n is not None]):
        raise NotSupported("attr<- with these argument names")
    rest = iter(v for n, v in args if n is None)
    for f in ATTR_ASSIGN_FORMALS:
        if f not in got:
            got[f] = next(rest)
    x = _checked_value(got["x"], "attr<-")
    return _set(sess, call, x, _which(got["which"]), got["value"])


def attributes(sess, call, args):
    x = args[0][1]
    attrs = getattr(x, "attrs", None)
    if not isinstance(x, (RVector, RList)) and x is not NULL:
        raise NotSupported("attributes() of this kind of value")
    if not attrs:
        return NULL
    if isinstance(x, RList) and "row.names" in attrs and is_df(x) and _classes(x) == ["data.frame"] and \
            not user_marked(x):
        # (in the order R sets them, which each function that makes a data frame keeps: rill-tests/df/)
        names = list(attrs)
        with mem.reserve(len(names), "character"):
            return RList([RVector(v.type, v.data) if k == "row.names" else v for k, v in attrs.items()],
                         {"names": RVector("character", names)})
    if "row.names" in attrs or any(_rs_class(c) and c not in ("factor", "proc_time") for c in _classes(x)) and not (
            type(x) is RVector and _classes(x) in (["table"], ["xtabs", "table"], ["table", "matrix", "array"],
                                                   ["table", "array"])
            and set(attrs) <= {"names", "dim", "dimnames", "class", "call"}):
        # (the order and form R gives a Date's, ... attributes in aren't what Rill keeps)
        raise NotSupported("attributes() of a %s" % (_classes(x) or ["value with row names"])[0])
    names = list(attrs)
    with mem.reserve(len(names), "character"):
        return RList([attrs[k] for k in names], {"names": RVector("character", names)})


def attributes_assign(sess, call, args):
    _arity(call, args, "attributes<-", 2)
    x = _checked_value(args[0][1], "attributes<-")
    value = args[1][1]
    if value is NULL or isinstance(value, RList) and not value.data:
        return _set_all(sess, call, x, [])
    if not isinstance(value, RList) or value.attrs and set(value.attrs) != {"names"}:
        raise NotSupported("attributes<- with this value")
    if not value.attrs:
        raise RError("attributes must be named", call)
    # (an NA name is the name "NA")
    names = ["NA" if n is None else n for n in value.attrs["names"].data]
    if names[0] == "":
        raise RError("attempt to use zero-length variable name", call)
    if "" in names:
        raise RError("all attributes must have names [%d does not]" % (names.index("") + 1), call)
    return _set_all(sess, call, x, list(zip(names, value.data)))


def _class_assign(name):
    def run(sess, call, args):
        _arity(call, args, name, 2)
        x = _checked_value(args[0][1], name)
        return _set_class(sess, call, x, args[1][1])
    return run


def old_class(sess, call, args):
    attrs = _attributed(args[0][1], "oldClass()")
    return attrs["class"] if attrs and "class" in attrs else NULL


def unclass(sess, call, args):
    x = args[0][1]
    if x is NULL:
        return NULL
    x = _checked_value(x, "unclass()")
    if not x.attrs or "class" not in x.attrs:
        return x
    # (a Date's summary made of text is the text: "s5-date-text-uses")
    if any(_rs_class(c) for c in _classes(x)) and _classes(x) not in (["factor"], ["proc_time"]) and not (
            x.type == "character" and _classes(x) == ["summaryDefault", "Date"]):
        raise NotSupported("unclass() of a %s" % _classes(x)[0])
    attrs = dict(x.attrs)
    del attrs["class"]
    return _rebuild(x, attrs)


def _attributed(x, what):
    """x's attributes; a kind of value Rill keeps without them though R's has a class (a caught condition) is
    refused."""
    if not (x is NULL or isinstance(x, (RVector, RList, Lang, Sym, REnv, RClosure, RBuiltin))):
        raise NotSupported("%s of this kind of value" % what)
    return getattr(x, "attrs", None)


def is_object(sess, call, args):
    attrs = _attributed(args[0][1], "is.object()")
    return RVector("logical", [bool(attrs and "class" in attrs)])


ENTRIES = {"structure": structure, "attr<-": attr_assign, "attributes": attributes, "attributes<-": attributes_assign,
           "class<-": _class_assign("class<-"), "oldClass": old_class, "oldClass<-": _class_assign("oldClass<-"),
           "unclass": unclass, "is.object": is_object}
