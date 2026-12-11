"""Rill's environments (the best-80% plan's R item 1): new.env, local, assign, get, get0, mget, exists' and
ls' and rm's envir, delayedAssign, list2env, as.environment, as.list and eapply of an environment, parent.env,
parent.frame, environmentName, is.environment, globalenv, emptyenv, baseenv, topenv, nargs, and $ and [[ on an
environment, as R 4.5.3 gives them (rill-tests/env/test_3.R).  Recorded from R as a black box.

An environment is an REnv: the global one has no frame; new.env() and the others make an eval.EnvFrame, in a
closure frame's shape, so lookup, <- and <<- inside local() and closures made there walk it as they walk a
function's frame.  base's environment and the empty one are values.SpecialFrame singletons: names can be looked up
through them here (the empty one has none), but no code is evaluated in an environment whose parents end at one.

The order of an environment's names, which as.list(), eapply(), names() and ls(sorted = FALSE) give:
- A function's frame and an environment that isn't hashed (new.env(hash = FALSE), and list2env() of 100 elements or
  fewer) list the newest binding first; a function's formals come last, in their order.
- A hashed environment (new.env(), the global environment) lists its hash table's chains in order, each newest
  first.  A name's chain is its PJW hash, over its bytes read as signed chars, modulo the table's size (29 unless
  new.env(size =) says).  Each new binding counts one; when the count passes 0.85 of the size, the table grows to
  floor(1.2 * size) + 1 and every chain, in order, is put again at the front of its new chain; the count is then
  the number of chains in use.  rm() lowers the count when it empties a chain.  This was fitted from env.profile()
  and checked against R on random names, insertions and removals; Rill replays it from the bindings' order, so
  after rm() has taken a binding out of a hashed environment the order is refused.

The search path (part 2, rill-tests/env/test_4.R): attach() copies a data frame's columns, a list's elements or an
environment's bindings into a database after the global environment (its frame's parent is SEARCH_REST: lookups
from it continue past it, never into the global environment), with R's report of the names it masks or that mask
it; detach(), find(), pos.to.env(), and pos/where of a database's position.  <<- past the global environment
reaches a database first (eval.py).

Refused, among others: a package's position on the search path (Rill doesn't keep each package's names apart),
detaching a package, attach() while library() has a package attached, environments that aren't new.env()'s, the global one, base's, the empty one or a
function's, printing an environment R prints by its address, and code evaluated in an environment whose parents
end at base or the empty environment.

Memory (design section 8.5): every result that holds one element per binding is reserved before it is built.
"""

import collections

from . import mem
from .collate import key
from .eval import (DATASETS, FRAME_DATASETS, UNFORCED, Callback, EnvFrame, LazyArg, NotSupported, RError, _Frame,
                   _Promise, _missing_error, force_arg)
from .r_names import NAMES
from .values import (BASE_ENV, EMPTY_ENV, GLOBAL_ENV, MISSING, NULL, Lang, RBuiltin, RClosure, REnv, RList, RVector,
                     SpecialFrame, Sym, sym)

HASH_SIZE = 29
# the parent of a database attach() put on the search path: the entries after it (packages, Autoloads, base),
# which a lookup from it searches as get() does past the global environment
SEARCH_REST = SpecialFrame("search path")


# ---------------------------------------------------------------- arguments

def _arg(args, formal, default=None):
    for name, v in args:
        if name == formal:
            return v
    return default


def _forced_arg(a):
    """One argument given as a promise (eval.CALLBACK_DOTS), forced in the evaluator's loop."""
    if isinstance(a, _Promise):
        a = yield a
    return a


def forcing(args, order):
    """Steps forcing the arguments of a builtin that gets them as promises (eval.CALLBACK_DOTS), in R's order and
    in the evaluator's own loop (a break, next or deep recursion in one is the evaluator's, never the host's): those
    in order only, so an argument R ignores (assign()'s immediate, pos beside envir) never runs."""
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
    """Steps of a closure-in-R builtin: an error they raise themselves is under its name on Rscript's "Calls:" line
    (R 4.5.3: f <- function() get("nosuch"); f() is "Calls: f -> get")."""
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
    """The frame of an environment argument (None for the global environment, a SpecialFrame for base's or the
    empty one).  kind "pos" (pos, where, as.environment()): -1 is the current environment, 1 the global one, and
    ".GlobalEnv" and "package:base" name theirs; kind "envir": a number is a frame on the call stack (refused);
    kind "env": only an environment."""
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
    if isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1 and not v.attrs:
        if v.data[0] == -1:
            return _current(sess, what)
        if v.data[0] == 1:
            return None
        return _position(sess, v.data[0], call, what)
    if isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and not v.attrs:
        if v.data[0] == ".GlobalEnv":
            return None
        if v.data[0] == "package:base":
            return BASE_ENV.frame
        for db in sess.attached:
            if not isinstance(db, str) and db.name == v.data[0]:
                return db
        raise NotSupported("%s of this search path entry" % what)
    raise RError(error, call)


def _search(sess):
    """The search path's entries after the global environment, as search() lists them: attach()'s databases (their
    frames) and packages' names."""
    from .packages import DEFAULT
    return list(sess.attached) + ["package:" + n for n in DEFAULT[:-1]] + ["Autoloads", "package:base"]


def _whole(k):
    """Whether k is a finite whole number (checked before any int(): an infinite or NaN position never reaches one)."""
    return k is not None and k == k and abs(k) != float("inf") and k == int(k)


def _position(sess, k, call, what):
    """The frame at search path position k (2 or more)."""
    rest = _search(sess)
    if not _whole(k):
        # (R warns, then names as.environment(pos) in its error: refused)
        raise NotSupported("%s of a position that isn't a whole number" % what)
    if not 2 <= k <= len(rest) + 1:
        raise RError("invalid '%s' argument" % "pos", call)
    entry = rest[int(k) - 2]
    if not isinstance(entry, str):
        return entry
    if entry == "package:base":
        return BASE_ENV.frame
    # (a package's environment: Rill doesn't keep each package's names apart)
    raise NotSupported("%s of %s on the search path" % (what, entry if entry.startswith("package:") else "a package"))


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


def _beyond(sess, name, mode, what, probe=False, after=None):
    """name past the global environment: the attached databases and packages, R's base, Rill's builtins and the
    datasets; with after (a database's frame), only what comes after it on the search path.  With probe (exists()),
    a name R has is found without its value, when its mode doesn't matter."""
    maps = sess.values.maps if isinstance(sess.values, collections.ChainMap) else [sess.values]
    if after is not None:
        k = next((k for k, m in enumerate(maps) if m is after.bindings), None)
        if k is None:
            # (a database detach() took off the search path: R keeps its old parent, Rill doesn't)
            raise NotSupported("%s() through an environment detach() took off the search path" % what)
        maps = maps[k + 1:]
    if probe and mode == "any" and (any(name in m for m in maps) or name in sess.builtins or name in DATASETS
                                    or name in NAMES or name == "ifelse"):
        return True
    # (each database and package in search order: one whose binding has another mode is passed, R 4.5.3.  The
    # binding is kept before a promise in it is forced, which may remove or replace it; a forcing that changes the
    # search path is refused)
    before = sess.values
    for m in maps:
        if name in m:
            v = m[name]
            found = _matches(sess, v, mode)
            if sess.values is not before:
                raise NotSupported("%s() whose promise changed the search path" % what)
            if found:
                return v
    if name in sess.builtins or name == "ifelse":
        v = RBuiltin(name)
    elif name in DATASETS:
        if name not in FRAME_DATASETS or "data.frame" not in sess.builtins:
            raise NotSupported("dataset '%s'" % name)
        from . import datasets, frames
        v = datasets.make_dataset(name, frames.make_df, frames._auto_rows)
    elif name in NAMES and not any(name in m for m in maps):
        raise NotSupported("%s() of '%s'" % (what, name))
    else:
        # (bound only with another mode: R 4.5.3, get("pi", mode = "function") is "not found")
        return _NOT_FOUND
    return v if _matches(sess, v, mode) else _NOT_FOUND


def find(sess, frame, name, inherits, mode, what, probe=False):
    """name's value from frame (None: the global environment), searching its parents with inherits; _NOT_FOUND if
    there is none of that mode.  A promise is returned as it is unless mode had to force it.  With probe
    (exists()), a missing argument is found too."""
    came = None
    while True:
        if isinstance(frame, SpecialFrame):
            if frame is EMPTY_ENV.frame:
                return _NOT_FOUND
            if frame is SEARCH_REST:
                return _beyond(sess, name, mode, what, probe, after=came)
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
        came, frame = frame, frame.parent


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
    elif isinstance(frame, EnvFrame) and frame.name is not None:
        # (attach()'s table: R's order there isn't the one Rill models)
        raise NotSupported("%s of an environment attach() made, in R's order" % what)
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
    """A position given to as.environment() or pos.to.env(), primitives: -1 is the environment the calling
    function was called from (R 4.5.3), an error at top level."""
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
        # (as <<- does: where name is bound, the global environment and the databases attach() made included, else
        # in the global environment; R 4.5.3)
        f, came = frame, None
        while f is not None and not isinstance(f, SpecialFrame) and name not in f.bindings:
            came, f = f, f.parent
        dbs = [db for db in sess.attached if not isinstance(db, str)]
        past_base = False
        if f is SEARCH_REST:
            # (from a database: the ones after it, then the packages and base; never the global environment, which
            # comes before it: R 4.5.3, base's pi is locked there even beside a global pi)
            later = dbs[dbs.index(came) + 1:] if came in dbs else None
            if later is None:
                raise NotSupported("assign(inherits = TRUE) through an environment detach() took off the search path")
            f = next((db for db in later if name in db.bindings), None)
            past_base = f is None
        elif f is None and name not in sess.globals:
            f = next((db for db in dbs if name in db.bindings), None)
        if isinstance(f, SpecialFrame):
            raise NotSupported("assign(inherits = TRUE) in an environment whose parents end at base or the empty "
                               "environment")
        if f is None and (past_base or name not in sess.globals):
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
    """A binding's value, a promise forced; an error the promise raises without a call is under call (R 4.5.3:
    get("a", e) of delayedAssign("a", stop("boom")) is "Error in get("a", e) : boom"), and the result prints."""
    try:
        v = _value(sess, v)
    except RError as err:
        if call is not None and err.call is None:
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
        if not (isinstance(missing, RList) or isinstance(missing, RVector) and not missing.attrs):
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
    if isinstance(v, REnv) and v.frame is None:
        raise NotSupported("environmentName() of an environment made by with() or a formula")
    if isinstance(v, REnv) and isinstance(v.frame, EnvFrame) and v.frame.name is not None:
        return RVector("character", [v.frame.name])
    return RVector("character", [""])


def parent_env(sess, call, args):
    frame = _env_arg(sess, call, args, "parent.env()")
    if frame is None:
        # (the search path: package:stats, part 2)
        raise NotSupported("parent.env() of the global environment")
    if isinstance(frame, SpecialFrame):
        if frame is EMPTY_ENV.frame:
            raise RError("the empty environment has no parent", call)
        return EMPTY_ENV
    if frame.parent is SEARCH_REST:
        raise NotSupported("parent.env() of an environment on the search path")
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
    """(every binding, the names order() will give), counted without a copy: the reservations come before the
    list, and order() goes through every binding, hidden ones too."""
    bindings = _bindings(sess, frame, what)
    return len(bindings), sum(1 for k in bindings if every or not k.startswith("."))


def order_temps(total):
    """The temporaries order() holds for an environment of `total` bindings, hidden ones too: its list of names
    and, for a hashed one, a chain entry per name (about 190 bytes a binding, measured: a string's and a list
    slot's reservation)."""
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
    """bindings[k], a promise forced; an error it raises without a call is under call (with R's frames).  A
    promise that takes a later binding out is refused (R gives an unnamed NULL in its place)."""
    if k not in bindings:
        raise NotSupported("%s of an environment whose promises remove its bindings" % what)
    try:
        return _value(sess, bindings[k])
    except RError as err:
        if call is not None and err.call is None:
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


# ---------------------------------------------------------------- the search path: attach, detach, find

def _wrapped(names, width):
    """R's list of masked names: joined by ", ", wrapped as strwrap() at 0.9 of the width (each line, its comma
    included, shorter than that), each line indented 4 (R 4.5.3, rill-tests/env/test_4.R)."""
    # (strwrap() splits at every space, inside a name too: R 4.5.3)
    words = ", ".join(names).split()
    lines, line = [], "   "
    for w in words:
        if len(line) > 3 and len(line) + 1 + len(w) >= 0.9 * width:
            lines.append(line)
            line = "   "
        line += " " + w
    lines.append(line)
    return "\n".join(lines)


def _is_function(v):
    return isinstance(v, (RClosure, RBuiltin))


# R's attached packages' objects that aren't functions and that Rill doesn't define (R 4.5.3, recorded as a black
# box: ls() of stats, graphics, grDevices, utils, methods and base, less functions, less names starting with ".")
_PACKAGE_OBJECTS = frozenset(("blues9", "colorspaces", "Hershey", "osVersion", "p.adjust.methods", "R.version",
                              "R.version.string", "SweaveSyntaxLatex", "SweaveSyntaxNoweb", "version"))


def _kind(v):
    """Whether a binding is a function, for the conflict report: a promise not yet forced is refused, never forced
    there (R 4.5.3 reports without forcing it)."""
    if isinstance(v, _Promise):
        if v.value is UNFORCED:
            raise NotSupported("attach() reporting conflicts with a promise not yet forced")
        v = v.value
    return _is_function(v)


def _package_clash(sess, names, bindings):
    """attach()'s names that a package's object of the same kind has: R reports them as masked from that package
    (R 4.5.3: attach(list(pi = 3)) masks pi from package:base), which Rill can't name: refused."""
    base = sess.values.maps[-1] if isinstance(sess.values, collections.ChainMap) else sess.values
    for n in names:
        fun = _kind(bindings[n])
        if n in sess.builtins or n == "ifelse":
            if fun:
                raise NotSupported("attach() of a name a package's function has")
        elif n in base or n in DATASETS:
            if not fun:
                raise NotSupported("attach() of a name a package's object has")
        elif n in NAMES:
            # (a name R's packages have that Rill doesn't: a function, unless it is one of their other objects)
            if n.startswith("."):
                raise NotSupported("attach() of a name R's packages have")
            if fun != (n not in _PACKAGE_OBJECTS):
                continue
            raise NotSupported("attach() of a name a package's %s has" % ("function" if fun else "object"))


def _masks(sess, frame, names):
    """R's report of what a new database masks or is masked by: the global environment's names, then each other
    database's, in search order, each only where both objects are functions or neither is (R 4.5.3: a numeric k
    over another database's function k is silent).  A database named as another entry is shown with its position,
    the global environment as pos = 1."""
    if ".conflicts.OK" in frame.bindings:
        return ""
    shown = [".GlobalEnv"] + [n if isinstance(n, str) else n.name for n in sess.attached]
    kinds = {n: _kind(frame.bindings[n]) for n in names}
    out = []

    def report(hits, where):
        if hits:
            out.append("The following %s masked %s:\n\n%s\n\n" % (
                "object is" if len(hits) == 1 else "objects are", where, _wrapped(hits, sess.options["width"])))
    def same(n, v):
        return kinds[n] == _kind(v)
    report([n for n in names if n in sess.globals and same(n, sess.globals[n])],
           "_by_ .GlobalEnv" + (" (pos = 1)" if shown.count(".GlobalEnv") > 1 else ""))
    for k, db in enumerate(sess.attached):
        if db is frame:
            continue
        if isinstance(db, str):
            # (attach() refuses while library() has a package attached)
            continue
        where = "from " + db.name + (" (pos = %d)" % (k + 2) if shown.count(db.name) > 1 else "")
        report([n for n in names if n in db.bindings and same(n, db.bindings[n])], where)
    return "".join(out)


def attach(sess, call, args):
    return Callback(framed(_attach(sess, call, args), call, "attach"), preserve_visibility=True)


def _attach(sess, call, args):
    """attach(what, pos = 2, name, warn.conflicts = TRUE): a copy of a data frame's columns, a list's elements or an
    environment's bindings put on the search path after the global environment.  Its arguments reach it
    as promises (eval.CALLBACK_DOTS), forced in the evaluator's loop: name defaults to what as written."""
    from .fmt import deparse
    from .frames import is_df
    wa = _arg(args, "what")
    if wa is None:
        raise _missing_error("what")
    # (R 4.5.3 forces pos, then what, then name; warn.conflicts once the database is attached)
    pa = _arg(args, "pos")
    if pa is not None:
        pos = (yield from _forced_arg(pa))
        if not (isinstance(pos, RVector) and pos.type in ("integer", "double") and pos.data == [2]):
            raise NotSupported("attach(pos =) other than 2")
    what = (yield from _forced_arg(wa))
    na = _arg(args, "name")
    if na is not None:
        nv = (yield from _forced_arg(na))
        if not (isinstance(nv, RVector) and nv.type == "character" and len(nv.data) == 1 and nv.data[0]):
            raise NotSupported("attach(name =) other than one string")
        name = nv.data[0]
    else:
        # (a symbol is its name, a non-syntactic one without backticks: R 4.5.3, attach(`a b`) is "a b"; a value
        # do.call() passed R deparses whole, structure() and all: refused)
        from .eval import _Literal
        if isinstance(wa.expr, _Literal):
            raise NotSupported("attach() of a value without name =")
        name = wa.expr.name if isinstance(wa.expr, Sym) else deparse(wa.expr)
        if "\n" in name:
            raise NotSupported("attach() of an expression written over several lines, without name =")
    if isinstance(what, REnv):
        f = _frame(sess, what, call, "attach()")
        if not isinstance(f, EnvFrame) or any(v is MISSING or isinstance(v, _Promise) for v in f.bindings.values()):
            raise NotSupported("attach() of this environment")
        items, count = f.bindings, len(f.bindings)
    elif isinstance(what, RList) and (is_df(what) or not (what.attrs and "class" in what.attrs)):
        nm = what.attrs.get("names") if what.attrs else None
        if what.data and (nm is None or any(n is None or n == "" for n in nm.data)):
            raise NotSupported("attach() of a list with an empty or NA name")
        items, count = what, len(what.data)
    else:
        raise RError("'attach' only works for lists, data frames and environments", call)
    for db in sess.attached:
        if isinstance(db, str):
            # (a package library() attached: whether R reports what the database masks there isn't recorded)
            raise NotSupported("attach() while a package is attached with library()")
    frame = EnvFrame(SEARCH_REST, None)
    frame.name = name
    # (counted first: the database's bindings, and the names seen while checking for a repeated one, are
    # reserved before any is made)
    with mem.reserve(count, "list", (count, "list"), (count, "list")):
        if not isinstance(items, dict) and count and len(set(items.attrs["names"].data)) != count:
            # (R keeps both bindings of a repeated name; a Rill environment holds one)
            raise NotSupported("attach() of a list with a repeated name")
        if isinstance(items, dict):
            for n, v in items.items():
                frame.bindings[n] = v
        elif count:
            for n, v in zip(items.attrs["names"].data, items.data):
                frame.bindings[n] = v
    # (everything that can refuse runs before the database is attached: the names' collation, package clashes)
    names = sorted(frame.bindings, key=key)
    if ".conflicts.OK" not in frame.bindings:
        _package_clash(sess, names, frame.bindings)
    from .library import _push
    sess.attached.insert(0, frame)
    sess.values = _push(sess.values, frame.bindings)
    wc = _arg(args, "warn.conflicts")
    if wc is None or not isinstance(wc, _Promise) or isinstance(wc.expr, RVector):
        # (absent or a constant: nothing runs that could change the database)
        warn = True if wc is None else _flag((yield from _forced_arg(wc)), "warn.conflicts")
    else:
        # (an expression may change the database or the search path: R reports conflicts with what it left, or fails
        # when it detached the database: refused.  The two snapshots of the bindings are reserved while it runs)
        n = len(frame.bindings)
        with mem.reserve(0, "list", (n, "list"), (n, "list")):
            snapshot = ({k: id(v) for k, v in frame.bindings.items()}, sess.values)
            warn = _flag((yield from _forced_arg(wc)), "warn.conflicts")
            # (a changed count is a change, found without a second, larger snapshot; both are let go inside the
            # reservation)
            changed = (len(frame.bindings) != n
                       or ({k: id(v) for k, v in frame.bindings.items()}, sess.values) != snapshot)
            del snapshot
        if changed or frame not in sess.attached:
            raise NotSupported("attach() whose warn.conflicts changed the database or the search path")
    if warn:
        text = _masks(sess, frame, names)
        if text:
            sess.write_err(text)
    sess.visible = False
    return REnv(frame)


def detach(sess, call, args):
    return Callback(framed(_detach(sess, call, args), call, "detach"), preserve_visibility=True)


def _detach(sess, call, args):
    """detach(name, pos = 2): take a database attach() put on the search path off it (by name, written as a symbol
    or a string, or by position).  A package is refused."""
    na, pa = _arg(args, "name"), _arg(args, "pos")
    co = _arg(args, "character.only")
    chars = False if co is None else _flag((yield from _forced_arg(co)), "character.only")
    for n in ("unload", "force"):
        if _arg(args, n) is not None:
            raise NotSupported("detach(%s =)" % n)
    k = label = None
    if na is not None:
        # (the name as written, never evaluated unless character.only: a symbol, a string, a number, or any other
        # call's deparse, R 4.5.3: detach(paste0("d", "b")) is "invalid 'name' argument")
        e = na.expr if isinstance(na, _Promise) else na
        if chars:
            v = (yield from _forced_arg(na))
            if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1):
                raise RError("invalid '%s' argument" % "name", call)
            label = v.data[0]
        elif isinstance(e, Sym):
            label = e.name
        elif isinstance(e, RVector) and len(e.data) == 1 and not e.attrs and e.type == "character":
            label = e.data[0]
        elif isinstance(e, RVector) and len(e.data) == 1 and not e.attrs and e.type in ("integer", "double"):
            k = e.data[0]
        else:
            from .fmt import deparse
            label = deparse(e)
    else:
        k = 2
        if pa is not None:
            v = (yield from _forced_arg(pa))
            if not (isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1):
                raise RError("invalid '%s' argument" % "pos", call)
            k = v.data[0]
    # (the search path as it is after the arguments ran: R 4.5.3, a pos that attaches or detaches counts)
    rest = _search(sess)
    if label is not None:
        shown = [".GlobalEnv"] + [x if isinstance(x, str) else x.name for x in rest]
        if label not in shown:
            raise RError("invalid '%s' argument" % "name", call)
        k = shown.index(label) + 1
        if k == 1:
            raise RError("invalid '%s' argument" % "pos", call)
    if k is not None and (k != k or k == float("inf") or _whole(k) and k > len(rest) + 1):
        # (R 4.5.3 indexes search() with it: "Error in search()[[pos]] : subscript out of bounds")
        err = RError("subscript out of bounds", Lang(sym("[["), [(None, Lang(sym("search"), [])), (None, sym("pos"))]))
        err.frames = ["detach"]
        raise err
    if not _whole(k) or not 2 <= k:
        raise NotSupported("detach() of this position")
    entry = rest[int(k) - 2]
    if isinstance(entry, str):
        raise NotSupported("detach() of %s" % entry)
    sess.attached.remove(entry)
    maps = [m for m in sess.values.maps if m is not entry.bindings]
    sess.values = collections.ChainMap(*maps) if len(maps) > 1 else maps[0]
    sess.visible = False
    return REnv(entry)


def find_on_path(sess, call, args):
    """find(what, mode): the search path entries that have `what` (of that mode), as search() names them."""
    for n, _ in args:
        if n not in ("what", "mode"):
            raise NotSupported("find(%s =)" % n)
    what = _arg(args, "what")
    if not (isinstance(what, RVector) and what.type == "character" and len(what.data) == 1 and what.data[0]):
        raise NotSupported("find() of other than one name")
    name = what.data[0]
    mode = _mode(_arg(args, "mode"), call)
    out = []
    if name in sess.globals and _matches(sess, sess.globals[name], mode):
        out.append(".GlobalEnv")
    for db in sess.attached:
        if isinstance(db, str):
            raise NotSupported("find() while a package is attached with library()")
        if name in db.bindings and _matches(sess, db.bindings[name], mode):
            out.append(db.name)
    if name in sess.builtins or name in NAMES or name in DATASETS or name in _base_values(sess) or name == "ifelse":
        # (which package has it: Rill doesn't keep each package's names apart)
        raise NotSupported("find() of a name R's packages have")
    return RVector("character", out)


def _base_values(sess):
    return sess.values.maps[-1] if isinstance(sess.values, collections.ChainMap) else sess.values


def pos_to_env(sess, call, args):
    x = args[0][1] if args else MISSING
    if not (isinstance(x, RVector) and x.type in ("integer", "double") and len(x.data) == 1):
        raise RError("invalid '%s' argument" % "pos", call)
    return _env(_primitive_pos(sess, x, call, "pos.to.env()", "invalid '%s' argument" % "pos"))


def _closure(f, name):
    """A builtin that is a closure in R: an error it raises itself is under its name on Rscript's "Calls:" line
    (R 4.5.3: f <- function() get("nosuch"); f() is "Calls: f -> get")."""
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
           "parent.frame": parent_frame, "nargs": nargs, "as.list": as_list, "eapply": eapply, "attach": attach,
           "detach": detach, "find": find_on_path, "pos.to.env": pos_to_env}
for _name_ in ("new.env", "list2env", "mget", "delayedAssign", "environmentName", "parent.env", "topenv",
               "parent.frame", "find"):
    ENTRIES[_name_] = _closure(ENTRIES[_name_], _name_)
