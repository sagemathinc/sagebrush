"""attach() and detach() of a data frame, list or environment, searchpaths() and find() (R 4.5.3, fitted black-box: its
documentation and observed output only).

An attached object is a copy of its objects, found after the global environment's: a map at the front of sess.values,
beside the attached packages' (library.py).  Its name is an entry of sess.attached (a Database, where a package is a
plain name), so search() lists it at its position."""

import collections

from .eval import DATASETS, NotSupported, RError, _Promise, force_arg, LazyArg, plain_error
from .values import NULL, RBuiltin, RClosure, REnv, RList, RPairlist, RVector, Sym, chr_, lgl


class Database:
    """An attached data frame, list or environment: its name on the search path, and its environment's frame."""
    __slots__ = ("name", "frame")

    def __init__(self, name, frame):
        self.name = name
        self.frame = frame

    def __repr__(self):
        return "Database(%r)" % self.name


def _arg(args, name):
    for tag, v in args:
        if tag == name:
            return v
    return None


def _written(arg):
    """An argument's expression as the caller wrote it: through ... it is a promise of the caller's own expression
    (R's substitute() sees that: f <- function(...) detach(...); f("b") detaches b, R 4.5.3)."""
    expr = arg.expr if isinstance(arg, LazyArg) else arg
    while isinstance(expr, _Promise):
        expr = expr.expr
    return expr


def _value(sess, v):
    return force_arg(sess, v) if isinstance(v, LazyArg) else v


def _flag(v, what, call):
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None:
        return v.data[0]
    raise NotSupported("%s = other than TRUE or FALSE" % what)


def _objects(sess, what, call):
    """The name -> value map attach() copies from a data frame, list or environment."""
    if isinstance(what, RList):
        names = what.attrs.get("names") if what.attrs else None
        if what.data and (names is None or any(n is None or n == "" for n in names.data)):
            raise RError("all elements of a list must be named", call)
        return dict(zip(names.data, what.data)) if what.data else {}
    if isinstance(what, REnv):
        from .envs import _bindings, _frame
        bindings = _bindings(sess, _frame(sess, what, call, "attach()"), "attach()")
        if any(isinstance(v, _Promise) for v in bindings.values()):
            raise NotSupported("attach() of an environment holding unforced promises")
        # (of a name an attached list repeats, the oldest value left: R 4.5.3, rill-tests/env/test_16.R, attached-again)
        older = getattr(what.frame, "older", None) or {}
        return {n: older[n][0] if older.get(n) else v for n, v in bindings.items()}
    if what is NULL:
        raise NotSupported("attach(NULL)")
    raise RError("'attach' only works for lists, data frames and environments", call)


def _deparse(sess, expr):
    """The search name R gives an expression: a symbol's own name (no backticks), anything else deparsed on one line
    (R 4.5.3: a long list(...) call's name has no line break)."""
    if isinstance(expr, Sym):
        return expr.name
    from .deparse import deparse_lines
    # (deparsed 500 wide, its lines joined by a space as they are, indentation kept, R 4.5.3:
    # list(f = function(x) {x + 1}) is named "list(f = function(x) {     x + 1 })")
    return " ".join(deparse_lines(expr, cutoff=500))


def _plural(names):
    return "The following object is" if len(names) == 1 else "The following objects are"


def attach(sess, call, args):
    """attach(what, pos = 2, name = deparse1(substitute(what)), warn.conflicts = TRUE)."""
    for tag, _ in args:
        if tag not in (None, "what", "pos", "name", "warn.conflicts"):
            raise NotSupported("attach(%s =)" % tag)
    positional = [v for tag, v in args if tag is None]
    what_arg = _arg(args, "what") or (positional[0] if positional else None)
    if what_arg is None:
        raise RError('argument "what" is missing, with no default', call)
    rest = positional[1:] if _arg(args, "what") is None else positional
    pos_arg = _arg(args, "pos") or (rest[0] if rest else None)
    expr = _written(what_arg)
    what = _value(sess, what_arg)
    objects = _objects(sess, what, call)
    name_arg = _arg(args, "name")
    if name_arg is not None:
        nm = _value(sess, name_arg)
        if not (isinstance(nm, RVector) and nm.type == "character" and len(nm.data) == 1):
            raise NotSupported("attach(name =) of this kind")
        if not nm.data[0]:
            raise RError("invalid 'name' argument", call)
        name = nm.data[0]
    else:
        name = _deparse(sess, expr)
    pos = 2
    if pos_arg is not None:
        p = _value(sess, pos_arg)
        if not (isinstance(p, RVector) and p.type in ("integer", "double", "logical") and len(p.data) == 1):
            raise NotSupported("attach(pos =) of this kind")
        e = p.data[0]
        if e is None or e != e:
            raise RError("missing value where TRUE/FALSE needed", call)
        if abs(e) == float("inf"):
            sess.warn("NAs introduced by coercion to integer range", call)
            raise RError("'pos' must be an integer", call)
        if e != int(e):
            raise NotSupported("attach(pos =) of a fractional position")
        pos = int(e)
    warn = True
    if _arg(args, "warn.conflicts") is not None:
        warn = _flag(_value(sess, _arg(args, "warn.conflicts")), "warn.conflicts", call)
    k = pos - 2
    if k < 0 or k > len(sess.attached):
        # (before the global environment, or among the packages R attaches at startup, which Rill doesn't model)
        raise NotSupported("attach(pos = %d)" % pos)
    if isinstance(what, REnv) and hasattr(what.frame, "check_repeated"):
        what.frame.check_repeated("attach()")
    from . import mem
    # (the copy: a binding per object, and the environment attach() returns, R 4.5.3 holding them twice)
    given, older = what.attrs["names"].data if isinstance(what, RList) and what.data else (), None
    with mem.reserve(2 * max(len(objects), len(given)), "list"):
        objects = dict(objects)
        if len(given) > len(objects):
            # (a name given more than once: its earlier values are kept under the last one)
            older = {}
            for n, v in reversed(list(zip(given, what.data))):
                older.setdefault(n, []).insert(0, v)
            older = {n: vs[:-1] for n, vs in older.items() if len(vs) > 1}
    maps = sess.values.maps if isinstance(sess.values, collections.ChainMap) else [sess.values]
    from .envs import AttachedFrame
    entry = Database(name, AttachedFrame(sess, name, objects, older, given if older else ()))
    sess.attached.insert(k, entry)
    sess.note_bindings(objects)
    sess.values = collections.ChainMap(*(maps[:k] + [objects] + maps[k:]))
    if warn:
        _conflicts(sess, entry, k)
    sess.visible = False
    return REnv(entry.frame)


def _conflicts(sess, entry, k):
    """R's messages for the new objects that an earlier search position hides (the global environment) and the ones
    they hide further down, each entry's in ls()'s order: a function and an object that isn't one don't hide each
    other.  Of R's own packages, only the datasets and the names of base that Rill holds are known."""
    from .base_names import BASE
    from .collate import key
    from .envs import names_of
    new = entry.frame.bindings

    def function(v):
        return isinstance(sess.evaluate(v) if isinstance(v, _Promise) else v, (RClosure, RBuiltin))
    kinds = {n: function(v) for n, v in new.items()}

    def hits(names, bindings):
        return [n for n in sorted((n for n in names if n in kinds), key=key) if function(bindings[n]) == kinds[n]]
    glob = hits(sess.globals, sess.globals)
    if glob:
        sess.write_message("%s masked _by_ .GlobalEnv:\n\n    %s\n\n" % (_plural(glob), ", ".join(glob)))
    maps = sess.values.maps
    found = []
    for j in range(k + 1, len(sess.attached)):
        other = sess.attached[j]
        if isinstance(other, str):
            found.append(("package:" + other, hits(maps[j], maps[j])))
            continue
        label = other.name
        if sum(1 for a in sess.attached if isinstance(a, Database) and a.name == other.name) > 1:
            label += " (pos = %d)" % (j + 2)
        found.append((label, hits(names_of(other.frame, maps[j]), maps[j])))
    found.append(("package:datasets", sorted((n for n in kinds if n in DATASETS and not kinds[n]), key=key)))
    # (what base holds as a value is one, but force: base.py)
    base = {n for n, v in maps[-1].items() if not isinstance(v, RClosure)}
    found.append(("package:base", sorted((n for n in kinds if n in BASE and kinds[n] == (n not in base)), key=key)))
    for label, names in found:
        if names:
            sess.write_message("%s masked from %s:\n\n    %s\n\n" % (_plural(names), label, ", ".join(names)))


def position(sess, x, call, what):
    """The frame of x as as.environment() reads it: a position on the search path, cut to a whole number, an
    entry's name, or a list's objects; its attributes don't matter.  For what = as.environment() or pos.to.env() themselves, the environment, or a list of
    them for several positions, which is the others' "invalid 'envir' argument" (R 4.5.3)."""
    from . import envs
    own = what in ("as.environment()", "pos.to.env()")

    def error(message):
        if own:
            return RError(message, call)
        if what not in ("get()", "assign()", "ls()", "rm()", "exists()"):
            return NotSupported("%s of this search path entry" % what)
        return plain_error(message)
    if x is NULL:
        raise error("using 'as.environment(NULL)' is defunct")
    if isinstance(x, RList) and not isinstance(x, RPairlist):
        return envs.as_environment(sess, call, [(None, x)]).frame
    if not isinstance(x, RVector) or x.type not in ("integer", "double", "character"):
        raise error("invalid object for 'as.environment'")
    if x.type == "character":
        # (only the first; base's environment is base's, whatever is attached under its name)
        from .packages import search
        name = "NA" if not x.data or x.data[0] is None else x.data[0]
        names = search(sess, None, []).data
        if name not in names:
            raise error('no item called "%s" on the search list' % name)
        frame = envs._entry(sess, len(names) if name == "package:base" else names.index(name) + 1)
        return envs._env(frame) if own else frame
    if not x.data:
        raise error("invalid 'pos' argument")
    frames = []
    for e in x.data:
        if e is None or e != e or abs(e) >= 2 ** 31:
            if e is not None and e == e:
                sess.warn("NAs introduced by coercion to integer range", None if own else call)
            raise error("invalid 'pos' argument")
        if int(e) != -1:
            frame = envs._entry(sess, int(e))
            if frame is envs._NOT_FOUND:
                raise error("invalid 'pos' argument")
        elif what == "pos.to.env()":
            # (where the innermost function running was called from, which counts R's own closures: in
            # environmentName(pos.to.env(-1)) that is environmentName, whose frame Rill doesn't have)
            raise NotSupported("pos.to.env(-1)")
        else:
            frame = envs._calling(sess, call, what) if own else envs._current(sess, what)
        frames.append(frame)
    if own:
        return envs._env(frames[0]) if len(frames) == 1 else RList([envs._env(f) for f in frames])
    if len(frames) > 1:
        raise RError("invalid 'envir' argument", call)
    return frames[0]


def _position(sess, e, integer, by_name, call):
    """A detach position as R 4.5.3 checks it: 1 is the global environment, 0 or a negative one and one past the
    search path are its errors; else the index into sess.attached (which may be a package's, refused later)."""
    from .packages import search
    n = len(search(sess, call, []).data)
    if e < 0:
        if by_name or integer:
            raise RError("invalid 'name' argument" if by_name else "invalid negative subscript in get1index <real>",
                         call)
        raise RError("invalid negative subscript in get1index <real>", call)
    if e == 0:
        raise RError("attempt to select less than one element in " +
                     ("integerOneIndex" if integer else "get1index <real>"), call)
    if e == 1:
        raise RError("invalid 'pos' argument", call)
    if e > n:
        raise RError("subscript out of bounds", call)
    return int(e) - 2


def detach(sess, call, args):
    """detach(name, pos = 2): an attached data frame, list or environment, by its search name (a bare name is taken
    as written: detach(d)) or position.  Packages aren't detached (refused)."""
    for tag, _ in args:
        if tag not in (None, "name", "pos"):
            raise NotSupported("detach(%s =)" % tag)
    positional = [v for tag, v in args if tag is None]
    name_arg = _arg(args, "name") or (positional[0] if positional else None)
    pos_arg = _arg(args, "pos")
    k = 0
    if name_arg is not None:
        expr = _written(name_arg)
        target = None
        if isinstance(expr, Sym):
            target = expr.name
        elif isinstance(expr, RVector) and len(expr.data) == 1:
            # (a constant as written: a string names an entry, a number is its position, R 4.5.3; NA or NaN
            # is "invalid 'name' argument")
            e = expr.data[0]
            if e is None or (expr.type == "double" and e != e):
                raise RError("invalid 'name' argument", call)
            if expr.type == "double" and abs(e) == float("inf"):
                raise RError("subscript out of bounds", call)
            if expr.type == "character":
                target = e
            elif expr.type in ("integer", "double") and e == int(e):
                k = _position(sess, e, expr.type == "integer", True, call)
            else:
                raise RError("invalid 'name' argument", call)
        else:
            # (any other expression is its own text, not evaluated, R 4.5.3: detach(d$a) after attach(d$a);
            # detach(search()[2]) is "invalid 'name' argument")
            target = _deparse(sess, expr)
        if target is not None:
            hits = [j for j, a in enumerate(sess.attached) if isinstance(a, Database) and a.name == target]
            if not hits:
                if any(a == target or ("package:" + a) == target for a in sess.attached if isinstance(a, str)):
                    raise NotSupported("detach() of a package")
                raise RError("invalid 'name' argument", call)
            k = hits[0]
    elif pos_arg is not None:
        p = _value(sess, pos_arg)
        if not (isinstance(p, RVector) and p.type in ("integer", "double") and len(p.data) == 1):
            raise NotSupported("detach(pos =) of this kind")
        e = p.data[0]
        if e is None or e != e:
            raise RError("subscript out of bounds", call)
        if abs(e) == float("inf"):
            raise RError("subscript out of bounds", call)
        if e != int(e):
            raise NotSupported("detach(pos =) of a fractional position")
        k = _position(sess, e, p.type == "integer", False, call)
    if k < 0 or k >= len(sess.attached) or not isinstance(sess.attached[k], Database):
        raise NotSupported("detach() of a package or the global environment")
    maps = list(sess.values.maps)
    maps.pop(k)
    entry = sess.attached.pop(k)
    sess.values = collections.ChainMap(*maps)
    sess.visible = False
    return REnv(entry.frame)


def searchpaths(sess, call, args):
    """searchpaths(): search(), each package as the directory it is installed in.  R's own packages are in R.home()'s
    library, at the R_HOME every session starts with (sysenv.py; Sys.setenv() doesn't move them); a package library()
    attached has no directory here.  An attached object named as a package has no element at all (R 4.5.3)."""
    from .packages import DEFAULT
    from .sysenv import ENVIRONMENT
    if any(isinstance(a, str) for a in sess.attached):
        raise NotSupported("searchpaths() with a package library() attached")
    library = dict(ENVIRONMENT)["R_HOME"] + "/library/"
    names = [a.name for a in sess.attached if not a.name.startswith("package:")]
    if any(a.name == "package:" for a in sess.attached):
        # (R makes up a package's name from the time)
        raise NotSupported("searchpaths() with an object attached as \"package:\"")
    return RVector("character", [".GlobalEnv"] + names + [library + p for p in DEFAULT[:-1]] + ["Autoloads", library + "base"])


def past_global(sess, name, start=0):
    """The frame x <<- v binds x in past the global environment, from entry start of the attached ones: the first
    attached object's that has it (R 4.5.3: attach(list(x = 1)); x <<- 2 changes the attached copy), or None, the
    global environment, for a name bound nowhere there.  One of a package's or base's is locked, R 4.5.3's
    "cannot change value of locked binding for 'pi'" (sum <- 2; sum <<- 3 too).  A name starting with "." may be
    one of base's internals, which Rill doesn't list: refused."""
    from .r_names import NAMES
    values = sess.values
    if sess.attached:
        for entry, objects in list(zip(sess.attached, values.maps))[start:]:
            if name in objects:
                if isinstance(entry, str):
                    raise RError("cannot change value of locked binding for '%s'" % name)
                return entry.frame
        values = values.maps[len(sess.attached)]
    if name in NAMES or name in DATASETS or name in values or name in sess.builtins:
        raise RError("cannot change value of locked binding for '%s'" % name)
    if name.startswith("."):
        raise NotSupported("<<- to a name starting with '.'")
    return None


# (set.seed() and the random functions make it in R's global environment, .Last.value is the last value printed, and
# Rill holds neither)
_NOT_HELD = (".Random.seed", ".Last.value")


def find(sess, call, args):
    """find(what, mode = "any", numeric = FALSE): the entries of the search path holding the name what, or with
    numeric their positions, named by them.  What R's own packages hold is R's record (r_names.py), whether Rill has
    it or not."""
    from . import envs
    from .packages import DEFAULT, search
    from .r_names import PACKAGES, mode_of
    given = dict(args)
    what = given.get("what")
    if not (isinstance(what, RVector) and what.type == "character" and what.data and what.data[0]):
        raise NotSupported("find() of anything but a name in a string")
    if not _flag(given.get("simple.words", lgl([True])), "find(simple.words", call):
        raise NotSupported("find(simple.words = FALSE)")
    numeric = _flag(given.get("numeric", lgl([False])), "find(numeric", call)
    mode = given.get("mode", chr_(["any"]))
    if not (isinstance(mode, RVector) and mode.type == "character" and len(mode.data) == 1
            and mode.data[0] in envs._MODES | envs.FUNCTION_TYPES):
        raise NotSupported("find(mode =) of this kind")
    mode = envs.plain_mode(mode.data[0])
    if any(isinstance(a, str) for a in sess.attached):
        raise NotSupported("find() with a package library() attached")
    name = what.data[0]
    if name in _NOT_HELD:
        raise NotSupported("find(\"%s\")" % name)
    if len(what.data) > 1:
        sess.warn("elements of 'what' after the first will be ignored", call)
    entries = search(sess, call, []).data
    held = [sess.globals] + [a.frame.bindings for a in sess.attached]
    at = [i for i, bindings in enumerate(held) if name in bindings and envs._matches(sess, bindings[name], mode)]
    for package in DEFAULT:
        if name in PACKAGES[package] and mode in ("any", mode_of(package, name)):
            at.append(entries.index("package:" + package, len(held)))
    found = chr_([entries[i] for i in at])
    return RVector("integer", [i + 1 for i in at], {"names": found}) if numeric else found


ENTRIES = {"attach": attach, "detach": detach, "searchpaths": searchpaths, "find": find}
