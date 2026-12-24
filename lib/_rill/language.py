"""Rill's language objects: substitute, deparse, bquote, expression, alist, parse(text =), as.name, call, as.call, body,
formals, args, mode and the is.* tests; and what the ordinary builtins ([[, $, names, length, as.list, c, ==, paste)
do with a symbol, a call, an expression vector or a pairlist (adapt, called by Session._apply), as R 4.5.3 gives them
(rill-tests/lang/), fitted black-box from its documentation and observed output only.

A call is values.Lang, its parts in items(): the function, then the arguments under their names, as as.list() has
them.  The empty symbol (a formal without a default, an empty argument) is MISSING.  Every walk of an expression keeps
its own stack: a tree can be thousands of calls deep."""

from . import fmt, mem
from .eval import (EMPTY_DOT, PLAIN, UNFORCED, Callback, EnvFrame, LazyArg, NotSupported, Piped, PipedCall, RError, _dot_index, _Literal, _Promise,
                   plain_error)
from .parse import CONTEXT_LINE_BYTES, ParseError, Parser
from .values import (EMPTY_ENV, MISSING, NULL, UNKNOWN_FIELD, BareFormals, Formals, Lang, RBuiltin, RClosure, REnv, RExpr, RList, RPairlist, RVector,
                     Sym, TaggedCall, check_name, chr_, int_, lgl, sym, user_marked, written_args)

# the functions in whose arguments deparse keeps an if on one line inside braces (R 4.5.3, each tried:
# rill-tests/lang/test_7.R, deparse-if-in-braces-*)
ONE_LINE = frozenset("""!= $ %% & && * + - ...elt ...length ...names .C .Call .Call.graphics .External .External.graphics .External2
.Fortran .Primitive .cache_class .class2 .isMethodsDispatchOn .primTrace .primUntrace .subset .subset2 / : :: ::: <
<= == > >= @ Arg Conj Exec Im Mod Re Tailcall UseMethod ^ abs acos acosh all any anyNA as.call as.character
as.complex as.double as.environment as.integer as.logical as.numeric as.raw asin asinh atan atanh attr attr<-
attributes attributes<- baseenv break browser c call ceiling class class<- cos cosh cospi crossprod cummax cummin
cumprod cumsum declare digamma dim dim<- dimnames dimnames<- emptyenv enc2native enc2utf8 environment<- exp expm1
expression floor forceAndCall gamma gc.time globalenv interactive invisible is.array is.atomic is.call is.character
is.complex is.double is.environment is.expression is.finite is.function is.infinite is.integer is.language is.list
is.logical is.matrix is.na is.name is.nan is.null is.numeric is.object is.pairlist is.raw is.recursive is.single
is.symbol isS4 lazyLoadDBfetch length length<- levels<- lgamma list log log10 log1p log2 max min missing names
names<- nargs next nzchar oldClass oldClass<- on.exit pos.to.env proc.time prod quote range rep retracemem return
round seq.int seq_along seq_len sign signif sin sinh sinpi sqrt standardGeneric storage.mode<- substitute sum switch
tan tanh tanpi tcrossprod tracemem trigamma trunc unCfillPOSIXlt unclass untracemem xtfrm | || ~""".split())

SLOT = mem.ELEMENT_BYTES["list"]
CONTAINERS = (Lang, RExpr, RPairlist)
DOTS, FUNCTION = sym("..."), sym("function")


def _arg(args, formal, default=None):
    for name, v in args:
        if name == formal:
            return v
    return default


def _flag(v, what):
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None:
        return v.data[0]
    raise NotSupported("%s = other than TRUE or FALSE" % what)


def _whole(v, what):
    if isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1:
        e = v.data[0]
        if e is not None and e == e and abs(e) < 2 ** 31 and e == int(e):
            return int(e)
    raise NotSupported("%s = other than one whole number" % what)


def _parts_of(names, data):
    return list(zip([n or None for n in names.data] if names is not None else [None] * len(data), data))


def _named_list(parts, make=RList):
    names = {"names": chr_([n or "" for n, _ in parts])} if any(n for n, _ in parts) else None
    return make([v for _, v in parts], names)


# ---------------------------------------------------------------- calls as lists

def pairlist(formals):
    """A function's formals as R's pairlist, NULL for none."""
    if not formals.items:
        return NULL
    with mem.hold(2 * SLOT * len(formals.items), len(formals.items)):
        return RPairlist([d for _, d in formals.items], {"names": chr_([n for n, _ in formals.items])})


def _literal(v):
    """Whether call v is a function literal, with formals: its fourth part is its source reference, which Rscript
    leaves NULL."""
    return len(v.args) == 2 and type(v.args[0][1]) is Formals


def _count(v):
    """The number of items(v)."""
    return len(v.args) + (2 if _literal(v) else 1) if isinstance(v, Lang) else len(v.data)


def _pairs(n, lists=4):
    """A reservation for n parts as (name, value) pairs, and the lists of them, of their values and of their names
    made on the way."""
    return mem.hold((mem.PAIR_BYTES + (1 + lists) * SLOT) * n, n)


def _room(x, n):
    """A reservation for n places of an object of x's kind that are filled and put together again: a call's are pairs."""
    return _pairs(n, 8) if isinstance(x, Lang) else mem.hold(8 * SLOT * n, n)


def _length_of(v):
    return len(v.data) if isinstance(v, (RVector, RList, RExpr)) else 0


def items(v):
    """A call's parts, or an expression's or pairlist's elements, as a list."""
    if not isinstance(v, Lang):
        return RList(v.data, v.attrs)
    n = _count(v)
    # (the values, their names, and a copy of either as it is made or taken)
    with mem.hold(4 * n * SLOT, n):
        data = [v.fn] + [pairlist(a) if isinstance(a, Formals) else a for _, a in v.args]
        names = [getattr(v, "fn_tag", None) or ""] + [tag or "" for tag, _ in v.args]
        if _literal(v):
            data.append(NULL)
            names.append("")
        return RList(data, {"names": chr_(names)} if any(names) else None)


def call_of(lst, attrs=None):
    """The call whose parts are lst's elements; NULL for none."""
    if not lst.data:
        return NULL
    parts = _parts_of(lst.attrs.get("names") if lst.attrs else None, lst.data)
    fn, args = parts[0][1], parts[1:]
    if fn is sym("function") and len(args) >= 2 and (args[0][1] is NULL or isinstance(args[0][1], RPairlist)):
        f = args[0][1]
        if f is not NULL and (not f.attrs or "names" not in f.attrs or not all(f.attrs["names"].data)):
            # (an error where it is evaluated, R 4.5.3)
            return _call(parts, attrs)
        if len(args) == 3 and args[2][0] is None and args[2][1] is NULL:
            args = args[:2]
            kind = Formals
        else:
            kind = BareFormals if len(args) == 2 else Formals
        args = [(args[0][0], kind([] if f is NULL else list(zip(f.attrs["names"].data, f.data))))] + args[1:]
    return _call([(parts[0][0], fn)] + args, attrs)


def _call(parts, attrs):
    tag, fn = parts[0]
    return Lang(fn, parts[1:], attrs) if tag is None else TaggedCall(fn, parts[1:], attrs, tag)


def _check_names(names, call):
    """The names of a call's arguments or a pairlist's elements are symbols, whose length has a limit (R 4.5.3:
    rill-tests/lang/test_25.R)."""
    if any(n is not None and len(n) > 2500 for n in names):
        for n in names:
            check_name(n or "", call)


def like(x, lst):
    """lst as x's kind."""
    if isinstance(x, RPairlist) and not lst.data:
        return NULL
    return call_of(lst, x.attrs) if isinstance(x, Lang) else type(x)(lst.data, lst.attrs)


# ---------------------------------------------------------------- rewriting

_DESCEND = object()


def rewrite(root, leaf, splice):
    """root with each node replaced by leaf(node), or its parts rewritten where that is _DESCEND; splice(node) gives
    the (name, value) arguments to put in place of one, or None."""
    done = leaf(root)
    if done is not _DESCEND:
        return done
    stack = [(None, root, iter(_children(root)), [])]
    while True:
        tag0, node, rest, out = stack[-1]
        for tag, v in rest:
            many = splice(v)
            if many is not None:
                if isinstance(node, Lang) and node.fn is FUNCTION and len(many) != 1:
                    raise NotSupported("a function's body replaced by other than one expression")
                out.extend(many)
                continue
            r = leaf(v)
            if r is _DESCEND:
                stack.append((tag, v, iter(_children(v)), []))
                break
            out.append((tag, r))
        else:
            stack.pop()
            if isinstance(node, Formals):
                made = type(node)(out)
            elif node.fn is DOTS and splice(DOTS) is not None:
                # (what was a call of ... is no call: substitute(...()) is a pairlist of the arguments, R 4.5.3)
                made = _named_list(out, RPairlist) if out else NULL
            else:
                made = _call(out, node.attrs)
            if not stack:
                return made
            stack[-1][3].append((tag0, made))


def _children(node):
    return node.items if isinstance(node, Formals) else [(getattr(node, "fn_tag", None), node.fn)] + node.args


def _size(e):
    """The parts of e, counted before a rewrite builds as many."""
    return _sizes(e)[0]


def _sizes(e):
    """The parts of e, and how many of them are ..., which substitute() splices arguments for."""
    n, places, stack = 0, 0, [e]
    while stack:
        v = stack.pop()
        n += 1
        if not n & 0xFFFFF:
            # (a small call that shares its parts can be larger written out than any memory holds)
            with mem.reserve(n, "character"):
                pass
        if isinstance(v, (Lang, Formals)):
            stack.extend(a for _, a in _children(v))
        elif v is DOTS:
            places += 1
    return n, places


# ---------------------------------------------------------------- substitute and bquote

def written(e):
    """The expression an argument was written as: through ... it is a promise of the caller's own expression."""
    while True:
        if isinstance(e, (LazyArg, _Promise)):
            e = e.expr
        elif isinstance(e, _Literal):
            if e.written is None:
                raise NotSupported("the expression of an argument a builtin passed")
            return e.written
        elif isinstance(e, Piped):
            return e.written
        elif type(e) is PipedCall:
            if e.shown is None:
                raise NotSupported("substitute() of a %>% to a function in parentheses")
            return e.shown
        else:
            return MISSING if e is EMPTY_DOT else e


def _scope(sess, env, call):
    """substitute()'s bindings (None at top level, where nothing is replaced) and the ... it splices, if any."""
    from .envs import _bindings, _current, _frame
    if env is None:
        frame = _current(sess, "substitute()")
    elif isinstance(env, RList):
        names = env.attrs.get("names") if env.attrs else None
        out = {}
        for n, v in zip(names.data if names is not None else (), env.data):
            if n:
                out.setdefault(n, v)
        return out, None
    elif env is NULL:
        return {}, None
    elif isinstance(env, REnv):
        frame = _frame(sess, env, call, "substitute()")
    else:
        raise RError("invalid environment specified", call)
    if frame is None:
        return None, None
    return _bindings(sess, frame, "substitute()"), frame.dots


def substitute(sess, call, args):
    """substitute(expr, env): expr with each name bound in env replaced: by a promise's expression, forced or not, or
    by an ordinary variable's value."""
    expr = _arg(args, "expr")
    asked = written_args(call)
    if any(isinstance(a, Sym) and a.name == "..." for _, a in asked):
        # (substitute(...) is the first of them, R 4.5.3)
        if len(asked) > 1:
            raise NotSupported("substitute() with ... among other arguments")
        return written(args[0][1]) if args else NULL
    if expr is None:
        return MISSING
    env = _arg(args, "env")
    if isinstance(env, LazyArg):
        return Callback(_substitute_in(sess, call, written(expr), env), jump_call=call)
    return _substitute(sess, call, written(expr), env)


def _substitute_in(sess, call, expr, env):
    env = yield env.expr
    return _substitute(sess, call, expr, env)


def _substitute(sess, call, expr, env):
    bindings, dots = _scope(sess, env, call)
    if bindings is None:
        return expr

    def leaf(v):
        # (a function's formals stay as written, R 4.5.3: substitute(function(z = x) x) of x = a is function(z = x) a)
        if isinstance(v, Lang):
            return _DESCEND
        if isinstance(v, Sym) and v.name in bindings:
            b = bindings[v.name]
            return written(b) if isinstance(b, _Promise) else b
        return v

    spliced = []

    def splice(v):
        if v is DOTS:
            if "..." in bindings:
                # (a ... that isn't a function's own, R 4.5.3)
                b = bindings["..."]
                if b is not NULL and b is not MISSING:
                    raise RError("'...' used in an incorrect context")
                return []
            if dots is not None:
                # (each place takes the same pairs)
                if not spliced:
                    spliced.append([(tag, written(a)) for tag, a in dots])
                return spliced[0]
        return None
    if isinstance(expr, Sym) or not isinstance(expr, Lang):
        return leaf(expr)
    size, places = _sizes(expr)
    more = len(dots) if places and dots else 0
    # (the arguments' pairs once, and at each place of ... a slot for every one in the new call's parts, which grow by
    # an eighth at a time, and in its arguments)
    slots = 3 * places * more
    with mem.hold(mem.ELEMENT_BYTES["character"] * size + SLOT * slots + mem.PAIR_BYTES * more, size + places * more):
        return rewrite(expr, leaf, splice)


def _dotted(v, name):
    return isinstance(v, Lang) and isinstance(v.fn, Sym) and v.fn.name == name


def bquote(sess, call, args):
    return Callback(_bquote(sess, call, args))


def _inner(f, *args):
    """f(*args), whose error of its own R's header names a call inside bquote() for."""
    try:
        return f(*args)
    except RError as err:
        if err.call is None:
            raise
        raise plain_error(err.message)


def _bquote_env(sess, where, call):
    """The environment bquote(where =) is, and its frames where nothing is past them.  A list's has the list's elements
    only, a repeated name's last one: neither a variable nor a function from outside is found (R 4.5.3)."""
    from .envs import _current, _env, _frame, as_environment
    from .searchpath import position
    if isinstance(where, REnv):
        env = _env(_frame(sess, where, call, "bquote()"))
    elif isinstance(where, RPairlist):
        raise plain_error("invalid object for 'as.environment'")
    elif isinstance(where, RList):
        if where.attrs and "names" in where.attrs and "" in where.attrs["names"].data:
            raise plain_error("attempt to use zero-length variable name")
        env = _inner(as_environment, sess, call, [(None, where)])
        sess.note_bindings(env.frame.bindings)
    elif isinstance(where, RVector) and where.type in ("integer", "double") and len(where.data) == 1 and \
            where.data[0] is not None and -2 < where.data[0] <= -1:
        env = _env(_current(sess, "bquote()"))
    else:
        env = _inner(position, sess, where, call, "as.environment()")
        if not isinstance(env, REnv):
            raise NotSupported("bquote(where =) of several positions")
    frames, f = [], env.frame
    while isinstance(f, EnvFrame) and f.past is None:
        frames.append(f.bindings)
        f = f.parent
    return env, frames if f is EMPTY_ENV.frame else None


def _closed(e, env, frames):
    """The step evaluating e in env, past whose frames there is nothing; R's error for a name none of them has."""
    from .withdata import PRIMITIVES

    def find(name, function=False):
        for b in frames:
            if function and isinstance(b.get(name), _Promise):
                raise NotSupported("bquote(where =) with a function not evaluated yet")
            if name in b and not (function and not isinstance(b[name], (RClosure, RBuiltin))):
                return b[name]
        return None

    def head(e):
        while isinstance(e.fn, Lang):
            e = e.fn
        return e
    if isinstance(e, Sym):
        if _dot_index(e.name) is not None:
            raise RError("%s used in an incorrect context, no ... to look in" % e.name)
        if e is not DOTS and find(e.name) is None:
            raise plain_error("object '%s' not found" % e.name)
    elif isinstance(e, Lang):
        inner = head(e)
        if isinstance(inner.fn, Sym) and find(inner.fn.name, True) is None:
            raise RError('could not find function "%s"' % inner.fn.name, inner)
        # (an argument is evaluated only if the function asks for it: one that needs what isn't there is refused)
        stack = [e]
        while stack:
            v = stack.pop()
            if isinstance(v, Lang):
                f = find(v.fn.name, True) if isinstance(v.fn, Sym) else None
                if not isinstance(f, RClosure) and not (isinstance(f, RBuiltin) and f.name in PRIMITIVES):
                    raise NotSupported("bquote(where = a list) of this call")
                stack.extend(a for _, a in v.args)
            elif isinstance(v, Sym) and find(v.name) is None:
                raise NotSupported("bquote(where = a list) of a call with a name the list doesn't have")
    frame = EnvFrame(None, None)
    frame.bindings = {n: v for b in reversed(frames) for n, v in b.items()} if len(frames) != 1 else frames[0]
    return Callback.in_environment(e, REnv(frame), returns=True)


def _bquote(sess, call, args):
    """bquote(expr, where, splice): expr with each .(x) replaced by x's value, and with splice = TRUE each ..(x) by the
    elements of x's.  Each is evaluated where it stands, one expression in two places twice; of a call's parts the
    ..(x) come first, then the others in order (R 4.5.3, rill-tests/lang/test_10.R)."""
    from .envs import _current, _env
    expr = _arg(args, "expr")
    if expr is None:
        raise RError('argument "expr" is missing, with no default', call)
    expr = written(expr)
    where, splice = _arg(args, "where"), _arg(args, "splice")
    if where is None:
        env, frames = _env(_current(sess, "bquote()")), None
    else:
        env, frames = _bquote_env(sess, (yield where.expr), call)
    splice = splice is not None and _flag((yield splice.expr), "bquote(splice =)")
    held = mem.Held()

    def value(v):
        if not v.args:
            raise plain_error("subscript out of bounds")
        e = v.args[0][1]
        if e is MISSING:
            raise NotSupported("bquote() of %s() of an empty argument" % v.fn.name)
        return Callback.in_environment(e, env, returns=True) if frames is None else _closed(e, env, frames)

    def opened(tag, node):
        """The entry of the walk for node's parts, with the spliced ones."""
        parts, many = _children(node), {}
        if splice:
            for k, (_, v) in enumerate(parts):
                if _dotted(v, ".."):
                    if isinstance(node, Formals):
                        raise plain_error("can only splice inside a call")
                    got = yield value(v)
                    if not isinstance(got, (RVector, RList, RExpr)) or isinstance(got, RPairlist) or \
                            set(got.attrs or ()) - {"names"}:
                        raise plain_error("can only splice vectors")
                    # (its elements, and their places in the call's parts and its arguments)
                    n = len(got.data)
                    held.add(mem.hold(_element_bytes(got) + 4 * n * SLOT, n))
                    many[k] = _elements(got)
                    for j in _na_names(got, 0):
                        # (an argument's name is never NA, R 4.5.3: rill-tests/lang/test_21.R na-names-spliced)
                        many[k][j] = ("NA", many[k][j][1])
            if many and node.fn is FUNCTION and any(len(m) != 1 for m in many.values()):
                raise NotSupported("a function's body replaced by other than one expression")
        return tag, node, enumerate(parts), many, []

    if splice and _dotted(expr, ".."):
        raise plain_error("can only splice inside a call")
    with held:
        # (checked before anything is evaluated, and held with what is spliced until the end)
        size = _size(expr)
        held.add(mem.hold(mem.ELEMENT_BYTES["character"] * size, size))
        if _dotted(expr, "."):
            made = yield value(expr)
        elif not isinstance(expr, (Lang, Formals)):
            made = expr
        else:
            stack = [(yield from opened(None, expr))]
            while stack:
                tag0, node, rest, many, out = stack[-1]
                for k, (tag, v) in rest:
                    if k in many:
                        out.extend(many[k])
                    elif _dotted(v, "."):
                        out.append((tag, (yield value(v))))
                    elif isinstance(v, (Lang, Formals)):
                        stack.append((yield from opened(tag, v)))
                        break
                    else:
                        out.append((tag, v))
                else:
                    stack.pop()
                    if not out and isinstance(node, Lang):
                        raise plain_error("invalid length 0 argument")
                    made = Formals(out) if isinstance(node, Formals) else _call(out, node.attrs)
                    if stack:
                        stack[-1][4].append((tag0, made))
    sess.visible = True
    return made


def _element_bytes(v):
    """What _elements(v) builds: a pair for each element, and an atomic vector's as values of their own."""
    if isinstance(v, RVector):
        return mem.PART_BYTES * len(v.data)
    return mem.PAIR_BYTES * (len(v.data) if isinstance(v, (RList, RExpr)) else 1)


def _na_names(v, start):
    """The places of v's NA names, which c() keeps, its elements put from start on."""
    names = v.attrs.get("names") if getattr(v, "attrs", None) and not isinstance(v, Lang) else None
    return [start + k for k, n in enumerate(names.data) if n is None] if names is not None else []


def elements(v):
    """A value's elements with their names, as c() and `[<-` take them."""
    n = len(v.data) if isinstance(v, (RVector, RList, RExpr)) else 1
    with mem.hold(_element_bytes(v) + n * SLOT, n):
        return _elements(v)


def _elements(v):
    """elements(), whose caller has reserved them."""
    if v is NULL:
        return []
    if isinstance(v, (RList, RExpr)):
        return _parts_of(v.attrs.get("names") if v.attrs else None, v.data)
    if isinstance(v, RVector) and (not v.attrs or set(v.attrs) == {"names"}):
        return _parts_of(v.attrs.get("names") if v.attrs else None, [RVector(v.type, [e]) for e in v.data])
    if isinstance(v, (Lang, Sym)):
        return [(None, v)]
    raise NotSupported("combining this kind of value with language objects")


# ---------------------------------------------------------------- deparse

def lines(sess, v, **how):
    """v's deparse as lines; refused where it holds a function of R's own, whose source Rill doesn't show."""
    return _lines(v, sess.options["scipen"], **how)


def _lines(v, scipen, **how):
    out = fmt.deparse_lines(v, scipen=scipen, **how)
    if any(fmt.UNSHOWN in s for s in out) and fmt.unshown(fmt.pieces(v, how.get("attributes", False))):
        raise NotSupported("deparsing one of R's own functions, or this kind of value")
    return out


_CONTROL = {"keepNA", "keepInteger", "niceNames", "showAttributes"}


def deparse(sess, call, args):
    """deparse(expr, width.cutoff = 60L, backtick, control, nlines = -1L)."""
    x = _arg(args, "expr")
    cutoff, most = 60, None
    w = _arg(args, "width.cutoff")
    if w is not None:
        if not (isinstance(w, RVector) and w.type in ("integer", "double", "logical") and w.data):
            raise NotSupported("deparse(width.cutoff =) of this kind")
        cutoff = w.data[0]
        if cutoff is None or cutoff != cutoff or not 20 <= cutoff <= 500:
            sess.warn("invalid 'cutoff' value for 'deparse', using default", call)
            cutoff = 60
        cutoff = int(cutoff)
    n = _arg(args, "nlines")
    if n is not None:
        most = _whole(n, "deparse(nlines)")
        most = most if most > 0 else None
    control = _arg(args, "control")
    if control is not None and not (isinstance(control, RVector) and control.type == "character"
                                    and set(control.data) == _CONTROL):
        raise NotSupported("deparse(control =)")
    backtick = _arg(args, "backtick")
    # (by default only a call's, an expression's or a function's names take backticks, R 4.5.3)
    backtick = isinstance(x, (Lang, RExpr, RClosure)) if backtick is None else _flag(backtick, "deparse(backtick)")
    return chr_(lines(sess, x, cutoff=cutoff, most=most, backtick=backtick, attributes=True))


def deparse1(sess, call, args):
    sep = _arg(args, "collapse", chr_([" "]))
    if not (isinstance(sep, RVector) and sep.type == "character" and len(sep.data) == 1 and sep.data[0] is not None):
        raise NotSupported("deparse1(collapse =) of this kind")
    rest = [(n, v) for n, v in args if n != "collapse"]
    if _arg(rest, "width.cutoff") is None:
        rest.append(("width.cutoff", int_([500])))
    text, sep = deparse(sess, call, rest).data, sep.data[0]
    with mem.hold(sum(mem.text_bytes(s) for s in text) + mem.text_bytes(sep) * len(text)):
        return chr_([sep.join(text)])


# ---------------------------------------------------------------- making calls and expressions

def _as_written(call):
    """A call's arguments as they are written, ... too."""
    return [(n, written(a) if isinstance(a, _Literal) else a) for n, a in call.args]


def expression(sess, call, args):
    return _named_list(_as_written(call), RExpr)


def alist(sess, call, args):
    return _named_list(_as_written(call))


def _named(name, call):
    check_name(name, call)
    return sym(name)


def _name_text(sess, kind, e):
    """A number as as.name() names it: with 7 significant digits, where as.character() has 15 (R 4.5.3,
    rill-tests/lang/test_9.R as-name-*).  Once digits or scipen has been set it is as whatever printed or formatted
    last left them (options(digits = 3); as.name(1/3) is 0.3333333, and 0.333 after a print()), which Rill doesn't
    keep: refused where that shows."""
    if kind in ("double", "complex") and sess.digits_set and not (
            kind == "double" and e == e and abs(e) < 1e5 and e == int(e) and sess.options["scipen"] == 0):
        raise NotSupported("as.name() of this number once options(digits =) or options(scipen =), or format()'s digits =, is set")
    if kind == "double":
        return fmt.format_real([e], 7, 0)[0].strip()
    if kind == "complex":
        return fmt.format_complex([e], fmt.Options(7, 0))[0]
    return element_text(kind, e)


def as_name(sess, call, args):
    x = args[0][1]
    if isinstance(x, Sym):
        return x
    if isinstance(x, (RExpr, Lang)):
        # (R 4.5.3, rill-tests/lang/ lang-as-name-of-call)
        raise RError("'%s' object cannot be coerced to type 'symbol'" % ("list" if isinstance(x, RExpr) else "language"), call)
    if isinstance(x, RVector):
        text = [None if e is None else _name_text(sess, x.type, e) for e in x.data[:1]]
        if not text:
            raise RError("invalid data of mode '%s' (too short)" % x.type, call)
        if text[0] == "":
            raise RError("attempt to use zero-length variable name", call)
        return _named("NA" if text[0] is None else text[0], call)
    raise NotSupported("%s() of this kind of value" % call.fn.name)


def make_call(sess, call, args):
    if not args:
        raise RError("'name' is missing", call)
    f = args[0][1]
    if not (isinstance(f, RVector) and f.type == "character" and len(f.data) == 1):
        raise RError("first argument must be a character string", call)
    if not f.data[0]:
        raise NotSupported("call() of an empty or NA name")
    return Lang(_named(f.data[0], call), [(n or None, v) for n, v in args[1:]])


def as_call(sess, call, args):
    x = args[0][1]
    if isinstance(x, Lang):
        if getattr(x, "fn_tag", None) is not None:
            # (off the call itself, so off every variable that has it: after y <- as.call(x), names(x) lacks it too,
            # R 4.5.3)
            x.fn_tag = None
        return x
    if not isinstance(x, (RList, RExpr)):
        if isinstance(x, RVector) and x.type == "character":
            # (R 4.5.3, lang-as-name-of-call)
            raise RError("as.call(<character>) not feasible; consider str2lang(<char.>)", call)
        raise RError("invalid argument list", call)
    if not x.data:
        raise RError("invalid length 0 argument", call)
    if x.attrs and set(x.attrs) != {"names"}:
        raise NotSupported("as.call() of a list with attributes other than names")
    names = x.attrs.get("names") if x.attrs else None
    with _pairs(len(x.data), 5):
        if names is not None:
            # (the function's own name goes, R 4.5.3)
            _check_names(names.data, call)
            x = RList(x.data, {"names": chr_([""] + ["NA" if n is None else n for n in names.data[1:]])})
        return call_of(x)


def as_expression(sess, call, args):
    """as.expression(x): a list's elements with their names; an atomic vector's without; NULL or a pairlist is one element (R
    4.5.3)."""
    x = args[0][1]
    if isinstance(x, RExpr):
        return x
    if x is NULL or isinstance(x, RPairlist):
        return RExpr([x])
    if isinstance(x, RVector) and not set(x.attrs or ()) - {"names"}:
        with mem.hold(_element_bytes(x) + len(x.data) * SLOT, len(x.data)):
            return RExpr([RVector(x.type, [e]) for e in x.data])
    if isinstance(x, RList) and x.attrs and "class" in x.attrs:
        from .frames import is_df
        if not is_df(x):
            # (R keeps the class on the expression)
            raise NotSupported("as.expression() of a list with a class")
    if not isinstance(x, (RList, Lang, Sym)):
        raise NotSupported("combining this kind of value with language objects")
    n = len(x.data) if isinstance(x, RList) else 1
    with _pairs(n):
        out = _named_list(_elements(x), RExpr)
        if isinstance(x, RList):
            unnamed = _na_names(x, 0)
            # (names that are all "" stay: as.expression(list(1, a = 2)[1]), R 4.5.3)
            if out.attrs is None and x.attrs and "names" in x.attrs:
                out.attrs = {"names": chr_([""] * n)}
            for k in unnamed:
                out.attrs["names"].data[k] = None
        return out


# ---------------------------------------------------------------- parse(text =)

# (R quotes the last 256 bytes read, at most 192 of each line, parse.CONTEXT_BYTES: more than this many are refused.
# rill-tests/lang/test_7.R, parse-error-long-line)
QUOTED = 250


class _TextParser(Parser):
    """The parser with the errors parse(text =) gives: the position, then the last two lines read, numbered, and a
    caret (R 4.5.3)."""

    def _placed(self, what, line, col, end):
        shown = self.src[:end].split("\n")
        last = len(shown)
        shown = shown[-2:]
        text = "\n".join(shown)
        if "\t" in text or len(text.encode("utf-8")) > QUOTED or len(text) > CONTEXT_LINE_BYTES and not text.isascii():
            raise NotSupported("showing this syntax error")
        text = ["<text>:%d:%d: %s" % (line, col, what)]
        text += ["%d: %s" % (last - len(shown) + 1 + k, s[:CONTEXT_LINE_BYTES]) for k, s in enumerate(shown)]
        prefix = len("%d: " % last) + col - (len(shown) - 1)
        return ParseError("\n".join(text) + "\n" + " " * prefix + "^")

    def ended(self, last=None):
        if self.toks[-1].ctx == '"':
            start = self.toks[-2].end if len(self.toks) > 1 else 0
            start += len(self.src[start:]) - len(self.src[start:].lstrip())
            if "\n" in self.src or self.src[start:start + 1] not in ("'", '"'):
                raise NotSupported("showing this syntax error")
            return self._placed("unexpected INCOMPLETE_STRING", 1, start + 1, len(self.src))
        if last is not None and (last.is_op("::") or last.is_op(":::")):
            return self._context_error("end of line", last.end)
        # (at the start of the line after the last)
        return self._placed("unexpected end of input", self.src.count("\n") + 2, 0, len(self.src))

    def unexpected(self, t):
        if t.kind == "EOF" and self.toks[self.i - 1].is_op("\\"):
            return self._context_error("end of line", len(self.src))
        if t.kind == "EOF" or t.kind == "ERROR" and t.error:
            return Parser.unexpected(self, t)
        line = self.src.count("\n", 0, t.start) + 1
        if t.is_op(">") and self.toks[self.i - 1].is_op("=") and self.toks[self.i - 1].end == t.start:
            if not self.src[t.end:].strip():
                return self.ended()
            # (?Syntax: => is a pipe's binding, which R has only when it is asked to)
            return ParseError("'=>' is disabled; set '_R_USE_PIPEBIND_' envvar to a true value to enable it "
                              "(<input>:%d:%d)" % (line, t.start - 1 - self.src.rfind("\n", 0, t.start)))
        if "\n" in self.src[t.start:t.end]:
            raise NotSupported("showing this syntax error")
        return self._placed("unexpected " + t.describe(), line, t.start - self.src.rfind("\n", 0, t.start), t.end)

    def _context_error(self, what, end, lookahead=0):
        if self.src[end:].strip():
            raise NotSupported("showing this syntax error")
        return self._placed("unexpected " + what, self.src.count("\n", 0, end) + 2, 0, end)


def _parsed(sess, text, call, most=None):
    src = "\n".join(text)
    with mem.reserve(0, "character", extra_bytes=len(src) * mem.PARSE_BYTES_PER_CHAR):
        parser = _TextParser(src)
        out = []
        try:
            while most is None or len(out) < most:
                try:
                    e = parser.statement()
                except ParseError as err:
                    if type(err) is ParseError:
                        raise
                    # (Incomplete, raised where the input ends)
                    last = parser.toks[parser.i - 1] if parser.i else None
                    if last is not None and last.is_op("\\"):
                        raise parser.unexpected(parser.peek())
                    raise parser.ended(last)
                if e is None:
                    break
                for w in parser.warnings:
                    sess.warn(w, call)
                out.append(e)
        except ParseError as err:
            # (a pipe's error names what was piped into)
            out = RError(err.message, call if err.call is None else err.call)
            if err.call is not None:
                out.frames = [call.fn.name]
            raise out
    return RExpr(out)


def _text(v, what):
    if isinstance(v, RVector):
        if None in v.data:
            raise NotSupported("%s of NA" % what)
        return [element_text(v.type, e) for e in v.data]
    raise NotSupported("%s of this kind of value" % what)


def parse(sess, call, args):
    """parse(text =), as Rscript gives it: without source references."""
    for name, v in args:
        if name == "keep.source" and not _flag(v, "parse(keep.source)"):
            continue
        if name not in ("text", "n", "file"):
            raise NotSupported("parse(%s =)" % name)
    text = _arg(args, "text", NULL)
    if text is NULL:
        raise NotSupported("parse() without text =")
    n = _arg(args, "n", NULL)
    from .base import _integer_scalar
    # (its first element as a whole number; below 0, NA or not a number: all of them, R 4.5.3)
    most, warning = _integer_scalar(n)
    if warning:
        sess.warn(warning, call)
    if most is not None and most < 0:
        most = None
    return _parsed(sess, _text(text, "parse(text =)"), call, most)


def str2lang(sess, call, args):
    s = args[0][1]
    if not (isinstance(s, RVector) and s.type == "character" and len(s.data) == 1 and s.data[0] is not None):
        raise NotSupported("str2lang() of other than one string")
    out = _parsed(sess, s.data, call).data
    if len(out) != 1:
        raise NotSupported("str2lang() of other than one expression")
    return out[0]


def str2expression(sess, call, args):
    s = args[0][1]
    if not (isinstance(s, RVector) and s.type == "character"):
        raise NotSupported("str2expression() of other than strings")
    return _parsed(sess, _text(s, "str2expression()"), call)


# ---------------------------------------------------------------- functions' parts

def _function(sess, v, call):
    """The user's function v is or names; None for a primitive, which has no formals or body; any other function of R's
    own is refused: its parts are R's source."""
    from .withdata import PRIMITIVES
    if isinstance(v, RVector) and v.type == "character" and len(v.data) == 1:
        try:
            v = sess.callback_function(v, call)
        except RError:
            raise NotSupported("%s() of a name bound to no function" % call.fn.name)
    if isinstance(v, RClosure):
        return v.definition.args[:2]
    if isinstance(v, RBuiltin):
        if v.name in PRIMITIVES:
            return None
        raise NotSupported("%s() of one of R's own functions" % call.fn.name)
    raise NotSupported("%s() of something other than a function" % call.fn.name)


def _fun(sess, call, args):
    if not args:
        raise NotSupported("%s() without a function" % call.fn.name)
    if _arg(args, "envir") is not None:
        raise NotSupported("%s(envir =)" % call.fn.name)
    return args[0][1]


def body(sess, call, args):
    d = _function(sess, _fun(sess, call, args), call)
    from .base import FORCE
    if d is not None and d[1] is FORCE.definition.args[1]:
        raise NotSupported("body() of one of R's own functions")
    return NULL if d is None else d[1][1]


def formals(sess, call, args):
    d = _function(sess, _fun(sess, call, args), call)
    return NULL if d is None else pairlist(d[0][1])


def args_(sess, call, args):
    f = _fun(sess, call, args)
    if isinstance(f, (Sym, *CONTAINERS)) or f is NULL or isinstance(f, (RVector, RList)) and not (
            isinstance(f, RVector) and f.type == "character"):
        return NULL
    d = _function(sess, f, call)
    if d is None:
        raise NotSupported("args() of a primitive")
    if isinstance(f, RVector):
        f = sess.callback_function(f, call)
    return RClosure(Lang(sym("function"), [d[0], (None, NULL)]), f.signature, None)


# ---------------------------------------------------------------- kinds

def mode_of(v):
    if isinstance(v, Sym) or v is MISSING:
        return "name"
    if isinstance(v, Lang):
        return "(" if _dotted(v, "(") else "call"
    if isinstance(v, RVector):
        return "numeric" if v.type in ("integer", "double") else v.type
    return storage_of(v)


def storage_of(v):
    if isinstance(v, (RClosure, RBuiltin)):
        return "function"
    if v is NULL:
        return "NULL"
    if isinstance(v, REnv):
        return "environment"
    if isinstance(v, Sym) or v is MISSING:
        return "symbol"
    if isinstance(v, Lang):
        return "language"
    if isinstance(v, (RVector, RList, RExpr)):
        return v.type
    raise NotSupported("the mode of this kind of value")


def mode(sess, call, args):
    return chr_([mode_of(args[0][1])])


def storage_mode(sess, call, args):
    return chr_([storage_of(args[0][1])])


def _closure(f, name):
    """A builtin that is a closure in R: an error of its own is under its frame."""
    def run(sess, call, args):
        try:
            return f(sess, call, args)
        except RError as err:
            if err.call is call and not err.frames:
                err.frames = [name]
            raise
    return run


def _is(test):
    return lambda sess, call, args: lgl([bool(test(args[0][1]))])


def _is_symbol(v):
    return isinstance(v, Sym) or v is MISSING


def all_names(sess, call, args):
    from .formula import all_vars
    given = dict(args)
    given.setdefault("functions", lgl([True]))
    given.setdefault("unique", lgl([False]))
    return all_vars(sess, call, list(given.items()))


# ---------------------------------------------------------------- the ordinary builtins, given language objects

def element_text(type_, e):
    """An element as as.character() gives it."""
    from .base import coerce_elt
    return e if type_ == "character" else coerce_elt(e, type_, "character")


def part_text(e, kind):
    """A part of a call (kind "call"), or a call in a list or an expression vector ("list"), as as.character() writes it:
    lines past 500 columns broken (R 4.5.3, rill-tests/lang/test_11.R)."""
    text = fmt.deparse_lines(e, cutoff=500, text=kind)
    if any(fmt.UNSHOWN in s for s in text) and fmt.unshown(fmt.pieces(e, False)):
        raise NotSupported("as.character() of a call holding this kind of part")
    if len(text) == 1:
        return text[0]
    with mem.reserve(0, "character", extra_bytes=sum(4 * len(s) for s in text)):
        return "\n".join(text)


def as_character(v):
    """as.character()'s strings: a symbol's name, a call's or expression's parts each as text."""
    if v is MISSING:
        return [""]
    if isinstance(v, Sym):
        return [v.name]
    if isinstance(v, RExpr):
        from .listops import _Keep, text_of
        try:
            return text_of(v).data
        except _Keep:
            raise NotSupported("as.character() of an expression holding this kind of part")
    out = []
    for k, e in enumerate(items(v).data):
        if e is MISSING:
            out.append("")
        elif isinstance(e, Sym):
            # (a call's function bare, its other symbols as deparsed: quote(`a b`(`+`)) is "a b" "`+`", R 4.5.3)
            out.append(e.name if k == 0 and isinstance(v, Lang) else fmt.deparse_symbol(e.name))
        elif isinstance(e, RVector) and len(e.data) == 1:
            # (its names and other attributes don't matter)
            out.append((None if e.type == "character" else "NA") if e.data[0] is None else element_text(e.type, e.data[0]))
        else:
            out.append(part_text(e, "call"))
    return out


def _length(sess, f, call, args):
    return int_([_count(args[0][1])]) if isinstance(args[0][1], CONTAINERS) else None


def _names(sess, f, call, args):
    x = args[0][1]
    if not isinstance(x, CONTAINERS):
        return NULL if isinstance(x, Sym) else None
    a = items(x).attrs
    return chr_(list(a["names"].data)) if a and "names" in a else NULL


def _as_list(sess, f, call, args):
    if len(args) > 1:
        raise NotSupported("as.list() of a language object with more arguments")
    x = args[0][1]
    return items(x) if isinstance(x, CONTAINERS) else RList([x])


def _index(sess, f, call, args):
    from .lists import index_list
    x = args[0][1]
    if isinstance(x, Sym):
        raise RError("object of type 'symbol' is not subsettable", call)
    if not isinstance(x, CONTAINERS):
        return None
    if len(args) != 2 or args[1][0] is not None or isinstance(x, Lang) and x.attrs:
        raise NotSupported("`[` of a language object with these arguments")
    # (the subscript may take a part many times: quote(f(a))[rep(1, 1e6)])
    with _room(x, _length_of(args[1][1])):
        got = index_list(items(x), args[1][1], call)
        if isinstance(x, RExpr) and got.attrs and None in got.attrs["names"].data:
            raise NotSupported("`[` of an expression vector past its end")
        # (part of a pairlist is a list, R 4.5.3)
        return got if isinstance(x, RPairlist) else like(x, RList([e for e in got.data], got.attrs))


def _double_bracket(sess, f, call, args):
    from .lists import _call_part, double_bracket
    if all(name == "exact" for name, _ in args[1:]):
        return double_bracket(sess, call, args)
    x = args[0][1]
    if isinstance(x, Sym):
        raise RError("object of type 'symbol' is not subsettable", call)
    if not isinstance(x, CONTAINERS):
        return None
    if isinstance(x, Lang) and len(args) == 2 and isinstance(args[1][1], RVector) and args[1][1].type != "character":
        if x.args and isinstance(x.args[0][1], Formals):
            parts = items(x)
            x = Lang(parts.data[0], [(None, e) for e in parts.data[1:]])
        return _call_part(x, args[1][1], call)
    return double_bracket(sess, call, [(None, items(x))] + args[1:])


def _dollar(sess, f, call, args):
    from .lists import dollar_list
    x = args[0][1]
    if isinstance(x, Sym):
        raise NotSupported("$ of a symbol")
    return dollar_list(items(x), call) if isinstance(x, CONTAINERS) else None


def _placed(x, i, call):
    """x[[i]]'s position in a list being assigned to: (position, name it takes if it is a new one)."""
    if isinstance(i, RVector) and len(i.data) == 1 and i.data[0] is not None:
        e = i.data[0]
        if i.type == "character" and e:
            names = x.attrs["names"].data if x.attrs else []
            return (names.index(e), None) if e in names else (len(x.data), e)
        if i.type in ("integer", "double") and e == e and 1 <= e < 2 ** 31:
            return int(e) - 1, None
    raise NotSupported("[[<- of a language object with this subscript")


def _put(x, i, value, call):
    """items(x) with element i replaced, added, or removed by NULL."""
    lst = items(x)
    k, name = _placed(lst, i, call)
    if name is not None and not isinstance(x, RExpr):
        check_name(name, call)
    if value is NULL and name is None and k >= len(lst.data) and isinstance(x, (Lang, RPairlist)):
        raise RError("subscript out of bounds", call)
    # (a far subscript fills all places before it)
    with _room(x, max(len(lst.data), k) + 1):
        data = list(lst.data)
        names = list(lst.attrs["names"].data) if lst.attrs else None
        if value is NULL:
            if k < len(data):
                del data[k]
                if names is not None:
                    del names[k]
        else:
            while len(data) <= k:
                data.append(NULL)
                if names is not None:
                    names.append("")
            data[k] = value
            if name is not None:
                names = names or [""] * len(data)
                names[k] = name
        # (an expression vector or a list with names keeps them, though all are empty; a call or a pairlist doesn't)
        keep = names is not None and (any(names) or not isinstance(x, (Lang, RPairlist)))
        return RList(data, {"names": chr_(names)} if keep else None)


def _removed(x, i, call):
    """Call x without its part i."""
    lst = items(x)
    k = _placed(lst, i, call)[0]
    if k >= len(lst.data) and i.type == "character":
        raise NotSupported("removing a part a call doesn't have")
    left = _put(x, i, NULL, call)
    if k or not left.data:
        return like(x, left)
    if x.attrs:
        raise NotSupported("removing the function of a call with attributes")
    # (without its function it is a pairlist, R 4.5.3)
    return RPairlist(left.data, left.attrs)


TOO_FEW = "SubAssignArgs: invalid number of arguments"


def _setter(sess, f, call, args):
    if len(args) < 2:
        raise RError(TOO_FEW, call)
    x, i, value = args[0][1], args[1][1], args[-1][1]
    if not _holds(x, value):
        return None
    if len(args) != 3:
        raise NotSupported("[[<- of a language object with these arguments")
    if value is NULL and isinstance(x, (Lang, RPairlist)) and isinstance(i, RVector) and i.type == "character" and \
            _placed(items(x), i, call)[1] is not None:
        # (R 4.5.3, where z$a <- NULL leaves z as it is: rill-tests/lang/test_21.R part-removed-not-there)
        raise RError("subscript out of bounds", call)
    if value is NULL and isinstance(x, Lang):
        return _removed(x, i, call)
    if isinstance(x, RExpr) and isinstance(value, (RList, REnv, RClosure, RBuiltin)) and not isinstance(value, RPairlist) \
            and _length_of(i) == 1:
        # (R 4.5.3; a longer subscript sets a part of an element: rill-tests/lang/test_22.R part-of-an-element)
        if isinstance(value, RBuiltin):
            raise NotSupported("[[<- of an expression vector with one of R's own functions")
        raise RError("incompatible types (from expression to %s) in %s" % (
            value.type if not isinstance(value, REnv) else "environment",
            "[[ assignment" if isinstance(value, RList) else "subassignment type fix"), call)
    return like(x, _put(x, i, value, call))


def _dollar_setter(sess, f, call, args):
    x = args[0][1]
    if len(args) != 3:
        raise count_error("$<-", len(args), call)
    if not _holds(x, args[-1][1]):
        return None
    lst = _put(x, args[1][1], args[-1][1], call)
    if isinstance(x, Lang) and args[-1][1] is NULL and len(lst.data) < len(items(x).data):
        return _removed(x, args[1][1], call)
    # (a new name makes an expression vector a list, R 4.5.3)
    return lst if isinstance(x, RExpr) and len(lst.data) > len(x.data) else like(x, lst)


def _index_setter(sess, f, call, args):
    from .access import _positions
    x, value = args[0][1], args[-1][1]
    if not isinstance(x, CONTAINERS):
        return None
    if len(args) < 2:
        raise RError(TOO_FEW, call)
    lst = items(x)
    if len(args) != 3 or not isinstance(value, (RList, RExpr, RVector)) or not isinstance(args[1][1], RVector) or \
            args[1][1].type == "character":
        raise NotSupported("[<- of a language object with these arguments")
    with _room(x, _length_of(args[1][1]) + _length_of(value)):
        new = [v for _, v in elements(value)]
        at = _positions(args[1][1], lst, call)
        # (a subscript past the end makes the parts before it NULL, and a logical one longer than x makes x as long, R 4.5.3)
        n = max(max(at, default=-1) + 1 if None not in at else 0, len(args[1][1].data) if args[1][1].type == "logical" else 0)
        if None in at or not new or len(at) % len(new):
            raise NotSupported("[<- of a language object with this subscript or value")
        with _room(x, max(len(lst.data), n)):
            data = list(lst.data)
            names = list(lst.attrs["names"].data) if lst.attrs else None
            more = max(n - len(data), 0)
            data.extend([NULL] * more)
            if names is not None:
                names.extend([""] * more)
            for j, k in enumerate(at):
                data[k] = new[j % len(new)]
            lst = RList(data, {"names": chr_(names)} if names is not None else None)
            # (a pairlist becomes a list, R 4.5.3)
            return lst if isinstance(x, RPairlist) else like(x, lst)


def _names_setter(sess, f, call, args):
    x, value = args[0][1], args[-1][1]
    if len(args) != 2:
        raise count_error("names<-", len(args), call)
    if not isinstance(x, CONTAINERS):
        return None
    lst = items(x)
    if value is NULL:
        return like(x, RList(lst.data))
    n = len(lst.data)
    if isinstance(value, RList) and not value.attrs:
        # (each part's text: names(q) <- c("", quote(k), "w"))
        value = chr_(as_character(RExpr(value.data)))
    if not isinstance(value, RVector) or value.attrs and "dim" in value.attrs:
        raise NotSupported("names<- of a language object with this value")
    if len(value.data) > n:
        raise RError("'names' attribute [%d] must be the same length as the vector [%d]" % (len(value.data), n), call)
    from .assign import _as_text
    value = _as_text(value)
    with mem.reserve(n, "character", extra_bytes=mem.text_extra(value)):
        names = [element_text(value.type, e) for e in value.data] + [None] * (n - len(value.data))
        if not isinstance(x, RExpr):
            # (an expression vector keeps an NA name; a call and a pairlist have none, nor names that are all empty, R
            # 4.5.3: rill-tests/lang/test_21.R names-assigned-*)
            names = [e or "" for e in names]
            if not any(names):
                return like(x, RList(lst.data))
            _check_names(names, call)
        return like(x, RList(lst.data, {"names": chr_(names)}))


def _as_character(sess, f, call, args):
    return chr_(as_character(args[0][1])) if len(args) == 1 else None


def _coercion(to):
    def run(sess, f, call, args):
        if isinstance(args[0][1], Sym):
            raise RError("cannot coerce type 'symbol' to vector of type '%s'" % to, call)
        return None
    return run


def _no_arithmetic(sess, f, call, args):
    raise RError("non-numeric argument to binary operator" if len(args) == 2 else "invalid argument to unary operator", call)


def _no_order(op):
    def run(sess, f, call, args):
        if not any(isinstance(v, (Sym, Lang)) for _, v in args):
            if not any(isinstance(v, RPairlist) for _, v in args):
                raise NotSupported("%s of an expression vector" % op)
            raise RError("comparison (%s) is possible only for atomic and list types" % op, call)
        raise RError("comparison (%s) is not possible for language types" % op, call)
    return run


def _seq_along(sess, f, call, args):
    n = _length(sess, f, call, args)
    n = 1 if n is None else n.data[0]
    with mem.reserve(n, "integer"):
        return int_(list(range(1, n + 1)))


def _holds(x, value):
    """Whether x[[i]] <- value is this module's: x a language object, or a plain list given one."""
    return isinstance(x, CONTAINERS) or (isinstance(x, RList) and set(x.attrs or ()) <= {"names"}
                                         and (isinstance(value, (Lang, Sym, RExpr))))


def _again(convert):
    """The builtin on the arguments' text."""
    def run(sess, f, call, args):
        if convert is _compared and any(isinstance(v, RPairlist) for _, v in args):
            raise RError("comparison (%s) is possible only for atomic and list types" % call.fn.name, call)
        out = [(n, convert(v) if isinstance(v, (Sym, *CONTAINERS)) or v is MISSING else v) for n, v in args]
        if any(v is None for _, v in out):
            return None
        return f(sess, call, out)
    return run


def _symbol_text(v):
    return chr_(as_character(v)) if isinstance(v, Sym) or v is MISSING else None


def _compared(v):
    """== and != read a symbol as its name and a call as its deparse."""
    if isinstance(v, Lang) and v.attrs is None:
        text = fmt.deparse_lines(v)
        if len(text) == 1:
            return chr_(text)
    return _symbol_text(v)


def _pasted(v):
    if isinstance(v, Lang) and v.attrs and "class" in v.attrs and not (isinstance(v.fn, Sym) and v.fn.name == "~"):
        # (R 4.5.3 looks for the function: could not find function "zz")
        raise NotSupported("paste() of a formula whose function was replaced")
    return chr_(as_character(v))


def _cat(sess, f, call, args):
    out, k = [], 0
    for n, v in args:
        k += n not in ("sep", "fill", "file", "append", "labels")
        if isinstance(v, RExpr) and not v.data:
            # (as character(0): nothing between its separators, R 4.5.3)
            v = chr_([])
        if isinstance(v, (Lang, RExpr)):
            if any(m is not None for m, _ in args):
                raise NotSupported("cat() of a call among named arguments")
            if out:
                # (what comes before it is written)
                f(sess, call, out)
                sess.write_out(" ")
            raise RError("argument %d (type '%s') cannot be handled by 'cat'" % (k, storage_of(v)), call)
        if isinstance(v, RPairlist):
            return None
        out.append((n, _symbol_text(v) if isinstance(v, Sym) or v is MISSING else v))
    return f(sess, call, out)


def _combine(sess, f, call, args):
    if any(n in ("recursive", "use.names") for n, _ in args):
        raise NotSupported("c() of language objects with recursive = or use.names =")
    parts, unnamed = [], []
    count = sum(len(v.data) if isinstance(v, (RVector, RList, RExpr)) else 1 for _, v in args)
    # (the elements, and the lists of them, of their values and of their names)
    with mem.hold(5 * count * SLOT + sum(_element_bytes(v) for _, v in args), count):
        for n, v in args:
            got = _elements(v)
            unnamed += _na_names(v, len(parts))
            if n is not None and (len(got) != 1 or got[0][0] is not None):
                raise NotSupported("c() of language objects with this named argument")
            parts += [(n, got[0][1])] if n is not None else got
        out = _named_list(parts, RExpr if any(isinstance(v, RExpr) for _, v in args) else RList)
        if parts and out.attrs is None and any("names" in (getattr(v, "attrs", None) or ()) for _, v in args):
            # (names that are all empty stay names, R 4.5.3)
            out.attrs = {"names": chr_([""] * len(parts))}
        for k in unnamed:
            out.attrs["names"].data[k] = None
        return out


# what str() shows of a call or a symbol at most, and the end of one cut to that (R 4.5.3, rill-tests/lang/test_23.R
# str-call-cut)
STR_WIDTH, CUT = 128, "| __truncated__"


def _cut(s):
    """s, or what fits of it in columns (R 4.5.3: rill-tests/lang/test_25.R)."""
    if fmt.width(s) <= STR_WIDTH:
        return s
    room, n = STR_WIDTH - len(CUT), 0
    for c in s:
        room -= fmt.width(c)
        if room < 0:
            break
        n += 1
    return s[:n] + CUT


def call_line(x, scipen, width):
    """str()'s line for call x, alone or in a list: a brace block's statements between "; ", of another call that takes
    more lines the first two (R 4.5.3, rill-tests/lang/test_23.R str-braces, str-call-lines).  A line may break once it
    is longer than options(width) less 10, and never before 20 (str-call-width)."""
    cutoff = max(20, width - 10)
    if _dotted(x, "{"):
        # (more lines than these are cut anyway)
        text = [s.strip() for s in _lines(x, scipen, cutoff=cutoff, most=STR_WIDTH + 2)[1:]]
        if text[-1] == "}" and len(text) <= STR_WIDTH:
            text.pop()
            shown = "{  %s }" % "; ".join(text) if text else "{ }"
        else:
            shown = "{  " + "; ".join(text)
        shown = _cut(shown)
    else:
        text = _lines(x, scipen, cutoff=cutoff, most=3)
        shown = _cut(" ".join(text[:2])) + (" ..." if len(text) > 2 else "")
    return ('language, mode "(": ' if _dotted(x, "(") else "language ") + shown


def _str(sess, f, call, args):
    x = args[0][1]
    if len(args) > 1 or isinstance(x, RPairlist) or isinstance(x, Lang) and x.attrs is not None or x is MISSING:
        return None
    if isinstance(x, RExpr):
        text = lines(sess, x)
        if len(text) > 1 or len(text[0]) > 60:
            raise NotSupported("str() of a long expression vector")
        sess.write_out("  %s\n" % text[0])
    elif isinstance(x, Sym):
        sess.write_out(" symbol %s\n" % _cut(x.name))
    else:
        sess.write_out(" %s\n" % call_line(x, sess.options["scipen"], sess.options["width"]))
    sess.visible = False
    return NULL


def _all_vars(sess, f, call, args):
    x = args[0][1]
    if not isinstance(x, RExpr) or len(args) > 1 and _arg(args, "functions") is not None and call.fn is sym("all.vars"):
        return None
    with _pairs(len(x.data), 1):
        return f(sess, call, [(args[0][0], Lang(Lang(sym("("), []), [(None, e) for e in x.data]))] + args[1:])


def _is_vector(sess, f, call, args):
    x, mode = args[0][1], _arg(args, "mode") if len(args) > 1 else None
    if mode is not None:
        raise NotSupported("is.vector() of a language object with mode =")
    return lgl([isinstance(x, RExpr) and set(x.attrs or ()) <= {"names"}])


def _no(sess, f, call, args):
    return lgl([False])


def _is_list(sess, f, call, args):
    return lgl([isinstance(args[0][1], RPairlist)])


def _reserved(run):
    """run, which makes a call, or a list or strings, of its arguments' parts, with room for these reserved: the lists
    are the parts and names taken, copied and changed, and put together again."""
    def held(sess, f, call, args):
        n = 0
        for _, v in args:
            if isinstance(v, CONTAINERS):
                n += _count(v)
        with _pairs(n, 8) if n > 100 else mem.NOTHING:
            return run(sess, f, call, args)
    return held


ADAPTED = {"length": _length, "names": _names, "as.list": _as_list, "[": _reserved(_index), "[[": _double_bracket, "$": _dollar,
           "[[<-": _reserved(_setter), "$<-": _reserved(_dollar_setter), "[<-": _reserved(_index_setter),
           "names<-": _reserved(_names_setter), "as.character": _reserved(_as_character), "as.numeric": _coercion("double"), "as.double": _coercion("double"),
           "as.integer": _coercion("integer"), "as.logical": _coercion("logical"),
           "==": _again(_compared), "!=": _again(_compared), "paste": _reserved(_again(_pasted)), "paste0": _reserved(_again(_pasted)),
           "nchar": _again(_symbol_text), "toupper": _again(_symbol_text), "tolower": _again(_symbol_text),
           "cat": _cat, "c": _combine, "str": _str, "all.vars": _all_vars, "is.list": _is_list, "seq_along": _seq_along,
           "is.vector": _is_vector}
for _f in ("+", "-", "*", "/", "^", "%%", "%/%"):
    ADAPTED[_f] = _no_arithmetic
for _f in ("<", ">", "<=", ">="):
    ADAPTED[_f] = _no_order(_f)
for _f in ("is.character", "is.numeric", "is.logical", "is.double", "is.integer", "is.complex", "is.null", "is.function",
           "is.factor", "is.environment", "is.data.frame"):
    ADAPTED[_f] = _no


# the builtins that give R 4.5.3's value or error for a pairlist among their arguments, seven calls of each compared
# (f(x), f(x, 1), f(1, x), f(x, x), f(list(1, 2), x), and with a function before or after x), and those that only pass
# a value on or keep it
_TAKES_PAIRLISTS = frozenset((
    "Filter", "Map", "mapply", "Reduce", "as.environment", "[", "[[", "[[<-", "$", "$<-", "all.names", "as.call", "as.character", "as.complex",
    "as.double", "as.expression", "as.integer", "as.list", "as.logical", "as.numeric", "attributes", "c", "class", "deparse",
    "deparse1", "dim", "dimnames", "expression", "identical", "identity", "interaction", "invisible", "lapply", "length", "levels",
    "list", "message", "mode", "names", "names<-", "ncol", "nrow", "oldClass", "paste", "paste0", "print", "sapply", "vapply",
    "seq_along", "simpleCondition", "simpleError", "simpleMessage", "simpleWarning", "errorCondition", "warningCondition",
    "storage.mode", "structure", "summary", "typeof", "unclass", "unlist", "==", "!=", "isTRUE", "isFALSE", "array",
    "is.array", "is.call", "is.character", "is.complex", "is.double", "is.environment", "is.expression", "is.factor",
    "is.function", "is.integer", "is.language", "is.list", "is.logical", "is.matrix", "is.name", "is.null", "is.numeric", "is.object",
    "is.ordered", "is.pairlist", "is.symbol", "is.vector", "is.data.frame", "inherits",
    "assign", "get", "get0", "exists", "eval", "evalq", "eval.parent", "local", "with", "try", "tryCatch", "withCallingHandlers",
    "withRestarts", "suppressWarnings", "suppressMessages", "suppressPackageStartupMessages", "stop", "warning", "signalCondition",
    "return", "force", "Recall", "Tailcall", "Exec", "function", "body", "formals", "args", "substitute", "bquote", "delayedAssign",
    "attr", "attr<-", "is.primitive", "callCC", "on.exit", "missing", "nargs", "invokeRestart"))


def refuse_pairlist(name, always=False):
    """Refuse a pairlist given to builtin name, unless it takes one as R does.  It passes for a list, being one of ours,
    where R's functions differ on the two: head(x) keeps it a pairlist, rep(x), match(1, x) and lengths(x) are errors,
    and a data frame's column of it stays one."""
    if always or name not in _TAKES_PAIRLISTS:
        raise NotSupported("%s() of a pairlist, such as a function's formals" % name)


# the operators that take one argument or two, those that take two, and those that say how many they got (R 4.5.3)
_ONE_OR_TWO, _TWO = frozenset(("+", "-", "*", "/", "^", "%%", "%/%")), frozenset(("==", "!=", "<", ">", "<=", ">="))


def count_error(name, n, call):
    """R's error for operator (or names<- or $<-) name given n arguments, a number it doesn't take."""
    if name in _ONE_OR_TWO:
        return RError("invalid unary operator" if n == 1 else "operator needs one or two arguments", call)
    if name in _TWO:
        return RError("operator needs two arguments", call)
    return RError("%d argument%s passed to '%s' which requires %s" % (
        n, "" if n == 1 else "s", name, "at least 2" if name == "%*%" else "3" if name == "$<-" else "2"), call)


def wrong_count(sess, f, name, call, args):
    """Operator name called with other than two arguments (nor a sign, -x), as in `+`(1, 2, 3), do.call("<", list(1)) or a changed
    call: R's error, after its arguments have run and a class's own method has had its turn; None to go on."""
    n = len(args)
    if any(getattr(v, "attrs", None) and user_marked(v) for _, v in args):
        from .s3 import checked
        args = checked(sess, f, name, args, call)
        if not isinstance(args, list):
            return args
    if name == "%in%":
        from .args import Closure, match
        plan = match(call, Closure("x", "table"), name)
        raise RError('argument "%s" is missing, with no default' % ("table" if "x" in plan else "x"), call)
    if name == "%*%" and n > 2:
        # (before the two are looked at: R 4.5.3, rill-tests/lang/test_14.R matmul-more-arguments; its call isn't
        # shown: design/rill.md, Condition calls)
        sess.warn("more than 2 arguments passed to default method of '%*%'", PLAIN)
        return sess._apply(f, call, args[:2])
    if name != "%*%" and any(getattr(v, "attrs", None) and "class" in v.attrs for _, v in args):
        # (R's own method for a date, a factor or a data frame answers, each in its own way)
        raise NotSupported("%s of a classed value with %d argument%s" % (name, n, "" if n == 1 else "s"))
    if n == 1 and name in _ONE_OR_TWO:
        v = args[0][1]
        if not isinstance(v, RVector) or v.type == "character":
            raise RError("invalid argument to unary operator", call)
        if v.type == "complex":
            raise RError("invalid complex unary operator", call)
    raise count_error(name, n, call)


def adapt(sess, f, name, call, args):
    """The value of builtin f, named name, on arguments with a language object among them; None to run f itself."""
    if name in ("<-", "=", "<<-"):
        # (a replacement function runs under the assignment's own call)
        name = next((n for n in ("[[<-", "$<-", "[<-", "names<-") if sess.builtins.get(n) is f), None)
    if any(a is UNKNOWN_FIELD for _, a in args):
        raise NotSupported("this field of an error of R's own")
    pairlist = any(isinstance(a, RPairlist) for _, a in args)
    if pairlist and name in ("$<-", "[[<-"):
        from .frames import is_df
        if is_df(args[0][1]):
            refuse_pairlist(name, True)
    if name in ("det", "solve") or name == "rle" and isinstance(args[0][1], RExpr) or name == "order" and any(isinstance(a, RExpr) or isinstance(a, Lang) and a.attrs for _, a in args):
        raise NotSupported("%s() of a call or an expression" % name)
    run = ADAPTED.get(name)
    v = run(sess, f, call, args) if run is not None and args else None
    if v is None and pairlist:
        refuse_pairlist(name)
    return v


ENTRIES = {"substitute": substitute, "bquote": bquote, "deparse": deparse, "deparse1": deparse1, "expression": expression,
           "alist": alist, "as.name": as_name, "as.symbol": as_name, "call": make_call, "as.call": as_call,
           "as.expression": as_expression, "parse": parse, "str2lang": str2lang, "str2expression": str2expression,
           "body": body, "formals": formals, "args": args_, "mode": mode, "storage.mode": storage_mode,
           "all.names": all_names, "is.call": _is(lambda v: isinstance(v, Lang)), "is.name": _is(_is_symbol),
           "is.symbol": _is(_is_symbol), "is.expression": _is(lambda v: isinstance(v, RExpr)),
           "is.language": _is(lambda v: _is_symbol(v) or isinstance(v, (Lang, RExpr))),
           "is.pairlist": _is(lambda v: v is NULL or isinstance(v, RPairlist))}
for _f in ("as.name", "as.symbol", "parse", "str2lang", "str2expression", "deparse"):
    ENTRIES[_f] = _closure(ENTRIES[_f], _f)
