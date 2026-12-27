"""Rill's environments (the best-80% plan's R item 1): new.env, local, assign/get/get0/mget/exists/ls/rm with
envir, delayedAssign, list2env, as.environment, as.list and eapply of an environment, parent.env, parent.frame,
environmentName, topenv, nargs, $ and [[ on an environment, and the search path (attach, detach, find,
pos.to.env), as R 4.5.3 gives them (rill-tests/env/test_3.R, test_4.R).  The model, R's order of names and what is
refused: design/rill.md section 5.9."""

import collections

from . import mem
from .collate import key
from .eval import (DATASETS, FRAME_DATASETS, Callback, EnvFrame, LazyArg, NotSupported, RError, _Frame, _Promise,
                   _missing_error, force_arg)
from .packages import DEFAULT
from .r_names import NAMES
from .values import (BASE_ENV, EMPTY_ENV, GLOBAL_ENV, MISSING, NULL, Lang, RBuiltin, RClosure, REnv, RList, RVector,
                     SpecialFrame, Sym, plain, plain_days, sym)

HASH_SIZE = 29


# ---------------------------------------------------------------- arguments

def _arg(args, formal, default=None):
    for name, v in args:
        if name == formal:
            return v
    return default


def forcing(args, order):
    """Steps forcing the arguments of a builtin that gets them as promises (eval.CALLBACK_DOTS), in R's order and in
    the evaluator's own loop (a break, next or deep recursion in one is the evaluator's, never the host's)."""
    out = []
    for f in order:
        a = _arg(args, f)
        if a is None or a is MISSING:
            continue
        if isinstance(a, _Promise):
            a = yield a
        out.append((f, a))
    return out


def framed(steps, call, name):
    """Steps of a closure-in-R builtin."""
    try:
        return (yield from steps)
    except RError as err:
        if err.call is call and not err.frames:
            err.frames = [name]
        raise


def _where_order(args, where="pos"):
    return ["envir"] if _arg(args, "envir") is not None else [where]


def _flag(v, what):
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None:
        return v.data[0]
    raise NotSupported("%s = other than TRUE or FALSE" % what)


def _name(v, call, what):
    """The variable name assign(), get() and the others take: one string (R's errors otherwise)."""
    if not isinstance(v, RVector) or v.type != "character" or not v.data:
        raise RError("invalid first argument", call)
    # (only the first is used by assign() and delayedAssign(), R 4.5.3: assign(c("a", "b"), 1) assigns a, with a
    # warning for assign)
    if len(v.data) > 1 and what not in ("assign", "delayedAssign"):
        raise RError("first argument has length > 1", call)
    if v.data[0] is None:
        raise NotSupported("%s() of NA as a name" % what)
    if v.data[0] == "":
        if what in ("assign", "delayedAssign"):
            raise RError("attempt to use zero-length variable name", call)
        raise RError("invalid first argument", call)
    return v.data[0], len(v.data) > 1


def _current(sess, what):
    """The environment a call runs in: a function's frame, local()'s, or None for the global one."""
    if sess.scopes:
        raise NotSupported("%s inside with() without envir" % what)
    if sess.data_columns is not None:
        raise NotSupported("%s in a model formula's variable" % what)
    return sess.frame


def _frame(sess, v, call, what, error="invalid 'envir' argument", kind="envir"):
    """The frame of an environment argument (None for the global environment, a SpecialFrame for base's or the empty
    one)."""
    if isinstance(v, REnv):
        if v is GLOBAL_ENV:
            return None
        if v.frame is None:
            # (with()'s and a formula's environment, which Rill marks but doesn't keep)
            raise NotSupported("%s of an environment made by with() or a formula" % what)
        return v.frame
    if kind == "envir" and isinstance(v, RVector) and v.type in ("integer", "double"):
        raise NotSupported("%s with envir = a frame number" % what)
    if kind != "pos":
        raise RError(error, call)
    if isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1 and plain(v):
        if v.data[0] == -1:
            return _current(sess, what)
        if v.data[0] == 1:
            return None
        raise NotSupported("%s of a position on the search path other than 1" % what)
    if isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and plain(v):
        if v.data[0] == ".GlobalEnv":
            return None
        if v.data[0] == "package:base":
            return BASE_ENV.frame
        raise NotSupported("%s of this search path entry" % what)
    raise RError(error, call)


def _env(frame):
    """The REnv of a frame."""
    if frame is None:
        return GLOBAL_ENV
    if frame is BASE_ENV.frame:
        return BASE_ENV
    if frame is EMPTY_ENV.frame:
        return EMPTY_ENV
    return REnv(frame)


def _where(sess, args, call, what, default=-1):
    """The environment of envir =, else of pos (or where), else the current one."""
    envir = _arg(args, "envir")
    if envir is not None:
        return _frame(sess, envir, call, what)
    pos = _arg(args, "pos", _arg(args, "where"))
    if pos is not None:
        return _frame(sess, pos, call, what, kind="pos")
    return _current(sess, what) if default == -1 else None


def _bindings(sess, frame, what):
    if frame is None:
        return sess.globals
    if isinstance(frame, SpecialFrame):
        if frame is EMPTY_ENV.frame:
            return {}
        raise NotSupported("%s of base's environment" % what)
    return frame.bindings


# ---------------------------------------------------------------- lookup

# a value's mode, as get(mode =) and exists(mode =) compare it (R 4.5.3: "numeric" is integer or double)
_MODES = {"any", "function", "numeric", "logical", "character", "complex", "list", "environment", "name", "call",
          "integer", "double", "NULL"}


def _mode_of(v):
    if isinstance(v, (RClosure, RBuiltin)):
        return "function"
    if isinstance(v, RVector):
        return "numeric" if v.type in ("integer", "double") else v.type
    if isinstance(v, RList) or v is NULL:
        return "list" if v is not NULL else "NULL"
    if isinstance(v, REnv):
        return "environment"
    if isinstance(v, Sym):
        return "name"
    if isinstance(v, Lang):
        return "call"
    return None


def _mode(v, call):
    if v is None:
        return "any"
    if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] is not None):
        raise RError("invalid '%s' argument" % "mode", call)
    if v.data[0] not in _MODES:
        raise NotSupported("mode = \"%s\"" % v.data[0])
    return v.data[0]


def _value(sess, v):
    return sess.evaluate(v) if isinstance(v, _Promise) else v


def _matches(sess, v, mode):
    """Whether v has mode (R 4.5.3: "integer" and "double" are "numeric", get("x", mode = "double") of 3L is 3)."""
    if mode == "any":
        return True
    if mode in ("integer", "double"):
        mode = "numeric"
    return _mode_of(_value(sess, v)) == mode


_NOT_FOUND = object()


def _along(sess, frame, name, mode, what, probe):
    """name from this package's entry of the search path on, for an environment that stands before it."""
    path, r_has = search_path(sess), _in_r(sess, name)
    at = next((i for i, place in enumerate(path) if place.frame is frame), len(path))
    if at == len(path) or r_has and any(_of_r(place) for place in path[:at]):
        # (which of R's own packages has the name isn't known)
        raise NotSupported("%s() through the environment of %s" % (what, frame.label))
    for place in path[at:]:
        held = place.frame.held if isinstance(place.frame, PackageFrame) else place.frame.bindings
        if held is None:
            if r_has:
                return _beyond(sess, name, mode, what, probe, [h for h in sess.searched if type(h) is _Behind])
        elif name in held and _matches(sess, held[name], mode):
            return held[name]
    return _NOT_FOUND


def _beyond(sess, name, mode, what, probe=False, searched=None):
    """name past the global environment; searched: what stands before R's own packages, all of it by default."""
    searched = sess.searched if searched is None else searched
    if probe and mode == "any" and (name in NAMES or name in DATASETS or name in sess.builtins
                                    or name == "ifelse" or name in sess.values):
        return True
    for held in searched:
        if name in held and _matches(sess, held[name], mode):
            return held[name]
    own = sess.values.maps[-1] if sess.searched else sess.values
    if name in own:
        v = own[name]
    elif name in sess.builtins or name == "ifelse":
        v = RBuiltin(name)
    elif name in DATASETS:
        if name not in FRAME_DATASETS or "data.frame" not in sess.builtins:
            raise NotSupported("dataset '%s'" % name)
        from . import datasets, frames
        v = datasets.make_dataset(name, frames.make_df, frames._auto_rows)
    elif name in NAMES:
        raise NotSupported("%s() of '%s'" % (what, name))
    else:
        return _NOT_FOUND
    return v if _matches(sess, v, mode) else _NOT_FOUND


def find(sess, frame, name, inherits, mode, what, probe=False):
    """name's value from frame (None is the global environment), up its parents with inherits; else _NOT_FOUND."""
    while True:
        if isinstance(frame, SpecialFrame):
            if frame is EMPTY_ENV.frame:
                return _NOT_FOUND
            if inherits and isinstance(frame, PackageFrame):
                return _along(sess, frame, name, mode, what, probe)
            # (base's own names: Rill doesn't tell them from the other packages')
            raise NotSupported("%s() through base's environment" % what)
        bindings = sess.globals if frame is None else frame.bindings
        if name in bindings:
            v = bindings[name]
            if v is MISSING:
                if mode == "any":
                    if probe:
                        return v
                    raise _missing_error(name)
                # (a missing argument has no mode: a typed lookup goes on to the parents, R 4.5.3)
            elif _matches(sess, v, mode):
                return v
        if not inherits:
            return _NOT_FOUND
        if frame is None:
            return _beyond(sess, name, mode, what, probe)
        frame = frame.parent


def _not_found(name, mode, call):
    if mode == "any":
        return RError("object '%s' not found" % name, call)
    return RError("object '%s' of mode '%s' was not found" % (name, mode), call)


# ---------------------------------------------------------------- order of names

def _pjw(name):
    h = 0
    for c in name.encode("utf-8"):
        # (R reads a name's bytes as signed chars: "é" hashes as -61, -87)
        h = ((h << 4) + (c - 256 if c > 127 else c)) & 0xffffffff
        g = h & 0xf0000000
        if g:
            h = (h ^ (g >> 24)) & ~g & 0xffffffff
    return h


def _hashed(names, size):
    """The order R's hash table of `size` lists names in, put in the order given (see the module's note)."""
    chains, count = {}, 0
    for name in names:
        chains.setdefault(_pjw(name) % size, []).insert(0, name)
        count += 1
        if count > size * 0.85:
            size = int(size * 1.2) + 1
            old, chains = chains, {}
            for k in sorted(old):
                for n in old[k]:
                    chains.setdefault(_pjw(n) % size, []).insert(0, n)
            count = len(chains)
    return [n for k in sorted(chains) for n in chains[k]]


def order(sess, frame, every, what):
    """The frame's names in R's internal order, without those starting with "." unless every."""
    if frame is None:
        if getattr(sess, "globals_removed", False):
            raise NotSupported("%s of the global environment in R's order after rm()" % what)
        names = _hashed(list(sess.globals), HASH_SIZE)
    elif isinstance(frame, SpecialFrame):
        if frame is not EMPTY_ENV.frame:
            raise NotSupported("%s of base's environment" % what)
        names = []
    elif isinstance(frame, EnvFrame):
        if frame.size is None:
            names = list(reversed(list(frame.bindings)))
        elif frame.removed:
            raise NotSupported("%s of a hashed environment in R's order after rm()" % what)
        else:
            names = _hashed(list(frame.bindings), frame.size)
    else:
        if frame.dots is not None:
            raise NotSupported("%s of a function's environment with ..." % what)
        formals = [f for f in frame.closure.signature.formals if f in frame.bindings]
        rest = [n for n in frame.bindings if n not in formals]
        names = rest[::-1] + formals
    return [n for n in names if every or not n.startswith(".")]


def mark_removed(sess, frame):
    """rm() took a binding out of frame: a hashed environment's order then depends on what R's table did."""
    if frame is None:
        sess.globals_removed = True
    elif isinstance(frame, EnvFrame):
        frame.removed = True


# ---------------------------------------------------------------- making environments

def _new_frame(parent, hash_, size):
    return EnvFrame(parent, size if hash_ else None)


def _size(v, call):
    if v is None:
        return HASH_SIZE
    if isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1 and v.data[0] is not None:
        n = v.data[0]
        if n == n and abs(n) != float("inf") and n == int(n) and 1 <= n <= 2 ** 31 - 1:
            return int(n)
    raise NotSupported("new.env(size =) other than a positive whole number")


def new_env(sess, call, args):
    hash_ = _arg(args, "hash")
    hash_ = True if hash_ is None else _flag(hash_, "hash")
    parent = _arg(args, "parent")
    parent = _current(sess, "new.env()") if parent is None else _frame(sess, parent, call, "new.env()",
                                                                       "'enclos' must be an environment", "env")
    return REnv(_new_frame(parent, hash_, _size(_arg(args, "size"), call)))


def _named_list(x, call):
    if not isinstance(x, RList):
        raise RError("first argument must be a named list", call)
    names = x.attrs.get("names") if x.attrs else None
    if x.data and (names is None or len(names.data) != len(x.data)):
        raise RError("names(x) must be a character vector of the same length as x", call)
    names = names.data if names is not None else []
    if any(n is None or n == "" for n in names):
        raise NotSupported("list2env() of a list with an empty or NA name")
    return names


def list2env(sess, call, args):
    x = _arg(args, "x")
    names = _named_list(x, call)
    envir = _arg(args, "envir")
    if envir is not None and envir is not NULL:
        frame = _frame(sess, envir, call, "list2env()")
        if frame is EMPTY_ENV.frame and names:
            raise RError("cannot assign values in the empty environment", call)
        bindings = _bindings(sess, frame, "list2env()")
        out = _env(frame)
    else:
        parent = _arg(args, "parent")
        parent = _current(sess, "list2env()") if parent is None else _frame(sess, parent, call, "list2env()",
                                                                           "'enclos' must be an environment", "env")
        hash_ = _arg(args, "hash")
        hash_ = len(names) > 100 if hash_ is None else _flag(hash_, "hash")
        size = _arg(args, "size")
        frame = _new_frame(parent, hash_, max(HASH_SIZE, len(names)) if size is None else _size(size, call))
        bindings, out = frame.bindings, REnv(frame)
    # (a binding holds two references, its name and its value, which the list shares)
    with mem.reserve(len(names), "list", (len(names), "list")):
        for n, v in zip(names, x.data):
            bindings[n] = v
            if frame is not None and not isinstance(frame, SpecialFrame):
                frame.missing.discard(n)
    return out


def as_environment(sess, call, args):
    x = args[0][1] if args else MISSING
    if isinstance(x, RList):
        names = _named_list(x, call)
        frame = _new_frame(EMPTY_ENV.frame, len(names) > 100, max(HASH_SIZE, len(names)))
        with mem.reserve(len(names), "list", (len(names), "list")):
            for n, v in zip(names, x.data):
                frame.bindings[n] = v
        return REnv(frame)
    return _env(_primitive_pos(sess, x, call, "as.environment()", "invalid object for 'as.environment'"))


def _primitive_pos(sess, x, call, what, error):
    """A position given to as.environment() or pos.to.env(), primitives."""
    if isinstance(x, RVector) and x.type in ("integer", "double") and x.data == [-1]:
        # (the innermost function running, even while it forces a promise of its caller's: R 4.5.3,
        # g(as.environment(-1)$x) inside f reads f's x)
        _current(sess, what)
        for konts in reversed(sess.stacks):
            for i in range(len(konts) - 1, -1, -1):
                k = konts[i]
                if k[0] in ("closure", "closure_exit"):
                    if i and konts[i - 1][0] == "callback":
                        raise NotSupported("%s of -1 in a function a builtin called" % what)
                    return k[2]
        raise RError("no enclosing environment", call)
    return _frame(sess, x, call, what, error, "pos")


def local(sess, call, args):
    """local(expr, envir = new.env()): expr evaluated in envir, under R's call eval(quote(expr), envir)."""
    expr = _arg(args, "expr")
    if expr is None:
        raise NotSupported("local() without an expression")
    envir = _arg(args, "envir")
    if envir is None:
        frame = _new_frame(_current(sess, "local()"), True, HASH_SIZE)
        written = Lang(sym("new.env"), [])
    else:
        frame = _frame(sess, force_arg(sess, envir), call, "local()", kind="pos")
        written = envir.expr
        if not isinstance(frame, EnvFrame):
            # (R names an error there by local()'s call, which Rill keeps only on an environment of its own)
            raise NotSupported("local() in the global environment, base's or a function's")
    frame_call = Lang(sym("eval"), [(None, Lang(sym("quote"), [(None, expr.expr)])), (None, written)])
    return Callback(_local(frame, frame_call, expr.expr), preserve_visibility=True, frame_call=frame_call,
                    frame_names=("local", "eval.parent", "eval", "eval", "eval", "eval"))


def _local(frame, frame_call, expr):
    # (an error the evaluator gives no call of its own is named by the frame's call: local()'s while it runs)
    saved, frame.call = frame.call, frame_call
    try:
        return (yield Callback.in_environment(expr, REnv(frame), returns=True))
    finally:
        frame.call = saved


# ---------------------------------------------------------------- assign, get and the others

def assign(sess, call, args):
    return Callback(framed(_assign(sess, call, args), call, "assign"), preserve_visibility=True)


def _assign(sess, call, args):
    args = yield from forcing(args, ["x", "value"] + _where_order(args) + ["inherits"])
    name, several = _name(_arg(args, "x"), call, "assign")
    if several:
        sess.warn("only the first element is used as variable name", call)
    value = _arg(args, "value", MISSING)
    if value is MISSING:
        raise _missing_error("value")
    frame = _where(sess, args, call, "assign()")
    inherits = _arg(args, "inherits")
    if inherits is not None and _flag(inherits, "inherits"):
        # (as <<- does: where name is bound, else in the global environment; R 4.5.3)
        f = frame
        while f is not None and not isinstance(f, SpecialFrame) and name not in f.bindings:
            f = f.parent
        if isinstance(f, SpecialFrame):
            raise NotSupported("assign(inherits = TRUE) in an environment whose parents end at base or the empty "
                               "environment")
        if f is None and name not in sess.globals and sess.search_path is not None:
            f = sess.search_path.holder(name)
        if f is None and name not in sess.globals:
            # (past the global environment, base's bindings are locked: R 4.5.3, assign("pi", 2, inherits = TRUE))
            try:
                sess._superassign_check(name)
            except RError as err:
                err.call = call
                raise
        frame = f
    bind(sess, frame, name, value, call)
    sess.visible = False
    return value


def bind(sess, frame, name, value, call):
    if isinstance(frame, SpecialFrame):
        if frame is EMPTY_ENV.frame:
            raise RError("cannot assign values in the empty environment", call)
        raise NotSupported("assigning in base's environment")
    if frame is None:
        sess.globals[name] = value
    else:
        frame.bindings[name] = value
        frame.missing.discard(name)


def _forced_value(sess, v, call):
    """A binding's value, a promise forced; an error the promise raises without a call is under call."""
    try:
        v = _value(sess, v)
    except RError as err:
        if call is not None and err.call is None and not err.bare:
            err.call = call
        raise
    sess.visible = True
    return v


def get(sess, call, args):
    return Callback(framed(_get(sess, call, args), call, "get"))


def _get(sess, call, args):
    args = yield from forcing(args, ["x"] + _where_order(args) + ["mode", "inherits"])
    name, _ = _name(_arg(args, "x"), call, "get")
    mode = _mode(_arg(args, "mode"), call)
    inherits = _arg(args, "inherits")
    inherits = True if inherits is None else _flag(inherits, "inherits")
    v = find(sess, _where(sess, args, call, "get()"), name, inherits, mode, "get")
    if v is _NOT_FOUND:
        raise _not_found(name, mode, call)
    return _forced_value(sess, v, call)


def get0(sess, call, args):
    return Callback(framed(_get0(sess, call, args), call, "get0"))


def _get0(sess, call, args):
    args = yield from forcing(args, ["x"] + _where_order(args) + ["mode", "inherits", "ifnotfound"])
    name, _ = _name(_arg(args, "x"), call, "get0")
    mode = _mode(_arg(args, "mode"), call)
    inherits = _arg(args, "inherits")
    inherits = True if inherits is None else _flag(inherits, "inherits")
    v = find(sess, _where(sess, args, call, "get0()"), name, inherits, mode, "get0")
    if v is _NOT_FOUND:
        sess.visible = True
        return _arg(args, "ifnotfound", NULL)
    return _forced_value(sess, v, call)


def mget(sess, call, args):
    x = _arg(args, "x")
    if not isinstance(x, RVector) or x.type != "character":
        raise RError("invalid first argument", call)
    if any(n is None for n in x.data):
        raise NotSupported("mget() of NA as a name")
    mode = _mode(_arg(args, "mode"), call)
    inherits = _arg(args, "inherits")
    inherits = False if inherits is None else _flag(inherits, "inherits")
    frame = _where(sess, args, call, "mget()")
    missing = _arg(args, "ifnotfound", MISSING)
    if missing is not MISSING:
        # (checked without a copy: an atomic fallback's elements are made one at a time, when used)
        if not (isinstance(missing, RList) or isinstance(missing, RVector) and plain(missing)):
            raise NotSupported("mget(ifnotfound =) of this kind of value")
        if len(missing.data) not in (1, len(x.data)):
            raise RError("wrong length for 'ifnotfound' argument", call)
        if isinstance(missing, RList) and any(isinstance(f, (RClosure, RBuiltin)) for f in missing.data):
            raise NotSupported("mget(ifnotfound =) with a function")
    n = len(x.data)
    with mem.reserve(n, "list", (n, "character")):
        out = []
        for i, name in enumerate(x.data):
            if name == "":
                raise RError("invalid name in position %d" % (i + 1), call)
            v = find(sess, frame, name, inherits, mode, "mget")
            if v is _NOT_FOUND:
                if missing is MISSING:
                    # (R names no call, even inside a function: "Error: value for 'a' not found", in curly quotes)
                    err = RError("value for ‘%s’ not found" % name)
                    err.contextualized = True
                    raise err
                j = i if len(missing.data) > 1 else 0
                v = missing.data[j] if isinstance(missing, RList) else RVector(missing.type, [missing.data[j]])
            out.append(_forced_value(sess, v, call))
        return RList(out, {"names": RVector("character", list(x.data))})


def delayed_assign(sess, call, args):
    """delayedAssign(x, value, eval.env, assign.env): x bound to a promise of value in eval.env; its arguments
    reach it unevaluated (eval.UNEVALUATED)."""
    xa = _arg(args, "x")
    if xa is None:
        raise _missing_error("x")
    name, _ = _name(force_arg(sess, xa), call, "delayedAssign")
    value = _arg(args, "value")
    if value is None:
        raise NotSupported("delayedAssign() without a value")
    ev, av = _arg(args, "eval.env"), _arg(args, "assign.env")
    here = _current(sess, "delayedAssign()") if ev is None or av is None else None
    eval_frame = here if ev is None else _frame(sess, force_arg(sess, ev), call, "delayedAssign()",
                                                "invalid 'eval.env' argument", "env")
    assign_frame = here if av is None else _frame(sess, force_arg(sess, av), call, "delayedAssign()",
                                                  "invalid 'assign.env' argument", "env")
    f = eval_frame
    while f is not None:
        if isinstance(f, SpecialFrame):
            raise NotSupported("delayedAssign() evaluating in an environment whose parents end at base or the empty "
                               "environment")
        f = f.parent
    bind(sess, assign_frame, name, _Promise(value.expr, eval_frame), call)
    sess.visible = False
    return NULL


# ---------------------------------------------------------------- environments as values

def _env_arg(sess, call, args, what, error="argument is not an environment"):
    v = args[0][1] if args else MISSING
    if not isinstance(v, REnv):
        raise RError(error, call)
    return _frame(sess, v, call, what)


def is_environment(sess, call, args):
    return RVector("logical", [isinstance(args[0][1], REnv)])


def globalenv(sess, call, args):
    return GLOBAL_ENV


def emptyenv(sess, call, args):
    return EMPTY_ENV


def baseenv(sess, call, args):
    return BASE_ENV


def environment_name(sess, call, args):
    v = args[0][1] if args else MISSING
    if v is GLOBAL_ENV:
        return RVector("character", ["R_GlobalEnv"])
    if isinstance(v, REnv) and isinstance(v.frame, SpecialFrame):
        return RVector("character", [v.frame.name])
    if isinstance(v, REnv) and v.label is not None:
        # (R 4.5.3: attach()'s name, after detach() too)
        return RVector("character", [v.label])
    if isinstance(v, REnv) and v.frame is None:
        raise NotSupported("environmentName() of an environment made by with() or a formula")
    return RVector("character", [""])


def parent_env(sess, call, args):
    frame = _env_arg(sess, call, args, "parent.env()")
    if frame is None:
        # (the search path: package:stats, part 2)
        raise NotSupported("parent.env() of the global environment")
    if isinstance(frame, SpecialFrame):
        if frame is EMPTY_ENV.frame:
            raise RError("the empty environment has no parent", call)
        if frame is BASE_ENV.frame:
            return EMPTY_ENV
    return _env(frame.parent)


def topenv(sess, call, args):
    """The first top level environment from envir: the global one or base's, or matchThisEnv; past the empty
    environment, the global one (R 4.5.3)."""
    v = _arg(args, "envir")
    frame = _current(sess, "topenv()") if v is None else _frame(sess, v, call, "topenv()")
    m = _arg(args, "matchThisEnv")
    target = _frame(sess, m, call, "topenv()") if isinstance(m, REnv) else _NOT_FOUND
    if m is not None and m is not NULL and not isinstance(m, REnv):
        raise NotSupported("topenv(matchThisEnv =) of this kind of value")
    while frame is not None:
        if frame is EMPTY_ENV.frame:
            # (the empty environment is never one: R 4.5.3, topenv(emptyenv(), matchThisEnv = emptyenv()) is global)
            break
        if frame is target or frame is BASE_ENV.frame:
            return _env(frame)
        if isinstance(frame, SpecialFrame):
            raise NotSupported("topenv() of an environment on the search path")
        frame = frame.parent
    return GLOBAL_ENV


def parent_frame(sess, call, args):
    """parent.frame(n): the environment the current function was called from, n calls up."""
    v = _arg(args, "n")
    n = 1
    if v is not None:
        if not (isinstance(v, RVector) and v.type in ("integer", "double", "logical") and len(v.data) == 1):
            raise NotSupported("parent.frame(n =) other than one number")
        x = v.data[0]
        # (NA and NaN are R's "invalid 'n' value"; R warns before that error for an infinite n: refused)
        if x is None or x != x:
            raise RError("invalid 'n' value", call)
        if abs(x) == float("inf") or x != int(x):
            raise NotSupported("parent.frame(n =) other than a whole number")
        n = int(x)
        if n < 1:
            raise RError("invalid 'n' value", call)
    frame = _current(sess, "parent.frame()")
    for _ in range(n):
        if frame is None:
            return GLOBAL_ENV
        frame = _caller(sess, frame)
    return _env(frame)


def _caller(sess, frame):
    """The environment frame's function was called from: its closure's entry on the evaluator's stacks."""
    if not isinstance(frame, _Frame):
        raise NotSupported("parent.frame() in an environment that isn't a function's")
    for konts in reversed(sess.stacks):
        for i in range(len(konts) - 1, -1, -1):
            k = konts[i]
            if k[0] in ("closure", "closure_exit") and k[1] is frame:
                if i and konts[i - 1][0] == "callback":
                    # (R's apply functions are closures: their frame would be FUN's parent)
                    raise NotSupported("parent.frame() of a function a builtin called")
                return k[2]
    raise NotSupported("parent.frame() of a function that isn't running")


def nargs(sess, call, args):
    frame = sess.frame
    if frame is None:
        return RVector("integer", [None])
    if not isinstance(frame, _Frame):
        raise NotSupported("nargs() in an environment that isn't a function's")
    if frame.via_recall:
        # (R counts Recall()'s arguments; Rill keeps the first call's)
        raise NotSupported("nargs() in a function Recall() called")
    if any(isinstance(a, Sym) and a.name == "..." for _, a in frame.call.args):
        raise NotSupported("nargs() of a call passing ...")
    return RVector("integer", [len(frame.call.args)])


def _count(sess, frame, every, what):
    """(every binding, the names order() will give), counted without a copy."""
    bindings = _bindings(sess, frame, what)
    return len(bindings), sum(1 for k in bindings if every or not k.startswith("."))


def order_temps(total):
    """The temporaries order() holds for an environment of `total` bindings, hidden ones too."""
    return (total, "character"), (total, "list")


def _values(sess, frame, every, what):
    """Inside a reservation of the names (order() holds them, and a hashed environment's chains)."""
    names = order(sess, frame, every, what)
    bindings = _bindings(sess, frame, what)
    if any(bindings[n] is MISSING for n in names):
        raise NotSupported("%s of an environment with a missing argument" % what)
    return names, bindings


def as_list(sess, call, args):
    x = args[0][1] if args else MISSING
    if not isinstance(x, REnv):
        return _as_list_value(x, args)
    for name, _ in args[1:]:
        if name not in ("all.names", "sorted"):
            raise NotSupported("as.list() of an environment with the argument %s" % (name or "given by position"))
    every = _arg(args, "all.names")
    every = False if every is None else _flag(every, "all.names")
    srt = _arg(args, "sorted")
    srt = False if srt is None else _flag(srt, "sorted")
    frame = _frame(sess, x, call, "as.list()")
    total, n = _count(sess, frame, every, "as.list()")
    # (the result, its names, order()'s list of every binding and chains, and the sort keys)
    with mem.reserve(n, "list", (n, "character"), *order_temps(total), (n, "character")):
        names, bindings = _values(sess, frame, every, "as.list()")
        # (promises forced in R's internal order, then sorted: R 4.5.3)
        method = Lang(sym("as.list.environment"), [call.args[0]]) if call is not None and call.args else None
        values = [_forced_member(sess, bindings, k, method, ["as.list", "as.list.environment"], "as.list()")
                  for k in names]
        pairs = sorted(zip(names, values), key=lambda p: key(p[0])) if srt else list(zip(names, values))
        sess.visible = True
        return RList([v for _, v in pairs], {"names": RVector("character", [k for k, _ in pairs])} if pairs else None)


def _forced_member(sess, bindings, k, call, frames, what):
    """bindings[k], a promise forced; an error it raises without a call is under call (with R's frames)."""
    if k not in bindings:
        raise NotSupported("%s of an environment whose promises remove its bindings" % what)
    try:
        return _value(sess, bindings[k])
    except RError as err:
        if call is not None and err.call is None and not err.bare:
            err.call = call
            err.frames = frames
        raise


def _as_list_value(x, args):
    """as.list() of NULL, a list without a class (itself) or an atomic vector with at most names (one element
    each, the names kept)."""
    if len(args) > 1:
        raise NotSupported("as.list() of a value with more arguments")
    if x is NULL:
        return RList([])
    if isinstance(x, RList) and not (x.attrs and "class" in x.attrs):
        return x
    if isinstance(x, RVector) and (not x.attrs or set(x.attrs) == {"names"}):
        with mem.reserve(len(x.data), "list"):
            return RList([RVector(x.type, [e]) for e in x.data], dict(x.attrs) if x.attrs else None)
    if plain_days(x) is not x:
        from .lists import dated_list
        return dated_list(x)
    raise NotSupported("as.list() of this kind of value")


def eapply(sess, call, args):
    from .apply import _args, _condition, _force, _invoke, _target
    # (frame_call: an error a promise raises without a call is under eapply()'s, as R names it)
    return Callback(_eapply(sess, call, args, _args, _condition, _force, _invoke, _target), frame_call=call)


def _eapply(sess, call, args, _args, _condition, _force, _invoke, _target):
    vals, extra = _args(args, ("env", "FUN", "all.names", "USE.NAMES"))
    env = yield from _force(vals["env"], call)
    if not isinstance(env, REnv):
        raise RError("argument must be an environment", call)
    frame = _frame(sess, env, call, "eapply()")
    target = yield from _target(sess, vals["FUN"], call)
    every = _flag((yield from _force(vals["all.names"], call)), "all.names") if "all.names" in vals else False
    use = _condition((yield from _force(vals["USE.NAMES"], call)), call) if "USE.NAMES" in vals else True
    total, count = _count(sess, frame, every, "eapply()")
    # (the result, its names, the values taken first, and order()'s list of every binding and chains)
    with mem.reserve(count, "list", (count, "character"), (count, "list"), *order_temps(total)):
        names, bindings = _values(sess, frame, every, "eapply()")
        # (R takes every value, forcing promises, before the first call: a FUN that changes the environment
        # doesn't change what the later calls get)
        values = []
        for n in names:
            if n not in bindings:
                raise NotSupported("eapply() of an environment whose promises remove its bindings")
            v = bindings[n]
            if isinstance(v, _Promise):
                v = yield v
            values.append(v)
        out = []
        for v in values:
            out.append((yield _invoke(target, [(None, v)], extra)))
        return RList(out, {"names": RVector("character", names)} if use else None)


# ---------------------------------------------------------------- the search path as a list

class PackageFrame(SpecialFrame):
    """The frame of a package on the search path.  held: what library() attached, name -> value; None for one of R's
    own, whose names Rill doesn't tell from base's.  parent: the next entry's frame (_linked)."""
    __slots__ = ("label", "held", "parent")

    def __init__(self, label, held=None):
        SpecialFrame.__init__(self, label)
        self.label, self.held, self.parent = label, held, BASE_ENV.frame

    @property
    def bindings(self):
        raise NotSupported("evaluating in an environment on the search path")


def _in_r(sess, name):
    """Whether one of R's own packages has the name, or may: Rill's list is without some that start with "."."""
    return name in NAMES or name in DATASETS or name in sess.builtins or name.startswith(".") or name == "ifelse" or \
        name in (sess.values.maps[-1] if sess.searched else sess.values)


def own_binding(sess, env, name):
    """What the environment of a package, or base's, has for a name: known for what library() attached; None where no
    package of R has the name; refused otherwise."""
    held = getattr(env.frame, "held", None)
    if held is not None and name in held:
        return held[name]
    if held is not None or _in_r(sess, name):
        raise NotSupported("a variable of %s's environment" % (env.label or "base"))
    return None


class _Behind:
    """The bindings of an environment that stands behind one of R's own packages: a name R has too is refused, since
    Rill can't tell whether a package before it or one after it has it."""

    def __init__(self, sess, label, held):
        self.sess, self.label, self.held = sess, label, held

    def __contains__(self, name):
        if name not in self.held:
            return False
        if _in_r(self.sess, name):
            raise NotSupported("'%s', which '%s' and R's own packages have, with some of them before it on the search "
                               "path" % (name, self.label))
        return True

    def __getitem__(self, name):
        if name not in self:
            raise KeyError(name)
        return self.held[name]

    def get(self, name, default=None):
        return self.held[name] if name in self else default

    def __iter__(self):
        return iter(self.held)

    def __len__(self):
        return len(self.held)


def _tried(name):
    """list's method of this name, on a copy that becomes the path if it can."""
    def change(self, *args, **more):
        new = list(self)
        out = getattr(new, name)(*args, **more)
        self.become(new)
        return self if out is new else out
    return change


class SearchPath(list):
    """The environments of the search path between the global one and base, in search()'s order, each with its .label.
    A part may change it as any list: lookups follow at once, through the bindings themselves (Session.values).  A
    change that is refused leaves it as it was."""

    def __init__(self, sess, places):
        list.__init__(self, places)
        self.sess = sess
        self._linked()

    def _linked(self):
        """The enclosure of each environment is the next one, base's for the last; for one that has been taken off it is
        base's too (R 4.5.3, after attach() and detach())."""
        for place, following in zip(self, [*self[1:], BASE_ENV]):
            place.frame.parent = following.frame

    def become(self, new):
        sess, held, attached, behind = self.sess, [], [], False
        for place in new:
            frame = place.frame if isinstance(place, REnv) else None
            if isinstance(frame, EnvFrame) and isinstance(frame.label, str):
                sess.note_bindings(frame.bindings)
                bindings = frame.bindings
            elif isinstance(frame, PackageFrame):
                bindings = frame.held
                if bindings is None:
                    behind = True
                    continue
                attached.append(frame.label[len("package:"):])
            else:
                raise NotSupported("a place on the search path for anything but an environment with a label")
            held.append(_Behind(sess, frame.label, bindings) if behind else bindings)
        if len({id(place.frame) for place in new}) < len(new):
            raise NotSupported("an environment that stands on the search path twice")
        if [p.frame for p in new if _of_r(p)] != [p.frame for p in self if _of_r(p)]:
            raise NotSupported("taking one of R's own packages off the search path, or moving it")
        own = sess.values.maps[-1] if sess.searched else sess.values
        for place in self:
            place.frame.parent = BASE_ENV.frame
        list.__setitem__(self, slice(None), new)
        self._linked()
        sess.attached[:], sess.searched = attached, held
        sess.values = collections.ChainMap(*held, own) if held else own

    append, extend, insert, pop, remove = map(_tried, ("append", "extend", "insert", "pop", "remove"))
    clear, reverse, sort = map(_tried, ("clear", "reverse", "sort"))
    __setitem__, __delitem__, __iadd__, __imul__ = map(_tried, ("__setitem__", "__delitem__", "__iadd__", "__imul__"))

    def entered(self, name, held):
        """library() has put a package at the front (library.attach, which has set the lookup itself)."""
        list.insert(self, 0, REnv(PackageFrame("package:" + name, held)))
        self._linked()

    def after(self, env):
        """The environment after env, or None for one that isn't on the path."""
        at = 0 if env is GLOBAL_ENV else next((i for i, p in enumerate(self, 1) if p.frame is env.frame), None)
        return None if at is None else self[at] if at < len(self) else BASE_ENV

    def masks(self, name):
        """Whether a call of this function of base's may be another's: what stands on the path has one of the name, or it
        can't be told which comes first, or what a promise will be: the call itself refuses then, or evaluates it."""
        try:
            return self.sess.attached_function(name, True) is not None
        except NotSupported:
            return True

    def holder(self, name):
        """The frame of the environment a part put on the path that has the name first, for <<-; else None."""
        behind = False
        for place in self:
            frame = place.frame
            if isinstance(frame, EnvFrame):
                if name in frame.bindings:
                    if behind and _in_r(self.sess, name):
                        raise NotSupported("<<- to '%s', which '%s' and R's own packages have" % (name, frame.label))
                    return frame
            elif frame.held is None:
                behind = True
            elif name in frame.held:
                return None
        return None


def _of_r(place):
    return isinstance(place.frame, PackageFrame) and place.frame.held is None


def search_path(sess):
    """The session's SearchPath, made when a part first asks."""
    if sess.search_path is None:
        labels = ["package:" + name for name in DEFAULT[:-1]] + ["Autoloads"]
        sess.search_path = SearchPath(sess, [REnv(PackageFrame("package:" + name, held)) for name, held in
                                             zip(sess.attached, sess.searched)]
                                      + [REnv(PackageFrame(label)) for label in labels])
    return sess.search_path


# ---------------------------------------------------------------- $, [[, names and length

def env_dollar(sess, x, name):
    """x$name and x[["name"]] of an environment: its own binding, else NULL."""
    bindings = _bindings(sess, _frame(sess, x, None, "$"), "$")
    v = bindings.get(name, NULL)
    if v is MISSING:
        raise NotSupported("$ of a missing argument")
    v = _value(sess, v)
    sess.visible = True
    return v


def _index_name(i, call, error):
    """x[["name"]]'s name: NA is "NA"; "" is R's error (R 4.5.3)."""
    if not (isinstance(i, RVector) and i.type == "character" and len(i.data) == 1):
        raise RError(error, call)
    if i.data[0] == "":
        return None
    return "NA" if i.data[0] is None else i.data[0]


def env_double_bracket(sess, x, i, call):
    name = _index_name(i, call, "wrong arguments for subsetting an environment")
    if name is None:
        raise RError("attempt to use zero-length variable name")
    return env_dollar(sess, x, name)


def env_dollar_assign(sess, x, name, value, call):
    """x$name <- value and x[["name"]] <- value on an environment: bound there (NULL too); x itself is the
    result."""
    bind(sess, _frame(sess, x, call, "$<-"), name, value, call)
    return x


def env_subassign2(sess, x, i, value, call):
    name = _index_name(i, call, "wrong args for environment subassignment")
    if name is None:
        raise RError("attempt to use zero-length variable name", call)
    return env_dollar_assign(sess, x, name, value, call)


def env_names(sess, x):
    frame = _frame(sess, x, None, "names()")
    total, n = _count(sess, frame, True, "names()")
    with mem.reserve(n, "character", *order_temps(total)):
        return RVector("character", order(sess, frame, True, "names()"))


def env_length(sess, x):
    return RVector("integer", [len(_bindings(sess, _frame(sess, x, None, "length()"), "length()"))])


def _closure(f, name):
    """A builtin that is a closure in R."""
    def run(sess, call, args):
        try:
            return f(sess, call, args)
        except RError as err:
            if err.call is call and not err.frames:
                err.frames = [name]
            raise
    return run


ENTRIES = {"new.env": new_env, "list2env": list2env, "as.environment": as_environment, "local": local,
           "assign": assign, "get": get, "get0": get0, "mget": mget, "delayedAssign": delayed_assign,
           "is.environment": is_environment, "globalenv": globalenv, "emptyenv": emptyenv, "baseenv": baseenv,
           "environmentName": environment_name, "parent.env": parent_env, "topenv": topenv,
           "parent.frame": parent_frame, "nargs": nargs, "as.list": as_list, "eapply": eapply}
for _name_ in ("new.env", "list2env", "mget", "delayedAssign", "environmentName", "parent.env",
               "topenv", "parent.frame"):
    ENTRIES[_name_] = _closure(ENTRIES[_name_], _name_)
