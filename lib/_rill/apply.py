"""Apply-family calls over R values, with callbacks evaluated by the trampoline."""

import itertools
import math

from . import fmt, mem
from .args import Closure, match
from .eval import EMPTY_DOT, PLAIN, Callback, NotSupported, QuotedCode, RError, _Frame, _Literal, _Promise, _aliased, _condition, plain_call
from .lists import RANK, _element, names_of, plain
from .values import GLOBAL_ENV, MISSING, NULL, Lang, RBuiltin, RClosure, REnv, RExpr, RList, RPairlist, RVector, ShownCall, Sym, chr_, has_class, lgl, sym, unmatched

# (how an error of the function given to lapply, sapply and vapply is headed; ?lapply: calls "are always of the form
# FUN(X[[i]], ...)")
FUN_CALL = Lang(sym("FUN"), [(None, Lang(sym("[["), [(None, sym("X")), (None, sym("i"))])), (None, sym("..."))])
# (the labels cbind(), rbind() and data.frame() make of the values Reduce() passes them, by its `right`: apply/test_2.R
# reduce-bind-labels, reduce-bind-labels-right-init)
REDUCE_ARGS = {right: Lang(sym("f"), [(None, sym("init")), (None, Lang(sym("[["), [(None, sym("x")), (None, sym("i"))]))]
                           [::-1 if right else 1]) for right in (False, True)}
# (the labels cbind(), rbind() and data.frame() make of the values these and apply() pass them: apply/test_2.R
# do-call-lapply-bind-labels, apply-data-frame-names)
FUN_ARGS = (FUN_CALL.args[0][1],)
APPLY_ARGS = (Lang(sym("["), [(None, sym("newX")), (None, MISSING), (None, sym("i"))]),)
# (what the "Calls:" line of an uncaught error shows for each of these, before the function given to it: as recorded)
FRAMES = {"lapply": ("lapply",), "sapply": ("sapply", "lapply"), "vapply": ("vapply",), "Map": ("Map", "mapply"),
          "mapply": ("mapply",), "do.call": ("do.call",), "apply": ("apply",)}


def _bare(v):
    """v, an array of one dimension (tapply()'s) as the vector or list its dimnames name; any other value as it is."""
    if not getattr(v, "attrs", None):
        return v
    if "class" in v.attrs and "table" in v.attrs["class"].data and "dim" in v.attrs and len(v.attrs["dim"]) == 1:
        return _untabled(v)
    if "dim" in v.attrs and len(v.attrs["dim"]) == 1:
        from .group import without_dim
        return without_dim(v)
    if has_class(v, "summaryDefault") and set(v.attrs) == {"names", "class"}:
        # (summary()'s numbers under their names: sapply(split(x, g), summary))
        return RVector(v.type, v.data, {"names": v.attrs["names"]})
    return v


def _data(value, caller):
    if value is NULL:
        return RList([])
    value = _untabled(value)
    if caller in ("lapply", "sapply", "vapply") and isinstance(value, RVector) and value.attrs and "class" in value.attrs:
        from .dates import elements, is_time
        if is_time(value):
            return elements(value)
    if type(value) is RList and value.attrs and "class" in value.attrs:
        from .frames import is_df
        if is_df(value):
            # (a data frame is the list of its columns)
            return RList(value.data, {"names": value.attrs["names"]})
    if isinstance(value, (Lang, RExpr, RPairlist)):
        from .language import items
        value = items(value)
    elif caller != "Filter":
        value = _bare(value)
        if isinstance(value, RVector) and value.attrs and "dim" in value.attrs and "class" not in value.attrs:
            # (a matrix or an array is its elements, under names of its own but none of its dimnames: apply/test_43.R
            # matrix-as-input)
            value = RVector(value.type, value.data, _names(names_of(value)))
    if not isinstance(value, (RVector, RList)) or value.attrs and set(value.attrs) - {"names"}:
        raise NotSupported("%s on this kind of input" % caller)
    return value


def _element_at(x, i):
    e = _element(x, i)
    # (a pairlist's empty symbol is a value here, not an argument left out)
    return _Literal(e) if e is MISSING else e


# a callback's one value, held as a result: its RVector and its list (mem.PART_BYTES without the pair)
_RESULT_BYTES = mem.PART_BYTES - mem.PAIR_BYTES
# (they are counted each time there are so many more)
_COUNTED = 1024


class _Counted:
    """Admits what a list of n callback results takes in those of one value, each made by its own call: at every 1024, for
    the ones there are and as many as may come before the next count.  (Admitted, not held while the callbacks run, which
    would have every operation of theirs read the host's memory.  Longer ones can be one vector returned each time.)"""
    __slots__ = ("results", "n", "ones")

    def __init__(self, results, n):
        self.results, self.n, self.ones = results, n, 0

    def _ones(self, start):
        return sum(1 for v in itertools.islice(self.results, start, None) if isinstance(v, RVector) and len(v.data) == 1)

    def bytes(self):
        """What those there are take, once there are 1024."""
        k = len(self.results)
        return (self.ones + self._ones(k - k % _COUNTED)) * _RESULT_BYTES if k >= _COUNTED else 0

    def next(self):
        """After each result."""
        k = len(self.results)
        if not k % _COUNTED:
            self.ones += self._ones(k - _COUNTED)
            with mem.reserve(0, "list", extra_bytes=(self.ones + min(_COUNTED, self.n - k)) * _RESULT_BYTES):
                pass


def _names(names):
    return {"names": names} if names is not None else None


def _args(args, formals):
    named, rest = {}, []
    for tag, value in args:
        if tag in formals:
            named[tag] = value
        else:
            rest.append((tag, value))
    return named, rest


def _absent(sess, value):
    """Whether value, a builtin's argument, is only a formal of the caller's that was itself left out, which counts as left
    out too (apply/test_44.R reduce-init-left-out)."""
    if not isinstance(value, _Promise) or not isinstance(value.expr, Sym) or not isinstance(value.env, _Frame):
        return False
    return sess._leads_to_missing(value.expr.name, value.env)


def _given(vals, formal, call):
    """The argument for formal, or R's error where it was left out, raised when its turn comes (apply/test_43.R missing-*)."""
    if formal not in vals:
        raise RError('argument "%s" is missing, with no default' % formal, call)
    return vals[formal]


def _first_true(value):
    """The first element of value read as a logical, as vapply() and eapply() read their flags: True, False, or None where
    it is NA, there is none, or value isn't an atomic vector (apply/test_42.R vapply-use-names-*, eapply-use-names-*,
    eapply-all-names-*).  A factor counts by its codes: factor("FALSE") is true."""
    if not isinstance(value, RVector) or not value.data:
        return None
    e = value.data[0]
    if e is None or e != e:
        return None
    if value.type == "character":
        return True if e in ("TRUE", "T", "true", "True") else False if e in ("FALSE", "F", "false", "False") else None
    return bool(e)


def _and_operand(value, side, call):
    """value as sapply() reads USE.NAMES (side "x") and Reduce() simplify (side "y"), with the message R gives, which names
    x && y: True, False, or None for NA and for no value (apply/test_42.R sapply-use-names-*, reduce-simplify-*).  The
    kind of value is looked at before its length."""
    if not isinstance(value, RVector) or value.type not in ("logical", "integer", "double", "complex") or \
            has_class(value, "factor"):
        raise RError("invalid '%s' type in 'x && y'" % side, call)
    if len(value) > 1:
        raise RError("'length = %d' in coercion to 'logical(1)'" % len(value), call)
    e = value.data[0] if len(value) else None
    return None if e is None or e != e else bool(e)


def _if(sess, value, call):
    """value as the condition of an if (): an environment counts its variables (apply/test_42.R flag-environment)."""
    if isinstance(value, REnv):
        from .envs import env_length
        n = env_length(sess, value).data[0]
        if n != 1:
            raise RError("the condition has length > 1" if n else "argument is of length zero", call)
    return _condition(value, call)


def _classed_elements(x):
    """A factor's, Date's or time difference's elements, each of the same class, as a list under x's names; None for any
    other value (apply/test_42.R reduce-factor, reduce-date, filter-factor, filter-date)."""
    from .dates import elements, is_time
    from .factors import is_factor
    if not isinstance(x, RVector) or not x.attrs or "dim" in x.attrs:
        return None
    if is_time(x):
        return elements(x)
    if not is_factor(x) or set(x.attrs) - {"names", "levels", "class"}:
        return None
    kept = {k: v for k, v in x.attrs.items() if k != "names"}
    # (as dates.elements() reserves its own)
    with mem.reserve(len(x), "integer", (len(x), "list"), extra_bytes=512 * len(x)):
        return RList([RVector(x.type, [e], dict(kept)) for e in x.data], _names(names_of(x)))


def _invoke(target, args, extra=(), shown=None, written=()):
    return Callback.call(target, [*args, *extra], shown, written=written)


def _framed(call, name, steps):
    """name's Callback: what its steps evaluate runs under call's frame and its frames (FRAMES).
    steps: a function of the Callback, giving its steps, which may change its frames as they go on."""
    callback = Callback(None, preserve_visibility=name == "do.call", frame_call=call, frame_names=FRAMES[name])
    callback.steps = steps(callback)
    return callback


def _force_unheaded(callback, value, arg):
    """value, an argument read once the function has been called for every element, and how an error in it is headed
    (recorded: errfmt/test_4.R sapply-simplify-error)."""
    call, names = callback.frame_call, callback.frame_names
    callback.frame_call = PLAIN
    callback.frame_names = (*_aliased(call, names), "isFALSE")
    try:
        return (yield from _force(value, call))
    finally:
        callback.frame_call, callback.frame_names = call, names


def _own_errors(call, name, steps):
    """steps, an error they raise in call itself under name's own frame on the "Calls:" line (R 4.5.3: f <-
    function() vapply(1, function(i) 1:2, 0); f() is under "Calls: f -> vapply")."""
    try:
        return (yield from steps)
    except RError as err:
        if err.call is call and not err.frames:
            err.frames = [getattr(call, "alias", None) or name]
        raise


def _force(value, call):
    value = yield value
    if isinstance(value, RPairlist):
        from .language import refuse_pairlist
        refuse_pairlist(getattr(call.fn, "name", None))
    return value


def _untabled(v):
    """v, a table, as the named vector (one dimension) or the vector its counts are; any other value as it is."""
    if isinstance(v, RVector) and v.attrs and "class" in v.attrs and "table" in v.attrs["class"].data and \
            "summaryDefault" not in v.attrs["class"].data:
        from .tablefns import dim_of, vector_of
        if "names" in v.attrs and len(dim_of(v) or ()) > 1:
            raise NotSupported("this call of an array with names of its own")
        return vector_of(v)
    return v


def through_dots(sess, args):
    """A call's written arguments with a `...` replaced by what it passes on, as it was written there."""
    out = []
    for tag, a in args:
        if isinstance(a, Sym) and a.name == "...":
            out.extend((t, getattr(v, "expr", v)) for t, v in getattr(sess.frame, "dots", None) or [])
        else:
            out.append((tag, a))
    return out


def _written(sess, call, formal):
    """The expression call passes for formal (f, the first of Map's, Reduce's and Filter's formals): its argument
    tagged formal, else its first untagged one."""
    args = through_dots(sess, call.args)
    for tag, a in args:
        if tag == formal:
            return a
    return next((a for tag, a in args if tag is None), None)


def deparsed(v):
    """An expression or value as match.fun's error shows it, or None where that isn't one line Rill can write."""
    from . import fmt
    if v is NULL or isinstance(v, Lang):
        lines = fmt.deparse_lines(v)
        return lines[0] if len(lines) == 1 else None
    if isinstance(v, Sym):
        return "quote(%s)" % fmt.deparse_symbol(v.name)
    if not isinstance(v, (RVector, RList)) or v.attrs and set(v.attrs) != {"names"} or len(v) > 30:
        return None
    names, many = names_of(v), len(v) != 1
    if isinstance(v, RList):
        parts, head = ["quote(%s)" % deparsed(e) if isinstance(e, Lang) and not e.attrs and deparsed(e) else deparsed(e)
                       for e in v.data], "list"
    elif not many and names is None:
        return fmt.deparse_constant(v)
    elif not many or v.type == "logical" or any(e is not None for e in v.data):
        parts, head = ["NA" if e is None and many else fmt.deparse_constant(RVector(v.type, [e])) for e in v.data], "c"
        if v.type == "integer" and names is None and None not in v.data and all(
                b - a == 1 for a, b in zip(v.data, v.data[1:])):
            return "%d:%d" % (v.data[0], v.data[-1])
    elif not v.data and names is None:
        return ("numeric" if v.type == "double" else v.type) + "(0)"
    else:
        return None
    if None in parts:
        return None
    if names is not None:
        if any(not n for n in names.data):
            return None
        parts = ["%s = %s" % (fmt.deparse_symbol(n), p) for n, p in zip(names.data, parts)]
    text = "%s(%s)" % (head, ", ".join(parts))
    return text if len(text) <= fmt.DEPARSE_CUTOFF else None


def _not_a_function(expr, value):
    """The error for a FUN that isn't a function or a name (R 4.5.3: lapply(1, "noFun") is "object 'noFun' of
    mode 'function' was not found"; lapply(1, 3) is "'3' is not a function, character or symbol").  expr: FUN's
    expression as written: a name there is looked up as a function's (x <- 5; lapply(1, x) is "object 'x' of mode
    'function' was not found"), anything else is shown as it was written."""
    from .eval import _Literal
    if isinstance(expr, _Promise):
        expr = expr.expr
    if isinstance(expr, _Literal):
        expr = expr.value
    if isinstance(expr, Sym):
        return expr.name
    text = deparsed(value if expr is None or isinstance(expr, (RClosure, RBuiltin)) else expr)
    if text is None:
        raise NotSupported("a callback specified by this kind of value")
    raise RError("'%s' is not a function, character or symbol" % text, PLAIN)


def _not_found(name):
    """The error for a name no function is bound to."""
    from .errors import _lacking, _later
    if name and _later(name):
        raise _lacking('could not find function "%s"' % name, name, PLAIN)
    raise RError("object '%s' of mode 'function' was not found" % ("NA" if name is None else name) if name != ""
                 else "invalid first argument", PLAIN)


def _own_frames(call, *inner):
    return (getattr(call, "alias", None) or getattr(call.fn, "name", "<Anonymous>"), *inner)


def _under_plain(callback, value, call, *inner):
    """value, an argument whose errors and warnings R doesn't head with the call it was given to (recorded:
    apply/test_22464.R reduce-warning-w-sum-1-2-24, g-function-stop-x-filter-g-1-199)."""
    held = callback.frame_call, callback.frame_names
    callback.frame_call, callback.frame_names = PLAIN, _own_frames(call, *inner)
    value = yield from _force(value, call)
    callback.frame_call, callback.frame_names = held
    return value


def _switch(sess, value):
    """value as an if () takes it (Reduce's right and accumulate: apply/test_22464.R)."""
    return _if(sess, value, PLAIN)


def _target(sess, value, call, expr=MISSING, callback=None):
    if expr is MISSING:
        expr = value if isinstance(value, _Promise) else None
    value = yield from _force(value, call) if callback is None else _under_plain(callback, value, call, "match.fun")
    name = None
    if isinstance(value, RVector) and value.type == "character" and len(value) == 1:
        # (NA is looked up as the name "NA", R 4.5.3: `NA` <- function(x) 17; sapply(1, NA_character_) is 17)
        name = "NA" if value.data[0] is None else value.data[0]
        if name == "":
            _not_found(name)
    elif isinstance(value, Sym):
        # match.fun looks a symbol up as a function's name (R 4.5.3: lapply(1:2, quote(sum)) calls sum,
        # lapply(1, quote(noFun)) is "object 'noFun' of mode 'function' was not found").
        name = value.name
    elif not isinstance(value, (RClosure, RBuiltin)):
        name = _not_a_function(expr, value)
    if name is not None:
        frame = sess.frame
        scoped = sess._data_function(name)
        if scoped is not None:
            return scoped
        while True:
            target, owner = sess._binding(name, frame)
            if isinstance(target, _Promise):
                # Stay in the evaluator trampoline even for a promised name.
                target = yield target
            if isinstance(target, (RClosure, RBuiltin)):
                return target
            if owner is None or target is None:
                break
            frame = owner.parent
        target = sess.attached_function(name)
        while isinstance(target, _Promise):
            yield target
            target = sess.attached_function(name)
        if target is not None:
            return target
        if name != "ifelse" and name not in sess.builtins:
            _not_found(name)
        return RBuiltin(name)
    return sess.callback_function(value, call)


def _own_names(v):
    """The names v's elements have where values are joined: its names, or those a one-dimensional array has as dimnames."""
    from .access import names_or_1d
    return names_or_1d(v) if isinstance(v, (RVector, RList)) else v.attrs.get("names") if isinstance(v, RExpr) and v.attrs else None


def _scalar_names(result, names):
    """The names of results of length one joined: the result's name, its element's own, or both with a dot between."""
    if any(_own_names(v) is not None for v in result.data):
        with mem.reserve(len(result), "character"):
            combined = []
            for i, v in enumerate(result.data):
                parent = names.data[i] if names is not None else ""
                own = _own_names(v)
                own = own.data[0] if own is not None else ""
                if parent is None and own == "" or parent == "" and own is None:
                    # (NA stays NA where it stands alone: apply/test_43.R element-names-na)
                    combined.append(None)
                    continue
                parent = "NA" if parent is None else parent
                own = "NA" if own is None else own
                combined.append(f"{parent}.{own}" if parent and own else own or parent)
            return chr_(combined)
    return names


def _merged(values):
    """values, atomic vectors to be joined, as plain vectors under their own names: a class, a dim and any other attribute
    go; factors are their labels if all are factors, else their codes (apply/test_43.R sapply-classed-results,
    apply-factor-results)."""
    from .factors import labels_of
    if not any(v.attrs for v in values):
        return values
    factors = all(has_class(v, "factor") for v in values)
    with mem.reserve(sum(map(len, values)) if factors else 0, "character"):
        return [chr_(labels_of(v), _names(_own_names(v))) if factors else RVector(v.type, v.data, _names(_own_names(v)))
                if v.attrs else v for v in values]


def _opened(values, names):
    """values of length one, not all atomic, joined: a list's or an expression's element, anything else itself, a vector
    without its attributes; an expression vector if one of them is an expression, else a list (apply/test_43.R
    reduce-list-beside-symbol, sapply-list-beside-symbol, reduce-expression-names; an environment of one variable stays itself:
    apply/test_44.R sapply-environment-beside-*)."""
    with mem.reserve(len(values), "list"):
        parts = [RVector(v.type, v.data) if isinstance(v, RVector) else v.data[0] if isinstance(v, (RList, RExpr)) else v
                 for v in values]
        return (RExpr if any(isinstance(v, RExpr) for v in values) else RList)(parts, _names(names))


def _simplify(sess, result, scalar_names=True):
    from .base import coerce_elt
    n = len(result)
    if not n:
        return result
    names = names_of(result)
    if scalar_names and not all(isinstance(v, RVector) for v in result.data) and all(_length(sess, v) == 1 for v in result.data):
        return _opened(result.data, _scalar_names(result, names))
    first = result.data[0]
    if not isinstance(first, (RVector, RList)):
        return result
    width = len(first)
    if not width or any(not isinstance(v, (RVector, RList)) or len(v) != width for v in result.data):
        return result
    if any(isinstance(v, RList) for v in result.data):
        raise NotSupported("simplifying these list results")
    if width == 1:
        names = _scalar_names(result, names) if scalar_names else names
        if all(has_class(v, "factor") for v in result.data):
            if scalar_names or names is None:
                return _joined_factors(result.data, names)
            if any(_own_names(v) is not None for v in result.data):
                # (names of the results' own come before the class, though apply()'s replace them: apply/test_44.R
                # apply-factor-own-names)
                return _joined_factors(result.data, names)
            # (else apply() names them last: apply/test_43.R factor-attribute-order)
            out = _joined_factors(result.data)
            out.attrs["names"] = names
            return out
    values = _merged(result.data)
    out_type = max((v.type for v in values), key=RANK.__getitem__)
    with mem.reserve(n * width, out_type):
        data = [coerce_elt(item, v.type, out_type) for v in values for item in v.data]
        if width == 1:
            return RVector(out_type, data, _names(names))
        from .mat import _make
        rows = names_of(values[0])
        if not scalar_names and rows is not None and any(
                (g := names_of(v)) is None or g.data != rows.data for v in values):
            # (apply() keeps the row names all the results have: rill-tests/table/test_14.R apply-row-names)
            rows = None
        return _make(out_type, data, width, n, rows, names)


def _simplify_apply(sess, result):
    """apply()'s own simplification, which isn't sapply()'s (R 4.5.3, rill-tests/apply/test_2.R).  A list as
    the first result keeps every result as it is, whatever the others are: apply(matrix(1:2, 2), 1, function(r)
    list(s = sum(r))) is a list of two lists.  Results all of length 0 are combined, without names: NULL for NULLs,
    integer(0) for a NULL and an integer(0).  An atomic first result with lists of length 1 after it gives up the
    lists: 5 and list(s = 1) are list(5, 1)."""
    n, first = len(result), result.data[0]
    if isinstance(first, RList):
        return result
    if any(isinstance(v, Lang) for v in result.data):
        # (a call has a length of its own, its function and arguments: 1:3 and quote(a + b) make a list matrix, 5 and
        # quote(a + b), of different lengths, stay as they are)
        sizes = {1 + len(v.args) if isinstance(v, Lang) else len(v) if isinstance(v, (RVector, RList)) else 1
                 for v in result.data}
        if len(sizes) == 1 and isinstance(first, RVector) and len(first) > 1:
            raise NotSupported("simplifying these list results")
        if sizes != {1}:
            return result
    if (first is NULL or isinstance(first, RVector)) and all(
            v is NULL or isinstance(v, (RVector, RList, REnv)) and not _length(sess, v) for v in result.data):
        if not any(isinstance(v, REnv) for v in result.data) and any(isinstance(v, RList) for v in result.data):
            return RList([])
        kinds = [v for v in result.data if v is not NULL]
        if kinds and len(kinds) == n and all(has_class(v, "factor") for v in kinds):
            return _joined_factors(kinds)
        if any(isinstance(v, REnv) for v in result.data):
            # (an environment without variables is one of them, and is all that is left, under no name:
            # apply/test_44.R apply-empty-environment)
            return RList([v for v in result.data if isinstance(v, REnv)])
        return RVector(max((v.type for v in kinds), key=RANK.__getitem__), []) if kinds else NULL
    # (an environment counts its variables, and is itself: apply/test_44.R apply-environment-beside)
    if isinstance(first, (RVector, Sym)) and not all(isinstance(v, RVector) for v in result.data) and all(_length(sess, v) == 1 for v in result.data):
        return _opened(result.data, names_of(result))
    return _simplify(sess, result, scalar_names=False)


def _iterate(sess, call, args, name, callback=None):
    options = {"lapply": (), "sapply": ("simplify", "USE.NAMES"), "vapply": ("FUN.VALUE", "USE.NAMES")}
    vals, extra = _args(args, ("X", "FUN", *options[name]))
    # (FUN is looked up before X is missed, X read before FUN.VALUE is: apply/test_43.R missing-*)
    target = yield from _target(sess, _given(vals, "FUN", call), call)
    given = yield from _force(_given(vals, "X", call), call)
    if name == "vapply":
        # (missed whatever X is, and looked at before X is: apply/test_44.R vapply-value-missing-*, vapply-value-first)
        template = yield from _force(_given(vals, "FUN.VALUE", call), call)
        use_names = _first_true((yield from _force(vals["USE.NAMES"], call))) if "USE.NAMES" in vals else True
        # (both arguments are read before either is looked at, FUN.VALUE first: apply/test_42.R vapply-order,
        # vapply-template-before-use-names)
        if template is NULL or isinstance(template, (RClosure, RBuiltin, REnv, Lang, Sym)):
            raise RError("'FUN.VALUE' must be a vector", call)
    x = _data(given, name)
    n = len(x)
    names = names_of(x)
    if name == "vapply":
        if use_names is None:
            raise RError("invalid 'USE.NAMES' value", call)
        if not use_names:
            names = None
        elif names is None and isinstance(x, RVector) and x.type == "character" and not given.attrs:
            # (a character matrix or array gives none, though sapply() takes it: apply/test_43.R vapply-attribute-names)
            names = x
        return (yield from _typed(sess, call, template, target, x, names, extra, use_names))
    with mem.reserve(n, "list"):
        data = []
        counted = _Counted(data, n)
        if name == "sapply" and isinstance(target, RBuiltin) and target.name == "warning":
            callback.frame_call = PLAIN
        for i in range(n):
            data.append((yield _invoke(target, [(None, _element_at(x, i))], extra, FUN_CALL, FUN_ARGS)))
            counted.next()
        if name == "sapply":
            # (read after the calls; an error in it has no "Calls:" line: errfmt/test_4.R sapply-use-names-error)
            callback.frame_call, callback.frame_names = call, ("sapply",)
            use_names = True
            if "USE.NAMES" in vals:
                use_names = _and_operand((yield from _force(vals["USE.NAMES"], call)), "x", call)
            if use_names is not False and names is None and isinstance(x, RVector) and x.type == "character":
                # (NA matters only here, where it would decide: apply/test_42.R sapply-use-names-na)
                if use_names is None:
                    raise RError("missing value where TRUE/FALSE needed", call)
                names = x
            if "simplify" in vals:
                vals["simplify"] = yield from _force_unheaded(callback, vals["simplify"], "simplify")
        result = RList(data, _names(names))
        if name == "sapply" and _simplify_flag(sess, vals, "simplify", result):
            return _simplified(sess, result, vals.get("simplify"))
        return result


def _is_array(how):
    """Each element of simplify =, compared with the text "array": True, False, or None for NA.  A factor counts by its
    labels, a list's and an expression's element if it is that one text or name, a name by its text (apply/test_43.R
    sapply-simplify-*).  A factor's element is NA where it has no level, not where its level is NA; a list's where it is
    one NA text (apply/test_47.R simplify-na-*)."""
    if isinstance(how, (RClosure, RBuiltin, REnv)):
        raise RError("comparison (==) is possible only for atomic and list types", PLAIN)
    if has_class(how, "Date"):
        raise RError("character string is not in a standard unambiguous format", PLAIN)
    if how is NULL:
        return []
    if isinstance(how, (Sym, Lang)):
        return [isinstance(how, Sym) and how.name == "array"]
    if isinstance(how, RPairlist) or how.attrs and "class" in how.attrs and not has_class(how, "factor"):
        raise NotSupported("simplify = with a value of this class")
    if not isinstance(how, RVector):
        return [None if isinstance(e, RVector) and e.type == "character" and e.data == [None] else
                isinstance(e, Sym) and e.name == "array" or
                isinstance(e, RVector) and e.type == "character" and e.data == ["array"] for e in how.data]
    if has_class(how, "factor"):
        from .factors import labels_of
        return [None if code is None else e == "array" for code, e in zip(how.data, labels_of(how))]
    return [None if e is None else e == "array" for e in how.data]


def _one_shape(result):
    """The dim that all the results have, or None."""
    shapes = [list(v.attrs["dim"].data) if getattr(v, "attrs", None) and "dim" in v.attrs else None for v in result.data]
    return shapes[0] if shapes and all(d == shapes[0] for d in shapes) else None


def _same_length(sess, result):
    """Whether the results have one length and it is above 1: only then does it matter how simplify = asks (apply/test_43.R
    sapply-simplify-one-value), an environment's being the number of its variables (apply/test_44.R sapply-environments-*)."""
    lengths = {_length(sess, v) for v in result.data}
    return len(lengths) == 1 and max(lengths) > 1


def _simplified(sess, result, how):
    """sapply()'s and mapply()'s value: with simplify = "array", results that are matrices or arrays of one shape are
    laid one after another along a new last dimension, under the first one's dimnames and the results' names; anything
    else is simplified as with TRUE (R 4.5.3, rill-tests/apply/test_9.R)."""
    out = _simplify(sess, result)
    shape = _one_shape(result)
    if how is None or shape is None or not _same_length(sess, result) or _is_array(how) != [True] or not isinstance(out, RVector):
        return out
    n, names, given = len(result), names_of(result), result.data[0].attrs.get("dimnames")
    new = {"dim": RVector("integer", shape + [n])}
    if given is not None or names is not None:
        parts = list(given.data) if given is not None else [NULL] * len(shape)
        titles = given.attrs["names"].data if given is not None and given.attrs else None
        new["dimnames"] = RList(parts + [NULL if names is None else chr_(list(names.data))],
                                {"names": chr_(list(titles) + [""])} if titles is not None else None)
    return RVector(out.type, out.data, new)


def _refuse_own_length(sess, values):
    """Refuse to simplify results whose class has a length() or dim() method of the program's: R asks these methods."""
    from .lengths import _method
    if any(_method(sess, generic, v) for v in values for generic in ("length", "dim")):
        raise NotSupported("simplifying results of a class with a length() or dim() method of its own")


def _simplify_flag(sess, vals, key, result):
    """Whether sapply() and mapply() simplify: unless told a single FALSE, whatever its attributes.  Results of one length
    above 1 have the value compared with "array": several values are an error, NA and no value are one where the results
    are arrays of one shape (apply/test_43.R sapply-simplify-*)."""
    value = vals.get(key)
    if value is None:
        _refuse_own_length(sess, result.data)
        return True
    if isinstance(value, RVector) and value.type == "logical" and len(value.data) == 1 and value.data[0] is not None and \
            not value.data[0]:
        return False
    _refuse_own_length(sess, result.data)
    if _same_length(sess, result):
        flags = _is_array(value)
        if len(flags) > 1:
            raise RError("'length = %d' in coercion to 'logical(1)'" % len(flags), PLAIN)
        if flags in ([], [None]) and _one_shape(result) is not None:
            raise RError("missing value where TRUE/FALSE needed", PLAIN)
    return True


def _typed(sess, call, template, target, x, names, extra, use_names):
    from .base import coerce_elt
    if not isinstance(template, RVector) or template.attrs and set(template.attrs) != {"names"}:
        raise NotSupported("vapply with this kind of FUN.VALUE")
    n, width, kind = len(x), len(template), template.type
    row_names = names_of(template) if use_names else None
    with mem.reserve(n * width, kind):
        out = []
        for i in range(n):
            v = yield _invoke(target, [(None, _element_at(x, i))], extra, FUN_CALL, FUN_ARGS)
            v = _bare(v)
            if not isinstance(v, RVector):
                raise NotSupported("vapply with a non-atomic callback result")
            if len(v) != width:
                raise RError("values must be length %d,\n but FUN(X[[%d]]) result is length %d" % (width, i + 1, len(v)), call)
            if v.type != kind and (kind == "character" or RANK[v.type] > RANK[kind]):
                raise RError("values must be type '%s',\n but FUN(X[[%d]]) result is type '%s'" % (kind, i + 1, v.type), call)
            if not i and row_names is None and use_names:
                row_names = names_of(v)
            out.extend(coerce_elt(item, v.type, kind) for item in v.data)
        if width == 1:
            return RVector(kind, out, _names(names))
        from .mat import _make
        return _make(kind, out, width, n, row_names, names if n else None, names is not None)


def lapply(sess, call, args):
    return _framed(call, "lapply", lambda callback: _iterate(sess, call, args, "lapply"))


def sapply(sess, call, args):
    return _framed(call, "sapply", lambda callback: _iterate(sess, call, args, "sapply", callback))


def vapply(sess, call, args):
    return _framed(call, "vapply", lambda callback: _own_errors(call, "vapply", _iterate(sess, call, args, "vapply")))


# (the builtins that take their arguments' names as R does, so an NA name, passed as "NA", reaches them as in R)
_NA_TAG_BUILTINS = frozenset(("c", "list", "data.frame", "rbind", "cbind", "table"))


def _has_na_name(v):
    names = names_of(v)
    return names is not None and any(nm is None for nm in names.data)


def _na_tag_target(sess, target, frame, what):
    """For a list of arguments with an NA name: the NA name is passed as the argument name "NA", as R 4.5.3 passes it
    (do.call(c, setNames(list("x"), NA)) is named "NA"), when the function is a closure or a builtin that takes its
    arguments' names as R does (_NA_TAG_BUILTINS). Another builtin's own matching of such a name (ignored, matched by
    position, or warned about, by the function) isn't Rill's yet, so that is refused rather than guessed. A name is
    resolved as do.call() resolves it: the frames from `frame` out (a parameter, a promise forced), then the attached
    packages."""
    if isinstance(target, Sym):
        name = target.name
        resolved = sess._data_function(name)
        while resolved is None:
            bound, owner = sess._binding(name, frame)
            if isinstance(bound, _Promise):
                bound = yield bound
            if isinstance(bound, (RClosure, RBuiltin)):
                resolved = bound
                break
            if owner is None or bound is None:
                break
            frame = owner.parent
        attached = None if resolved else sess.attached_function(name)
        while isinstance(attached, _Promise):
            yield attached
            attached = sess.attached_function(name)
        target = resolved or attached or RBuiltin(name)
    if isinstance(target, RBuiltin) and target.name not in _NA_TAG_BUILTINS:
        raise NotSupported("%s with an argument named NA to %s()" % (what, target.name))
    return True


def _tagged(v, keep_na=False):
    """A list's elements as call arguments: an empty name is none; an NA name is the argument name "NA" where the
    target takes it (_na_tag_target)."""
    names = names_of(v)
    if names is None:
        return [(None, val) for val in v.data]
    return [(("NA" if keep_na else None) if names.data[i] is None else names.data[i] or None, val)
            for i, val in enumerate(v.data)]


def _passed_on(rest):
    """What Map's ... passes on to its mapply(FUN = f, ..., SIMPLIFY = FALSE): the arguments that match mapply's own
    formals, MoreArgs and USE.NAMES, by their whole names (they come after mapply's ...), and the rest, its data.
    FUN, SIMPLIFY or a second MoreArgs is mapply's own matching error (R 4.5.3)."""
    formals = ("FUN", "MoreArgs", "SIMPLIFY", "USE.NAMES")
    tags = ["FUN", "SIMPLIFY", *(tag for tag, _ in rest)]
    for formal in formals:
        if tags.count(formal) > 1:
            raise RError('formal argument "%s" matched by multiple actual arguments' % formal, PLAIN)
    return _args(rest, formals)


def _use_names(sess, vals, call, map_only, vectors, callback):
    """Whether mapply names its result: USE.NAMES, read as && reads it, which the calls of the function come before
    (R 4.5.3: USE.NAMES = NA is "missing value where TRUE/FALSE needed", USE.NAMES = "yes" is "invalid 'x' type in
    'x && y'", and so is any factor)."""
    if "USE.NAMES" not in vals:
        return bool(vectors)
    value = yield from (_under_plain(callback, vals["USE.NAMES"], call, "mapply") if map_only else _force(vals["USE.NAMES"], call))
    if value is NULL or not isinstance(value, RVector) or value.type == "character" or has_class(value, "factor"):
        raise RError("invalid 'x' type in 'x && y'", PLAIN)
    if len(value) > 1:
        raise RError("'length = %d' in coercion to 'logical(1)'" % len(value), PLAIN)
    use = value.data[0] if len(value) else None  # (R 4.5.3: Map(sum, 1, USE.NAMES = logical(0)) is NA's error too)
    if (use is None or use != use) and vectors:
        raise RError("missing value where TRUE/FALSE needed", PLAIN)
    return bool(use and vectors)


# (the closures of R's that never read what falls to their `...`, so quoted code there is never evaluated, R 4.5.3:
# mapply(median, list(1:3, 4:6), MoreArgs = list(unused = quote(a))) is 2 5)
_UNREAD_DOTS = frozenset(("mean", "median", "unique", "duplicated", "diff", "quantile"))


def _quoted(v):
    return isinstance(v, Sym) or isinstance(v, Lang) and not v.attrs


def _multi(sess, call, args, map_only, callback=None):
    vals, rest = _args(args, ("f",) if map_only else ("FUN", "MoreArgs", "SIMPLIFY", "USE.NAMES"))
    name = "Map" if map_only else "mapply"
    formal = "f" if map_only else "FUN"
    target = yield from _target(sess, vals[formal], call, _written(sess, call, formal) if map_only else MISSING, callback)
    if map_only:
        passed, rest = _passed_on(rest)
        vals.update(passed)
    # (Map's arguments are forced by its own call of mapply, R 4.5.3: an error in Map(sum, stop("x")) isn't under Map)
    force = (lambda v: _under_plain(callback, v, call, "mapply")) if map_only else (lambda v: _force(v, call))
    vectors = []
    for tag, v in rest:
        vectors.append((tag, _data((yield from force(v)), name)))
    sizes = [len(v) for _, v in vectors]
    more = yield from force(vals.get("MoreArgs", NULL))
    if more is NULL:
        more = RList([])
    if isinstance(more, Lang):
        raise NotSupported("%s() with a call or a formula as MoreArgs" % name)
    if not isinstance(more, RList):
        err = RError("argument 'MoreArgs' of 'mapply' is not a list or pairlist", PLAIN if map_only else call)
        err.frames = [*_own_frames(call)]
        raise err
    if not sizes or not min(sizes):
        use_names = yield from _use_names(sess, vals, call, map_only, vectors, callback)
        named = False
        if use_names and vectors:
            # (an empty result is named as R 4.5.3 names it: after a character first argument without names, named
            # list() whatever its length; after one with names, R's own names<- fails before SIMPLIFY is forced,
            # which isn't fitted)
            first = vectors[0][1]
            given = names_of(first)
            if given is not None and len(given):
                raise NotSupported("%s() of an empty result whose first argument has names" % name)
            named = given is not None or (isinstance(first, RVector) and first.type == "character" and not
                                          (first.attrs and "class" in first.attrs))
        if "SIMPLIFY" in vals:
            yield from _force_unheaded(callback, vals["SIMPLIFY"], "SIMPLIFY")
        return RList([], _names(chr_([]))) if named else RList([])
    n = max(sizes)
    first = vectors[0][1]
    names = None
    with mem.reserve(n, "list"):
        extra = _tagged(more, (yield from _na_tag_target(sess, target, sess.frame, "mapply()")) if _has_na_name(more) else False)
        # (quoted code is evaluated by R in mapply's own frame, only when the function uses it, R 4.5.3: a <- 5;
        # mapply(function(x, e) length(e), 1:2, MoreArgs = list(e = quote(a + a))) is 1 1, and a caller's local
        # variable isn't found.  A formula is its own value)
        if isinstance(target, RBuiltin) and target.name in _UNREAD_DOTS:
            formals = [f for f in sess.formals[target.name].formals if isinstance(f, str)]
            extra = [(tag, v) for tag, v in extra if not (_quoted(v) and tag and not any(f.startswith(tag) for f in formals))]
        extra = [(tag, QuotedCode(v, "%s() with quoted code in MoreArgs that the function uses" % name)
                  if _quoted(v) else v) for tag, v in extra]
        data = []
        if map_only and isinstance(target, RBuiltin):
            callback.frame_call, callback.frame_names = PLAIN, _own_frames(call, "mapply")
        dots = [Lang(sym("[["), [(None, sym("dots")), (None, RVector("integer", [k + 1]))]) for k in range(len(vectors))]
        more_args = [v for _, v in extra]
        for i in range(n):
            arguments = [(tag, _element_at(v, i % k)) for (tag, v), k in zip(vectors, sizes)]
            written = [Lang(sym("[["), [(None, d), (None, RVector("integer", [i % k + 1]))]) for d, k in zip(dots, sizes)]
            data.append((yield _invoke(target, arguments, extra, written=written + more_args)))
        for k in sizes:
            # (one for each argument that doesn't fit, once the calls are done, R 4.5.3)
            if n % k:
                sess.warn("longer argument not a multiple of length of shorter", PLAIN if map_only else call)
        use_names = yield from _use_names(sess, vals, call, map_only, vectors, callback)
        if use_names:
            names = names_of(first)
            if names is None and isinstance(first, RVector) and first.type == "character":
                names = first
        if "SIMPLIFY" in vals:
            vals["SIMPLIFY"] = yield from _force_unheaded(callback, vals["SIMPLIFY"], "SIMPLIFY")
        if names is not None and len(names) != n:
            with mem.reserve(n, "character"):
                names = chr_(list(names.data) + [None] * (n - len(names)))
        result = RList(data, _names(names))
        return _simplified(sess, result, vals.get("SIMPLIFY")) if not map_only and _simplify_flag(sess, vals, "SIMPLIFY", result) else result


def mapply(sess, call, args):
    return _framed(call, "mapply", lambda callback: _multi(sess, call, args, False, callback))


def Map(sess, call, args):
    return _framed(call, "Map", lambda callback: _multi(sess, call, args, True, callback))


def _has_jump(v):
    stack = [v]
    while stack:
        v = stack.pop()
        if isinstance(v, Lang):
            if isinstance(v.fn, Sym) and v.fn.name in ("break", "next"):
                return True
            stack.append(v.fn)
            stack.extend(a for _, a in v.args)
    return False


def vector_expr(value, nm=None):
    """The expression a vector named nm deparses as (R 4.5.3), its first line right however long it is, or None."""
    vals = value.data
    if value.type == "integer" and len(vals) > 1 and nm is None and None not in vals and \
            (all(b == a + 1 for a, b in zip(vals, vals[1:])) or all(b == a - 1 for a, b in zip(vals, vals[1:]))):
        # (consecutive integers, up or down: R deparses 7:8 and 2:1, always in digits, 100000:100001)
        return ShownCall(sym(":"), [(None, RVector("integer", [vals[0]])), (None, RVector("integer", [vals[-1]]))],
                         "%d:%d" % (vals[0], vals[-1]))
    if len(vals) == 1 and nm is None:
        return RVector(value.type, vals)
    if value.type not in ("character", "logical", "integer", "double", "complex"):
        return None
    # (several elements break as a vector's, also after the last one; a named one, c(y = "z"), as a call's; integers
    # not consecutive as c(1L, 3L), R 4.5.3.  An NA among other values is plain NA, its type theirs: c("z", NA),
    # c(5L, NA); all NA keep theirs, c(NA_integer_, NA_integer_))
    some = any(e is not None for e in vals)
    # (an element is a character and a separator at least, so the first line never reaches past fmt.DEPARSE_CUTOFF of them)
    return (fmt.VectorCall if len(vals) > 1 else Lang)(
        sym("c"), [(None if nm is None else nm.data[k], RVector("logical" if some and e is None else value.type, [e]))
                   for k, e in enumerate(vals[:fmt.DEPARSE_CUTOFF])])


def written_name(e):
    """The name data.frame() makes, before check.names, for an argument written as e: the first line of its deparse.
    A vector do.call() passed is written as itself, do.call(data.frame, list(1:2, c(3, 5))) has the columns X1.2 and
    c.3..5. (R 4.5.3, rill-tests/apply/test_2.R)."""
    if e is None:
        raise NotSupported("data.frame() called by this function")
    if not isinstance(e, RVector):
        if fmt.warning_call(e) is None:
            raise NotSupported("data.frame() of an unnamed argument with attributes in do.call()")
        return fmt.deparse_call_line(e)
    nm = e.attrs.get("names") if e.attrs else None
    if e.attrs and (nm is None or len(e.attrs) > 1):
        # (R writes structure(...), of a factor's codes and levels)
        raise NotSupported("data.frame() of an unnamed argument with attributes in do.call()")
    if nm is not None and (not e.data or e.type == "integer" or not all(n and fmt.syntactic(n) for n in nm.data)):
        # (named consecutive integers are structure(1:2, names = ...), and a name may be quoted, c("a b" = 1))
        raise NotSupported("data.frame() of an unnamed argument with these names in do.call()")
    if not e.data:
        return "%s(0)" % ("numeric" if e.type == "double" else e.type)
    return fmt.deparse_call_line(vector_expr(e, nm))


def _quote_call(v):
    """base::quote(v), as do.call(quote = TRUE) writes an argument."""
    return Lang(Lang(sym("::"), [(None, sym("base")), (None, sym("quote"))]), [(None, v)])


def _do_call(sess, call, vals):
    # (args is read and must be a list, then quote is read and tested, then what and envir are read, and only then is
    # what looked at, then envir, then an empty name: apply/test_42.R do-call-order, do-call-order-bad-*,
    # do-call-what-before-envir, do-call-empty-name-envir; one left out is missed when its turn comes: do-call-missing)
    if "args" not in vals:
        raise RError('argument "args" is missing, with no default', call)
    arguments = yield from _force(vals["args"], call)
    if isinstance(arguments, RList):
        arguments = _bare(arguments)
    if not isinstance(arguments, RList):
        raise RError("second argument must be a list", call)
    quote = _if(sess, (yield from _force(vals["quote"], call)), call) if "quote" in vals else False
    if "what" not in vals:
        raise RError('argument "what" is missing, with no default', call)
    what = yield from _force(vals["what"], call)
    env = (yield from _force(vals["envir"], call)) if "envir" in vals else None
    if isinstance(what, RVector) and what.type == "character" and len(what) == 1:
        # (do.call(NA_character_, list(1)) is 'could not find function "NA"', not match.fun's message:
        # apply/test_16661.R do-call-na)
        target = sym("NA" if what.data[0] is None else what.data[0])
    elif not isinstance(what, (RClosure, RBuiltin)) and not (isinstance(what, RVector) and what.type == "character"
                                                             and len(what) == 1):
        # (R 4.5.3: lapply(list(1), do.call, list(1)) is "Error in FUN(X[[i]], ...) : 'what' must be a function or
        # character string", once args is a list)
        raise RError("'what' must be a function or character string", call)
    else:
        target = yield from _target(sess, what, call)
    if env is not None and not isinstance(env, REnv):
        raise RError("'envir' must be an environment", call)
    if isinstance(target, Sym) and target.name == "":
        raise RError("attempt to use zero-length variable name", call)
    if env is not None and env.frame is None and env is not GLOBAL_ENV:
        raise NotSupported("do.call() in a formula's non-global environment")
    if env is not None and not quote and any(_has_jump(v) for v in arguments.data):
        # (a break or next forced in envir must not reach a loop outside do.call; Rill can't scope that yet)
        raise NotSupported("break or next in do.call()'s arguments with an envir")
    with mem.reserve(len(arguments), "list", extra_bytes=mem.PART_BYTES * 3 // 2 * len(arguments)):
        keep = False
        if _has_na_name(arguments):
            keep = yield from _na_tag_target(sess, target, env.frame if env is not None else sess.frame, "do.call()")
        tagged = _tagged(arguments, keep)
        # (the values themselves are the call's arguments: do.call(data.frame, list(1:2)) has a column X1.2; with
        # quote = TRUE each is base::quote(1:2), R 4.5.3)
        invocation = Callback.call(target, tagged, values=True,
                                   written=[_quote_call(v) if quote else v for _, v in tagged])
        if not quote:
            for i, (tag, v) in enumerate(tagged):
                if isinstance(v, (Lang, Sym)):
                    invocation.args[i] = tag, v
        return (yield invocation if env is None else Callback.in_environment(invocation, env))


def do_call(sess, call, args):
    return _framed(call, "do.call", lambda callback: _own_errors(call, "do.call", _do_call(sess, call, dict(args))))


def _put(out, i, value):
    """out[[i + 1]] <- value: NULL takes an element away (R 4.5.3: an accumulated NULL shifts the later ones)."""
    if value is NULL:
        del out[i:i + 1]
    elif i < len(out):
        out[i] = value
    else:
        out.extend([NULL] * (i - len(out)))
        out.append(value)


def _accumulates(sess, value):
    """Reduce()'s accumulate as a flag, with the messages R 4.5.3 gives: "invalid argument type" for text, NULL, a list or a
    function, "unary ! not defined for "Date" objects", a warning and then the message for NA for a factor; no value and
    several give the if () errors (apply/test_42.R reduce-accumulate-*).  (The errors and the warning are shown under no call, as Reduce()'s
    other flags' are.)"""
    if value is NULL or isinstance(value, (RClosure, RBuiltin, REnv, Sym, Lang)):
        raise RError("invalid argument type", PLAIN)
    if isinstance(value, RList):
        from .frames import is_df
        if is_df(value):
            raise NotSupported("Reduce() with a data frame as accumulate")
    if has_class(value, "Date"):
        raise RError('unary ! not defined for "Date" objects', PLAIN)
    if has_class(value, "difftime"):
        raise RError("unary '!' not defined for \"difftime\" objects", PLAIN)
    if not isinstance(value, RVector) or value.type == "character":
        if len(value):
            raise RError("invalid argument type", PLAIN)
        return _switch(sess, value)
    if has_class(value, "factor"):
        sess.warn("'!' is not meaningful for ordered factors" if has_class(value, "ordered") else
                  "\u2018!\u2019 not meaningful for factors", PLAIN)
        value = lgl([None] * len(value))
    elif len(value) == 1 and value.data[0] != value.data[0]:
        # (NaN counts as NA, where right = NaN is "argument is not interpretable as logical")
        value = lgl([None])
    elif len(value) == 1 and value.data[0] is None:
        value = lgl([None])
    return _switch(sess, value)


def _joined_factors(factors, names=None):
    """Factors joined as one: the levels of each in turn, those met before left out, never ordered (apply/test_42.R
    reduce-factor-accumulate, reduce-ordered-accumulate).  NA has a code where NA is a level (apply/test_43.R
    reduce-factor-na-level)."""
    from .factors import labels_of, levels_of, make
    with mem.reserve(sum(len(levels_of(f)) for f in factors), "character", (sum(map(len, factors)), "integer")):
        levels = list(dict.fromkeys(e for f in factors for e in levels_of(f)))
        at = {e: i + 1 for i, e in enumerate(levels)}
        out = make([at.get(e) for f in factors for e in labels_of(f)], levels)
    if names is not None:
        # (R 4.5.3's order of the attributes: apply/test_43.R factor-attribute-order)
        out.attrs = {"levels": out.attrs["levels"], "names": names, "class": out.attrs["class"]}
    return out


def _length(sess, v):
    """length(v): a name's and a function's is 1, a call's counts its function and arguments, an environment's its
    variables (apply/test_42.R reduce-simplify-language-results, reduce-simplify-environment-results)."""
    if isinstance(v, REnv):
        from .envs import env_length
        return env_length(sess, v).data[0]
    if isinstance(v, Lang):
        return 1 + len(v.args)
    return len(v) if isinstance(v, (RVector, RList, RExpr)) else 0 if v is NULL else 1


def _reduce(sess, call, vals, callback):
    # (R 4.5.3's order: x; an empty x is init, or NULL, before f is looked up (Reduce(3, list()) is NULL); then f;
    # with init accumulate, right and init, without it right and then accumulate, each tested as it is forced)
    if "init" in vals and _absent(sess, vals["init"]):
        del vals["init"]
    x = yield from _force(vals["x"], call)
    if "f" not in vals and _length(sess, x):
        # (missed once x is read, and only if x has elements: apply/test_42.R reduce-missing)
        raise RError('argument "f" is missing, with no default', call)
    if isinstance(x, REnv) and not _length(sess, x):
        # (nothing to go through: apply/test_43.R reduce-empty-inputs)
        x = NULL
    classed = _classed_elements(x)
    x = _data(x, "Reduce") if classed is None else classed
    if not len(x):
        # (visible as init is, or NULL: not as x was)
        if "init" not in vals:
            return NULL
        callback.preserve_visibility = True
        return (yield from _force(vals["init"], call))
    target = yield from _target(sess, vals["f"], call, _written(sess, call, "f"), callback)
    flags = {"right": False, "accumulate": False}
    for formal in ("accumulate", "right") if "init" in vals else ("right", "accumulate"):
        if formal in vals:
            value = yield from _force(vals[formal], call)
            if formal == "accumulate":
                flags[formal] = _accumulates(sess, value)
            else:
                flags[formal] = _switch(sess, value)
    right, accumulate = flags["right"], flags["accumulate"]
    init = "init" in vals
    n = len(x) + init
    positions = iter(range(len(x) - 1, -1, -1) if right else range(len(x)))
    written = [e for _, e in REDUCE_ARGS[right].args]
    total = (yield from _force(vals["init"], call)) if init else _element_at(x, next(positions))
    if not init and x.data[-1 if right else 0] is MISSING:
        # (R 4.5.3, whether the function uses it or not: rill-tests/lang/test_22.R reduce-from-empty-symbol)
        raise RError('argument "init" is missing, with no default', PLAIN)
    if accumulate:
        # (a result of one element, at least, for each: admitted at the start, not held, since every operation of the
        # function would then read the host's memory)
        with mem.reserve(n, "list", extra_bytes=mem.PART_BYTES * n):
            pass
    with mem.reserve(n if accumulate else 0, "list"):
        totals = [NULL] * n if accumulate else None
        if accumulate:
            _put(totals, n - 1 if right else 0, total)
        for i in positions:
            part = _element_at(x, i)
            values = (part, total) if right else (total, part)
            total = yield _invoke(target, [(None, v) for v in values], (), plain_call("f"), written)
            if totals is not None:
                _put(totals, i if right else i + init, total)
        if totals is None:
            return total
        result = RList(totals)
        _refuse_own_length(sess, totals)
        if "simplify" in vals and all(_length(sess, v) == 1 for v in totals):
            # (read last, and only when every result has length one: apply/test_42.R reduce-order,
            # reduce-simplify-not-read)
            simplify = _and_operand((yield from _force(vals["simplify"], call)), "y", PLAIN)
            if simplify is None:
                raise RError("missing value where TRUE/FALSE needed", PLAIN)
            if not simplify:
                return result
        if not totals:
            return NULL
        if all(_length(sess, v) == 1 for v in totals):
            names = _scalar_names(result, None)
            if all(isinstance(v, RVector) for v in totals):
                # (factors stay one factor; a factor among other values counts by its codes: apply/test_42.R
                # reduce-factor-paste-accumulate)
                return _simplify(sess, result)
            return _opened(totals, names)
        return result


def Reduce(sess, call, args):
    # (an error forcing an argument is under Reduce's call, R 4.5.3: Reduce(sum, stop("x")) is "Error in
    # Reduce(sum, stop("x")) : x")
    callback = Callback(None, frame_call=call, depth=1)
    callback.steps = _reduce(sess, call, dict(args), callback)
    return callback


def _filter(sess, call, vals, callback):
    target = yield from _target(sess, vals["f"], call, _written(sess, call, "f"), callback)
    if "x" not in vals:
        # (missed only once f is found: apply/test_42.R filter-missing)
        raise RError('argument "x" is missing, with no default', call)
    # (an error in x isn't headed by Filter's call: apply/test_22464.R g-function-stop-x-filter-is-numeri-198)
    x = yield from _under_plain(callback, vals["x"], call, "unlist", "lapply")
    if isinstance(x, RVector) and x.attrs and "class" not in x.attrs and "dim" in x.attrs and len(x.attrs["dim"].data) > 1:
        # (a matrix or an array gives a plain vector of its elements: apply/test_42.R filter-matrix; under names only where it
        # has names beside its dimnames: apply/test_43.R filter-matrix-names)
        x = RVector(x.type, x.data, _names(names_of(x)))
    classed = _classed_elements(x)
    values = _data(x, "Filter") if classed is None else classed
    if x is NULL:
        return NULL
    names = names_of(values)
    kind = values.type
    if isinstance(target, RBuiltin) and target.name == "stop":
        callback.frame_call, callback.frame_names = PLAIN, _own_frames(call, "unlist", "lapply")
    with mem.reserve(len(values), kind, (len(values), "character") if names is not None else (0, "list")):
        results = []
        counted = _Counted(results, len(values))
        for i in range(len(values)):
            results.append((yield _invoke(target, [(None, _element_at(values, i))], written=FUN_ARGS)))
            counted.next()
        with mem.reserve(len(results), "list", (len(results), "list"), extra_bytes=counted.bytes()):
            flags = _flags(sess, results, call)
        # (the results as one logical vector, whose TRUEs are positions: one of two values shifts those after it, and
        # one past the end is NULL or NA, R 4.5.3)
        n, m = len(values), sum(map(len, flags))
        with mem.reserve(m, kind, (m, "integer"), (m, "list"), (0 if names is None else m, "character"),
                         extra_bytes=counted.bytes()):
            at = [i for i, e in enumerate(itertools.chain.from_iterable(flags)) if e]
            from .frames import is_df
            if is_df(x):
                # (x[these], a data frame, R 4.5.3)
                if at and at[-1] >= n:
                    raise NotSupported("Filter() with a function that returns several values, on a data frame")
                from .dfops import picked
                return picked(x, at)
            if classed is not None or isinstance(x, RVector) and x.attrs and "dim" in x.attrs and (
                    "class" in x.attrs or len(x.attrs["dim"].data) == 1):
                # (x[these], a table or an array still, R 4.5.3: rill-tests/table/test_12.R; a factor keeps its levels, a
                # Date its class: apply/test_42.R filter-factor, filter-date)
                return sess._apply(sess.builtins["["], call, [(None, x), (None, RVector("integer", [i + 1 for i in at]))])
            selected = [values.data[i] if i < n else NULL if isinstance(values, RList) else None for i in at]
            attrs = _names(chr_([names.data[i] if i < n else None for i in at]) if names is not None else None)
            if isinstance(x, (Lang, RExpr)):
                # (x[these], an expression or a call, and NULL for no part of a call, R 4.5.3: rill-tests/lang/ filter-*)
                if at and at[-1] >= n and names is not None or isinstance(x, Lang) and x.attrs:
                    raise NotSupported("Filter() with this function and this call or expression")
                from .language import _pairs, like
                with _pairs(len(at), 8) if isinstance(x, Lang) else mem.NOTHING:
                    return like(x, RList(selected, attrs))
            return RList(selected, attrs) if isinstance(values, RList) else RVector(kind, selected, attrs)


def _flags(sess, results, call):
    """Filter()'s logical vector, in parts, of what its function returned (R 4.5.3): values of several types take their common type first (1 beside "TRUE" is "1", so NA), factors alone
    are their labels, else their codes."""
    results = [v for v in results if v is not NULL]
    if all(isinstance(v, RVector) and v.type == "logical" for v in results):
        return [v.data for v in results]
    if all(isinstance(v, RVector) and v.type in ("logical", "integer", "double") and not v.attrs for v in results):
        # (numbers: whichever type they take together, those that aren't 0 or missing)
        return [[e is not None and e == e and e != 0 for v in results for e in v.data]]
    if any(isinstance(v, (Lang, Sym, RClosure, RBuiltin, REnv)) for v in results):
        raise RError("'list' object cannot be coerced to type 'logical'", call)
    from .access import as_logical
    from .factors import is_factor, labels_of
    from .lists import unlist_
    coded = [is_factor(v) for v in results]
    if any(coded) and any(isinstance(v, RList) for v in results):
        raise NotSupported("Filter() with a function that returns factors and lists")
    if all(coded):
        # (one level given twice, or levels, are matched by their text)
        with mem.reserve(sum(map(len, results)), "list"):
            parts = [chr_(labels_of(v)) for v in results]
    else:
        with mem.reserve(0, "list", extra_bytes=len(results) * _RESULT_BYTES if len(results) >= _COUNTED else 0):
            parts = [RVector(v.type, v.data) if isinstance(v, RVector) else v for v in results]
    v = unlist_(sess, None, [("x", RList(parts)), ("use.names", lgl([False]))])
    if isinstance(v, RVector) and v.type == "complex":
        return [[z is not None and z == z and z != 0 for z in v.data]]
    return [] if v is NULL else [as_logical(sess, PLAIN, [("x", v)]).data]


def Filter(sess, call, args):
    # (what sys.nframe() counts in f: closures/test_7.R nframe-callbacks)
    callback = Callback(None, depth=3)
    callback.steps = _filter(sess, call, dict(args), callback)
    return callback


def _apply(sess, call, vals, extra):
    from .mat import _make, dimnames, dims
    target = yield from _target(sess, _given(vals, "FUN", call), call)
    if "simplify" in vals:
        vals["simplify"] = yield from _force(vals["simplify"], call)
    x = yield from _force(_given(vals, "X", call), call)
    if type(x) is RList and x.attrs and "class" in x.attrs:
        from .frames import is_df
        if is_df(x):
            from .dfops import as_matrix
            x = as_matrix(sess, x)
    if not (isinstance(x, RVector) and x.attrs and "dim" in x.attrs):
        # (X is looked at before MARGIN is read: apply/test_42.R apply-no-dim-before-margin)
        if isinstance(x, RList) and x.attrs and ("dim" in x.attrs or "class" in x.attrs):
            raise NotSupported("apply on this kind of array")
        # (of a plain list too: apply/test_44.R apply-list-no-dim)
        raise RError("dim(X) must have a positive length", call)
    margin = yield from _force(_given(vals, "MARGIN", call), call)
    shape = dims(x)
    if isinstance(x, RVector) and x.attrs and "dim" in x.attrs:
        from .tablefns import is_table, bare, titles_of
        if is_table(x):
            x = bare(x)
        if shape is None or titles_of(x) is not None or isinstance(margin, RVector) and margin.type == "character":
            from .margins import apply_array
            how = vals.get("simplify")
            whole = how is None or isinstance(how, RVector) and how.type == "logical" and list(how.data) == [True]
            return (yield from apply_array(sess, call, x, margin, target, extra, whole, plain_call("FUN"), APPLY_ARGS))
    if shape is None:
        raise NotSupported("apply on this kind of array")
    if (not isinstance(margin, RVector) or margin.type not in ("integer", "double") or not margin.data or
            any(m not in (1, 2) for m in margin.data) or len(set(margin.data)) != len(margin.data)):
        raise NotSupported("apply with this MARGIN")
    rn, cn = dimnames(x)
    rows, cols = shape
    if len(margin) == 2:
        transpose = margin.data[0] == 2
        n, width, names = rows * cols, 1, None
    else:
        by_rows = margin.data[0] == 1
        n, width = (rows, cols) if by_rows else (cols, rows)
        names, slice_names = (rn, cn) if by_rows else (cn, rn)
    if not n:
        return (yield from apply_to_nothing(sess, x, target, extra, [int(m) - 1 for m in margin.data]))
    with mem.reserve(n, "list", (width, x.type)):
        out = []
        for i in range(n):
            if len(margin) == 2:
                j = i // cols + (i % cols) * rows if transpose else i
                part = _element_at(x, j)
            else:
                indices = range(i, i + rows * cols, rows) if by_rows else range(i * rows, (i + 1) * rows)
                part = RVector(x.type, [x.data[j] for j in indices], _names(slice_names))
            out.append((yield _invoke(target, [(None, part)], extra, plain_call("FUN"), APPLY_ARGS)))
        setting = vals.get("simplify")
        simplified = setting is None or isinstance(setting, RVector) and setting.type == "logical" and (len(setting.data) == 1 and list(setting.data) == [True])
        result = RList(out, _names(names))
        if simplified:
            result = _simplify_apply(sess, result)
            if len(margin) == 2 and has_class(result, "factor") and len(result):
                # (an array of the labels: apply/test_43.R apply-factor-results; without elements the factor itself:
                # apply/test_44.R apply-empty-factors)
                from .factors import labels_of
                result = chr_(labels_of(result))
            if result is NULL or len(result) < n:
                # (nothing is left for the dimensions of x: apply(m, 1:2, function(e) NULL) is NULL too)
                return result
        if len(margin) == 2:
            # (x's dimnames are kept even when both parts are NULL, R 4.5.3: apply(matrix(1:4, 2, dimnames =
            # list(NULL)), c(1, 2), f) has dimnames list(NULL, NULL))
            keep = "dimnames" in x.attrs
            shape_of = dims(result)
            if shape_of and isinstance(result, RVector) and shape_of[1] == n:
                # (k values each: a first extent of k before x's own, dimnames only where one of the three has some:
                # ?apply, "an array of dimension c(n, dim(X)[MARGIN]) if n > 1"; apply/test_42.R apply-cells-*)
                parts = [dimnames(result)[0], *((cn, rn) if transpose else (rn, cn))]
                attrs = {"dim": RVector("integer", [shape_of[0], *((cols, rows) if transpose else (rows, cols))])}
                if any(v is not None for v in parts):
                    attrs["dimnames"] = RList([NULL if v is None else v for v in parts])
                return RVector(result.type, result.data, attrs)
            if len(result) != n or shape_of:
                raise NotSupported("apply across both margins with non-scalar callback results")
            if isinstance(result, RExpr):
                raise NotSupported("apply over several margins with expression results")
            if isinstance(result, RList):
                nr, nc, dn = (rows, cols, (rn, cn)) if margin.data[0] == 1 else (cols, rows, (cn, rn))
                attrs = {"dim": RVector("integer", [nr, nc])}
                if keep or any(v is not None for v in dn):
                    attrs["dimnames"] = RList([NULL if v is None else v for v in dn])
                return RList(result.data, attrs)
            if margin.data[0] == 1:
                return _make(result.type, result.data, rows, cols, rn, cn, keep)
            return _make(result.type, result.data, cols, rows, cn, rn, keep)
        return result


def apply_to_nothing(sess, x, target, extra, keep):
    """apply() where the margins (keep, 0-based) have no cell at all: the function is still called, once, on as many zeros,
    FALSEs or ""s as a cell has values, unnamed, an array of the extents left out where they are several, and none of
    the value it gives is kept, only its kind: a vector, a factor or a Date of length 0 for one margin, an array of the
    margins' extents for several, NULL for NULL, whatever simplify is (apply/test_42.R apply-no-rows-*, apply/test_43.R
    apply-no-cells-*)."""
    from .margins import shaped
    zero = {"logical": False, "integer": 0, "double": 0.0, "complex": 0j, "character": ""}.get(x.type)
    if zero is None:
        raise NotSupported("apply on a zero-extent matrix of this type")
    ends = x.attrs["dim"].data
    rest = [k for k in range(len(ends)) if k not in keep]
    width = math.prod(ends[k] for k in rest)
    with mem.reserve(width, x.type):
        cell = shaped(x.type, [zero] * width, x, rest) if len(rest) > 1 else RVector(x.type, [zero] * width)
        value = yield _invoke(target, [(None, cell)], extra, plain_call("FUN"), APPLY_ARGS)
    if value is NULL:
        return NULL
    if type(value) not in (RVector, RList) or has_class(value, "table") or \
            isinstance(value, RList) and set(value.attrs or ()) - {"names"}:
        raise NotSupported("apply on a zero-extent matrix with a function that gives this kind of value")
    if len(keep) == 1:
        return sess._apply(sess.builtins["["], PLAIN, [(None, value), (None, RVector("integer", []))])
    attrs = shaped(x.type, [], x, keep).attrs
    kind = "character" if has_class(value, "factor") else value.type
    return RVector(kind, [], attrs) if isinstance(value, RVector) else RList([], attrs)


def apply(sess, call, args):
    vals, extra = _args(args, ("X", "MARGIN", "FUN", "simplify"))
    return _framed(call, "apply", lambda callback: _own_errors(call, "apply", _apply(sess, call, vals, extra)))


def ifelse(sess, call):
    from .base import coerce_elt
    from .callfns import supplied
    sig = Closure("test", "yes", "no")
    args = sess._expand_dots(call.args)
    args, plan = supplied(args, match(Lang(call.fn, args), sig, "ifelse"))
    # (an empty argument passed on by sapply() and the like is one left out: apply/test_44.R builtin-empty-required)
    vals = {formal: value for (_, value), formal in zip(args, plan)
            if not (isinstance(value, _Promise) and value.expr is EMPTY_DOT)}
    if vals.get("test", MISSING) is MISSING:
        raise RError('argument "test" is missing, with no default', call)
    test = yield vals["test"]
    if test is NULL:
        return lgl([])
    if not isinstance(test, RVector) or test.type not in ("logical", "integer", "double"):
        raise NotSupported("ifelse with this kind of test")
    if has_class(test, "table"):
        raise NotSupported("ifelse() with a table as its test")
    if has_class(test, "Date"):
        # (the message R gives: dates/test_1.R ifelse-date-test-error)
        err = RError('unary ! not defined for "Date" objects', PLAIN)
        err.frames = ["ifelse", "which", "Ops.Date"]
        raise err
    if has_class(test, "difftime"):
        # (R 4.5.3 has an error for this one too)
        raise NotSupported("ifelse with a difftime test")
    n = len(test)
    with mem.reserve(n, "logical", (n, "integer")):
        mask = [None if x is None or x != x else bool(x) for x in test.data]
        values = [("yes", True), ("no", False)]
        used = {}
        for name, which in values:
            if which not in mask:
                continue
            if vals.get(name, MISSING) is MISSING:
                raise RError('argument "%s" is missing, with no default' % name, call)
            value = yield vals[name]
            if isinstance(value, RPairlist):
                from .language import refuse_pairlist
                refuse_pairlist("ifelse")
            if value is NULL:
                # (a warning, then the error: dates/test_91.R ifelse-null-branch)
                from .dates import _bare
                sess.warn("'x' is NULL so the result will be NULL", None)
                if which or not isinstance(used.get(True), RList):
                    raise _bare("replacement has length zero")
                # (a list so far: its elements removed, R 4.5.3)
            elif not isinstance(value, (RVector, RList)):
                raise NotSupported("ifelse with a non-atomic branch")
            used[which] = value
        if any(isinstance(v, RList) for v in used.values()):
            from .listops import choose
            return choose(test, mask, used)
        kind = max((v.type for v in used.values()), key=RANK.__getitem__, default="logical")
        # (a numeric branch made strings is its text, long at a large scipen, mem.text_extra; a branch shorter than
        # the test is recycled, its text counted as often)
        text = sum(-(-n // max(1, len(v.data))) * mem.text_extra(v, kind) for v in used.values())
        with mem.reserve(n, kind, extra_bytes=text):
            out = []
            for i, flag in enumerate(mask):
                v = used.get(flag)
                out.append(coerce_elt(v.data[i % len(v)], v.type, kind) if v is not None and len(v) else None)
            return RVector(kind, out, test.attrs)


def sqrt(sess, call, args):
    from .base import coerce_elt
    v = args[0][1]
    if not isinstance(v, RVector) or v.type not in ("logical", "integer", "double"):
        raise NotSupported("sqrt on this kind of value")
    with mem.reserve(len(v), "double"):
        out = []
        warn = False
        for x in v.data:
            d = coerce_elt(x, v.type, "double")
            if d is None:
                out.append(None)
            elif d < 0:
                warn = True
                out.append(float("nan"))
            else:
                out.append(math.sqrt(d))
        if warn:
            sess.warn("NaNs produced", call)
        return RVector("double", out, v.attrs)


ENTRIES = {"apply": apply, "lapply": lapply, "sapply": sapply, "vapply": vapply,
           "mapply": mapply, "Map": Map, "Reduce": Reduce, "Filter": Filter,
           "do.call": do_call, "sqrt": sqrt}
