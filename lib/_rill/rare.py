"""What the evaluator and `[` need rarely, imported when first needed so that Rill's start doesn't carry it: operators
with a wrong number of arguments, a missing argument used as a subscript, and the way to the part one-index."""

from . import access
from .eval import NotSupported, RError, _dot_index
from .values import MISSING, NULL, RVector, Sym

_reader = None


def miscounted(sess, name, call, args, needed):
    """An operator's or a replacement function's arguments when their number isn't one it is run with: R's error
    (R 4.5.3; its words differ from operator to operator), or the arguments to go on with where R does."""
    n = len(args)
    # (R calls a class's own method with them; these classes have none)
    own = not {"table", "AsIs", "summaryDefault"}.issuperset(c for _, v in args[:2] for c in _classes(v))
    if name == "[":
        return [(None, NULL)]       # ("["() is NULL)
    if name in ("nrow", "ncol", "head", "tail"):
        raise RError('argument "x" is missing, with no default', call)
    if name in ("&&", "||"):
        raise RError("'%s' operator requires 2 arguments" % name)
    if name in ("<-", "<<-", "="):
        raise RError('incorrect number of arguments to "%s"' % name)
    if name in ("[<-", "[[<-"):
        if own:
            return args
        raise RError("SubAssignArgs: invalid number of arguments")
    if name == "%in%":
        from .args import Closure, match
        plan = match(call, Closure("x", "table"), name)
        raise RError('argument "%s" is missing, with no default' % ("table" if "x" in plan else "x"), call)
    if name == "%*%":
        if n > 2:
            sess.warn("more than 2 arguments passed to default method of '%*%'", call)
            return args
        raise RError("%d argument%s passed to '%%*%%' which requires at least 2" % (n, "" if n == 1 else "s"), call)
    if name in ("+", "-", "*", "/", "^", "%%", "%/%", "==", "!=", "<", ">", "<=", ">=", "!", "&", "|"):
        arithmetic = name in ("+", "-", "*", "/", "^", "%%", "%/%")
        if arithmetic and n == 1:
            x = args[0][1]
            if not own and (x is NULL or isinstance(x, RVector) and x.type != "character"):
                raise RError("invalid %s" % ("argument to unary operator" if x is NULL else "complex unary operator"
                                             if x.type == "complex" else "unary operator"), call)
            return args
        if own:
            raise NotSupported("`%s` with %d argument%s for a value with a class" % (name, n, "" if n == 1 else "s"))
        if arithmetic:
            raise RError("operator needs one or two arguments", call)
        if name not in ("!", "&", "|"):
            raise RError("operator needs two arguments")
    raise RError("%d argument%s passed to '%s' which requires %d" % (n, "" if n == 1 else "s", name, needed), call)


def _classes(v):
    cls = (getattr(v, "attrs", None) or {}).get("class")
    return list(cls.data) if isinstance(cls, RVector) else []


def empty_subscript(sess, konts):
    """Whether the missing argument just read is a subscript of `[`, or its drop =, where it counts as left out:
    with f <- function(m, i, j) m[i, j], f(m, 1) is m[1, ] (R 4.5.3).  It is an error everywhere else, and for a
    value whose class has its own `[`; a data frame's takes a missing subscript, but not a missing drop =.  The
    promises that only hand the argument on, g(m, i, j), are left unforced."""
    at = len(konts) - 1
    while at >= 0 and konts[at][0] == "promise" and isinstance(konts[at][1].expr, Sym):
        at -= 1
    if at < 0 or konts[at][0] != "args":
        return False
    _, e, f, done, i, _, order = konts[at]
    if i < 2 or f is not sess.builtins.get("["):
        return False
    arg = e.args[order[i - 1]][1]
    cls = (getattr(done[0][1], "attrs", None) or {}).get("class")
    if cls is not None and (list(cls.data) != ["data.frame"] or e.args[order[i - 1]][0] == "drop"):
        return False
    # (the third of a data frame's is its drop =, written without the name)
    if cls is not None and sum(name != "drop" for name, _ in e.args[1:order[i - 1]]) > 1:
        return False
    # (each name on the way is an argument of its own function, R 4.5.3: one of an enclosing function is an error,
    # and so is one that comes to m[...] in the dots, where only an argument left empty counts)
    links = [(k[1].expr, k[1].env) for k in konts[at + 1:]]
    links.append((arg, konts[at + 1][2] if links else sess.frame))
    if not all(isinstance(arg, Sym) and frame is not None and
               (arg.name in frame.bindings or frame.dots is not None and _dot_index(arg.name) is not None)
               for arg, frame in links):
        return False
    while len(konts) > at + 1:
        _, promise, sess.frame = konts.pop()
        promise.forcing = False
    return True


def by_part(sess, call, args, refused):
    """x[...] by the part one-index (parts/one_index/), which reads parts of matrices, arrays, one-way tables and
    vectors with other attributes.  refused: what a step of an assignment (names(m[1:2]) <- v) isn't done for."""
    if access._assigning(call):
        raise NotSupported(refused)
    if args[0][1] is MISSING:
        raise RError("argument is missing, with no default")        # ("["(, 1), R 4.5.3)
    cls = (getattr(args[0][1], "attrs", None) or {}).get("class")
    for name in cls.data if isinstance(cls, RVector) else ():
        # (Rill doesn't call a program's own methods for `[` yet; its value is never replaced by another)
        if sess._binding("[." + name, sess.frame)[0] is not None:
            raise NotSupported("a method of the program's own for `[`")
    global _reader
    if _reader is None:
        from .parts import Joined
        _reader = Joined("[", "one-index", False)
    return _reader(sess, call, args)
