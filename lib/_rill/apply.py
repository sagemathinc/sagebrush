"""Apply-family calls over R values, with callbacks evaluated by the trampoline."""

import math

from . import fmt, mem
from .args import Closure, match
from .eval import Callback, NotSupported, RError, _Promise, _aliased, _condition
from .lists import RANK, _element, names_of
from .values import GLOBAL_ENV, MISSING, NULL, Lang, RBuiltin, RClosure, REnv, RList, RVector, ShownCall, Sym, chr_, has_class, lgl, sym

# (the call lapply, sapply and vapply make of FUN, which names it in an error's header and on the "Calls:" line,
# R 4.5.3: "Error in FUN(X[[i]], ...) : x", "Calls: lapply -> FUN")
FUN_CALL = Lang(sym("FUN"), [(None, Lang(sym("[["), [(None, sym("X")), (None, sym("i"))])), (None, sym("..."))])
# (Reduce's call of f, by its `right`: "Error in f(init, x[[i]]) : x", "Calls: Reduce -> f"; from the right
# f(x[[i]], init))
REDUCE_CALL = {right: Lang(sym("f"), [(None, sym("init")), (None, Lang(sym("[["), [(None, sym("x")), (None, sym("i"))]))]
                           [::-1 if right else 1]) for right in (False, True)}
# (the arguments these and apply's FUN(newX[, i], ...) write, which cbind(), rbind() and data.frame() label by; mapply
# writes dots[[1L]][[2L]] for the second element of its first vector, R 4.5.3)
FUN_ARGS = (FUN_CALL.args[0][1],)
APPLY_ARGS = (Lang(sym("["), [(None, sym("newX")), (None, MISSING), (None, sym("i"))]),)
# (the frames each of these closures of R's adds on the "Calls:" line, outermost first, R 4.5.3: "sapply -> lapply
# -> FUN", "vapply -> FUN", "Map -> mapply -> <Anonymous>", "do.call -> f")
FRAMES = {"lapply": ("lapply",), "sapply": ("sapply", "lapply"), "vapply": ("vapply",), "Map": ("Map", "mapply"),
          "mapply": ("mapply",), "do.call": ("do.call",), "Reduce": ("Reduce",)}


def _data(value, caller):
    if value is NULL:
        return RList([])
    if not isinstance(value, (RVector, RList)) or value.attrs and set(value.attrs) - {"names"}:
        raise NotSupported("%s on this kind of input" % caller)
    return value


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


def _flag(args, name, default, call):
    return _condition(args[name], call) if name in args else default


def _invoke(target, args, extra=(), shown=None, written=()):
    return Callback.call(target, [*args, *extra], shown, written=written)


def _framed(call, name, steps):
    """name's Callback: what its steps evaluate runs under call's frame and its frames (FRAMES), as R's closure.
    steps: a function of the Callback, giving its steps, which may change its frames as R's closure goes on."""
    callback = Callback(None, preserve_visibility=name == "do.call", frame_call=call, frame_names=FRAMES[name])
    callback.steps = steps(callback)
    return callback


def _in_isfalse(callback, value, arg):
    """value, forced as R's closure forces it in !isFALSE(arg), after its own call of lapply or the function has
    returned: under its own frame and isFALSE's (R 4.5.3: sapply(1, function(i) i, simplify = stop("x")) is
    "Error in isFALSE(simplify) : x", "Calls: sapply -> isFALSE"; s <- sapply is "Calls: s -> isFALSE")."""
    call, names = callback.frame_call, callback.frame_names
    callback.frame_call = Lang(sym("isFALSE"), [(None, sym(arg))])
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
    # Deferred arguments are invisible to Session._apply's eager table scan.
    # No callback builtin is admitted for tables until its oracle checks land.
    if (isinstance(value, RVector) and value.attrs and "dim" in value.attrs and "class" in value.attrs
            and "table" in value.attrs["class"].data):
        raise NotSupported("%s() of a table" % call.fn.name)
    return value


def _target(sess, value, call):
    value = yield from _force(value, call)
    if isinstance(value, RVector) and value.type == "character" and len(value) == 1 and value.data[0] is not None:
        name, frame = value.data[0], sess.frame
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
            if owner is None:
                break
            frame = owner.parent
        target = sess.attached_function(name)
        if target is not None:
            return target
        if name != "ifelse":
            sess.function(name, Lang(sym("match.fun"), [(None, sym("FUN"))]))
        return RBuiltin(name)
    return sess.callback_function(value, call)


def _scalar_names(result, names):
    if any(names_of(v) is not None for v in result.data):
        with mem.reserve(len(result), "character"):
            combined = []
            for i, v in enumerate(result.data):
                parent = names.data[i] if names is not None else ""
                own = names_of(v).data[0] if names_of(v) is not None else ""
                if parent is None and own == "":
                    combined.append(None)
                    continue
                parent = "NA" if parent is None else parent
                own = "NA" if own is None else own
                combined.append(f"{parent}.{own}" if parent and own else own or parent)
            return chr_(combined)
    return names


def _simplify(result, scalar_names=True):
    from .base import coerce_elt
    n = len(result)
    if not n:
        return result
    first = result.data[0]
    if not isinstance(first, (RVector, RList)):
        return result
    width = len(first)
    if not width or any(not isinstance(v, (RVector, RList)) or len(v) != width for v in result.data):
        return result
    if any(v.attrs and set(v.attrs) != {"names"} for v in result.data):
        raise NotSupported("simplifying callback results with attributes other than names")
    names = names_of(result)
    if any(isinstance(v, RList) for v in result.data):
        if width != 1 or not all(isinstance(v, RList) for v in result.data):
            raise NotSupported("simplifying these list results")
        if scalar_names:
            names = _scalar_names(result, names)
        with mem.reserve(n, "list"):
            return RList([v.data[0] for v in result.data], _names(names))
    out_type = max((v.type for v in result.data), key=RANK.__getitem__)
    with mem.reserve(n * width, out_type):
        data = [coerce_elt(item, v.type, out_type) for v in result.data for item in v.data]
        if width == 1:
            if scalar_names:
                names = _scalar_names(result, names)
            return RVector(out_type, data, _names(names))
        from .mat import _make
        return _make(out_type, data, width, n, names_of(first), names)


def _simplify_apply(result):
    """apply()'s own simplification, which isn't sapply()'s (R 4.5.3, rill-tests/apply/test_2.R).  A list as
    the first result keeps every result as it is, whatever the others are: apply(matrix(1:2, 2), 1, function(r)
    list(s = sum(r))) is a list of two lists.  Results all of length 0 are combined, without names: NULL for NULLs,
    integer(0) for a NULL and an integer(0).  An atomic first result with lists of length 1 after it gives up the
    lists: 5 and list(s = 1) are list(5, 1)."""
    first = result.data[0]
    if isinstance(first, RList):
        return result
    if any(isinstance(v, Lang) for v in result.data):
        # (a call has a length of its own, its function and arguments: 1:3 and quote(a + b) make a list matrix, 5 and
        # quote(a + b), of different lengths, stay as they are)
        sizes = {1 + len(v.args) if isinstance(v, Lang) else len(v) if isinstance(v, (RVector, RList)) else 1
                 for v in result.data}
        if len(sizes) == 1 and isinstance(first, RVector) and len(first) > 1:
            raise NotSupported("simplifying these list results")
        return result
    if all(v is NULL or isinstance(v, (RVector, RList)) and not len(v) for v in result.data):
        if any(isinstance(v, RList) for v in result.data):
            return RList([])
        kinds = [v for v in result.data if v is not NULL]
        if any(v.attrs and set(v.attrs) != {"names"} for v in kinds):
            raise NotSupported("simplifying callback results with attributes other than names")
        return RVector(max((v.type for v in kinds), key=RANK.__getitem__), []) if kinds else NULL
    if isinstance(first, RVector) and len(first) == 1 and any(isinstance(v, RList) for v in result.data) and all(
            isinstance(v, (RVector, RList)) and len(v) == 1 and not (v.attrs and set(v.attrs) != {"names"})
            for v in result.data):
        with mem.reserve(len(result), "list"):
            return RList([v.data[0] if isinstance(v, RList) else RVector(v.type, v.data) for v in result.data],
                         _names(names_of(result)))
    return _simplify(result, scalar_names=False)


def _iterate(sess, call, args, name, callback=None):
    options = {"lapply": (), "sapply": ("simplify", "USE.NAMES"), "vapply": ("FUN.VALUE", "USE.NAMES")}
    vals, extra = _args(args, ("X", "FUN", *options[name]))
    target = yield from _target(sess, vals["FUN"], call)
    x = _data((yield from _force(vals["X"], call)), name)
    n = len(x)
    names = names_of(x)
    if name == "vapply":
        template = yield from _force(vals["FUN.VALUE"], call)
        use_names = _condition((yield from _force(vals["USE.NAMES"], call)), call) if "USE.NAMES" in vals else True
        if not use_names:
            names = None
        elif names is None and isinstance(x, RVector) and x.type == "character":
            names = x
        return (yield from _typed(sess, call, template, target, x, names, extra, use_names))
    with mem.reserve(n, "list"):
        data = []
        if name == "sapply" and isinstance(target, RBuiltin) and target.name == "warning":
            callback.frame_call = Lang(sym("lapply"), [("X", sym("X")), ("FUN", sym("FUN")), (None, sym("..."))])
        for i in range(n):
            data.append((yield _invoke(target, [(None, _element(x, i))], extra, FUN_CALL, FUN_ARGS)))
        if name == "sapply":
            # (lapply has returned: what sapply forces now is under its own frame alone, R 4.5.3: sapply(1, function(i)
            # i, USE.NAMES = stop("x")) has no "Calls:" line)
            callback.frame_call, callback.frame_names = call, ("sapply",)
            use_names = _condition((yield from _force(vals["USE.NAMES"], call)), call) if "USE.NAMES" in vals else True
            if use_names and names is None and isinstance(x, RVector) and x.type == "character":
                names = x
            if "simplify" in vals:
                vals["simplify"] = yield from _in_isfalse(callback, vals["simplify"], "simplify")
        result = RList(data, _names(names))
        if name == "sapply" and _simplify_flag(vals, "simplify", call):
            return _simplify(result)
        return result


def _simplify_flag(vals, key, call):
    value = vals.get(key)
    return (value is None or isinstance(value, RVector) and value.type == "character" and (len(value.data) == 1 and list(value.data) == ["array"])
            or _condition(value, call))


def _typed(sess, call, template, target, x, names, extra, use_names):
    from .base import coerce_elt
    if not isinstance(template, RVector) or template.attrs and set(template.attrs) != {"names"}:
        raise NotSupported("vapply with this kind of FUN.VALUE")
    n, width, kind = len(x), len(template), template.type
    row_names = names_of(template) if use_names else None
    with mem.reserve(n * width, kind):
        out = []
        for i in range(n):
            v = yield _invoke(target, [(None, _element(x, i))], extra, FUN_CALL, FUN_ARGS)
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
        return _make(kind, out, width, n, row_names, names)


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
            if owner is None:
                break
            frame = owner.parent
        target = resolved or sess.attached_function(name) or RBuiltin(name)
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


def _multi(sess, call, args, map_only, callback=None):
    vals, rest = _args(args, ("f",) if map_only else ("FUN", "MoreArgs", "SIMPLIFY", "USE.NAMES"))
    name = "Map" if map_only else "mapply"
    target = yield from _target(sess, vals["f" if map_only else "FUN"], call)
    vectors = []
    for tag, v in rest:
        vectors.append((tag, _data((yield from _force(v, call)), name)))
    sizes = [len(v) for _, v in vectors]
    more = _data((yield from _force(vals.get("MoreArgs", NULL), call)), name)
    if not isinstance(more, RList):
        raise RError("argument 'MoreArgs' of 'mapply' is not a list or pairlist", call)
    if not sizes or not min(sizes):
        use_names = map_only or "USE.NAMES" not in vals or _condition((yield from _force(vals["USE.NAMES"], call)), call)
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
            yield from _in_isfalse(callback, vals["SIMPLIFY"], "SIMPLIFY")
        return RList([], _names(chr_([]))) if named else RList([])
    n = max(sizes)
    if any(n % k for k in sizes):
        sess.warn("longer argument not a multiple of length of shorter", call)
    first = vectors[0][1]
    names = None
    with mem.reserve(n, "list"):
        extra = _tagged(more, (yield from _na_tag_target(sess, target, sess.frame, "mapply()")) if _has_na_name(more) else False)
        data = []
        if map_only and isinstance(target, RBuiltin) and target.name == "warning":
            callback.frame_call = Lang(sym("mapply"), [("FUN", sym("f")), (None, sym("...")), ("SIMPLIFY", lgl([False]))])
        dots = [Lang(sym("[["), [(None, sym("dots")), (None, RVector("integer", [k + 1]))]) for k in range(len(vectors))]
        more_args = [v for _, v in extra]
        for i in range(n):
            arguments = [(tag, _element(v, i % k)) for (tag, v), k in zip(vectors, sizes)]
            written = [Lang(sym("[["), [(None, d), (None, RVector("integer", [i % k + 1]))]) for d, k in zip(dots, sizes)]
            data.append((yield _invoke(target, arguments, extra, written=written + more_args)))
        use_names = map_only or "USE.NAMES" not in vals or _condition((yield from _force(vals["USE.NAMES"], call)), call)
        if use_names:
            names = names_of(first)
            if names is None and isinstance(first, RVector) and first.type == "character":
                names = first
        if "SIMPLIFY" in vals:
            vals["SIMPLIFY"] = yield from _in_isfalse(callback, vals["SIMPLIFY"], "SIMPLIFY")
        if names is not None and len(names) != n:
            with mem.reserve(n, "character"):
                names = chr_(list(names.data) + [None] * (n - len(names)))
        result = RList(data, _names(names))
        return _simplify(result) if not map_only and _simplify_flag(vals, "SIMPLIFY", call) else result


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


def _quoted(v):
    """base::quote(v), as do.call(quote = TRUE) writes an argument: a vector as it deparses."""
    whole = v
    if isinstance(v, RVector) and v.data and (not v.attrs or set(v.attrs) == {"names"}):
        whole = vector_expr(v, (v.attrs or {}).get("names")) or v
    return Lang(Lang(sym("::"), [(None, sym("base")), (None, sym("quote"))]), [(None, whole)])


def _do_call(sess, call, vals):
    env = vals.get("envir")
    if env is not None and not isinstance(env, REnv):
        raise RError("'envir' must be an environment", call)
    if env is not None and env.frame is None and env is not GLOBAL_ENV:
        raise NotSupported("do.call() in a formula's non-global environment")
    what = vals["what"]
    arguments = vals["args"]
    if not isinstance(arguments, RList):
        raise RError("second argument must be a list", call)
    if isinstance(what, RVector) and what.type == "character" and len(what) == 1 and what.data[0] is not None:
        target = sym(what.data[0])
    elif not isinstance(what, (RClosure, RBuiltin)) and not (isinstance(what, RVector) and what.type == "character"
                                                             and len(what) == 1):
        # (R 4.5.3: lapply(list(1), do.call, list(1)) is "Error in FUN(X[[i]], ...) : 'what' must be a function or
        # character string", once args is a list)
        raise RError("'what' must be a function or character string", call)
    else:
        target = yield from _target(sess, what, call)
    quote = _flag(vals, "quote", False, call)
    if env is not None and not quote and any(_has_jump(v) for v in arguments.data):
        # (a break or next forced in envir must not reach a loop outside do.call; Rill can't scope that yet)
        raise NotSupported("break or next in do.call()'s arguments with an envir")
    with mem.reserve(len(arguments), "list"):
        keep = False
        if _has_na_name(arguments):
            keep = yield from _na_tag_target(sess, target, env.frame if env is not None else sess.frame, "do.call()")
        tagged = _tagged(arguments, keep)
        # (the values themselves are the call's arguments: do.call(data.frame, list(1:2)) has a column X1.2; with
        # quote = TRUE each is base::quote(1:2), R 4.5.3)
        invocation = Callback.call(target, tagged, values=not quote,
                                   written=[_quoted(v) if quote else v for _, v in tagged])
        if not quote:
            for i, (tag, v) in enumerate(tagged):
                if isinstance(v, (Lang, Sym)):
                    invocation.args[i] = tag, v
        return (yield invocation if env is None else Callback.in_environment(invocation, env))


def do_call(sess, call, args):
    return _framed(call, "do.call", lambda callback: _own_errors(call, "do.call", _do_call(sess, call, dict(args))))


def _reduce(sess, call, vals):
    target = yield from _target(sess, vals["f"], call)
    x = _data(vals["x"], "Reduce")
    right = _flag(vals, "right", False, call)
    accumulate = _flag(vals, "accumulate", False, call)
    if not len(x):
        return vals.get("init", NULL)
    positions = iter(range(len(x) - 1, -1, -1) if right else range(len(x)))
    written = [e for _, e in REDUCE_CALL[right].args]
    total = vals["init"] if "init" in vals else _element(x, next(positions))
    with mem.reserve(len(x) + ("init" in vals) if accumulate else 0, "list"):
        totals = [total] if accumulate else None
        for i in positions:
            part = _element(x, i)
            values = (part, total) if right else (total, part)
            total = yield _invoke(target, [(None, v) for v in values], (), REDUCE_CALL[right], written)
            if totals is not None:
                totals.append(total)
        if totals is None:
            return total
        if right:
            totals.reverse()
        result = RList(totals)
        if all(isinstance(v, (RVector, RList)) and len(v) == 1 for v in totals):
            if all(isinstance(v, RVector) for v in totals):
                return _simplify(result)
            named = any(names_of(v) is not None for v in totals)
            with mem.reserve(len(totals) if named else 0, "character"):
                names = chr_([names_of(v).data[0] if names_of(v) is not None else "" for v in totals]) if named else None
                parts = []
                for v in totals:
                    if isinstance(v, RList):
                        parts.append(v.data[0])
                    else:
                        # Flattened atomic scalars lose all attributes, not
                        # just names; a list element itself is still shared.
                        parts.append(RVector(v.type, v.data))
                return RList(parts, _names(names))
        return result


def Reduce(sess, call, args):
    return _framed(call, "Reduce", lambda callback: _reduce(sess, call, dict(args)))


def _filter(sess, call, vals):
    target = yield from _target(sess, vals["f"], call)
    x = vals["x"]
    values = _data(x, "Filter")
    if x is NULL:
        return NULL
    names = names_of(values)
    kind = values.type
    with mem.reserve(len(values), kind, (len(values), "character") if names is not None else (0, "list")):
        selected, kept_names = [], []
        for i in range(len(values)):
            keep = yield _invoke(target, [(None, _element(values, i))], written=FUN_ARGS)
            if (isinstance(keep, RVector) and keep.type in ("logical", "integer", "double") and len(keep) == 1
                    and (keep.data[0] is None or keep.data[0] != keep.data[0])):
                continue
            if _condition(keep, call):
                selected.append(values.data[i])
                if names is not None:
                    kept_names.append(names.data[i])
        attrs = _names(chr_(kept_names) if names is not None else None)
        return RList(selected, attrs) if isinstance(values, RList) else RVector(kind, selected, attrs)


def Filter(sess, call, args):
    return Callback(_filter(sess, call, dict(args)))


def _apply(sess, call, vals, extra):
    from .mat import _make, dimnames, dims
    target = yield from _target(sess, vals["FUN"], call)
    if "simplify" in vals:
        vals["simplify"] = yield from _force(vals["simplify"], call)
    x, margin = (yield from _force(vals["X"], call)), (yield from _force(vals["MARGIN"], call))
    shape = dims(x)
    if shape is None:
        if isinstance(x, RList) or isinstance(x, RVector) and x.attrs and "dim" in x.attrs:
            raise NotSupported("apply on this kind of array")
        raise RError("dim(X) must have a positive length", call)
    if (not isinstance(margin, RVector) or margin.type not in ("integer", "double") or not margin.data or
            any(m not in (1, 2) for m in margin.data) or len(set(margin.data)) != len(margin.data)):
        raise NotSupported("apply with this MARGIN")
    if not all(shape):
        raise NotSupported("apply on a zero-extent matrix")
    rn, cn = dimnames(x)
    rows, cols = shape
    if len(margin) == 2:
        transpose = margin.data[0] == 2
        n, width, names = rows * cols, 1, None
    else:
        by_rows = margin.data[0] == 1
        n, width = (rows, cols) if by_rows else (cols, rows)
        names, slice_names = (rn, cn) if by_rows else (cn, rn)
    with mem.reserve(n, "list", (width, x.type)):
        out = []
        for i in range(n):
            if len(margin) == 2:
                j = i // cols + (i % cols) * rows if transpose else i
                part = _element(x, j)
            else:
                indices = range(i, i + rows * cols, rows) if by_rows else range(i * rows, (i + 1) * rows)
                part = RVector(x.type, [x.data[j] for j in indices], _names(slice_names))
            out.append((yield _invoke(target, [(None, part)], extra, written=APPLY_ARGS)))
        setting = vals.get("simplify")
        simplified = setting is None or isinstance(setting, RVector) and setting.type == "logical" and (len(setting.data) == 1 and list(setting.data) == [True])
        result = RList(out, _names(names))
        if simplified:
            result = _simplify_apply(result)
            if result is NULL or not len(result):
                # (nothing is left for the dimensions of x: apply(m, 1:2, function(e) NULL) is NULL too)
                return result
        if len(margin) == 2:
            # (x's dimnames are kept even when both parts are NULL, R 4.5.3: apply(matrix(1:4, 2, dimnames =
            # list(NULL)), c(1, 2), f) has dimnames list(NULL, NULL))
            keep = "dimnames" in x.attrs
            if len(result) != n or dims(result):
                raise NotSupported("apply across both margins with non-scalar callback results")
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


def apply(sess, call, args):
    vals, extra = _args(args, ("X", "MARGIN", "FUN", "simplify"))
    return Callback(_apply(sess, call, vals, extra), frame_call=call, frame_names=())


def ifelse(sess, call):
    from .base import coerce_elt
    sig = Closure("test", "yes", "no")
    args = sess._expand_dots(call.args)
    plan = match(Lang(call.fn, args), sig, "ifelse")
    vals = {formal: value for (_, value), formal in zip(args, plan)}
    if vals.get("test", MISSING) is MISSING:
        raise RError('argument "test" is missing, with no default', call)
    test = yield vals["test"]
    if test is NULL:
        return lgl([])
    if not isinstance(test, RVector) or test.type not in ("logical", "integer", "double"):
        raise NotSupported("ifelse with this kind of test")
    if has_class(test, "Date"):
        # (ifelse negates the test, and Ops.Date has no unary !: R 4.5.3)
        from .dates import _method
        raise _method(Lang(sym("Ops.Date"), [(None, sym("test"))]), "Ops.Date",
                      'unary ! not defined for "Date" objects', "ifelse", "which", "Ops.Date")
    if has_class(test, "difftime"):
        # (R 4.5.3: Ops.difftime has no unary ! either)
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
            if value is NULL:
                value = lgl([])
            if not isinstance(value, RVector):
                raise NotSupported("ifelse with a non-atomic branch")
            used[which] = value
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
