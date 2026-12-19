"""Rill's attribute functions (plan80 family 4, part 1): structure, attr<-, attributes, attributes<-, class<-,
oldClass, oldClass<-, unclass and is.object, as R 4.5.3 gives them (rill-tests/attr/test_1.R); and what a value
carrying attributes or a class of the user's own may reach (user_marked, USER_OK).

What R does, observed with the corpus oracle (R 4.5.3 on x86-64 glibc 2.43) as a black box:

- structure(.Data, ...) sets each named argument as an attribute, in order (.Names is names); NULL removes one.  A
  dim that doesn't fit is "dims [product 2] do not match the length of object [3]", in the call
  attributes(.Data) <- c(attributes(.Data), attrib), with structure's frame.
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
from .eval import NotSupported, RError
from .values import INTERNAL_ATTRS, INTERNAL_CLASSES, NULL, Lang, RList, RVector, sym, user_marked

# the builtins a user-marked value may reach: each checked against R 4.5.3 on one (rill-tests/attr/)
USER_OK = frozenset((
    "structure", "attr", "attr<-", "attributes", "attributes<-", "class", "class<-", "oldClass", "oldClass<-",
    "unclass", "inherits", "is.object", "print", "length", "typeof", "is.null", "is.list", "is.numeric",
    "is.character", "is.logical", "is.integer", "is.double", "invisible", "identity", "list", "names", "is.function",
    "$", "[["))
# (of those, the ones R dispatches on a class: a user's method for one is refused, user_method)
USER_GENERICS = frozenset(("print", "length", "names", "is.numeric", "$", "[["))


def _classes(v):
    attrs = getattr(v, "attrs", None)
    if not attrs or "class" not in attrs:
        return []
    return list(attrs["class"].data)


def user_method(sess, generic, v):
    """The name of a user's own S3 method for generic on v's class (print.myclass), or None."""
    for c in _classes(v):
        name = generic + "." + c
        binding, _ = sess._binding(name, sess.frame)
        if binding is not None:
            return name
    return None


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
    if any(c is None or c in INTERNAL_CLASSES for c in value.data):
        raise NotSupported("setting the class %s this way" % ", ".join('"%s"' % c for c in value.data if c is not None))
    if x.attrs and "class" in x.attrs:
        raise NotSupported("changing the class of a classed value")
    attrs = dict(x.attrs) if x.attrs else {}
    attrs["class"] = RVector("character", list(value.data))
    return _rebuild(x, attrs)


def _set(sess, call, x, name, value):
    """x with attribute name set to value (NULL: removed)."""
    if name == "names":
        from .assign import names_assign
        return names_assign(sess, call, [(None, x), ("value", value)])
    if name == "dim":
        if isinstance(x, RList):
            raise NotSupported("a dim on a list")
        from .arrays import dim_assign
        return dim_assign(sess, call, [(None, x), ("value", value)])
    if name == "class":
        return _set_class(sess, call, x, value)
    if name in INTERNAL_ATTRS:
        raise NotSupported('setting the attribute "%s" this way' % name)
    if x.attrs and "class" in x.attrs and any(c in INTERNAL_CLASSES for c in _classes(x)):
        raise NotSupported("an attribute of the user's on a %s" % _classes(x)[0])
    attrs = dict(x.attrs) if x.attrs else {}
    if value is NULL:
        attrs.pop(name, None)
    else:
        if not isinstance(value, (RVector, RList)) or user_marked(value):
            raise NotSupported("an attribute of this kind of value")
        attrs[name] = value
    return _rebuild(x, attrs)


def _which(w):
    if not (isinstance(w, RVector) and w.type == "character" and len(w.data) == 1 and w.data[0] is not None):
        raise NotSupported("attr<- with this name")
    return w.data[0]


def structure(sess, call, args):
    if not args or args[0][0] not in (None, ".Data"):
        raise NotSupported("structure() without .Data first")
    x = _checked_value(args[0][1], "structure()")
    for name, v in args[1:]:
        if name is None or name == "":
            raise NotSupported("structure() with an unnamed attribute")
        if name == ".Names":
            name = "names"
        try:
            x = _set(sess, call, x, name, v)
        except RError as e:
            # (R 4.5.3 sets them through attributes<-: its error's call, in structure's frame)
            if name != "dim":
                raise
            err = RError(e.message if hasattr(e, "message") else e.args[0], Lang(sym("<-"), [
                (None, Lang(sym("attributes"), [(None, sym(".Data"))])),
                (None, Lang(sym("c"), [(None, Lang(sym("attributes"), [(None, sym(".Data"))])),
                                       (None, sym("attrib"))]))]))
            err.frames = ["structure"]
            raise err
    return x


def attr_assign(sess, call, args):
    if len(args) != 3:
        raise NotSupported("attr<- with these arguments")
    x = _checked_value(args[0][1], "attr<-")
    return _set(sess, call, x, _which(args[1][1]), args[2][1])


def attributes(sess, call, args):
    x = args[0][1]
    attrs = getattr(x, "attrs", None)
    if not isinstance(x, (RVector, RList)) and x is not NULL:
        raise NotSupported("attributes() of this kind of value")
    if not attrs:
        return NULL
    names = list(attrs)
    with mem.reserve(len(names), "character"):
        return RList([attrs[k] for k in names], {"names": RVector("character", names)})


def attributes_assign(sess, call, args):
    x = _checked_value(args[0][1], "attributes<-")
    value = args[-1][1]
    if x.attrs and any(c in INTERNAL_CLASSES for c in _classes(x)):
        raise NotSupported("attributes<- of a %s" % _classes(x)[0])
    x = _rebuild(x, None)
    if value is NULL:
        return x
    if not (isinstance(value, RList) and value.attrs and "names" in value.attrs):
        raise NotSupported("attributes<- with this value")
    names = list(value.attrs["names"].data)
    if any(n is None or n == "" for n in names):
        raise RError("attributes must be named", call)
    # (R sets dim first, whatever the list's order)
    order = sorted(range(len(names)), key=lambda i: names[i] != "dim")
    for i in order:
        x = _set(sess, call, x, names[i], value.data[i])
    if "dim" in names and names[0] != "dim":
        # (the order attributes() then gives isn't observed for a dim set after others)
        raise NotSupported("attributes<- with dim after another attribute")
    return x


def class_assign(sess, call, args):
    x = _checked_value(args[0][1], "class<-")
    return _set_class(sess, call, x, args[-1][1])


def old_class(sess, call, args):
    x = args[0][1]
    attrs = getattr(x, "attrs", None)
    return attrs["class"] if attrs and "class" in attrs else NULL


def unclass(sess, call, args):
    x = args[0][1]
    if x is NULL:
        return NULL
    x = _checked_value(x, "unclass()")
    if not x.attrs or "class" not in x.attrs:
        return x
    if any(c in INTERNAL_CLASSES for c in _classes(x)) and _classes(x) not in (["factor"], ["data.frame"]):
        raise NotSupported("unclass() of a %s" % _classes(x)[0])
    attrs = dict(x.attrs)
    del attrs["class"]
    return _rebuild(x, attrs)


def is_object(sess, call, args):
    attrs = getattr(args[0][1], "attrs", None)
    return RVector("logical", [bool(attrs and "class" in attrs)])


ENTRIES = {"structure": structure, "attr<-": attr_assign, "attributes": attributes, "attributes<-": attributes_assign,
           "class<-": class_assign, "oldClass": old_class, "oldClass<-": class_assign, "unclass": unclass,
           "is.object": is_object}
