"""attach() and detach() of a data frame, list or environment, and searchpaths() (R 4.5.3, fitted black-box: its
documentation and observed output only).

An attached object is a copy of its objects, found after the global environment's: a map at the front of sess.values,
beside the attached packages' (library.py).  Its name is an entry of sess.attached (a Database, where a package is a
plain name), so search() lists it at its position."""

import collections

from .eval import DATASETS, NotSupported, RError, force_arg, LazyArg
from .values import NULL, Lang, RList, RVector, Sym, REnv, has_class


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
    from .eval import _Promise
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
        from .eval import _Promise
        bindings = _bindings(sess, _frame(sess, what, call, "attach()"), "attach()")
        if any(isinstance(v, _Promise) for v in bindings.values()):
            raise NotSupported("attach() of an environment holding unforced promises")
        return dict(bindings)
    if what is NULL:
        raise NotSupported("attach(NULL)")
    raise RError("'attach' only works for lists, data frames and environments", call)


def _deparse(sess, expr):
    """The search name R gives an expression: a symbol's own name (no backticks), anything else deparsed on one line
    (R 4.5.3: a long list(...) call's name has no line break)."""
    if isinstance(expr, Sym):
        return expr.name
    from .fmt import deparse_lines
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
    from . import mem
    # (the copy: a binding per object, and the environment attach() returns, R 4.5.3 holding them twice)
    with mem.reserve(2 * len(objects), "list"):
        objects = dict(objects)
    maps = sess.values.maps if isinstance(sess.values, collections.ChainMap) else [sess.values]
    from .envs import AttachedFrame
    entry = Database(name, AttachedFrame(sess, name, objects, isinstance(what, REnv)))
    sess.attached.insert(k, entry)
    sess.note_bindings(objects)
    sess.values = collections.ChainMap(*(maps[:k] + [objects] + maps[k:]))
    if warn:
        _conflicts(sess, entry, objects, k)
    sess.visible = False
    return REnv(entry.frame)


def _conflicts(sess, entry, objects, k):
    """R's messages for the new objects that an earlier search position hides (the global environment) and the ones
    they hide further down (another attached data frame, list or environment)."""
    names = list(objects)
    glob = [n for n in names if n in sess.globals]
    if glob:
        sess.write_err("%s masked _by_ .GlobalEnv:\n\n    %s\n\n" % (_plural(glob), ", ".join(glob)))
    maps = sess.values.maps
    seen = set()
    for j in range(k + 1, len(sess.attached)):
        other = sess.attached[j]
        if not isinstance(other, Database):
            continue
        hit = [n for n in names if n in maps[j] and n not in seen]
        if not hit:
            continue
        seen.update(hit)
        label = other.name
        if sum(1 for a in sess.attached if isinstance(a, Database) and a.name == other.name) > 1:
            label += " (pos = %d)" % (j + 2)
        sess.write_err("%s masked from %s:\n\n    %s\n\n" % (_plural(hit), label, ", ".join(hit)))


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
    attached has no directory here."""
    from .packages import DEFAULT, search
    from .sysenv import ENVIRONMENT
    if any(isinstance(a, str) for a in sess.attached):
        raise NotSupported("searchpaths() with a package library() attached")
    library = dict(ENVIRONMENT)["R_HOME"] + "/library/"
    n = len(sess.attached) + 1
    names = search(sess, call, []).data
    return RVector("character", names[:n] + [library + p for p in DEFAULT[:-1]] + ["Autoloads", library + "base"])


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


ENTRIES = {"attach": attach, "detach": detach, "searchpaths": searchpaths}
