"""S3 dispatch to the methods a loaded package registered (design/rill.md §5.8): print, format, the Ops group and
[ / [[ / $ consult a package's METHODS (library.s3_method) before Rill's own code, by the class attribute, as R's
dispatch does for these generics.  Base R's own classes stay in Rill's own code; only package methods are looked
up here, so a session that loads no package never reaches past the first test.
"""

from .values import Lang, NULL, RBuiltin, RClosure, RList, sym


def method_for(sess, generic, value):
    """The loaded package method for generic on value's class (the first along its class vector), or None."""
    if not sess.s3_methods:
        return None
    attrs = getattr(value, "attrs", None)
    if not attrs:
        return None
    cls = attrs.get("class")
    if cls is None:
        return None
    from .library import s3_method
    return s3_method(sess, generic, cls.data)


def index_method(sess, name, e, args):
    """A package's [ or [[ method for the first argument's class, applied; None to use Rill's own."""
    if not args:
        return None
    f = method_for(sess, name, args[0][1])
    return None if f is None else f(sess, e, args)


def apply_method(sess, name, e, args):
    """A package's method for [, [[, $ or an Ops operator applied to this call (eval.Session._apply), or None to use
    Rill's own."""
    if name in ("[", "[[", "$"):
        return index_method(sess, name, e, args)
    if name in ("head", "tail"):
        # (head() and tail() are generics in R: a package's method for the first argument's class, head.tbl_df)
        x = next((v for n, v in args if n in (None, "x")), None)
        f = method_for(sess, name, x) if x is not None else None
        return None if f is None else f(sess, e, args)
    return apply_ops(sess, name, e, args)


def print_call(sess, call, args):
    """print(x, ...) by a package's print method for x's class, given the call's arguments (print.tbl_df's width):
    (its value,), or None if x has none."""
    x = next((a for name, a in args if name == "x"), None)
    f = method_for(sess, "print", x) if x is not None else None
    return None if f is None else (f(sess, call, args),)


def print_method(sess, value):
    """print(value) by a package's print method: True if one ran."""
    f = method_for(sess, "print", value)
    if f is None:
        return False
    f(sess, Lang(sym("print"), [(None, sym("x"))]), [(None, value)])
    return True


def refuse_own_method(sess, generic, classes, outside=False):
    """Refuse a call of generic on a table, or of as.table(), where the program defines a method for one of the
    classes: R runs it (rill-tests/table/test_6.R tab6-method-refused), and s3.py's dispatch is for the classes of
    the program's own.  outside: the generic is called by a function of R's, which doesn't see a method defined in
    the function that called it (rill-tests/table/test_7.R tab7-local-methods)."""
    for c in classes:
        name, frame = generic + "." + c, None if outside else sess.frame
        while frame is not None and name not in frame.bindings:
            frame = frame.parent
        if frame is not None or name in sess.globals or sess.scopes or sess.attached:
            from .s3 import find_method
            if find_method(sess, name, None if outside else sess.frame) is not None:
                from .eval import NotSupported
                raise NotSupported("calling %s as the program defines it" % name)


def refuse_own_default(sess, generic, x, outside=False):
    """Refuse generic(x) of a built-in kind of value where the program defines the method R would run for it: its class
    attribute's, else those of its implicit class (?class: matrix, array, then integer or double and numeric, or its
    type), or the default one (rill-tests/table/test_14.R own-implicit-refused).  outside: the generic is called by a
    function of R's, as refuse_own_method has it; R runs its own default method then (graphics/test_14
    own-default-applied)."""
    attrs = getattr(x, "attrs", None) or {}
    if "class" in attrs:
        classes = list(attrs["class"].data)
    else:
        n = len(attrs["dim"].data) if "dim" in attrs else 0
        # (refusals.txt: hist(NULL) is hist.NULL's, barplot(sin) barplot.function's)
        kind = "NULL" if x is NULL else "function" if isinstance(x, (RClosure, RBuiltin)) else (
            getattr(x, "type", None) or ("list" if isinstance(x, RList) else ""))
        classes = (["matrix"] if n == 2 else []) + (["array"] if n else []) + [kind] + (
            ["numeric"] if kind in ("integer", "double") else [])
    refuse_own_method(sess, generic, classes + ([] if outside else ["default"]), outside)


OPS = frozenset("+ - * / ^ %% %/% == != < <= > >= & | !".split())


def ops_method(sess, op, e1, e2, call):
    """The Ops group method for `e1 op e2` (or `op e1`): R's rule, the left operand's method or the right's; when
    both have one and they differ, R warns "Incompatible methods" and uses the internal operator (None)."""
    m1 = method_for(sess, op, e1) or method_for(sess, "Ops", e1)
    m2 = (method_for(sess, op, e2) or method_for(sess, "Ops", e2)) if e2 is not None else None
    if m1 is not None and m2 is not None and m1 is not m2:
        from .eval import NotSupported
        raise NotSupported("an operator on two values whose classes have different methods")
    return m1 or m2


def apply_ops(sess, name, e, args):
    """A package's Ops method applied to this operator call, or None to use Rill's own."""
    if name not in OPS or not args or len(args) > 2:
        return None
    f = ops_method(sess, name, args[0][1], args[1][1] if len(args) == 2 else None, e)
    return None if f is None else f(sess, e, args)
