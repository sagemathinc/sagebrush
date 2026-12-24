"""Rill's environments (the best-80% plan's R item 1): new.env, local, assign/get/get0/mget/exists/ls/rm with
envir, delayedAssign, list2env, as.environment, as.list and eapply of an environment, parent.env, parent.frame,
environmentName, topenv, nargs, $ and [[ on an environment, and the search path's environments
(pos.to.env; attach, detach and searchpaths are searchpath.py's), as R 4.5.3 gives them (rill-tests/env/test_3.R, test_4.R).  The model, the
order of names and what is refused: design/rill.md section 5.9."""

import collections

from . import mem
from .collate import key
from .eval import (DATASETS, PLAIN, UNFORCED, Callback, EnvFrame, LazyArg, MaskScope, NotSupported, NullScope, RError,
                   ValuesCall, _Frame, _Promise, _missing_error, plain_call)
from .r_names import NAMES
from .values import (BASE_ENV, EMPTY_ENV, GLOBAL_ENV, INNER, MISSING, NULL, ExitFunction, HiddenCall, Lang, MadeCall,
                     PathFrame, check_name,
                     RBuiltin, RClosure, REnv, RList, RPairlist,
                     RVector, SpecialFrame, Sym, sym, user_marked)


# (the refusal of what reaches lapply's own frame, evalenv.py)
HIDDEN = "%s of an expression sapply(, eval) evaluates"


class HiddenFrame(EnvFrame):
    """The frame of R's own lapply(), where sapply(exprs, eval) evaluates (evalenv.py), or of another of its functions
    that calls get(), assign() and the like as its function argument (_made_in): no user variable is in it, and what
    would read or change its own is refused (_HiddenBindings)."""
    __slots__ = ()

    def __init__(self, sess, bindings=None):
        EnvFrame.__init__(self, None, None)
        self.bindings = _HiddenBindings() if bindings is None else bindings
        self.bindings.sess = sess

    def past(self, name):
        """The frame <<- binds name in from here (Session.home)."""
        if name in NAMES:
            raise NotSupported("<<- of a name of R's own in an expression sapply(, eval) evaluates")
        return self.bindings.sess.home(name, None)


class _HiddenBindings(dict):
    """A HiddenFrame's bindings.  A name isn't one of them, and is looked for in base before the global environment:
    refused for a variable with the name of one of base's."""

    def __contains__(self, name):
        if name in ("X", "FUN", "i", "FUN.VALUE", "USE.NAMES", "..."):
            self._refuse()
        maps = getattr(self.sess.values, "maps", ())[:-1]
        if name in self.sess.globals or any(name in m for m in maps):
            from .r_names import NAMES
            if name in NAMES and name not in NOT_BASE:
                raise NotSupported("a variable named %s, as one of base's, in an expression sapply(, eval) evaluates" % name)
        return False

    def get(self, name, default=None):
        name in self
        return default

    def _refuse(self, *args):
        raise NotSupported("an expression sapply(, eval) evaluates that uses the environment it runs in")

    __getitem__ = __setitem__ = __delitem__ = __iter__ = __len__ = _refuse
    keys = values = items = pop = update = setdefault = clear = copy = _refuse


# (the variables of R's functions that call another, as exists() called by each tells of some 300 common names, R 4.5.3:
# lapply()'s, which sapply(), tapply(), Filter() and aggregate() call too, vapply()'s, and those of any other)
_LAPPLY_OWN = frozenset(("X", "FUN", "i", "FUN.VALUE", "USE.NAMES", "..."))
_CALLERS_OWN = _LAPPLY_OWN | frozenset((
    "MoreArgs", "SIMPLIFY", "dots", "f", "classes", "deflt", "how", "object", "env", "MARGIN", "simplify", "ans", "d", "d2",
    "d.ans", "d.call", "dl", "dn", "dn.ans", "ds", "newX", "s.ans", "s.call", "tmp"))


class _CallerBindings(_HiddenBindings):
    """The bindings of the frame get(), assign() and the like run in as the function argument of one of R's functions:
    what they bind is gone with it."""

    def __init__(self, own, what):
        self.own, self.what = own, what

    def _own(self, name):
        if name in self.own:
            raise NotSupported("%s called by a function like lapply() of a name that function uses itself" % self.what)

    def __contains__(self, name):
        self._own(name)
        maps = getattr(self.sess.values, "maps", ())[:-1]
        if name in self.sess.globals or any(name in m for m in maps):
            from .base_names import BASE
            if name in BASE:
                raise NotSupported("%s called by a function like lapply() of a variable named as one of base's" % self.what)
        return False

    def __setitem__(self, name, value):
        self._own(name)

    def _refuse(self, *args):
        raise NotSupported("%s called by a function like lapply()" % self.what)


def _made_in(sess, call, what):
    """The frame the default environment of get(), assign() and the like is where one of R's functions calls them as its
    function argument, never the one its own call is in (R 4.5.3: x <- 9; f <- function() { x <- 1; sapply("x", get) };
    f() is 9), or None for another call."""
    if not getattr(call, "made", False) and not isinstance(call, MadeCall):
        return None
    from .apply import FUN_CALL
    own = _LAPPLY_OWN if getattr(call, "shown", None) is FUN_CALL else _CALLERS_OWN
    return HiddenFrame(sess, _CallerBindings(own, what))


# (names of R's other packages a user's variable often has, not base's)
NOT_BASE = frozenset("""cars coef cor cov data demo df dist dt end frame grid head image iris line lines lm mtcars new page pdf power
rect resid rock sd show sigma sleep stack start step stem str swiss tail terms text time title trees ts var women""".split())


# ---------------------------------------------------------------- the search path's environments

SETTLED = 24


class AttachedFrame(EnvFrame):
    """The environment of an attached data frame, list or environment (searchpath.py): its bindings are the search
    path's own map.  Its parent is the next entry (_next), which changes as others are attached, or base once detached: code
    evaluated in it finds the names past it through _Past.
    older: for a list with a name more than once, the name's earlier values, oldest first, which R keeps under the
    last one: ls() lists each and rm() uncovers the one before; given, that list's names in order; places, how often
    each stands in it, less the times rm() took it; most, the most names it had when rm() took one; added, whether
    rm() took one the list hadn't."""
    __slots__ = ("name", "older", "given", "places", "most", "added")

    def __init__(self, sess, name, bindings, older=None, given=()):
        EnvFrame.__init__(self, _PastFrame(sess, self), True)
        self.name, self.bindings, self.older, self.given, self.places = name, bindings, older, given, {}
        self.most, self.added = 0, False
        for n in given:
            self.places[n] = self.places.get(n, 0) + 1

    def check_repeated(self, what):
        """Refuse the value of a name the list repeats once names were added and there were more than SETTLED: with 24
        R 4.5.3 still gives the newest value, with 25 it can give the older one, after rm() of some too
        (rill-tests/env/test_11.R)."""
        if self.older and max(self.most, len(self.bindings)) > SETTLED and \
                (self.added or any(n not in self.places for n in self.bindings)):
            raise NotSupported("%s of an attached list that repeats a name, with so many names added" % what)

    def removing(self, name):
        """rm() takes name: what check_repeated() has to know of the names before."""
        self.most = max(self.most, len(self.bindings))
        self.added = self.added or name not in self.places

    def values_of(self, names, values):
        """values, of names as order() gives them, a repeated name's newest value first, the one get() finds (R 4.5.3:
        rill-tests/env/test_16.R, attached-twice)."""
        seen, out = {}, []
        for n, v in zip(names, values):
            k = seen[n] = seen.get(n, -1) + 1
            out.append(self.older[n][-k] if k else v)
        return out


class DataFrame(EnvFrame):
    """An environment of a list that repeats a name, for eval() and with(): older as in AttachedFrame."""
    __slots__ = ("older",)
    places = {}

    def __init__(self, parent, older):
        EnvFrame.__init__(self, parent, None)
        self.older = older

    def check_repeated(self, what):
        """(a repeated name's value is the first, then the next once rm() took that: R 4.5.3)"""

    def removing(self, name):
        """(rm() takes one: unbind())"""


def names_of(frame, bindings):
    """The names of frame's bindings, one an attached list repeats as often as R has it."""
    older = getattr(frame, "older", None)
    if not older:
        return bindings
    return list(bindings) + [n for n, vs in older.items() for _ in vs]


def unbind(sess, frame, bindings, name):
    """rm() of a name bindings has; frame is False for with()'s environment."""
    older = getattr(frame, "older", None)
    if older:
        frame.removing(name)
    if older and frame.places.get(name):
        frame.places[name] -= 1  # (with none left, the name made again comes after the others)
    if older and older.get(name):
        bindings[name] = older[name].pop()
    else:
        del bindings[name]
    if frame is not False:
        mark_removed(sess, frame, name)
        if frame is not None:
            frame.missing.discard(name)


class _Past:
    """The bindings between an AttachedFrame and the global environment, where the evaluator's lookup goes next, before
    the search path from its start: none.  A name R's lookup, which goes on past the attached object and never reaches
    the global environment, would find otherwise is refused; a global binding is passed over (get() gives None, from
    which a function's lookup goes on past the global environment too)."""
    __slots__ = ("sess", "frame")

    def __init__(self, sess, frame):
        self.sess, self.frame = sess, frame

    def __contains__(self, name):
        _check_past(self.sess, self.frame, name, "evaluating in an attached object's environment")
        return name in self.sess.globals

    def get(self, name, default=None):
        return default


class _PastFrame(EnvFrame):
    """The frame of those bindings, an AttachedFrame's parent."""
    __slots__ = ("sess", "frame")

    def __init__(self, sess, frame):
        EnvFrame.__init__(self, None, None)
        self.sess, self.frame = sess, frame
        self.bindings = _Past(sess, frame)

    def past(self, name):
        """The frame <<- binds name in from here (Session.home): a later entry's, or the global environment (None)."""
        k = _attached_index(self.sess, self.frame)
        if k is None and _maybe_r(name):
            from .base_names import BASE
            if name not in BASE:
                raise NotSupported("<<- of '%s' from a detached object's environment" % name)
        return self.sess._past_global(name, len(self.sess.attached) if k is None else k + 1)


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


def _lazy(a):
    """The step forcing an argument passed unevaluated (eval.UNEVALUATED)."""
    return (yield a.expr) if isinstance(a, LazyArg) else a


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
    check_name(v.data[0], call)
    return v.data[0], len(v.data) > 1


def _current(sess, what, calls=False):
    """The environment a call runs in: a function's frame, local()'s, or None for the global one.  calls: whether the
    answer has with()'s own functions in it, which R counts for with(NULL, ...) too."""
    if calls and sess.scopes:
        raise NotSupported("%s inside with() or a dplyr verb" % what)
    if sess._own_scopes():
        raise NotSupported("%s inside with() without envir" % what)
    if sess.data_columns is not None:
        raise NotSupported("%s in a model formula's variable" % what)
    if isinstance(sess.frame, HiddenFrame):
        raise NotSupported(HIDDEN % what)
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
        if isinstance(v.frame, HiddenFrame) and what != "eval":
            raise NotSupported(HIDDEN % what)
        return v.frame
    if kind == "envir" and isinstance(v, RVector) and v.type in ("integer", "double"):
        raise NotSupported("%s with envir = a frame number" % what)
    if kind != "pos":
        raise RError(error, call)
    from .searchpath import position
    return position(sess, v, call, what)


def _env(frame):
    """The REnv of a frame."""
    if frame is None:
        return GLOBAL_ENV
    if frame is BASE_ENV.frame:
        return BASE_ENV
    if frame is EMPTY_ENV.frame:
        return EMPTY_ENV
    if isinstance(frame, HiddenFrame):
        raise NotSupported(HIDDEN % "using the environment")
    return REnv(frame)


def _where(sess, args, call, what, default=-1):
    """The environment of envir =, else of pos (or where), else the current one."""
    envir = _arg(args, "envir")
    if envir is not None:
        return _frame(sess, envir, call, what)
    pos = _arg(args, "pos", _arg(args, "where"))
    if pos is not None:
        return _frame(sess, pos, call, what, kind="pos")
    if default != -1:
        return None
    made = _made_in(sess, call, what)
    return _current(sess, what) if made is None else made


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


FUNCTION_TYPES = {"closure", "builtin", "special"}


def plain_mode(mode):
    """The mode() a value of mode has (R 4.5.3: "integer" and "double" are "numeric", get("x", mode = "double") of 3L
    is 3)."""
    if mode in ("integer", "double"):
        return "numeric"
    if mode in FUNCTION_TYPES:
        # (each matches any function, a builtin's too: mget("sum", mode = "closure", inherits = TRUE), R 4.5.3)
        return "function"
    return "name" if mode == "symbol" else mode


def _matches(sess, v, mode):
    """Whether v has mode."""
    if mode == "any":
        return True
    mode = plain_mode(mode)
    return _mode_of(_value(sess, v)) == mode


_NOT_FOUND = object()


def _beyond(sess, name, mode, what, probe=False, start=0):
    """name past the global environment, from entry start of the attached ones."""
    maps = getattr(sess.values, "maps", None)
    values = sess.values if maps is None or not start else collections.ChainMap(*maps[start:])
    if probe and mode == "any" and (name in values or name in sess.builtins or name in DATASETS
                                    or name in NAMES or name == "ifelse"):
        return True
    if mode != "any" and maps is not None and name in values:
        # (a typed lookup goes on down the search path past a binding of another mode, R 4.5.3:
        # attach(list(mean = 5)); exists("mean", mode = "function") is TRUE)
        for m in maps[start:]:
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
    if name in values:
        v = values[name]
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
    n = len(sess.attached)
    while True:
        if isinstance(frame, SpecialFrame):
            if frame is EMPTY_ENV.frame:
                return _NOT_FOUND
            if frame is BASE_ENV.frame or frame.name[8:] in DEFAULT:
                if not _maybe_r(name):
                    return _NOT_FOUND
                from .base_names import BASE
                if inherits and frame is _entry(sess, n + 2) or name in BASE and (inherits or frame is BASE_ENV.frame):
                    # (the first of R's own packages: all the names Rill has are past it; base's, past any of them)
                    return _beyond(sess, name, mode, what, probe, n)
            raise NotSupported("%s() through base's or a package's environment" % what)
        bindings = sess.globals if frame is None else frame.bindings
        if name in bindings:
            v = bindings[name]
            if v is MISSING:
                if mode == "any":
                    if probe:
                        return v
                    if what == "mget":
                        raise NotSupported("mget() of a missing argument")
                    err = _missing_error(name, True)
                    err.call = PLAIN
                    raise err
                # (a missing argument has no mode: a typed lookup goes on to the parents, R 4.5.3)
            elif _matches(sess, v, mode):
                return v
        if not inherits:
            return _NOT_FOUND
        if frame is None:
            return _beyond(sess, name, mode, what, probe)
        if isinstance(frame, AttachedFrame):
            k = _attached_index(sess, frame)
            if k is None and _maybe_r(name):
                from .base_names import BASE
                if name not in BASE:
                    raise NotSupported("%s() from an attached object's environment once detached, of '%s'" % (what, name))
            return _beyond(sess, name, mode, what, probe, n if k is None else k + 1)
        frame = frame.parent


def _not_found(name, mode, call):
    if mode == "any":
        return RError("object '%s' not found" % name, call)
    return RError("object '%s' of mode '%s' was not found" % (name, mode), call)


# ---------------------------------------------------------------- order of names

def order(sess, frame, every, what):
    """The frame's names as an unsorted listing gives them, without those starting with "." unless every.

    A hashed environment's (the global one's, new.env()'s, an attached object's) in the order they were made.  R says of
    its own only that it is arbitrary (?ls, ?names, ?eapply; "in no particular order", ?as.list), so this one differs
    from R's (design/rill.md, section 5.9).  Without a hash table R 4.5.3 lists the newest first, and in a function's
    environment the formals, in their order, after the others (rill-tests/env/test_3.R)."""
    if frame is None:
        names = sess.globals
    elif isinstance(frame, SpecialFrame):
        if frame is not EMPTY_ENV.frame:
            raise NotSupported("%s of base's or a package's environment" % what)
        names = []
    elif isinstance(frame, AttachedFrame):
        names = _attached_order(frame)
    elif isinstance(frame, DataFrame) and any(frame.older.values()):
        raise NotSupported("%s of an environment of data that repeats a name" % what)
    elif isinstance(frame, EnvFrame):
        names = frame.bindings if frame.hashed else reversed(list(frame.bindings))
    else:
        if frame.dots is not None:
            raise NotSupported("%s of a function's environment with ..." % what)
        gone = frame.unformal or ()
        formals = [f for f in frame.closure.signature.formals if f in frame.bindings and f not in gone]
        rest = [n for n in frame.bindings if n not in formals]
        names = rest[::-1] + formals
    return [n for n in names if every or not n.startswith(".")]


def _attached_order(frame):
    """An attached object's names in the order they were made, one its list repeats as often as it has a value."""
    if not frame.older:
        return frame.bindings
    left, names = dict(frame.places), []
    for n in frame.given:
        if left[n]:
            left[n] -= 1
            names.append(n)
    return names + [n for n in frame.bindings if not frame.places.get(n)]


def mark_removed(sess, frame, name=None):
    """rm() took a binding out of frame: a function's formal, bound again later, is a new binding, first in the order
    of its names (R 4.5.3, #16133)."""
    if isinstance(frame, _Frame) and name is not None:
        if frame.unformal is None:
            frame.unformal = set()
        frame.unformal.add(name)


# ---------------------------------------------------------------- making environments

def _new_frame(parent, hashed):
    return EnvFrame(parent, hashed)


def _check_size(v):
    """new.env()'s size changes nothing here but must be a positive whole number; any other is refused."""
    if v is None:
        return
    if isinstance(v, RVector) and v.type in ("integer", "double") and len(v.data) == 1 and v.data[0] is not None:
        n = v.data[0]
        if n == n and abs(n) != float("inf") and n == int(n) and 1 <= n <= 2 ** 31 - 1:
            return
    raise NotSupported("new.env(size =) other than a positive whole number")


def new_env(sess, call, args):
    hash_ = _arg(args, "hash")
    hash_ = True if hash_ is None else _flag(hash_, "hash")
    parent = _arg(args, "parent")
    parent = _current(sess, "new.env()") if parent is None else _frame(sess, parent, call, "new.env()",
                                                                       "'enclos' must be an environment", "env")
    _check_size(_arg(args, "size"))
    return REnv(_new_frame(parent, hash_))


def _named_list(x, call):
    if not isinstance(x, RList) or isinstance(x, RPairlist):
        raise RError("first argument must be a named list", call)
    names = x.attrs.get("names") if x.attrs else None
    if x.data and (names is None or len(names.data) != len(x.data)):
        raise RError("names(x) must be a character vector of the same length as x", call)
    names = names.data if names is not None else []
    if any(n is None or n == "" for n in names):
        raise NotSupported("list2env() of a list with an empty or NA name")
    return names




def list2env(sess, call, args):
    """list2env(x, envir = NULL, parent, hash, size).  Eval's argument order (list2env) forces only envir; the
    others arrive as LazyArg and are forced here in R 4.5.3's order: hash, parent and size only to make a new
    environment, when envir is NULL, then x; an omitted hash or size forces x in its place (#16133, #16642)."""
    nul = _arg(args, "envir") in (None, NULL)
    given = dict(args)
    forced = {"envir": given.get("envir")}
    order = ("hash", "parent", "size", "x") if nul else ("x",)
    if not any(isinstance(v, LazyArg) for _, v in args):
        return _list2env_forced(sess, call, args)
    # (they run in list2env's frame, as a callback's do: a call-less warning names its call, R 4.5.3, #16133)
    callback = Callback(None, frame_call=call)

    def steps():
        for f in order:
            if f in ("hash", "size") and f not in given and "x" not in forced:
                # (an omitted hash or size defaults to a length of x, which forces x then: R 4.5.3,
                # list2env(x, NULL, parent = {x <- ...; globalenv()}) binds x's first value)
                # (inside new.env's frame: a call-less warning names new.env(hash = hash, ...), R 4.5.3)
                callback.frame_call, callback.frame_names = PLAIN, ("list2env", INNER)
                f2 = given.get("x")
                forced["x"] = (yield f2.expr) if isinstance(f2, LazyArg) else f2
                callback.frame_call, callback.frame_names = call, None
            if f == "x" and "x" in forced:
                continue
            v = given.get(f)
            forced[f] = (yield v.expr) if isinstance(v, LazyArg) else v
        return _list2env_forced(sess, call, [(f, forced.get(f, v)) for f, v in args])
    callback.steps = steps()
    return callback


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
        # (?list2env: hash = (length(x) > 100))
        hash_ = len(names) > 100 if hash_ is None else _flag(hash_, "hash")
        _check_size(_arg(args, "size"))
        frame = _new_frame(parent, hash_)
        bindings, out = frame.bindings, REnv(frame)
    # (a binding holds two references, its name and its value, which the list shares)
    with mem.reserve(len(names), "list", (len(names), "list")):
        sess.note_bindings(names)
        for n, v in zip(names, x.data):
            bindings[n] = v
            if frame is not None and not isinstance(frame, SpecialFrame):
                frame.missing.discard(n)
    return out


def as_environment(sess, call, args):
    x = args[0][1] if args else MISSING
    if isinstance(x, RList) and not isinstance(x, RPairlist):
        names = _named_list(x, call)
        # (a list as list2env() has it, ?as.environment: hashed from 101 names on)
        frame = _new_frame(EMPTY_ENV.frame, len(names) > 100)
        with mem.reserve(len(names), "list", (len(names), "list")):
            for n, v in zip(names, x.data):
                frame.bindings[n] = v
        return REnv(frame)
    if isinstance(x, REnv):
        return _env(_frame(sess, x, call, "as.environment()"))
    from .searchpath import position
    return position(sess, x, call, "as.environment()")


def pos_to_env(sess, call, args):
    """pos.to.env(x): the environment at position x of the search path."""
    x = args[0][1] if args else MISSING
    if x is NULL or isinstance(x, RVector) and x.type in ("integer", "double", "logical") and not x.data:
        raise RError("invalid 'pos' argument", call)
    if not (isinstance(x, RVector) and x.type in ("integer", "double", "logical")):
        raise NotSupported("pos.to.env() of anything but a number")
    from .searchpath import position
    # (TRUE is 1: R 4.5.3)
    return position(sess, RVector("integer", x.data) if x.type == "logical" else x, call, "pos.to.env()")


def _called_by_builtin(konts, i):
    """Whether a builtin, callCC() included, called the function whose entry is konts[i]."""
    return i > 0 and (konts[i - 1][0] == "callback" or
                      konts[i - 1][0] == "environment" and isinstance(konts[i - 1][4], ExitFunction))


def _written_call(konts, i):
    """Whether the function whose entry is konts[i], under a builtin's Callback, was called where the builtin was: by a
    call the program wrote in an argument the builtin evaluates (suppressWarnings(f())), or by a do.call() that was
    itself."""
    call, i = konts[i][1].call, _before(konts, i)
    return type(call) is Lang and isinstance(call.fn, (Sym, Lang)) or \
        isinstance(call, ValuesCall) and _is_do_call(konts, i) and _written_do_call(konts, i)


def _is_do_call(konts, i):
    return i >= 0 and konts[i][0] == "callback" and (konts[i][1].frame_names or ("",))[-1] == "do.call"


def _written_do_call(konts, i):
    """Whether the program called the do.call() of konts[i], or another such do.call() did: lapply(list(f), do.call,
    args = list()) calls f from a frame of lapply()'s."""
    while True:
        call = konts[i][1].frame_call
        if getattr(call, "made", False):
            return False
        call = getattr(call, "shown", None) or call
        if type(call) is Lang and isinstance(call.fn, (Sym, Lang)):
            return True
        i = _before(konts, i)
        if not (isinstance(call, ValuesCall) and _is_do_call(konts, i)):
            return False


def _generic_called(konts, i):
    """The place of what called the builtin generic of the method whose entry is konts[i]."""
    i = _before(konts, i)
    while i >= 0 and (konts[i][0] == "paren" or konts[i][0] == "callback" and konts[i][1].frame_call is None):
        i -= 1
    return i


def _before(konts, i):
    """The place of what called the function or builtin whose entry is konts[i], past the mark of with(NULL, ...)."""
    return i - 2 if i and _null_data(data_around(konts, i)) else i - 1


def _null_data(data):
    """Whether data (data_around) is only that of with(NULL, f()), evaluated in the environment around it."""
    return data is not None and data[1] is None and all(type(scope) is NullScope for scope, _ in data[0])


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
    if sess._in_eval():
        raise NotSupported("%s of -1 in eval" % what)
    unknown = NotSupported("%s of -1 in an argument of this function of R's" % what)
    # (here: the frame at that point of the stack, a promise's own on the way down to where it is forced: R 4.5.3,
    # f <- function(...) environmentName(...); f(as.environment(-1)) is f's frame, not the global environment)
    here = sess.frame
    for s in range(len(sess.stacks) - 1, -1, -1):
        konts = sess.stacks[s]
        for i in range(len(konts) - 1, -1, -1):
            k = konts[i]
            if k[0] in ("closure", "closure_exit"):
                if _called_by_builtin(konts, i):
                    raise NotSupported("%s of -1 in a function a builtin called" % what)
                if data_around(konts, i):
                    raise NotSupported("%s of -1 in a function called inside with()'s data" % what)
                if isinstance(getattr(k[1].call, "shown", None), HiddenCall):
                    # (a condition's handler, or a restart's function: conditions.py)
                    raise unknown
                return _caller(sess, k[1]) if k[1].via_recall else k[2]
            if k[0] in ("promise", "environment"):
                here = k[2] if k[0] == "promise" else k[1]
                continue
            if k[0] in ("catching", "finally", "finally_exit"):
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


def local(sess, call, args):
    """local(expr, envir = new.env()): expr evaluated in envir, under a call of R's own code."""
    expr = _arg(args, "expr")
    if expr is None:
        raise NotSupported("local() without an expression")
    envir = _arg(args, "envir")
    callback = Callback(None, preserve_visibility=True, jump_call=call, inline=envir is None, ends=sess.frame)
    callback.steps = _local(sess, callback, call, expr.expr, envir)
    if envir is None:
        _set_local_call(callback)
    return callback


def _set_local_call(callback):
    # (read by name in sysframes.py)
    callback.frame_call = plain_call("eval")
    # (five frames of R's own under local()'s: sys.nframe() is 6 there, R 4.5.3)
    callback.frame_names = ("local",) + (INNER,) * 5


def _local(sess, callback, call, expr, envir):
    if envir is None:
        frame = _new_frame(_current(sess, "local()"), True)
    else:
        frame = yield envir.expr
        if not isinstance(frame, REnv):
            # (R's eval() takes a list, or a number as a frame's: never a position on the search path)
            raise NotSupported("local(envir =) other than an environment")
        frame = _frame(sess, frame, call, "local()")
        if not isinstance(frame, EnvFrame):
            # (R names an error there by local()'s call, which Rill keeps only on an environment of its own)
            raise NotSupported("local() in the global environment, base's or a function's")
        _set_local_call(callback)
    # (an error the evaluator gives no call of its own is named by the frame's call: local()'s while it runs)
    saved, frame.call = frame.call, callback.frame_call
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
        try:
            f = sess.home(name, frame)
        except RError as err:
            # (past the global environment, base's bindings are locked: R 4.5.3, assign("pi", 2, inherits = TRUE))
            err.call = call
            raise
        if isinstance(f, SpecialFrame):
            raise NotSupported("assign(inherits = TRUE) in an environment whose parents end at base or the empty "
                               "environment")
        frame = f
    bind(sess, frame, name, value, call)
    sess.visible = False
    return value


def bind(sess, frame, name, value, call):
    if isinstance(frame, SpecialFrame):
        if frame is EMPTY_ENV.frame:
            raise RError("cannot assign values in the empty environment", call)
        raise NotSupported("assigning in base's or a package's environment")
    sess.note_bindings((name,))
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
        # (but R names no call for a name the promise doesn't find: get("y"), y a promise of nope, is "Error: object
        # 'nope' not found", R 4.5.3)
        if call is not None and err.call is None and not err.message.startswith("object '"):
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
                    err.callless = True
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
    callback = Callback(None, preserve_visibility=True, jump_call=call)
    callback.steps = _delayed_assign(sess, callback, call, args, xa)
    return callback


def _delayed_assign(sess, callback, call, args, xa):
    name, _ = _name((yield from _lazy(xa)), call, "delayedAssign")
    value = _arg(args, "value")
    if value is None:
        raise NotSupported("delayedAssign() without a value")
    ev, av = _arg(args, "eval.env"), _arg(args, "assign.env")
    here = None
    if ev is None or av is None:
        here = _made_in(sess, call, "delayedAssign()") or _current(sess, "delayedAssign()")
    # (both are forced in delayedAssign()'s own frame)
    callback.depth = 1
    eval_frame = here if ev is None else _frame(sess, (yield from _lazy(ev)), call, "delayedAssign()",
                                                "invalid 'eval.env' argument", "env")
    assign_frame = here if av is None else _frame(sess, (yield from _lazy(av)), call, "delayedAssign()",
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
        # (an attached object's too, whose name says it is one, R 4.5.3: attach(list(a = 1), name = "package:xyz"))
        if isinstance(frame, (AttachedFrame, PathFrame)) and frame.name.startswith("package:"):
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
    frame = ancestor(sess, _current(sess, "parent.frame()", True), n)
    # (lapply's own: for eval() to read variables through, what else it is given to refuses it, _frame)
    return REnv(frame) if isinstance(frame, HiddenFrame) else _env(frame)


def ancestor(sess, frame, n):
    """The environment n calls up from frame's function."""
    from .withdata import NULLS
    for _ in range(n):
        if any(around is frame for around, _ in NULLS):
            # (with(NULL, f()) evaluates by eval() in the environment around it: parent.frame(2) in f)
            raise NotSupported("parent.frame() of an eval call")
        for konts in reversed(sess.stacks):
            for k in reversed(konts):
                if k[0] in ("closure", "closure_exit"):
                    # (nothing runs in a function's frame before its call)
                    if k[1] is frame:
                        break
                    continue
                context = k[5] if k[0] == "environment" else k[1][5] if k[0] == "eval_exit" else None
                if context is not None and context.frame is frame:
                    # (R 4.5.3 gives an environment of eval()'s own: identical(eval(quote(parent.frame())),
                    # globalenv()) is FALSE)
                    raise NotSupported("parent.frame() of an eval call")
            else:
                continue
            break
        if frame is None:
            return None
        frame = _caller(sess, frame)
    return frame


def _caller(sess, frame):
    """The environment frame's function was called from: its closure's entry on the evaluator's stacks; for one
    Recall() called, that of the function calling Recall() (R 4.5.3: f <- function(n) if (n) Recall(n - 1) else
    parent.frame(); f(3) is the global environment)."""
    if not isinstance(frame, _Frame):
        raise NotSupported("parent.frame() in an environment that isn't a function's")
    for konts in reversed(sess.stacks):
        for i in range(len(konts) - 1, -1, -1):
            k = konts[i]
            if k[0] in ("closure", "closure_exit") and k[1] is frame:
                if frame.via_recall:
                    frame = k[2]
                    continue
                if frame.s3 is not None and frame.s3.made is None:
                    # (a method UseMethod() or NextMethod() called has the generic's caller, R 4.5.3)
                    frame = k[2]
                    continue
                at = _generic_called(konts, i) if frame.s3 is not None else -1
                if frame.s3 is not None and (frame.s3.made or _is_do_call(konts, at) and not _written_do_call(konts, at)):
                    raise NotSupported("parent.frame() of a method a function like lapply() called")
                data = data_around(konts, i)
                null = _null_data(data)
                if _called_by_builtin(konts, i - 1 if null else i) and not (
                        _is_do_call(konts, at) or _written_call(konts, i)) or \
                        null and any(scope.made for scope, _ in data[0]):
                    # (R's apply functions are closures: their frame would be FUN's parent)
                    raise NotSupported("parent.frame() of a function a builtin called")
                if data and not null:
                    # (with()'s environment, which Rill marks but doesn't keep)
                    raise NotSupported("parent.frame() of a function called inside with()'s data")
                return k[2]
    raise NotSupported("parent.frame() of a function that isn't running")


def data_around(konts, i):
    """The data, (scopes, data_columns), among which the function whose entry is konts[i] was called, or None."""
    k = konts[i - 1] if i else ("",)
    from .eval import UNFORCED
    return k[2:4] if k[0] == "environment" and k[4] is UNFORCED and (k[2] or k[3] is not None) else None


def nargs(sess, call, args):
    # (NA in a dplyr verb, dplyr 1.2.1: h <- function(a) mutate(d, z = nargs()); h(1))
    frame = None if sess.scopes and type(sess.scopes[-1][0]) is MaskScope else _current(sess, "nargs()", True)
    if sess._in_eval():
        # (R counts eval()'s own)
        raise NotSupported("nargs() in eval")
    if frame is None or frame.left:
        return RVector("integer", [None])
    if not isinstance(frame, _Frame):
        raise NotSupported("nargs() in an environment that isn't a function's")
    # (the arguments given, an empty one and each of a forwarded ... counted: R 4.5.3)
    return RVector("integer", [len(frame.actuals)])


def _count(sess, frame, every, what):
    """(every binding, the names order() will give), counted without a copy."""
    names = names_of(frame, _bindings(sess, frame, what))
    return len(names), sum(1 for k in names if every or not k.startswith("."))


def order_temps(total):
    """The temporaries order() holds for an environment of `total` bindings, hidden ones too."""
    return (total, "character"), (total, "list")


def _values(sess, frame, every, what):
    """Inside a reservation of the names (order() holds them)."""
    names = order(sess, frame, every, what)
    bindings = _bindings(sess, frame, what)
    if any(bindings[n] is MISSING for n in names):
        raise NotSupported("%s of an environment with a missing argument" % what)
    if isinstance(frame, AttachedFrame):
        frame.check_repeated(what)
    if frame is None or getattr(frame, "hashed", False):
        # (R forces promises in the order of its listing, which is arbitrary: Rill's own order would show)
        waiting = [v for v in map(bindings.get, names) if isinstance(v, _Promise) and v.value is UNFORCED and
                   isinstance(v.expr, (Lang, Sym))]
        if len(waiting) > 1:
            _force_quiet(sess, waiting, what)
    return names, bindings


# (functions whose calls change nothing and write nothing)
_QUIET = frozenset((
    "(", "+", "-", "*", "/", "^", "%%", "%/%", ":", "==", "!=", "<", ">", "<=", ">=", "&", "|", "!", "c", "list",
    "function", "[", "[[", "$", "rep", "seq", "seq_len", "seq_along", "sum", "prod", "max", "min", "mean", "median",
    "range", "abs", "sqrt", "exp", "log", "floor", "ceiling", "trunc", "round", "sign", "sin", "cos", "tan", "length",
    "names", "nchar", "toupper", "tolower", "rev", "sort", "unique", "paste", "paste0", "numeric", "character",
    "logical", "integer", "vector", "matrix", "data.frame", "quote", "is.na", "any", "all", "as.character",
    "as.numeric", "as.integer", "as.logical", "as.list", "nrow", "ncol", "dim", "t"))


def _force_quiet(sess, waiting, what):
    """Force several promises of an environment whose order R's listing makes, when no order of them can show: each is
    made of _QUIET functions and constants, of names bound to values, and of other such promises, those of an
    environment it can reach through a value among them.  Refused where one may do more, or raises an error or a
    warning: the first would be seen."""
    def refuse(*_, **__):
        raise NotSupported("%s of an environment with several promises whose order could show" % what)
    todo, seen, values = [(v.expr, v.env) for v in waiting], set(), []
    while todo or values:
        if values:
            v = values.pop()
            if isinstance(v, _Promise):
                if v.value is UNFORCED:
                    if id(v) not in seen:
                        seen.add(id(v))
                        todo.append((v.expr, v.env))
                    continue
                v = v.value
            if isinstance(v, (RList, REnv)) and id(getattr(v, "frame", v)) not in seen:
                seen.add(id(getattr(v, "frame", v)))
                if isinstance(v, RList):
                    values += v.data
                elif not isinstance(v.frame, SpecialFrame):
                    values += _bindings(sess, v.frame, what).values()
            continue
        e, env = todo.pop()
        if isinstance(e, Lang):
            f = e.fn.name if isinstance(e.fn, Sym) else None
            if f not in _QUIET or sess._binding(f, env)[0] is not None:
                refuse()
            if f == "$":
                todo.append((e.args[0][1], env))
            elif f not in ("function", "quote"):
                todo += [(v, env) for _, v in e.args]
        elif isinstance(e, Sym):
            v, _ = sess._binding(e.name, env)
            if v is MISSING or user_marked(v):
                refuse()
            values.append(v)
    outer = sess.on_warning  # (a listing inside a promise has the outer one's)
    try:
        sess.on_warning = refuse
        for v in waiting:
            if v.value is UNFORCED:
                sess.evaluate(v)
    except RError:
        refuse()
    finally:
        sess.on_warning = outer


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
    # (the result, its names, order()'s list of every binding, and the sort keys)
    with mem.reserve(n, "list", (n, "character"), *order_temps(total), (n, "character")):
        names, bindings = _values(sess, frame, every, "as.list()")
        # (promises forced in order()'s order, then sorted: R 4.5.3)
        method = Lang(sym("as.list.environment"), list(call.args)) if call is not None and call.args else None
        values = [_forced_member(sess, bindings, k, method, ["as.list", "as.list.environment"], "as.list()")
                  for k in names]
        if getattr(frame, "older", None):
            values = frame.values_of(names, values)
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
        if call is not None and err.call is None and not err.message.startswith("object '"):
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
        from .assign import ELEMENT_BYTES
        with mem.reserve(len(x.data), "list", extra_bytes=ELEMENT_BYTES * len(x.data)):
            return RList([RVector(x.type, [e]) for e in x.data], dict(x.attrs) if x.attrs else None)
    from .dates import elements, is_time
    if is_time(x):
        return elements(x)
    raise NotSupported("as.list() of this kind of value")


def eapply(sess, call, args):
    from .apply import _args, _first_true, _force, _invoke, _target
    # (frame_call: an error a promise raises without a call is under eapply()'s, as R names it)
    return Callback(_eapply(sess, call, args, _args, _first_true, _force, _invoke, _target), frame_call=call,
                    depth=1)


def _eapply(sess, call, args, _args, _first_true, _force, _invoke, _target):
    vals, extra = _args(args, ("env", "FUN", "all.names", "USE.NAMES"))
    # (FUN is matched before env is forced, R 4.5.3: eapply(stop("x"), 3) is the non-function error, and a quoted
    # name is looked up before env's own effects)
    from .apply import _given
    target = yield from _target(sess, _given(vals, "FUN", call), call)
    env = yield from _force(_given(vals, "env", call), call)
    if env is NULL:
        raise RError("use of NULL environment is defunct", call)
    if not isinstance(env, REnv):
        raise RError("argument must be an environment", call)
    from .apply import FUN_ARGS
    frame = _frame(sess, env, call, "eapply()")
    # (each flag's first element, and anything that doesn't read as TRUE is false: apply/test_42.R eapply-all-names-*,
    # eapply-use-names-*)
    every = _first_true((yield from _force(vals["all.names"], call))) is True if "all.names" in vals else False
    use = _first_true((yield from _force(vals["USE.NAMES"], call))) is True if "USE.NAMES" in vals else True
    total, count = _count(sess, frame, every, "eapply()")
    # (the result, its names, the values taken first, and order()'s list of every binding)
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
        if getattr(frame, "older", None):
            values = frame.values_of(names, values)
        out = []
        for v in values:
            out.append((yield _invoke(target, [(None, v)], extra, written=FUN_ARGS)))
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
    frame = _frame(sess, x, None, "length()")
    return RVector("integer", [len(names_of(frame, _bindings(sess, frame, "length()")))])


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


def print_environment(sess, v):
    if isinstance(v.frame, PathFrame):
        # (R prints its attributes too, the directory the package is installed in among them)
        raise NotSupported("printing a package's environment")
    if isinstance(v.frame, SpecialFrame):
        # (base's environment and the empty one, R 4.5.3: <environment: base>)
        sess.write_out("<environment: %s>\n" % v.frame.name)
        return
    if v.frame is not None:
        raise NotSupported("printing a local environment")
    if v is not GLOBAL_ENV:
        # (with()'s environment: R prints its address, which differs from run to run)
        raise NotSupported("printing an environment made by with()")
    sess.write_out("<environment: R_GlobalEnv>\n")
