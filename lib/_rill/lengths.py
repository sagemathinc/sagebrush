"""lengths(x, use.names = TRUE) (R-80 family #10), as R 4.5.3 gives it (rill-tests/vec/test_21.R, R as a black
box): each element's length, as length() gives it (a data frame's is its columns, NULL's 0), an integer vector;
an atomic vector's elements are each of length 1.  The result keeps x's names and an array's dimnames (unless
use.names is FALSE), and an array's dim.  NULL is integer(0).  Refused: an x of a class with its own lengths() or
length() method, or an element of a class with its own length() method, a .default method included (R dispatches
to them on classed objects; Rill's length() doesn't).  Its arguments are forced in formal order (eval.FORMAL_ORDER).

R's errors, in the call as written: use.names that isn't TRUE or FALSE is "invalid 'use.names' value", and an x
that is neither a list nor an atomic vector (a function) "'x' must be a list or atomic vector".

Memory (design §8.5): the result's n integers are reserved before it is built.
"""

from . import mem
from .access import length_
from .eval import NotSupported, RError
from .values import MISSING, NULL, Lang, RExpr, RList, RVector

_ATOMIC = ("logical", "integer", "double", "complex", "character")


def _method(sess, generic, v):
    """Whether R would dispatch generic() on v to a method other than its internal one: v has a class attribute
    (R dispatches lengths() and length() only on such objects, a formula's included) and a function named
    generic.<class> or generic.default is defined in the session or by a loaded package.  A binding that isn't
    a function (lengths.factor <- 1) is no method."""
    from .eval import _Promise
    from .library import s3_method
    from .values import RBuiltin, RClosure
    attrs = getattr(v, "attrs", None)
    c = attrs.get("class") if attrs else None
    if c is None:
        return False
    names = list(c.data) + ["default"]
    for k in names:
        # (looked up as R finds a method: in the calling function's frames, then the global environment; a
        # builtin bound to the name is a method too, length.factor <- nlevels; an unforced promise may be one)
        frame = sess.frame
        while True:
            f, owner = sess._binding(generic + "." + k, frame)
            if isinstance(f, (RClosure, RBuiltin, _Promise)):
                return True
            if owner is None:
                break
            # (a value that is no function hides none further out, as in R)
            frame = owner.parent
    return s3_method(sess, generic, names) is not None


def lengths_(sess, call, args):
    x = next((v for n, v in args if n == "x"), MISSING)
    use = next((v for n, v in args if n == "use.names"), MISSING)
    use_names = True
    if use is not MISSING:
        if not (isinstance(use, RVector) and use.type == "logical" and len(use.data) == 1
                and use.data[0] is not None):
            raise RError("invalid 'use.names' value", call)
        use_names = use.data[0]
    if x is NULL:
        return RVector("integer", [])
    if _method(sess, "lengths", x) or _method(sess, "length", x):
        # (R dispatches lengths() on x's class, and its default method uses length() of x: a factor with its own
        # length() method has lengths() of that length, length.factor <- function(x) 1L; lengths(factor(1:3)) is 1)
        raise NotSupported("lengths() of an object with its own lengths() or length() method")
    if isinstance(x, (RList, RExpr)):
        if any(_method(sess, "length", e) for e in x.data):
            raise NotSupported("lengths() of a list with an element that has its own length() method")
        from .language import items
        with mem.reserve(len(x.data), "integer"):
            out = [len(items(e).data) if isinstance(e, Lang) else length_(sess, call, [(None, e)]).data[0] for e in x.data]
    elif isinstance(x, RVector) and x.type in _ATOMIC:
        with mem.reserve(len(x.data), "integer"):
            out = [1] * len(x.data)
    else:
        raise RError("'x' must be a list or atomic vector", call)
    attrs = {}
    old = x.attrs or {}
    if use_names and "names" in old:
        attrs["names"] = old["names"]
    # (an array keeps its dim; its dimnames only with use.names, R 4.5.3)
    if "dim" in old:
        attrs["dim"] = old["dim"]
    if use_names and "dimnames" in old:
        attrs["dimnames"] = old["dimnames"]
    return RVector("integer", out, attrs or None)


ENTRIES = {"lengths": lengths_}
