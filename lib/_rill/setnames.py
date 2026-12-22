"""setNames(object = nm, nm) (R-80 family #10), as R 4.5.3 gives it (rill-tests/vec/test_10.R, R as a black
box): object with its names set to nm, as names(object) <- nm sets them (assign.names_assign: shorter names are
padded with NA, NULL removes them), and returned visibly.  object left out, setNames(, x) or setNames(nm = x), is
nm itself, which then names its own elements.

An error of names<- is R's in the call names(object) <- nm, with setNames as its frame ("'names' attribute [3]
must be the same length as the vector [2]").  Refused: arrays and matrices as object (R gives a matrix a names
attribute beside its dim), and whatever names<- refuses.

Memory (design §8.5): names<- reserves the names it builds; object's elements are shared, never copied.
"""

from .assign import names_assign
from .eval import NotSupported, RError
from .parse import parse
from .values import MISSING

_CALL = "names(object) <- nm"


def set_names(sess, call, args):
    obj = next((v for n, v in args if n == "object"), MISSING)
    nm = next((v for n, v in args if n == "nm"), MISSING)
    if nm is MISSING:
        # (setNames(1, ): nm given empty is R's error, in the call, before object is used)
        raise RError('argument "nm" is missing, with no default', call)
    if obj is MISSING:
        obj = nm
    if getattr(obj, "attrs", None) and "dim" in obj.attrs:
        raise NotSupported("setNames() of an array or a matrix")
    try:
        out = names_assign(sess, call, [(None, obj), ("value", nm)])
    except RError as err:
        if err.frames is None:
            err.call = parse(_CALL)[0]
            err.frames = ("setNames",)
        raise
    sess.visible = True
    return out


ENTRIES = {"setNames": set_names}
