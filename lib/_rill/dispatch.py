"""S3 dispatch to the methods a loaded package registered (design/rill.md §5.8): print, format, the Ops group and
[ / [[ / $ consult a package's METHODS (library.s3_method) before Rill's own code, by the class attribute, as R's
dispatch does for these generics.  Base R's own classes stay in Rill's own code; only package methods are looked
up here, and those of Rill's parts (parts/), which hold for any generic and for replacement functions.
"""

from .parts import OPS
from .values import MISSING, Lang, sym


# (the groups of functions that have one, help page groupGeneric)
GROUPS = dict.fromkeys(("all", "any", "sum", "prod", "max", "min", "range"), "Summary") | dict.fromkeys(
    """abs sign sqrt floor ceiling trunc round signif exp log expm1 log1p cos sin tan cospi sinpi tanpi acos asin atan
    cosh sinh tanh acosh asinh atanh lgamma gamma digamma trigamma cumsum cumprod cummax cummin""".split(), "Math")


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


def _applied(f, sess, e, args):
    """A method's value for this call, or the evaluator's Callback for a part's generator."""
    if getattr(f, "joined", False):
        from .adapt import run_method
        return run_method(f, sess, e, args)
    return f(sess, e, args)


def index_method(sess, name, e, args):
    """A package's [ or [[ method for the first argument's class, applied; None to use Rill's own."""
    if not args:
        return None
    f = method_for(sess, name, args[0][1])
    return None if f is None else _applied(f, sess, e, args)


def apply_method(sess, name, e, args):
    """A package's method for [, [[, $ or an Ops operator, or a part's method for any function (parts/), applied to
    this call (eval.Session._apply), or None to use Rill's own."""
    if name in ("[", "[[", "$"):
        return index_method(sess, name, e, args)
    if name in OPS:
        return apply_ops(sess, name, e, args)
    value = _dispatched(sess, name, args)
    f = part_method(sess, name, value)
    if f is None:
        return None
    from .operators import refuse_own
    refuse_own(sess, GROUPS.get(name), name, [value])
    return _applied(f, sess, e, args)


def _dispatched(sess, name, args):
    """The argument R's generic `name` dispatches on: the one its first formal matched, else the first; where the first
    formal is `...` (max(), range()), the first that matched none of the others (na.rm = TRUE before a Date, R 4.5.3).  An
    empty one with that name, f(x = , v), has left its place to the next value (adapt.match_empty)."""
    formals = getattr(sess.formals.get(name), "formals", None) if args else None
    first = formals[0] if formals else None
    if name == "seq":
        return args[0][1] if args else None         # (the first as written, whatever its name: R 4.5.3)
    if first == "...":
        return next((v for n, v in args if n not in formals), args[0][1])
    own = [v for n, v in args if n == first] if first is not None else []
    return next((v for v in own if v is not MISSING), own[0] if own else args[0][1] if args else None)


def part_method(sess, generic, value):
    """A part's method for generic on value's class, or None (a package's own are looked up where its generic is)."""
    f = method_for(sess, generic, value)
    return f if getattr(f, "joined", False) else None


def replacing(sess, f, target, e, args):
    """One step of the replacement e (eval.Session._replacing): a part's method for it, or f, whose arguments a part's
    function matches to its formals itself; else f as any builtin."""
    setting = len(args) > len(target.args)
    name = target.fn.name + "<-" * setting
    f = part_method(sess, name, args[0][1]) or f
    if not getattr(f, "joined", False):
        return sess._apply(f, e, args)
    from .adapt import Primitive, run_matched, spec
    if isinstance(spec(f).signature, Primitive):
        return run_matched(f, sess, e, args)
    # (the call R makes of it, R Language Definition, 3.4.4: `f<-`(`*tmp*`, i, value = 1))
    call = Lang(sym(name), [(None, sym("*tmp*"))] + target.args[1:] + args[-1:] * setting)
    return run_matched(f, sess, call, args, name)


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


def _dates_pair(f, g):
    """Whether both methods are the dates part's (a Date's and a time difference's): it knows what the pair means."""
    return getattr(f, "part", None) == getattr(g, "part", None) == "dates"


def ops_method(sess, op, e1, e2, call):
    """The Ops group method for `e1 op e2` (or `op e1`): R's rule, the left operand's method or the right's; when
    both have one and they differ, R warns "Incompatible methods" and uses the internal operator (None)."""
    m1 = method_for(sess, op, e1) or method_for(sess, "Ops", e1)
    m2 = (method_for(sess, op, e2) or method_for(sess, "Ops", e2)) if e2 is not None else None
    if m1 is not None and m2 is not None and m1 is not m2 and not _dates_pair(m1, m2):
        from .eval import NotSupported
        raise NotSupported("an operator on two values whose classes have different methods")
    return m1 or m2


def apply_ops(sess, name, e, args):
    """A package's Ops method applied to this operator call, or None to use Rill's own."""
    if name not in OPS or not args or len(args) > 2:
        return None
    f = ops_method(sess, name, args[0][1], args[1][1] if len(args) == 2 else None, e)
    if f is None:
        return None
    from .operators import refuse_own
    refuse_own(sess, "Ops", name, [v for _, v in args])
    return _applied(f, sess, e, args)
