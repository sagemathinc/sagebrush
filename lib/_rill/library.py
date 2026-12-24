"""What library(), require() and suppressPackageStartupMessages() do with packages.py's registry (design/rill.md
§5.8): loading and attaching a package, and the three builtins, as R 4.5.3 does them.  Imported at the first of
them (rill-more), so Rill's start carries only the registry."""
import collections

from .apply import _own_errors
from .conditions import MESSAGE, Handler, ask_message, error_condition, established, make, own_method, text
from .eval import (EMPTY_DOT, PLAIN, UNFORCED, Callback, Catching, Caught, LazyArg, NotSupported, RError, _condition,
                   _dot_index, _Promise, argument_expr, plain_error)
from .factors import is_factor
from .packages import DEFAULT, OTHER_BASE, PACKAGES, is_attached
from .s3 import _of_class
from .strings import _as_chars
from .values import MISSING, NULL, Lang, RBuiltin, RClosure, RList, RVector, Sym, lgl, sym


# (a package's function among the session's builtins, "pkg::name" with a NUL: no name of an R program is one, since its
# strings have none)
QUALIFIED = "%s::\0%s"


class Namespace:
    """A loaded package's exports."""
    __slots__ = ("entries", "values", "formals", "preflight", "methods")

    def __init__(self, m):
        self.entries = m.ENTRIES
        self.values = getattr(m, "OBJECTS", {})
        self.formals = getattr(m, "FORMALS", {})
        self.preflight = getattr(m, "CHECKS", {})
        self.methods = getattr(m, "METHODS", {})


def namespace(sess, name):
    """Load registered package `name` without attaching it: its Namespace, its METHODS registered once."""
    ns = sess.namespaces.get(name)
    if ns is None:
        ns = Namespace(PACKAGES[name].load())
        sess.namespaces[name] = ns
        for key, f in ns.methods.items():
            sess.s3_methods[key] = f
    return ns


def s3_method(sess, generic, classes):
    """The first loaded package method generic.<class> along `classes`, or None."""
    for c in classes:
        f = sess.s3_methods.get(generic + "." + c)
        if f is not None:
            return f
    return None


def _quote(sess, s):
    # (sQuote's quotes: straight with options(useFancyQuotes = FALSE), R 4.5.3)
    return ("‘%s’" if sess.options["useFancyQuotes"] else "'%s'") % s


def _push(current, new):
    return collections.ChainMap(new, *(current.maps if isinstance(current, collections.ChainMap) else (current,)))


class _Table(collections.ChainMap):
    """One of the session's tables by function name, the attached packages' "pkg::name" entries first.  kept: those of
    the packages taken away again, which a function saved before still finds with get() or [], but `in` doesn't."""

    def __init__(self, *maps, kept):
        collections.ChainMap.__init__(self, *maps)
        self.kept = kept

    def __missing__(self, key):
        return self.kept[key]

    def get(self, key, default=None):
        try:
            return self[key]
        except KeyError:
            return default


def _with(table, new):
    if isinstance(table, _Table):
        return _Table(new, *table.maps, kept=table.kept)
    return _Table(new, table, kept={})


def _without_first(table):
    table.kept.update(table.maps[0])
    return _Table(*table.maps[1:], kept=table.kept)


def _text(sess, part):
    return (part(sess) if callable(part) else part) or ""


# (the class of every text of library() and require() but the "Failed with error:" line, R 4.5.3)
STARTUP = ("packageStartupMessage",) + MESSAGE


def suppressed(sess, node, classes):
    """Whether suppressPackageStartupMessages() is the innermost handler, from node on, of a startup message of these
    classes: one established inside it sees the message first, and one running for a condition from inside it is
    outside of it (R 4.5.3)."""
    while True:
        if any(node is outer for outer in sess.suppress_startup or ()):
            return True
        if node is None or node[0].cls in classes:
            return False
        node = node[1]


def _write_startup(sess, message):
    """Write a startup message, "" for none; refused where a handler, or a conditionMessage() of the program's, would
    get it."""
    if not message or suppressed(sess, sess.handlers, STARTUP):
        return
    if own_method(sess, "conditionMessage", make(message, NULL, STARTUP)) is not None:
        raise NotSupported("a package's messages with a conditionMessage() method of the program's own")
    sess.write_message(message)


def attach(sess, name, quietly=False):
    """Attach registered package `name`, its depends first: its startup messages' text ("" if it was
    attached already, or has nothing to say), without the package's conflict report (_report_conflicts).  A
    dependency R wouldn't find is R's error; a failure while attaching leaves the package unattached."""
    if is_attached(sess, name):
        return ""
    pkg = PACKAGES[name]
    lines = []
    saved = (list(sess.attached), sess.builtins, sess.values, sess.formals, sess.preflight)
    done = False
    try:
        for d in pkg.depends:
            if is_attached(sess, d):
                continue
            if d not in PACKAGES and sess.attached == saved[0]:
                # (R's error names no call, even inside a function: R 4.5.3)
                err = RError("package %s required by %s could not be found" % (_quote(sess, d), _quote(sess, name)))
                err.contextualized = True
                raise err
            if d not in PACKAGES or PACKAGES[d].conflicts:
                # (not measured: no package here has a dependency R doesn't attach at its start)
                raise NotSupported("attaching a package with a dependency that is missing or reports conflicts")
            if not quietly:
                lines.append("Loading required package: %s\n" % d)
            lines.append(attach(sess, d, quietly))
        ns = namespace(sess, name)
        sess.attached.insert(0, name)
        key = {n: QUALIFIED % (name, n) for n in ns.entries}
        sess.builtins = _with(sess.builtins, {key[n]: f for n, f in ns.entries.items()})
        sess.formals = _with(sess.formals, {key[n]: ns.formals[n] for n in ns.entries if n in ns.formals})
        sess.preflight = _with(sess.preflight, {key[n]: ns.preflight[n] for n in ns.entries if n in ns.preflight})
        sess.values = _push(sess.values, dict({n: RBuiltin(key[n]) for n in ns.entries}, **ns.values))
        startup = _text(sess, pkg.startup)
        done = True
    finally:
        if not done:
            # (its dependencies are taken away too)
            sess.attached[:], sess.builtins, sess.values, sess.formals, sess.preflight = saved
    return "".join(lines + [startup])


def _unbind_first(sess):
    """Take away what is at position 2 of the search path, a package or an attached object.  A package's function
    saved before still works (R 4.5.3)."""
    if isinstance(sess.attached.pop(0), str):
        sess.builtins, sess.formals, sess.preflight = map(_without_first, (sess.builtins, sess.formals, sess.preflight))
    sess.values = collections.ChainMap(*sess.values.maps[1:])


def attached_names(sess):
    """The attached packages, newest first and base last, as library() returns them."""
    # (an attached data frame, list or environment, searchpath.Database, is one when its name says so, R 4.5.3)
    return RVector("character", [n if isinstance(n, str) else n.name[8:] for n in sess.attached
                                 if isinstance(n, str) or n.name.startswith("package:")] + list(DEFAULT))


def _refuse(call, what):
    raise NotSupported("%s() with %s" % (call.fn.name, what))


def _given(args, name):
    """The expression of argument `name`, None without one and for an empty one."""
    for formal, v in args:
        if formal == name:
            expr = v.expr if isinstance(v, LazyArg) else v
            return None if expr is EMPTY_DOT or expr is MISSING else expr
    return None


def _not_given(sess, expr):
    """Whether expr is an argument the caller itself wasn't given, as in f <- function(w) library(dplyr,
    warn.conflicts = w); f(), followed through names: those of the callers' arguments and of their defaults (v = w).
    An argument evaluated already has a value, and Rill may have let go of where it came from (local())."""
    frame, seen = sess.frame, set()
    while True:
        if isinstance(expr, _Promise):
            if expr.value is not UNFORCED:
                return False
            expr, frame = expr.expr, expr.env
        if not isinstance(expr, Sym) or frame is None:
            return False
        if (frame, expr) in seen:
            # (function(v = v))
            return True
        seen.add((frame, expr))
        index = _dot_index(expr.name)
        if index and frame.dots is not None:
            expr = frame.dots[index - 1][1] if index <= len(frame.dots) else MISSING
        else:
            expr = frame.bindings.get(expr.name)
        if expr is MISSING:
            return True
        if not isinstance(expr, _Promise):
            return False


def _warn_partial(sess, call, args, name):
    """options(warnPartialMatchArgs = TRUE): a warning for each argument named in part, in the formals' order and
    before any is evaluated (R 4.5.3)."""
    if not sess.options.get("warnPartialMatchArgs"):
        return
    tags = []
    for tag, v in call.args:
        # (the call is as written: the names given through ... are the calling function's; an empty argument's counts)
        tags += [t for t, _ in sess._dots(sess.frame) or ()] if v is sym("...") else [tag]
    for formal in sess.formals[name].formals:
        for tag in tags:
            if tag and tag != formal and formal.startswith(tag):
                sess.warn("partial argument match of '%s' to '%s'" % (tag, formal), call)


# (R's classes with a ! of their own, some an error, some with a warning)
_OWN_NOT = frozenset(("factor", "ordered", "Date", "POSIXct", "POSIXlt", "POSIXt", "difftime", "data.frame", "roman",
                      "numeric_version", "package_version", "hexmode", "octmode"))
_NUMBERS = ("logical", "integer", "double", "complex")


def _truth(sess, call, name, v, use):
    """An argument's value as TRUE or FALSE, or R's error (R 4.5.3).  use: how R takes it: "if", a condition; "and", an
    operand of &&; "not", its negation as a condition; "and not", its negation as an operand of &&."""
    if use == "and":
        _check_operand(v)
        return _operand(v)
    kind = v.type if isinstance(v, RVector) else None
    if kind == "raw" or v is not NULL and not isinstance(v, (RVector, RList, RClosure, RBuiltin, Sym, Lang)):
        _refuse(call, "%s = this kind of value" % name)
    if use == "if":
        try:
            return _condition(v, None)
        except RError as err:
            raise plain_error(err.message)
    attrs = getattr(v, "attrs", None) or {}
    classes = attrs["class"].data if "class" in attrs else ()
    if any(c in _OWN_NOT or _of_class(sess, "!", c, sess.frame) for c in classes):
        _refuse(call, "%s = a value of a class with a ! of its own" % name)
    if kind not in _NUMBERS and (not isinstance(v, (RVector, RList)) or v.data):
        raise plain_error("invalid argument type")
    if use == "not" and len(v.data) != 1:
        raise plain_error("the condition has length > 1" if v.data else "argument is of length zero")
    return _operand(v)


def _check_length(v):
    if len(v.data) > 1:
        raise plain_error("'length = %d' in coercion to 'logical(1)'" % len(v.data))


def _check_operand(v):
    """R's error for a left operand of && of the wrong type or length; a missing one, or none, isn't an error yet."""
    if not isinstance(v, RVector) or v.type not in _NUMBERS or is_factor(v):
        raise plain_error("invalid 'x' type in 'x && y'")
    _check_length(v)


def _operand(v):
    """An operand of && as TRUE or FALSE, or R's error."""
    _check_length(v)
    if not v.data or v.data[0] is None or v.data[0] != v.data[0]:
        raise plain_error("missing value where TRUE/FALSE needed")
    return bool(v.data[0])


def _flag(sess, call, args, name, use="not"):
    """Steps: argument `name`, FALSE by default, evaluated here."""
    expr = _given(args, name)
    return False if expr is None else _truth(sess, call, name, (yield expr), use)


def _texts(sess, call, v):
    """A package given as a value: its elements as text, None for NA.  A string's class doesn't matter (R 4.5.3)."""
    classes = v.attrs["class"].data if isinstance(v, RVector) and "class" in (v.attrs or ()) else []
    if v is not NULL and (not isinstance(v, RVector) or classes and v.type != "character" and not is_factor(v)):
        _refuse(call, "a package that isn't a name or a string")
    if any(_of_class(sess, generic, c, sess.frame) for c in classes
           for generic in ("as.character", "is.na", "length", "==")):
        # (R 4.5.3 calls them, some several times)
        _refuse(call, "a package of a class with methods of the program's own")
    return _as_chars(v, "library()")


def _written(sess, call, expr):
    """The package as the call has it, not evaluated: a name or a constant is its text, a call its parts (R 4.5.3:
    library(f()) looks for f; f(1), -1 and c("a", "b") are more than one)."""
    expr = argument_expr(expr)
    if isinstance(expr, Sym):
        return [expr.name]
    if not isinstance(expr, Lang):
        return _texts(sess, call, expr)
    fn = expr.fn
    if isinstance(fn, RVector) and fn.type == "character":
        fn = sym(fn.data[0])
    if not isinstance(fn, Sym) or fn.name in ("{", "function"):
        _refuse(call, "this expression as the package")
    return [fn.name] + [None] * len(expr.args)


def _package(sess, call, args, callback=None):
    """Steps: the package's names, one in a right call, and whether they are a factor's; character.only is evaluated
    first.  callback: require()'s."""
    expr = _given(args, "package")
    if expr is None and callback is None:
        _refuse(call, "an empty package")
    if not (yield from _flag(sess, call, args, "character.only")):
        # (none is an empty name to require(): R 4.5.3)
        return [""] if expr is None else _written(sess, call, expr), False
    if expr is None:
        # (R's error that it is missing: the call it names isn't known)
        _refuse(call, "an empty package and character.only = TRUE")
    if callback is not None:
        # (R 4.5.3: a function called in require()'s package is in frame 4; the call an error there names isn't known)
        callback.frame_call, callback.frame_names, callback.depth = PLAIN, ("require",), 3
    v = yield expr
    if callback is not None:
        callback.frame_call, callback.frame_names, callback.depth = call, None, 1
    if isinstance(v, RVector) and v.type in ("double", "complex") and any(x is not None and x != x for x in v.data):
        # (as a value it is an invalid name, while library(NaN) looks for a package NaN: R 4.5.3)
        _refuse(call, "NaN as the package")
    return _texts(sess, call, v), is_factor(v)


def _name_error(names):
    """R's error for what can't be one package's name, or None."""
    if len(names) != 1:
        return "'package' must be of length 1"
    return None if names[0] else "invalid package name"


# (a factor evaluated as the package: attached already, or not installed, it is as its label, but it can't be attached;
# one that do.call() writes into the call, without character.only, can: R 4.5.3)
_FACTOR = "invalid first argument"


def _installed(call, name):
    if name in OTHER_BASE:
        _refuse(call, "R's package %s, which Rill doesn't have" % name)
    return name in PACKAGES


def _no_package(sess, name):
    return "there is no package called %s" % _quote(sess, name)


def _conflicts_arg(sess, args):
    """warn.conflicts' expression, None for its default, which one the caller wasn't given has too (R 4.5.3; the other
    arguments are an error then)."""
    expr = _given(args, "warn.conflicts")
    return None if expr is None or _not_given(sess, expr) else expr


def _check_tidyverse(call, name, expr):
    if name == "tidyverse" and expr is not None and not (
            isinstance(expr, RVector) and expr.type in _NUMBERS and expr.data[0] is not None):
        # (an error in it takes away lubridate, the last package R's tidyverse attaches: R 4.5.3; Rill hasn't got it)
        _refuse(call, "tidyverse and warn.conflicts = other than TRUE, FALSE or a number")


def _report_conflicts(sess, call, name, expr, catching=False):
    """Steps: evaluate warn.conflicts, the package being attached, and write its conflict report.  An error or any
    jump out of there takes position 2 of the search path away, whatever it is by then (R 4.5.3).
    catching: for require(), None or the error's condition."""
    done, run = False, sess.run
    try:
        if expr is not None:
            if catching:
                token = object()
                v = yield from established(sess, [Handler("error", None, token)], Catching(expr, token, PLAIN))
                if isinstance(v, Caught):
                    return v.condition
            else:
                v = yield expr
        if expr is None or _truth(sess, call, "warn.conflicts", v, "and"):
            _write_startup(sess, _text(sess, PACKAGES[name].conflicts))
        done = True
    finally:
        # (steps that Stop left can be closed when another run is under way)
        if not done and sess.run is run:
            _unbind_first(sess)


def _library(sess, call, args):
    if _not_given(sess, _given(args, "package")):
        # (R 4.5.3 lists the installed packages, as library() does)
        _refuse(call, "a package the caller wasn't given")
    # (whether warn.conflicts was given is asked before any argument is evaluated: R 4.5.3)
    conflicts = _conflicts_arg(sess, args)
    names, factor = yield from _package(sess, call, args)
    error = _name_error(names)
    if error:
        raise RError(error, call)
    name = names[0]
    attached = is_attached(sess, name)
    installed = attached or _installed(call, name)
    if not attached and installed:
        if factor:
            raise plain_error(_FACTOR)
        # (attached before logical.return is evaluated; quietly only where a dependency's line may be written: R 4.5.3
        # doesn't evaluate it otherwise, and it hides none of the package's own text)
        _check_tidyverse(call, name, conflicts)
        quietly = False
        if not all(is_attached(sess, d) for d in PACKAGES[name].depends):
            quietly = yield from _flag(sess, call, args, "quietly")
            if is_attached(sess, name):
                _refuse(call, "a quietly that attaches the package")
        _write_startup(sess, attach(sess, name, quietly))
        # (R 4.5.3: a wrong type or length is an error at once, NA only after warn.conflicts and the report)
        expr = _given(args, "logical.return")
        value = lgl([False]) if expr is None else (yield expr)
        _check_operand(value)
        yield from _report_conflicts(sess, call, name, conflicts)
        logical = _truth(sess, call, "logical.return", value, "if")
    else:
        logical = yield from _flag(sess, call, args, "logical.return", "if" if attached else "and not")
    if not installed:
        if not logical:
            raise RError(_no_package(sess, name), call)
        if not (yield from _flag(sess, call, args, "quietly")):
            sess.warn(_no_package(sess, name), call)
    sess.visible = logical
    return lgl([installed]) if logical else attached_names(sess)


def library(sess, call, args):
    """library(package, character.only, logical.return, quietly, warn.conflicts)."""
    _warn_partial(sess, call, args, "library")
    return Callback(_own_errors(call, "library", _library(sess, call, args)), preserve_visibility=True,
                    frame_call=call, depth=1)


def _require(sess, call, args, callback):
    """Steps: whether the package is attached now.  A missing one is a warning, any other error a line on stderr."""
    names, factor = yield from _package(sess, call, args, callback)
    if len(names) > 1:
        raise plain_error("the condition has length > 1")
    name = "NA" if names == [None] else "".join(names)
    if is_attached(sess, name):
        # (looked up before the name is checked: with "package:NA" attached require(NA) is TRUE, R 4.5.3)
        sess.visible = False
        return lgl([True])
    error = _name_error(names)
    installed = not error and _installed(call, name)
    quietly = yield from _flag(sess, call, args, "quietly")
    if not quietly:
        _write_startup(sess, "Loading required package: %s\n" % name if names else "character(0)\n")
    if not error and is_attached(sess, name):
        # (by quietly: R 4.5.3 doesn't attach it again, nor evaluate warn.conflicts)
        sess.visible = False
        return lgl([True])
    if installed:
        # (whether warn.conflicts was given is asked only now: R 4.5.3)
        conflicts = _conflicts_arg(sess, args)
        _check_tidyverse(call, name, conflicts)
        # (a function called in warn.conflicts is in frame 7: R 4.5.3)
        callback.depth = 6
        try:
            if factor:
                raise plain_error(_FACTOR)
            _write_startup(sess, attach(sess, name, quietly))
            error = yield from _report_conflicts(sess, call, name, conflicts, catching=True)
        except RError as err:
            error = _own_condition(sess, err)
    elif error is not None:
        error = _own_condition(sess, plain_error(error))
    elif not quietly:
        sess.warn(_no_package(sess, name), PLAIN)
    # (a condition can be an empty list)
    if error is not None and not quietly:
        yield from _write_failure(sess, error)
    sess.visible = False
    return lgl([installed and error is None])


def _own_condition(sess, err):
    """The condition of an error of library()'s own, which require() catches."""
    # (geterrmessage()'s text isn't known then)
    sess.error_message = None
    return error_condition(sess, err)


def _write_failure(sess, condition):
    """Steps: the line for an error require() caught, no message() in R 4.5.3 but written to stderr, with the program's
    own conditionMessage(); and the warnings raised before it, headed as after try()'s error (tries.py)."""
    message = yield from ask_message(sess, condition)
    # (none, or no string: nothing is written for it)
    none = message is NULL or isinstance(message, RVector) and message.type == "character" and not message.data
    line = "Failed with error:  %s\n" % ("" if none else _quote(sess, text(message)))
    if sess.warnings:
        from .errors import _warning_lines
        line += "In addition: " + _warning_lines(sess)
        sess.warnings = []
    sess.write_err(line)


def require(sess, call, args):
    """require(package, quietly, warn.conflicts, character.only)."""
    _warn_partial(sess, call, args, "require")
    callback = Callback(None, preserve_visibility=True, frame_call=call, depth=1)
    callback.steps = _require(sess, call, args, callback)
    return callback


def _suppress(sess, call, expr):
    if expr is None:
        err = RError('argument "expr" is missing, with no default', call)
        err.frames = ["suppressPackageStartupMessages"]
        raise err
    # (the handlers there were at each suppressPackageStartupMessages() running: suppressed)
    outer, run = sess.suppress_startup or (), sess.run
    sess.suppress_startup = outer + (sess.handlers,)
    try:
        return (yield expr)
    finally:
        # (run too when the evaluator closes the steps: an error, a return() or a loop's break inside)
        if sess.run is run:
            sess.suppress_startup = outer


def suppress_startup(sess, call, args):
    """suppressPackageStartupMessages(expr): expr's value and visibility, the startup messages left out."""
    _warn_partial(sess, call, args, "suppressPackageStartupMessages")
    # (a stop() directly in it names no call, R 4.5.3)
    return Callback(_suppress(sess, call, _given(args, "expr")), preserve_visibility=True, frame_call=PLAIN,
                    frame_names=("suppressPackageStartupMessages",), depth=2)


ENTRIES = {"library": library, "require": require, "suppressPackageStartupMessages": suppress_startup}
