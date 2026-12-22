"""Rill's environments (the best-80% plan's R item 1): new.env, local, assign/get/get0/mget/exists/ls/rm with
envir, delayedAssign, list2env, as.environment, as.list and eapply of an environment, parent.env, parent.frame,
environmentName, topenv, nargs, $ and [[ on an environment, and the search path's environments
(pos.to.env; attach, detach and searchpaths are searchpath.py's), as R 4.5.3 gives them (rill-tests/env/test_3.R, test_4.R).  The model, R's order of names and what is
refused: design/rill.md section 5.9."""

from . import mem
from .collate import key
from .eval import (DATASETS, SYNTAX_CALLS, Callback, EnvFrame, LazyArg, NotSupported, RError, _Frame, _Promise,
                   _missing_error, force_arg)
from .r_names import NAMES
from .values import (BASE_ENV, EMPTY_ENV, GLOBAL_ENV, MISSING, NULL, Lang, PathFrame, RBuiltin, RClosure, REnv, RList,
                     RVector, SpecialFrame, Sym, sym)

HASH_SIZE = 29


# ---------------------------------------------------------------- the search path's environments

class AttachedFrame(EnvFrame):
    """The environment of an attached data frame, list or environment (searchpath.py): its bindings are the search
    path's own map.  Its parent is the next entry (_next), which changes as others are attached, or base once detached: code
    evaluated in it finds the names past it through _Past.  copied, whether attach() copied an environment, whose order R's copy may keep."""
    __slots__ = ("name", "copied")

    def __init__(self, sess, name, bindings, copied):
        past = EnvFrame(None, None)
        past.bindings = _Past(sess, self)
        EnvFrame.__init__(self, past, HASH_SIZE)
        self.name, self.bindings, self.copied = name, bindings, copied


class _Past:
    """The bindings between an AttachedFrame and the global environment, where the evaluator's lookup goes next, before
    the search path from its start: none.  A name R's lookup, which goes on past the attached object and never reaches
    the global environment, would find otherwise is refused; a global variable is passed over (get() gives None)."""
    __slots__ = ("sess", "frame")

    def __init__(self, sess, frame):
        self.sess, self.frame = sess, frame

    def __contains__(self, name):
        _check_past(self.sess, self.frame, name, "evaluating in an attached object's environment")
        if name not in self.sess.globals:
            return False
        if isinstance(self.sess.globals[name], (RClosure, RBuiltin, _Promise)):
            # (a function's lookup goes on to the global environment)
            raise NotSupported("evaluating in an attached object's environment, with a global function '%s'" % name)
        return True

    def get(self, name, default=None):
        return default

    def __setitem__(self, name, value):
        # (<<- to a global variable: R finds the name nowhere past the attached object, and assigns it there)
        if name in self.sess.values or _maybe_r(name):
            raise NotSupported("<<- of '%s' from an attached object's environment" % name)
        self.sess.globals[name] = value


def _maybe_r(name):
    """Whether one of R's own packages may have name (a name with a dot first, or last.warning, R may make itself)."""
    return name in NAMES or name in DATASETS or name.startswith(".") or name == "last.warning"


def _check_past(sess, frame, name, what):
    """Refuse a lookup of name past an AttachedFrame where Rill's, along the whole search path, may find what R's
    doesn't: in an entry before it, or, once it is detached, anywhere but in base."""
    k = _attached_index(sess, frame)
    maps = sess.values.maps if hasattr(sess.values, "maps") else [sess.values]
    if any(name in m for m in maps[:len(sess.attached) if k is None else k]):
        raise NotSupported("%s, of a name an earlier entry of the search path has" % what)
    if k is None and _maybe_r(name):
        from .base_names import BASE
        if name not in BASE:
            raise NotSupported("%s once detached, of '%s'" % (what, name))


_PATH_FRAMES = {}


def _path_frame(name):
    return _PATH_FRAMES.setdefault(name, PathFrame(name))


def _entry(sess, pos):
    """The frame at position pos of the search path (1 is the global environment); the empty environment's just past
    its end, as R 4.5.3 gives it; _NOT_FOUND at any other."""
    from .packages import search
    from .searchpath import Database
    names = search(sess, None, []).data
    if pos == 1:
        return None
    if pos == len(names) + 1:
        return EMPTY_ENV.frame
    if pos < 1 or pos > len(names):
        return _NOT_FOUND
    if pos == len(names):
        return BASE_ENV.frame
    a = sess.attached[pos - 2] if pos - 2 < len(sess.attached) else None
    return a.frame if isinstance(a, Database) else _path_frame(names[pos - 1])


def _attached_index(sess, frame):
    """The index in sess.attached (and in sess.values' maps) of an AttachedFrame; None once it is detached."""
    for k, a in enumerate(sess.attached):
        if getattr(a, "frame", None) is frame:
            return k
    return None


def _next(sess, frame):
    """The frame after frame on the search path: its parent; base's, for a detached object's (R 4.5.3)."""
    if frame is None:
        return _entry(sess, 2)
    if isinstance(frame, AttachedFrame):
        k = _attached_index(sess, frame)
        return BASE_ENV.frame if k is None else _entry(sess, k + 3)
    pos = 2
    while _entry(sess, pos) is not frame:
        pos += 1
    return _entry(sess, pos + 1)


def _position(sess, x, call, what):
    """The frame of a position on the search path, or of an entry's name, with R 4.5.3's errors: as.environment()'s,
    which get(), assign(), ls() and rm() call on pos and exists() on where."""
    if x.type == "character":
        from .packages import search
        name = "NA" if x.data[0] is None else x.data[0]
        names = search(sess, None, []).data
        frame = _entry(sess, names.index(name) + 1) if name in names else _NOT_FOUND
        message = 'no item called "%s" on the search list' % name
    else:
        e = x.data[0]
        if e is None or e != e or abs(e) == float("inf"):
            raise NotSupported("%s of this position on the search path" % what)
        frame = _entry(sess, int(e))
        message = "invalid 'pos' argument"
    if frame is not _NOT_FOUND:
        return frame
    if what in ("as.environment()", "pos.to.env()"):
        raise RError(message, call)
    if what not in ("get()", "assign()", "ls()", "rm()", "exists()"):
        raise NotSupported("%s of this search path entry" % what)
    err = RError(message, Lang(sym("as.environment"), [(None, sym("where" if what == "exists()" else "pos"))]))
    err.frames = [what[:-2]]
    raise err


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


def force_in(args, order):
    """Steps forcing the arguments in order (as forcing() does), keeping the others as they are, unforced."""
    got = dict((yield from forcing(args, order)))
    return [(f, got[f] if f in got else a) for f, a in args]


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
    if isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1 and not v.attrs:
        if v.data[0] == -1:
            return _current(sess, what)
        return _position(sess, v, call, what)
    if isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) > 1:
        raise NotSupported("%s of several positions" % what)
    if isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and not v.attrs:
        return _position(sess, v, call, what)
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
        raise NotSupported("%s of base's or a package's environment" % what)
    return frame.bindings


# ---------------------------------------------------------------- lookup

# a value's mode, as get(mode =) and exists(mode =) compare it (R 4.5.3: "numeric" is integer or double)
_MODES = {"any", "function", "numeric", "logical", "character", "complex", "list", "environment", "name", "symbol",
          "language", "integer", "double", "NULL"}
# (R's type names, which get() and exists() take as a mode; any other string is "invalid 'mode' argument", R 4.5.3:
# exists("x", mode = "call") is that error, a call's mode being "language")
_R_TYPES = {"NULL", "symbol", "pairlist", "closure", "environment", "promise", "language", "special", "builtin", "char",
            "logical", "integer", "double", "complex", "character", "...", "any", "expression", "list", "externalptr",
            "bytecode", "weakref", "raw", "S4", "object", "numeric", "name", "function"}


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
        return "language"
    return None


def _mode(v, call):
    if v is None:
        return "any"
    if not (isinstance(v, RVector) and v.type == "character" and len(v.data) == 1 and v.data[0] is not None):
        raise RError("invalid '%s' argument" % "mode", call)
    if v.data[0] not in _R_TYPES:
        raise RError("invalid 'mode' argument '%s'" % v.data[0], call)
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
    elif mode == "symbol":
        mode = "name"
    if mode in ("closure", "builtin", "special"):
        # (each matches any function, a builtin's too: mget("sum", mode = "closure", inherits = TRUE), R 4.5.3)
        mode = "function"
    return _mode_of(_value(sess, v)) == mode


_NOT_FOUND = object()


def _beyond(sess, name, mode, what, probe=False):
    """name past the global environment."""
    if probe and mode == "any" and (name in sess.values or name in sess.builtins or name in DATASETS
                                    or name in NAMES or name == "ifelse"):
        return True
    if mode != "any" and name in sess.values and hasattr(sess.values, "maps"):
        # (a typed lookup goes on down the search path past a binding of another mode, R 4.5.3:
        # attach(list(mean = 5)); exists("mean", mode = "function") is TRUE)
        for m in sess.values.maps:
            if name in m and _matches(sess, m[name], mode):
                return m[name]
        # (none of the search path's own bindings is of the mode: base's functions and the datasets next, else
        # not found, R 4.5.3: attach(data.frame(rivers = c("A", "B"))); exists("rivers", mode = "numeric") is TRUE;
        # exists("pi", mode = "function") is FALSE)
        if name in sess.builtins or name == "ifelse":
            v = RBuiltin(name)
            return v if _matches(sess, v, mode) else _NOT_FOUND
        if name in DATASETS:
            # (a dataset Rill doesn't hold is refused, never reported missing: attach(list(Nile = "x"));
            # exists("Nile", mode = "numeric") is TRUE in R 4.5.3)
            v = None
            if "data.frame" in sess.builtins:
                from . import datasets
                v = datasets.value(name)
            if v is None:
                raise NotSupported("dataset '%s'" % name)
            return v if _matches(sess, v, mode) else _NOT_FOUND
        return _NOT_FOUND
    if name in sess.values:
        v = sess.values[name]
    elif name in sess.builtins or name == "ifelse":
        v = RBuiltin(name)
    elif name in DATASETS:
        # (a dataset as a bare name finds it, eval.py: get("trees") and exists("rivers", mode = "numeric") too)
        v = None
        if "data.frame" in sess.builtins:
            from . import datasets
            v = datasets.value(name)
        if v is None:
            raise NotSupported("dataset '%s'" % name)
    elif name in NAMES:
        raise NotSupported("%s() of '%s'" % (what, name))
    else:
        return _NOT_FOUND
    return v if _matches(sess, v, mode) else _NOT_FOUND


def find(sess, frame, name, inherits, mode, what, probe=False):
    """name's value from frame (None is the global environment), up its parents with inherits; else _NOT_FOUND."""
    from .packages import DEFAULT
    while True:
        if isinstance(frame, SpecialFrame):
            if frame is EMPTY_ENV.frame:
                return _NOT_FOUND
            if frame is BASE_ENV.frame or frame.name[8:] in DEFAULT:
                if not _maybe_r(name):
                    return _NOT_FOUND
                if inherits and frame is _entry(sess, len(sess.attached) + 2) and not any(
                        name in m for m in getattr(sess.values, "maps", ())[:len(sess.attached)]):
                    # (the first of R's own packages: all the names Rill has are past it)
                    return _beyond(sess, name, mode, what, probe)
            raise NotSupported("%s() through base's or a package's environment" % what)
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
        if isinstance(frame, AttachedFrame):
            _check_past(sess, frame, name, what + "() from an attached object's environment")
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
            raise NotSupported("%s of base's or a package's environment" % what)
        names = []
    elif isinstance(frame, AttachedFrame):
        names = _attached_order(frame, what)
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
        gone = frame.unformal or ()
        formals = [f for f in frame.closure.signature.formals if f in frame.bindings and f not in gone]
        rest = [n for n in frame.bindings if n not in formals]
        names = rest[::-1] + formals
    return [n for n in names if every or not n.startswith(".")]


def _attached_order(frame, what):
    """An attached object's names: a table of 29 in the order attached (R 4.5.3).  More than 24, where R's table is
    larger or grows, or a copied environment's names sharing a chain, are refused."""
    names = list(frame.bindings)
    if frame.removed or len(names) > 24 or (
            frame.copied and len({_pjw(n) % HASH_SIZE for n in names}) < len(names)):
        raise NotSupported("%s of this attached object in R's order" % what)
    return _hashed(names, HASH_SIZE)


def mark_removed(sess, frame, name=None):
    """rm() took a binding out of frame: a hashed environment's order then depends on what R's table did; a
    function's formal, rebound later, is a new binding, first in R's order (R 4.5.3, #16133)."""
    if frame is None:
        sess.globals_removed = True
    elif isinstance(frame, EnvFrame):
        frame.removed = True
    elif isinstance(frame, _Frame) and name is not None:
        if frame.unformal is None:
            frame.unformal = set()
        frame.unformal.add(name)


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


_NEW_ENV_CALL = Lang(sym("new.env"), [(n, sym(n)) for n in ("hash", "parent", "size")])


def list2env(sess, call, args):
    """list2env(x, envir = NULL, parent, hash, size).  Eval's argument order (list2env) forces only envir; the
    others arrive as LazyArg and are forced here in R 4.5.3's order: hash, parent and size only to make a new
    environment, when envir is NULL, then x; an omitted hash or size forces x in its place (#16133, #16642)."""
    nul = _arg(args, "envir") in (None, NULL)
    given = dict(args)
    forced = {"envir": given.get("envir")}
    # (they run in list2env's frame, as a callback's do: a call-less warning names its call, R 4.5.3, #16133)
    konts = sess.stacks[-1]
    konts.append(("callback", Callback(iter(()), frame_call=call)))
    try:
        for f in ("hash", "parent", "size", "x") if nul else ("x",):
            if f in ("hash", "size") and f not in given and "x" not in forced:
                # (an omitted hash or size defaults to a length of x, which forces x then: R 4.5.3,
                # list2env(x, NULL, parent = {x <- ...; globalenv()}) binds x's first value)
                # (inside new.env's frame: a call-less warning names new.env(hash = hash, ...), R 4.5.3)
                konts.append(("callback", Callback(iter(()), frame_call=_NEW_ENV_CALL)))
                try:
                    f2 = given.get("x")
                    forced["x"] = force_arg(sess, f2) if isinstance(f2, LazyArg) else f2
                finally:
                    konts.pop()
            if f == "x" and "x" in forced:
                continue
            v = given.get(f)
            forced[f] = force_arg(sess, v) if isinstance(v, LazyArg) else v
    finally:
        konts.pop()
    return _list2env_forced(sess, call, [(f, forced.get(f, v)) for f, v in args])


def _list2env_forced(sess, call, args):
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
        if isinstance(frame, AttachedFrame):
            for n, v in zip(names, x.data):
                check_attached(n, v)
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


def pos_to_env(sess, call, args):
    """pos.to.env(x): the environment at position x of the search path."""
    x = args[0][1] if args else MISSING
    if x is NULL or isinstance(x, RVector) and x.type in ("integer", "double", "logical") and not x.data:
        raise RError("invalid 'pos' argument", call)
    if not (isinstance(x, RVector) and x.type in ("integer", "double", "logical")):
        raise NotSupported("pos.to.env() of anything but a number")
    if len(x.data) > 1:
        raise NotSupported("pos.to.env() of several positions")
    if x.data[0] is None:
        raise RError("invalid 'pos' argument", call)
    if -2 < x.data[0] <= -1:
        # (where the innermost function running was called from, which counts R's own closures: in
        # environmentName(pos.to.env(-1)) that is environmentName, whose frame Rill doesn't have)
        raise NotSupported("pos.to.env(-1)")
    # (a number's attributes don't matter, and TRUE is 1: R 4.5.3)
    return _env(_position(sess, RVector("double", [x.data[0] + 0]), call, "pos.to.env()"))


# (the arguments, of builtins that are closures in R, that R forces in the function's own frame, besides sysframes.py's:
# R 4.5.3, f <- function() { x <- 2; mget("x", envir = as.environment(-1)) }; f() has f's x)
_OWN_FRAME = {("environmentName", "env"), ("parent.env", "env"), ("mget", "envir"), ("rm", "envir"),
              ("list2env", "envir"), ("new.env", "parent")}


def _calling(sess, call, what):
    """as.environment(-1): where the innermost function running was called from, even while it forces a promise of its
    caller's (R 4.5.3: g(as.environment(-1)$x) inside f reads f's x).  R's own closures count: an argument one forces
    in its own frame is where that call is; one it runs further inside (tryCatch()'s, try()'s, local()'s,
    suppressWarnings()'s) is refused, as is a tryCatch() handler."""
    from . import sysframes
    _current(sess, what)
    unknown = NotSupported("%s of -1 in an argument of this function of R's" % what)
    # (here: the frame at that point of the stack, a promise's own on the way down to where it is forced: R 4.5.3,
    # f <- function(...) environmentName(...); f(as.environment(-1)) is f's frame, not the global environment)
    here = sess.frame
    for s in range(len(sess.stacks) - 1, -1, -1):
        konts = sess.stacks[s]
        for i in range(len(konts) - 1, -1, -1):
            k = konts[i]
            if k[0] in ("closure", "closure_exit"):
                if i and konts[i - 1][0] == "callback":
                    raise NotSupported("%s of -1 in a function a builtin called" % what)
                if i and konts[i - 1][0] == "handler":
                    raise unknown
                return k[2]
            if k[0] in ("promise", "environment"):
                here = k[2] if k[0] == "promise" else k[1]
                continue
            if k[0] in ("catching", "catch_error", "error_handler"):
                raise unknown
            if k[0] == "callback" and k[1].depth == 1:
                return here
            try:
                if k[0] == "args":
                    _, e, _, _, n, plan, order = k
                    own = plan is not None and (e.fn.name, plan[order[n - 1]]) in _OWN_FRAME
                    frames = 1 if own else sysframes._argument_frames(sess, k)
                elif k[0] == "callback":
                    frames = sysframes._callback_frames(k[1], konts[i + 1] if i + 1 < len(konts) else ("eval",))
                else:
                    frames = sysframes._frames(sess, konts, i)
            except NotSupported:
                raise unknown
            if frames == 1:
                return here
            if frames:
                raise unknown
        if s:
            # (a builtin evaluating an argument itself: known where its own Callback says so)
            top = sess.stacks[s - 1][-1] if sess.stacks[s - 1] else None
            if top is None or top[0] != "callback" or top[1].depth != 1:
                raise unknown
            return here
    raise RError("no enclosing environment", call)


def _primitive_pos(sess, x, call, what, error):
    """A position given to as.environment(), a primitive."""
    if isinstance(x, RVector) and x.type in ("integer", "double") and x.data == [-1]:
        return _calling(sess, call, what)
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
    return Callback(framed(_assign(sess, call, args), call, "assign"), preserve_visibility=True, depth=1)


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
        raise NotSupported("assigning in base's or a package's environment")
    if isinstance(frame, AttachedFrame):
        check_attached(name, value)
    if frame is None:
        sess.globals[name] = value
    else:
        frame.bindings[name] = value
        frame.missing.discard(name)


def check_attached(name, value):
    """Refuse a binding on the search path that a call wouldn't find there: a function named as syntax, which the
    evaluator looks for only in frames, or a promise of one (R 4.5.3: attach(list(k = 1)); assign("(", function(x) 99,
    pos = 2); (1) is 99)."""
    if name in SYNTAX_CALLS and isinstance(value, (RClosure, RBuiltin, _Promise)):
        raise NotSupported("a function named '%s' on the search path" % name)
    if isinstance(value, _Promise) and (_maybe_r(name) or not isinstance(value.expr, (RVector, Sym)) and not (
            isinstance(value.expr, Lang) and isinstance(value.expr.fn, Sym) and value.expr.fn.name in _ARITHMETIC)):
        raise NotSupported("delayedAssign() on the search path of what may be a function")


_ARITHMETIC = frozenset(("+", "-", "*", "/", "^", "%%", "%/%", ":", "c"))


def _forced_value(sess, v, call):
    """A binding's value, a promise forced; an error the promise raises without a call is under call."""
    try:
        v = _value(sess, v)
    except RError as err:
        if call is not None and err.call is None:
            err.call = call
        raise
    sess.visible = True
    return v


def get(sess, call, args):
    return Callback(framed(_get(sess, call, args), call, "get"), depth=1)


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
    # (its arguments run in get0's frame: a call-less warning in ifnotfound names get0's call, R 4.5.3, #16133)
    return Callback(framed(_get0(sess, call, args), call, "get0"), frame_call=call, depth=1)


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
    # (one mode for every name, or one per name, each checked as its name is looked up: R 4.5.3, #16133)
    modes = _mget_modes(_arg(args, "mode"), len(x.data), call)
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
            v = find(sess, frame, name, inherits, _mget_mode(modes, i, call), "mget")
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


# (the modes mget() takes, R 4.5.3: a type's name or "any", "numeric", "function", "closure", "name"; "call" isn't
# one, and an invalid one is an error only when its name is looked up)
# (R 4.5.3's: the type names, with "numeric", "function", "name" and "symbol"; "call" is refused)
_MGET_MODES = {"any", "numeric", "function", "closure", "builtin", "special", "name", "symbol", "language", "logical",
               "integer", "double", "complex", "character", "list", "environment", "S4", "expression", "raw",
               "pairlist", "NULL", "externalptr", "weakref", "bytecode", "promise", "char", "...", "object"}


def _mget_modes(m, n, call):
    """mget(mode =): a character vector of one mode or n (none for no names), else R's errors."""
    if m is None:
        return ["any"]
    if not (isinstance(m, RVector) and m.type == "character"):
        raise RError("invalid '%s' argument" % "mode", call)
    if len(m.data) != 1 and len(m.data) != n:
        raise RError("wrong length for '%s' argument" % "mode", call)
    return list(m.data)


def _mget_mode(modes, i, call):
    """Name i's mode, checked now: "invalid 'mode' argument 'call'" for one mget() doesn't take."""
    m = modes[i if len(modes) > 1 else 0]
    if m not in _MGET_MODES:
        raise RError("invalid 'mode' argument '%s'" % ("NA" if m is None else m), call)
    return {"symbol": "name"}.get(m, m)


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
    # (both are forced in delayedAssign()'s own frame)
    konts = sess.stacks[-1]
    konts.append(("callback", Callback(iter(()), depth=1)))
    try:
        eval_frame = here if ev is None else _frame(sess, force_arg(sess, ev), call, "delayedAssign()",
                                                    "invalid 'eval.env' argument", "env")
        assign_frame = here if av is None else _frame(sess, force_arg(sess, av), call, "delayedAssign()",
                                                      "invalid 'assign.env' argument", "env")
    finally:
        konts.pop()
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
    if isinstance(v, REnv) and isinstance(v.frame, AttachedFrame):
        return RVector("character", [v.frame.name])
    if isinstance(v, REnv) and v.frame is None:
        raise NotSupported("environmentName() of an environment made by with() or a formula")
    return RVector("character", [""])


def attributes(v):
    """An environment's attributes, for attr(): an entry of the search path has its name, and a package's its path
    (None: the directory R has it in)."""
    if not isinstance(v.frame, (AttachedFrame, PathFrame)):
        return {}
    out = {"name": RVector("character", [v.frame.name])}
    if v.frame.name.startswith("package:") and isinstance(v.frame, PathFrame):
        out["path"] = None
    return out


def parent_env(sess, call, args):
    frame = _env_arg(sess, call, args, "parent.env()")
    if frame is None or isinstance(frame, (AttachedFrame, PathFrame)):
        return _env(_next(sess, frame))
    if isinstance(frame, SpecialFrame):
        if frame is EMPTY_ENV.frame:
            raise RError("the empty environment has no parent", call)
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
        # (an environment binding .packageName is a package's, so top level: R 4.5.3, #16133)
        if not isinstance(frame, SpecialFrame) and ".packageName" in getattr(frame, "bindings", ()):
            return _env(frame)
        if isinstance(frame, PathFrame) and frame.name.startswith("package:"):
            return _env(frame)
        frame = _next(sess, frame) if isinstance(frame, (AttachedFrame, PathFrame)) else frame.parent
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
    if frame is None or frame.left:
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
    return Callback(_eapply(sess, call, args, _args, _condition, _force, _invoke, _target), frame_call=call,
                    depth=1)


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
    frame = _frame(sess, x, None, "$")
    if isinstance(frame, PathFrame) and not _maybe_r(name):
        from .packages import DEFAULT
        if frame.name[8:] in DEFAULT:
            return NULL
    bindings = _bindings(sess, frame, "$")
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
           "pos.to.env": pos_to_env,
           "assign": assign, "get": get, "get0": get0, "mget": mget, "delayedAssign": delayed_assign,
           "is.environment": is_environment, "globalenv": globalenv, "emptyenv": emptyenv, "baseenv": baseenv,
           "environmentName": environment_name, "parent.env": parent_env, "topenv": topenv,
           "parent.frame": parent_frame, "nargs": nargs, "as.list": as_list, "eapply": eapply}
for _name_ in ("new.env", "list2env", "mget", "delayedAssign", "environmentName", "parent.env",
               "topenv", "parent.frame"):
    ENTRIES[_name_] = _closure(ENTRIES[_name_], _name_)
