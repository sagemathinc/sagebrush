"""print() of values with classes and attributes of the user's own, and of lists that hold them, by the print methods
the user defined or as print.default() shows them (R 4.5.3): base._print's rest, loaded at the first such value.  The
work is a generator of the methods to run (methcall._Method)."""

from . import fmt, lists, mem
from .base import (_is_condition, _list_tag, _list_tag_width, _nowhere, _own_print, _print, _print_element, _print_need,
                   _printable_list_leaf, print_value)
from .eval import NESTED_TOO_DEEPLY, Callback, NotSupported, RError, _DefaultCall
from .values import MATCH_ATTRS, NULL, PLAIN_ATTRS, RClosure, RList, RVector, user_marked


def run(sess, steps):
    """Print by steps, now."""
    try:
        for method in steps:
            sess.evaluate(method)
    except RecursionError:
        raise RError(NESTED_TOO_DEEPLY) from None
    finally:
        steps.close()


def called(sess, call, v, steps):
    """print(v)'s value, printed by steps: in the evaluator's own loop for a list holding values with print methods,
    however deep they print lists of their own."""
    if isinstance(v, RList) and _holds_users_class(v):
        return Callback(_print_run(sess, v, steps), preserve_visibility=True, frame_call=call,
                        frame_names=("print.default",) if type(call) is _DefaultCall else ("print", "print.default"))
    run(sess, steps)
    sess.visible = False
    return v


def _print_run(sess, v, steps):
    try:
        yield from steps
    except RecursionError:
        raise RError(NESTED_TOO_DEEPLY) from None
    sess.visible = False
    return v


def _users_class(v):
    """Whether v has a class of the user's own: in a list it prints as print(v) does, its own method or not (R
    4.5.3)."""
    return isinstance(v, (RVector, RList)) and bool(v.attrs) and "class" in v.attrs and user_marked(v)


def _holds_users_class(v):
    """Whether an element of list v, or of a list in it, has a class of the user's own."""
    stack = [v]
    while stack:
        for e in stack.pop().data:
            if _users_class(e):
                return True
            if isinstance(e, RList):
                stack.append(e)
    return False


def _own(sess, e, inside):
    """Whether the program has a print method for e, a list's element of a class of R's (base._has_method)."""
    from .base import _has_method
    return bool(getattr(e, "attrs", None)) and "class" in e.attrs and not user_marked(e) and \
        sess.has_shown("print") and _has_method(sess, e, inside)


def _given(args):
    """print()'s arguments but x, which the print methods of a list's elements get too."""
    return [(name, a) for name, a in args or () if name != "x"]


def steps(sess, v, digits, width, max_print, args, inside):
    """The printing of a value with attributes of the user's (attrs.py), or with no class and attributes beyond its
    names, dim and dimnames that no print of Rill's handles (unclass() of a factor); None: not such a value."""
    if not isinstance(v, (RVector, RList)):
        return None
    if not user_marked(v) and (
            "class" in v.attrs or "dim" in v.attrs or "capture.start" in v.attrs and MATCH_ATTRS.issuperset(v.attrs) or
            isinstance(v, RVector) and v.attrs.get("origin") is not None):
        return None
    return _attrs_steps(sess, v, digits, width, max_print, args is None, _given(args), inside)


def _attrs_steps(sess, v, digits, width, max_print, own, given, inside):
    """v by the user's print method for its class (own), or the value with just its names, dim and dimnames, then
    each other attribute as attr(,"name") and its value, in order (R 4.5.3)."""
    if own:
        from .s3 import print_method
        method = print_method(sess, v, given, inside)
        if method is not None:
            yield method
            return
    if list(getattr(v.attrs.get("class"), "data", ())) == ["noquote"] and isinstance(v, RVector):
        from .noquote import show
        show(sess, v, digits, width, max_print, given)
        return
    if list(getattr(v.attrs.get("class"), "data", ())) == ["proc_time"] and isinstance(v, RVector):
        from .timing import shown
        # (R 4.5.3: its print method takes no notice of digits or any other argument)
        rest = _print(sess, shown(v), None, None, None)
        if rest is not None:
            yield from rest
        return
    if "rle" in getattr(v.attrs.get("class"), "data", ()):
        if not isinstance(v, RList):
            raise NotSupported('printing a vector of class "rle"')
        from .runs import show
        if sess.has_shown("format"):
            from .s3 import refuse_basic
            refuse_basic(sess, "print", v)
        show(sess, v, digits)
        return
    if max_print is not None:
        raise NotSupported("print(max =) of a value with attributes")
    if _is_condition(v):
        from .conditions import shown
        sess.write_out(shown(sess, v))
        return
    extra = [k for k in v.attrs if k not in PLAIN_ATTRS]
    for k in extra:
        a = v.attrs[k]
        if not isinstance(a, RVector) or a.attrs and set(a.attrs) - {"names"}:
            raise NotSupported("printing an attribute of this kind")
        if fmt.escape_string(k) != k:
            # (R escapes the name in its attr(,"...") line)
            raise NotSupported("printing an attribute whose name needs escaping")
    shown = {k: a for k, a in v.attrs.items() if k in PLAIN_ATTRS} or None
    rest = _print(sess, RList(v.data, shown) if isinstance(v, RList) else RVector(v.type, v.data, shown), digits, width,
                  args=given, inside=inside or "class" in v.attrs)
    if rest is not None:
        yield from rest
    for k in extra:
        sess.write_out('attr(,"%s")\n' % k)
        print_value(sess, v.attrs[k], digits, width)


def list_steps(sess, v, opts, digits, width, args, inside):
    """base._print_list for a list holding values with classes of the user's own, each printed as print() prints it."""
    given = _given(args)
    strings = extra = tag_chars = 0
    stack = [(v, 0)]  # (list, the characters of its tag prefix)
    while stack:
        x, prefix = stack.pop()
        lists._only_names(x, "printing")
        names = lists.names_of(x)
        if any(len(y.data) > sess.options["max.print"] for y in (x, *x.data) if isinstance(y, (RVector, RList))):
            raise NotSupported("printing part of a list that holds this value (max.print)")
        for i, e in enumerate(x.data):
            t = prefix + _list_tag_width(names.data[i] if names is not None else "", i)
            tag_chars = max(tag_chars, t)
            if _users_class(e) or _own(sess, e, inside):
                # (printed by its own print, which reserves its own)
                pass
            elif e is not NULL and _own_print(e):
                # (as base._print_list: once to nowhere first, so what Rill refuses comes before any output)
                write, sess.write_out = sess.write_out, _nowhere
                try:
                    _print_element(sess, e, (digits, width, None, None, None), inside)
                finally:
                    sess.write_out = write
            elif isinstance(e, RList):
                stack.append((e, t))
            elif isinstance(e, RClosure) and e.enclosing is None:
                pass
            elif e is not NULL and not _printable_list_leaf(e):
                raise NotSupported("printing a list holding this value")
            elif e is not NULL:
                k, b = _print_need(e)
                strings, extra = max(strings, k), max(extra, b)
    # (a tag is built, then written with its newline: twice its characters)
    with mem.reserve(0, "character", (strings, "character"), extra_bytes=extra + 2 * (tag_chars + 1)):
        yield from _write_list(sess, v, sess.write_out, opts, digits, width, given, inside)


def _write_list(sess, v, write, opts, digits, width, given, inside):
    frames = [(v, "", 0)]
    while frames:
        x, prefix, i = frames.pop()
        if i >= len(x.data):
            if frames:
                write("\n")
            continue
        frames.append((x, prefix, i + 1))
        names = lists.names_of(x)
        tag = prefix + _list_tag(names.data[i] if names is not None else "", i)
        write(tag + "\n")
        e = x.data[i]
        if not _users_class(e) and _own(sess, e, inside):
            from .s3 import print_method
            yield print_method(sess, e, given, inside)
            write("\n")
            continue
        if _users_class(e):
            if not (sess.s3_methods and _by_package(sess, e)):
                yield from _attrs_steps(sess, e, digits, width, None, True, given, inside)
            write("\n")
            continue
        if e is not NULL and _own_print(e):
            print_value(sess, e, digits, width, inside=inside)
            write("\n")
            continue
        if isinstance(e, RList) and e.data:
            frames.append((e, tag, 0))
            continue
        if isinstance(e, RList):
            write("named list()\n" if e.attrs else "list()\n")
        else:
            fmt.print_value(e, write, opts)
        write("\n")


def _by_package(sess, v):
    from .dispatch import print_method
    return print_method(sess, v)
