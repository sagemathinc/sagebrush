"""lengths(x, use.names = TRUE) (R-80 family #10), as R 4.5.3 gives it (rill-tests/vec/test_11.R, R as a black
box): each element's length, as length() gives it (a data frame's is its columns, NULL's 0), an integer vector;
an atomic vector's elements are each of length 1.  The result keeps x's names and an array's dimnames (unless
use.names is FALSE), and an array's dim.  NULL is integer(0).  Refused: an x of a class with its own lengths()
method, or an element of a class with its own length() method (R dispatches to them; Rill's length() doesn't).

R's errors, in the call as written: use.names that isn't TRUE or FALSE is "invalid 'use.names' value", and an x
that is neither a list nor an atomic vector (a function) "'x' must be a list or atomic vector".

Memory (design §8.5): the result's n integers are reserved before it is built.
"""

from . import mem
from .access import length_
from .eval import NotSupported, RError
from .values import MISSING, NULL, RList, RVector

_ATOMIC = ("logical", "integer", "double", "complex", "character")


def _method(sess, generic, v):
    """Whether an S3 method generic.<class> exists for v's class attribute, defined in the session or by a loaded
    package: R's lengths() dispatches on x, and length() on each element, where Rill's length() doesn't."""
    from .library import s3_method
    c = v.attrs.get("class") if isinstance(v, (RVector, RList)) and v.attrs else None
    if c is None:
        return False
    return any(generic + "." + k in sess.globals for k in c.data) or s3_method(sess, generic, c.data) is not None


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
    if _method(sess, "lengths", x):
        raise NotSupported("lengths() of an object with its own lengths() method")
    if isinstance(x, RList):
        if any(_method(sess, "length", e) for e in x.data):
            raise NotSupported("lengths() of a list with an element that has its own length() method")
        with mem.reserve(len(x.data), "integer"):
            out = [length_(sess, call, [(None, e)]).data[0] for e in x.data]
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
