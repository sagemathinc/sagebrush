"""subset(x, subset, select, drop = FALSE) of a data frame or an atomic vector at top level (R-80 family #10), as
R 4.5.3 gives it (rill-tests/df/test_15.R, R as a black box and R's documentation of subset).

- A data frame (subset.data.frame(x, subset, select, drop = FALSE, ...)): `subset` is evaluated as with()
  evaluates (in an environment of the frame's columns, enclosed by the global one); it must be logical, else R's
  "'subset' must be logical" (in subset.data.frame's call), and its TRUE elements pick the rows (NA picks none).
  `select` is evaluated where each column's name stands for its number (the first of a repeated name), so
  c(a, c), b:c, -b and "b" all work as column indices.  The result is x[rows, columns, drop = drop], with x's row
  names; a missing condition or select is TRUE (automatic row names become explicit, as R's do), and leaves its
  index out only for a frame of no rows or no columns, which keeps them.
- An atomic vector or a factor (subset.default(x, subset, ...)): `subset`, evaluated as an ordinary argument, must
  be logical; the result is x[subset & !is.na(subset)], names and a factor's levels kept.
- The arguments after x match the method's formals as R matches them: exact names, then partial ones, then
  position; an empty argument (subset(d, , b)) takes its place and leaves that formal missing.
- Refused: other kinds of x (matrices, lists, tibbles), a vector without a condition or with further arguments,
  a vector condition of another length than x, a partial name matching two formals or two names matching one
  (R's errors), further arguments to a data frame, subset() inside a function or as a callback (lapply(frames,
  subset, cond)), hundreds of subset() calls nested in one another's conditions, and an error or a jump (return,
  break, next) while subset or select is evaluated.

Memory (design §8.5): the environments refer to x's own columns; their names and bindings, one per column, are
reserved while they live.  A data frame's result is reserved by its indexing (frames.index_df); a vector's, its
elements shared with x, is reserved before it is built.
"""

from . import mem
from .eval import EMPTY_DOT, NESTED_TOO_DEEPLY, PLAIN, LazyArg, NotSupported, RError, _LoopJump, _Promise, ended
from .values import MISSING, Lang, RList, RVector, sym

_DF_FORMALS = ("subset", "select", "drop")
_DEFAULT_FORMALS = ("subset",)
# (a binding of the select environment: its name, a one-element integer vector and its dict entry, per column)
_SELECT_BINDING_BYTES = 400
_ATOMIC = ("logical", "integer", "double", "complex", "character")


class SubsetScope(dict):
    """subset()'s environment for its condition: a warning inside has no call shown (R names one of its own code's)."""
    eval_call = PLAIN


class SelectScope(dict):
    """subset()'s environment for select: a warning inside has no call shown either."""
    eval_call = PLAIN


def _match(rest, formals):
    """The expressions for the method's formals among the arguments after x, as R matches them; an empty argument
    is MISSING, its formal left out."""
    got = {}
    left = []
    for name, e in rest:
        if name in formals:
            if name in got:
                raise NotSupported("subset() with an argument given twice")
            got[name] = e
        else:
            left.append((name, e))
    partial = {}
    unnamed = []
    for name, e in left:
        if name is None:
            unnamed.append(e)
            continue
        hits = [f for f in formals if f not in got and f.startswith(name)]
        if not hits:
            raise NotSupported("subset() with further arguments")
        if len(hits) > 1:
            # (R's "argument N matches multiple formal arguments", before any argument is evaluated)
            raise NotSupported("subset() with a partial name matching several arguments")
        if hits[0] in partial:
            # (R's 'formal argument "subset" matched by multiple actual arguments')
            raise NotSupported("subset() with two partial names for one argument")
        partial[hits[0]] = e
    got.update(partial)
    # (a named empty argument leaves its formal open to position, as args.match has it)
    empty = {f for f, e in got.items() if e is MISSING}
    for e in unnamed:
        free = [f for f in formals if f not in got or f in empty]
        if not free:
            raise NotSupported("subset() with further arguments")
        got[free[0]] = e
        empty.discard(free[0])
    return {f: e for f, e in got.items() if e is not MISSING}


def _jumps(e):
    """Whether expression e calls return, break or next outside a function it defines; iterative, so a deep
    expression (a long chain of &) is scanned without recursion."""
    stack = [e]
    while stack:
        e = stack.pop()
        if isinstance(e, Lang):
            name = getattr(e.fn, "name", None)
            if name in ("return", "break", "next"):
                return True
            if name == "function":
                continue
            stack.append(e.fn)
            stack.extend(a for _, a in e.args)
        elif getattr(e, "name", None) in ("break", "next"):
            return True
    return False


def _evaluate(sess, expr, scope):
    """expr's value, evaluated in scope (None: as an ordinary argument); a jump inside is refused."""
    from .withdata import Enclosed, own_environment, relay
    if isinstance(expr, RVector):
        return expr
    if scope is not None and own_environment(sess, expr):
        with Enclosed(sess, RList(list(scope.values()), {"names": RVector("character", list(scope))})):
            return _evaluate(sess, expr, None)
    konts = sess.stacks[-1]
    if scope is not None:
        sess.note_bindings(scope)
        sess.scopes.append([scope, len(sess.stacks)])
    try:
        return sess.evaluate(expr)
    except _LoopJump:
        raise NotSupported("return, break or next inside subset()")
    except RError as err:
        if err.args[0] == NESTED_TOO_DEEPLY:
            raise NotSupported("subset() nested this deeply")
        relay(sess, err, ("subset",))
        raise
    except RecursionError:
        # (each subset() evaluates its condition by a nested evaluation: hundreds of subset() calls nested in
        # one another's conditions are refused, never a host exception)
        from .jumps import abandon
        abandon(sess, konts)
        raise NotSupported("subset() nested this deeply")
    finally:
        if scope is not None:
            ended(sess.scopes.pop())


def _not_logical(call, method):
    err = RError("'subset' must be logical", Lang(sym(method), list(call.args)))
    err.frames = ("subset", method)
    return err


def _logical(e):
    from .factors import is_factor
    return isinstance(e, RVector) and e.type == "logical" and not is_factor(e)


def _frame(sess, call, x, got):
    from .frames import index_df
    from .withdata import _scope
    if list(x.attrs["class"].data) != ["data.frame"]:
        raise NotSupported("subset() of a data frame of another class")
    names = x.attrs["names"].data
    ncol = len(names)
    rows = cols = MISSING
    with mem.reserve(ncol, "character", (ncol, "integer"), extra_bytes=ncol * _SELECT_BINDING_BYTES):
        if "subset" in got:
            e = _evaluate(sess, got["subset"], SubsetScope(_scope(x)))
            if not _logical(e):
                raise _not_logical(call, "subset.data.frame")
            rows = e
        if "select" in got:
            nl = SelectScope()
            for k, name in enumerate(names):
                if name and name not in nl:
                    nl[name] = RVector("integer", [k + 1])
            cols = _evaluate(sess, got["select"], nl)
            del nl
        drop = _evaluate(sess, got["drop"], None) if "drop" in got else RVector("logical", [False])
    # (a missing condition or select is R's TRUE, which makes a frame's automatic row names explicit: rowMeans()
    # of the result is named "1", "2", ...; only an empty dimension leaves its index out, as TRUE would select a
    # row or column that isn't there: subset(d[0]) is 3 x 0, subset(d[FALSE, ]) 0 x 2)
    from .frames import nrow_of
    if rows is MISSING and nrow_of(x):
        rows = RVector("logical", [True])
    if cols is MISSING and ncol:
        cols = RVector("logical", [True])
    call_ = PLAIN
    sess.visible = True
    # (the rows' mask, subset & !is.na(subset), is held while the rows are picked: reserved over both)
    with mem.reserve(0 if rows is MISSING else len(rows.data), "logical"):
        if rows is not MISSING:
            rows = RVector("logical", [v is True for v in rows.data])
        return index_df(x, [(None, x), (None, rows), (None, cols), ("drop", drop)], call_)


def _vector(sess, call, x, got):
    from .factors import is_factor
    if (x.type not in _ATOMIC or (x.attrs and not is_factor(x) and set(x.attrs) - {"names"})):
        raise NotSupported("subset() of this kind of value")
    if "subset" not in got:
        raise NotSupported("subset() of a vector without a condition")
    e = _evaluate(sess, got["subset"], None)
    if not _logical(e):
        raise _not_logical(call, "subset.default")
    if len(e.data) != len(x.data):
        raise NotSupported("subset() with a condition of another length than x")
    names = x.attrs.get("names") if x.attrs else None
    n = len(x.data)
    sess.visible = True
    # (x[subset & !is.na(subset)]: the kept elements, x's own, and their names, reserved before they are picked;
    # a list grown element by element over-allocates, room for which is a reference per element)
    with mem.reserve(n, x.type, (n, "list"), *([(n, "character")] if names is not None else [])):
        data = [a for a, k in zip(x.data, e.data) if k is True]
        attrs = dict(x.attrs) if x.attrs else {}
        if names is not None:
            attrs["names"] = RVector("character", [a for a, k in zip(names.data, e.data) if k is True])
        return RVector(x.type, data, attrs or None)


def subset_(sess, call, args):
    from .frames import is_df
    from .withdata import forwarded
    x = next((v for n, v in args if n == "x"), MISSING)
    if x is MISSING:
        raise NotSupported("subset() without x")
    rest = [(n, v.expr if isinstance(v, LazyArg) else v) for n, v in args if n != "x"]
    # (an empty argument a function's own `...` hands on is one here too: R 4.5.3, f <- function(...) subset(d, ...);
    # f(, b))
    rest = [(n, MISSING if forwarded(sess, call, e) is EMPTY_DOT else e) for n, e in rest]
    written = {id(e): forwarded(sess, call, e) for _, e in rest}
    if any(isinstance(e, _Promise) for e in written.values()):
        # (lapply(frames, subset, cond) hands every call one promise, whose value the first frame fixes: R
        # evaluates cond afresh among each frame's columns; refused rather than reuse the first answer)
        raise NotSupported("subset() called by lapply() or another function's callback")
    frame = is_df(x)
    if not frame and not isinstance(x, RVector):
        raise NotSupported("subset() of this kind of value")
    got = _match(rest, _DF_FORMALS if frame else _DEFAULT_FORMALS)
    if any(_jumps(written.get(id(e), e)) for e in got.values()):
        raise NotSupported("return, break or next inside subset()")
    if frame:
        # (a vector's condition is an ordinary argument, a frame's drop too: evaluated where they were written)
        got.update((f, written.get(id(got[f]), got[f])) for f in ("subset", "select") if f in got)
    return _frame(sess, call, x, got) if frame else _vector(sess, call, x, got)


ENTRIES = {"subset": subset_}
