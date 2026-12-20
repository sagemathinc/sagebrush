"""subset(x, subset, select, drop = FALSE) of a data frame or an atomic vector at top level (R-80 family #10), as
R 4.5.3 gives it (rill-tests/df/test_subset.R, R as a black box and R's documentation of subset).

- A data frame: `subset` is evaluated as with() evaluates (in an environment of the frame's columns, enclosed by
  the global one); it must be logical, else R's "'subset' must be logical" (in subset.data.frame's call), and its
  TRUE elements pick the rows (NA picks none).  `select` is evaluated where each column's name stands for its
  number (the first of a repeated name), so c(a, c), b:c, -b and "b" all work as column indices.  The result is
  x[rows, columns, drop = drop], with x's row names; both missing select every row or column.
- An atomic vector or a factor: `subset`, evaluated as an ordinary argument, must be logical; the result is
  x[subset & !is.na(subset)].
- Arguments after x match subset, select and drop as R matches formals: exact names, then unique partial ones,
  then position.
- Refused: other kinds of x (matrices, lists, tibbles), select or drop for a vector, a vector condition of
  another length than x, further arguments, subset() inside a function, and an error or a jump (return, break,
  next) while subset or select is evaluated.

Memory (design §8.5): the environments refer to x's own columns; their names and bindings, one per column, are
reserved while they live, and the result's whole peak is reserved by the indexing (frames.index_df, `[`).
"""

from . import mem
from .eval import LazyArg, NotSupported, RError, _LoopJump
from .values import MISSING, Lang, RVector, sym

_FORMALS = ("subset", "select", "drop")


class SubsetScope(dict):
    """subset()'s environment for its condition: a warning inside names eval(e, x, parent.frame()), R 4.5.3."""
    eval_call = Lang(sym("eval"), [(None, sym("e")), (None, sym("x")), (None, Lang(sym("parent.frame"), []))])


class SelectScope(dict):
    """subset()'s environment for select: a warning inside names eval(substitute(select), nl, parent.frame())."""
    eval_call = Lang(sym("eval"), [(None, Lang(sym("substitute"), [(None, sym("select"))])), (None, sym("nl")),
                                   (None, Lang(sym("parent.frame"), []))])


def _match(rest):
    """The expressions for subset, select and drop among the arguments after x, as R matches formals."""
    got = {}
    left = []
    for name, e in rest:
        if name in _FORMALS:
            if name in got:
                raise NotSupported("subset() with an argument given twice")
            got[name] = e
        else:
            left.append((name, e))
    unnamed = []
    for name, e in left:
        if name is None:
            unnamed.append(e)
            continue
        hits = [f for f in _FORMALS if f not in got and f.startswith(name)]
        if len(hits) != 1:
            raise NotSupported("subset() with further arguments")
        got[hits[0]] = e
    for e in unnamed:
        free = [f for f in _FORMALS if f not in got]
        if not free:
            raise NotSupported("subset() with further arguments")
        got[free[0]] = e
    return got


def _evaluate(sess, expr, scope):
    """expr's value, evaluated in scope (None: as an ordinary argument); an error or a jump inside is refused."""
    if isinstance(expr, RVector):
        return expr
    if scope is not None:
        sess.note_bindings(scope)
        sess.scopes.append((scope, len(sess.stacks)))
    try:
        return sess.evaluate(expr)
    except (RError, _LoopJump):
        raise NotSupported("an error inside subset()'s arguments")
    finally:
        if scope is not None:
            sess.scopes.pop()


def _not_logical(call, method):
    err = RError("'subset' must be logical", Lang(sym(method), list(call.args)))
    err.frames = ("subset", method)
    return err


def subset_(sess, call, args):
    from .factors import is_factor
    from .frames import index_df, is_df
    x = next((v for n, v in args if n == "x"), MISSING)
    if x is MISSING:
        raise NotSupported("subset() without x")
    rest = [(n, v.expr if isinstance(v, LazyArg) else v) for n, v in args if n != "x"]
    got = _match(rest)
    from .withdata import _jumps
    if any(_jumps(e) for e in got.values()):
        raise NotSupported("return, break or next inside subset()")
    if is_df(x):
        if list(x.attrs["class"].data) != ["data.frame"]:
            raise NotSupported("subset() of a data frame of another class")
        names = list(x.attrs["names"].data)
        e = None
        with mem.reserve(len(names), "character", (len(names), "integer")):
            if "subset" in got:
                from .withdata import _scope
                e = _evaluate(sess, got["subset"], SubsetScope(_scope(x)))
                if not isinstance(e, RVector) or e.type != "logical" or is_factor(e):
                    raise _not_logical(call, "subset.data.frame")
            cols = RVector("logical", [True])
            if "select" in got:
                nl = SelectScope()
                for k, name in enumerate(names):
                    if name and name not in nl:
                        nl[name] = RVector("integer", [k + 1])
                cols = _evaluate(sess, got["select"], nl)
            drop = _evaluate(sess, got["drop"], None) if "drop" in got else RVector("logical", [False])
        call_ = Lang(sym("["), [(None, sym("x")), (None, sym("r")), (None, sym("vars")), ("drop", sym("drop"))])
        sess.visible = True
        # (the rows' mask, subset & !is.na(subset), is held while the rows are picked: reserved over both)
        with mem.reserve(0 if e is None else len(e.data), "logical"):
            rows = RVector("logical", [True] if e is None else [v is True for v in e.data])
            return index_df(x, [(None, x), (None, rows), (None, cols), ("drop", drop)], call_)
    if (not isinstance(x, RVector) or x.type not in ("logical", "integer", "double", "complex", "character")
            or (x.attrs and not is_factor(x) and set(x.attrs) - {"names"})):
        raise NotSupported("subset() of this kind of value")
    if "select" in got or "drop" in got:
        raise NotSupported("subset() of a vector with select or drop")
    if "subset" not in got:
        raise NotSupported("subset() of a vector without a condition")
    e = _evaluate(sess, got["subset"], None)
    if not isinstance(e, RVector) or e.type != "logical" or is_factor(e):
        raise _not_logical(call, "subset.default")
    if len(e.data) != len(x.data):
        raise NotSupported("subset() with a condition of another length than x")
    from .access import index
    sess.visible = True
    # (the mask, subset & !is.na(subset), is held while x is indexed: reserved over both)
    with mem.reserve(len(e.data), "logical"):
        keep = RVector("logical", [v is True for v in e.data])
        return index(sess, Lang(sym("["), [(None, sym("x")), (None, sym("keep"))]), [(None, x), (None, keep)])


ENTRIES = {"subset": subset_}
