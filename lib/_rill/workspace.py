"""Rill's ls, rm and exists on the global environment (first-hour item fh-085), as R 4.5.3 gives them
(rill-tests/env/test_1.R).

What R does, observed with the corpus oracle (R 4.5.3) as a black box:

- ls() lists the global environment's names in R's collation (collate.py: "_u" "a" "A" "b" "B" "b1"), leaving
  out names that start with "." unless all.names = TRUE; an empty environment gives character(0).
- rm(...) takes names or strings, unevaluated (rm(x), rm("x")); list = a character vector is removed first, then
  the `...` names.  Each name not in the global environment warns "object 'x' not found" in rm's call, one warning
  per name, in order (rm(x, x) removes x, then warns).  Anything else in `...` is "... must contain names or
  character strings".  rm returns NULL invisibly.  A name R's base defines (pi) is never removed from base: only
  the global environment's binding is.
- exists("x") is TRUE for a variable of the global environment, or for a name R's attached packages or datasets
  define (sum, pi, mtcars); with inherits = FALSE, only for the global environment's.  A first argument longer
  than one is "first argument has length > 1"; "" or one that isn't a string, "invalid first argument"; NA is
  FALSE.
- Inside with(), ls(), rm() and exists(inherits = FALSE) act on with()'s environment, not the global one
  (with(mtcars, ls()) lists its columns; rm(x) there warns for a global x and leaves it), and exists() searches
  with()'s environments before the global one (rill-tests/env/test_2.R).
- ls's other arguments (name, pos, envir, pattern, sorted), rm's pos, envir and inherits, and exists' where,
  envir, frame and mode are refused.

Memory (design section 8.5): ls reserves its result and the names' sort keys before building them.
"""

from . import mem
from .collate import key
from .eval import DATASETS, NotSupported, RError
from .r_names import NAMES
from .values import NULL, RVector, Sym


def _arg(args, formal):
    for name, v in args:
        if name == formal:
            return v
    return None


def _flag(v, what):
    if isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None:
        return v.data[0]
    raise NotSupported("%s = other than TRUE or FALSE" % what)


def _frame(sess):
    """The environment ls, rm and exists(inherits = FALSE) act on: the innermost with() environment, else the
    global one (rill-tests/env/test_2.R)."""
    return sess.scopes[-1][0] if sess.scopes else sess._bindings(sess.frame)


def ls(sess, call, args):
    for name, _ in args:
        if name != "all.names":
            raise NotSupported("ls() with the argument %s" % (name or "given by position"))
    a = _arg(args, "all.names")
    every = False if a is None else _flag(a, "all.names")
    # (counted first, without a copy: the result and its sort keys are reserved before either is built)
    env = _frame(sess)
    n = sum(1 for k in env if every or not k.startswith("."))
    with mem.reserve(n, "character", (n, "character")):
        return RVector("character", sorted((k for k in env if every or not k.startswith(".")), key=key))


def rm(sess, call, args):
    lst = _arg(args, "list")
    for name, v in args:
        if name in ("pos", "envir", "inherits"):
            raise NotSupported("rm() with %s" % name)
    if lst is not None:
        if not (isinstance(lst, RVector) and lst.type == "character" and not lst.attrs):
            raise NotSupported("rm(list = ) other than a character vector")
        if any(e is None for e in lst.data):
            raise NotSupported("rm(list = ) with NA")
    # (R combines list= and the `...` names into one character vector: reserved before it is built, and every
    # name checked before any is removed)
    with mem.reserve((len(lst.data) if lst is not None else 0) + sum(1 for name, _ in args if name != "list"),
                     "character"):
        _remove(sess, call, args, list(lst.data) if lst is not None else [])
    sess.visible = False
    return NULL


def _remove(sess, call, args, todo):
    from .eval import LazyArg
    for name, v in args:
        if name == "list":
            continue
        e = v.expr if isinstance(v, LazyArg) else v
        if isinstance(e, Sym):
            todo.append(e.name)
        elif isinstance(e, RVector) and e.type == "character" and len(e.data) == 1 and e.data[0] is not None:
            todo.append(e.data[0])
        else:
            raise RError("... must contain names or character strings", call)
    bindings = _frame(sess)
    for n in todo:
        if n in bindings:
            del bindings[n]
            if sess.frame is not None and not sess.scopes:
                sess.frame.missing.discard(n)
        else:
            sess.warn("object '%s' not found" % n, call)


def exists(sess, call, args):
    for name, _ in args:
        if name not in ("x", "inherits"):
            raise NotSupported("exists() with %s" % name)
    x = _arg(args, "x")
    inh = _arg(args, "inherits")
    inherits = True if inh is None else _flag(inh, "inherits")
    if not isinstance(x, RVector) or x.type != "character":
        raise RError("invalid first argument", call)
    if len(x.data) > 1:
        raise RError("first argument has length > 1", call)
    if not x.data:
        raise RError("invalid first argument", call)
    n = x.data[0]
    if n is None:
        return RVector("logical", [False])
    if n == "":
        raise RError("invalid first argument", call)
    # (every builtin is one of R's base names, so NAMES covers them)
    env = _frame(sess)
    binding, _ = sess._binding(n, sess.frame)
    found = n in env or (inherits and (binding is not None or any(n in scope for scope, _ in sess.scopes) or n in sess.globals
                                       or n in NAMES or n in DATASETS or n in sess.values or n in sess.builtins))
    return RVector("logical", [found])


ENTRIES = {"ls": ls, "rm": rm, "exists": exists}
