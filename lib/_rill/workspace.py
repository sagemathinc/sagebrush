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
- envir =, pos =, ls's name, exists' where and mode, ls(pattern =) and ls(sorted = FALSE) act as envs.py says
  (rill-tests/env/test_3.R): ls(pattern =) keeps the names R's extended regular expression matches (rregex.py),
  after all.names; sorted = FALSE gives envs.order()'s.  rm(inherits = TRUE) and exists(frame =) are refused.

Memory (design section 8.5): ls reserves its result and the names' sort keys before building them.
"""

import re

from . import envs, mem
from .collate import key
from .eval import NotSupported, RError
from .values import NULL, RVector, Sym, check_name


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
    own = sess._own_scopes()
    return own[-1] if own else sess._bindings(sess.frame)


def _target(sess, call, args, what):
    """(bindings, frame) of the environment ls or rm acts on: envir =, else pos = (or ls' name), else the current
    one; frame is envs.py's, or False for a with() environment."""
    envir = _arg(args, "envir")
    if envir is not None:
        frame = envs._frame(sess, envir, call, what, kind="env")
    else:
        pos = _arg(args, "name")
        pos = _arg(args, "pos") if pos is None else pos
        if pos is None:
            return _frame(sess), (False if sess._own_scopes() else sess.frame)
        frame = envs._frame(sess, pos, call, what, kind="pos")
    return envs._bindings(sess, frame, what), frame


# (the value a name's tryCatch() handler gives: the name raised an R error)
_FAILED = object()


def _caught(sess):
    """function(e) <_FAILED>: the handler ls() gives tryCatch() for its name."""
    from .eval import _Literal
    from .parse import parse
    from .values import Lang, RClosure
    closure = sess.evaluate(parse("function(e) NULL")[0])
    d = closure.definition
    return RClosure(Lang(d.fn, [d.args[0], (None, _Literal(_FAILED))], d.attrs), closure.signature, None)


def _name_arg(sess, call, args):
    """ls(name): evaluated in the evaluator's loop under tryCatch(), so a break or next in it is the loop's.  An R
    error is R's warning, and the name is ignored when envir is given (R 4.5.3: ls(stop("bad"), envir =
    globalenv()) is character(0) with "'stop("bad")' converted to character string").  Returns args with the
    name's value, or without it."""
    from .eval import UNFORCED, Callback, Catching, Caught, _DataPromise, _Promise
    from .values import Lang, sym
    a = _arg(args, "name")
    if not isinstance(a, _Promise):
        return args
    if a.value is not UNFORCED:
        return [(f, a.value if f == "name" else x) for f, x in args]
    if isinstance(a, _DataPromise):
        # (inside with(), whose data's names it may use)
        from .conditions import Handler, established
        token = object()
        v = yield from established(sess, [Handler("error", None, token)], Catching(a, token))
        if isinstance(v, Caught):
            raise NotSupported("ls() of a name that raises an error inside with()")
        return [(f, v if f == "name" else x) for f, x in args]
    v = yield Callback.in_environment(Lang(sym("tryCatch"), [(None, a.expr), ("error", _caught(sess))]),
                                      envs._env(a.env))
    if v is not _FAILED:
        return [(f, v if f == "name" else x) for f, x in args]
    if _arg(args, "envir") is None:
        raise NotSupported("ls() of a name that raises an error")
    from .deparse import deparse
    from .library import _quote
    sess.warn("%s converted to character string" % _quote(sess, deparse(a.expr)), call)
    return [(f, x) for f, x in args if f != "name"]


def ls(sess, call, args):
    for name, _ in args:
        if name not in ("name", "pos", "envir", "all.names", "pattern", "sorted"):
            raise NotSupported("ls() with the argument %s" % (name or "given by position"))
    from .eval import Callback
    return Callback(envs.framed(_ls(sess, call, args), call, "ls"), depth=1)


def _ls(sess, call, args):
    args = yield from _name_arg(sess, call, args)
    # (R 4.5.3's ls forces envir, so pos only when envir is missing, then all.names and sorted, and takes its list
    # of names before pattern runs: ls(pos = {x <- 1; 1}, envir = e) leaves x alone, and a name pattern binds isn't
    # listed, #16133)
    args = yield from envs.force_in(args, ["name"] + envs._where_order(args) + ["all.names", "sorted"])
    a = _arg(args, "all.names")
    every = False if a is None else _flag(a, "all.names")
    a = _arg(args, "sorted")
    srt = True if a is None else _flag(a, "sorted")
    env, frame = _target(sess, call, args, "ls()")
    if ".data" in env or getattr(frame, "mask", None) is not None:
        # (dplyr's masks: what R lists for one isn't its columns)
        raise NotSupported("ls() of a dplyr verb's environment")
    env = envs.names_of(frame, env)
    if not srt and frame is False:
        raise NotSupported("ls(sorted = FALSE) of a with() environment")
    # (counted first, without a copy: the result and its sort keys are reserved before either is built)
    n = sum(1 for k in env if every or not k.startswith("."))
    # (sorted: the names' sort keys; unsorted instead, order()'s list of every binding, hidden ones too)
    with mem.reserve(n, "character", *([(n, "character")] if srt else envs.order_temps(len(env)))):
        names = envs.order(sess, frame, every, "ls(sorted = FALSE)") if not srt else \
            sorted((k for k in env if every or not k.startswith(".")), key=key)
    args = yield from envs.force_in(args, ["pattern"])
    pattern = _arg(args, "pattern")
    if pattern is None:
        return RVector("character", names)
    if not (isinstance(pattern, RVector) and pattern.type == "character" and len(pattern.data) == 1
            and pattern.data[0] is not None):
        raise NotSupported("ls(pattern =) other than one string")
    from .rregex import translate
    try:
        # (checked against the names listed, the snapshot taken before pattern ran, #16133)
        rx = re.compile(translate(pattern.data[0], names, "ls(pattern =)"), re.DOTALL)
    except re.error:
        raise NotSupported("ls(pattern =) with a pattern Rill can't compile as a regular expression")
    return RVector("character", [k for k in names if rx.search(k)])


def rm(sess, call, args):
    lst = _arg(args, "list")
    inh = _arg(args, "inherits")
    if inh is not None and _flag(inh, "inherits"):
        raise NotSupported("rm(inherits = TRUE)")
    if lst is not None:
        if not (isinstance(lst, RVector) and lst.type == "character" and not lst.attrs):
            raise NotSupported("rm(list = ) other than a character vector")
        if any(e is None for e in lst.data):
            raise NotSupported("rm(list = ) with NA")
    # (R combines list= and the `...` names into one character vector: reserved before it is built, and every
    # name checked before any is removed)
    with mem.reserve((len(lst.data) if lst is not None else 0) + sum(1 for name, _ in args if name != "list"),
                     "character"):
        bindings, frame = _target(sess, call, args, "rm()")
        _remove(sess, call, args, list(lst.data) if lst is not None else [], bindings, frame)
    sess.visible = False
    return NULL


def _remove(sess, call, args, todo, bindings, frame):
    from .eval import LazyArg, MaskScope
    for name, v in args:
        if name in ("list", "pos", "envir", "inherits"):
            continue
        e = v.expr if isinstance(v, LazyArg) else v
        if isinstance(e, Sym):
            todo.append(e.name)
        elif isinstance(e, RVector) and e.type == "character" and len(e.data) == 1 and e.data[0] is not None:
            todo.append(e.data[0])
        else:
            raise RError("... must contain names or character strings", call)
    for n in todo:
        if type(bindings) is MaskScope:
            # (what the expression assigned goes, a column stays, dplyr 1.2.1, rill-tests/dplyr/test_18.R:
            # mutate(d, z = { x <- 9; rm(x); x }) is the column, and rm(x) alone finds no x)
            if n in (".data", ".env"):
                raise NotSupported("rm() of a pronoun")
            if n in bindings.made:
                bindings.remove(n)
            else:
                sess.warn("object '%s' not found" % n, call)
        elif n in bindings:
            envs.unbind(sess, frame, bindings, n)
        else:
            sess.warn("object '%s' not found" % n, call)


def exists(sess, call, args):
    for name, _ in args:
        if name not in ("x", "inherits", "envir", "where", "mode"):
            raise NotSupported("exists() with %s" % name)
    from .eval import Callback
    return Callback(envs.framed(_exists(sess, call, args), call, "exists"), depth=1)


def _exists(sess, call, args):
    # (arguments as promises, eval.CALLBACK_DOTS: where beside envir never runs, R 4.5.3)
    args = yield from envs.forcing(args, ["x"] + envs._where_order(args, "where") + ["mode", "inherits"])
    x = _arg(args, "x")
    inh = _arg(args, "inherits")
    inherits = True if inh is None else _flag(inh, "inherits")
    if not isinstance(x, RVector) or x.type != "character":
        raise RError("invalid first argument", call)
    if len(x.data) > 1:
        raise RError("first argument has length > 1", call)
    if not x.data:
        raise RError("invalid first argument", call)
    # (NA is looked up as the name "NA": R 4.5.3, #16133)
    n = "NA" if x.data[0] is None else x.data[0]
    if n == "":
        raise RError("invalid first argument", call)
    check_name(n, call)
    mode = envs._mode(_arg(args, "mode"), call)
    envir, where = _arg(args, "envir"), _arg(args, "where")
    if envir is not None or where is not None or mode != "any":
        if envir is not None:
            frame = envs._frame(sess, envir, call, "exists()")
        elif where is not None:
            frame = envs._frame(sess, where, call, "exists()", kind="pos")
        else:
            frame = envs._current(sess, "exists(mode =)")
        found = envs.find(sess, frame, n, inherits, mode, "exists", probe=True)
        return RVector("logical", [found is not envs._NOT_FOUND])
    if not inherits and sess.masked():
        # (what the expression assigned and the pronouns, no column: dplyr 1.2.1, rill-tests/dplyr/test_18.R)
        return RVector("logical", [n in (sess.scopes[-1][0].made if sess.scopes else sess.frame.bindings) or n in (".data", ".env")])
    envs.inline(sess.frame, n, "exists")
    found = n in _frame(sess) or inherits and (
        any(n in scope for scope, _ in sess.scopes)
        or envs.find(sess, sess.frame, n, True, "any", "exists", probe=True) is not envs._NOT_FOUND)
    return RVector("logical", [found])


ENTRIES = {"ls": ls, "rm": rm, "exists": exists}
