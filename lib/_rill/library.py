"""What library(), require() and suppressPackageStartupMessages() do with packages.py's registry (design/rill.md
§5.8): loading and attaching a package, and the three builtins, as R 4.5.3 does them.  Imported at the first of
them (rill-more), so Rill's start carries only the registry."""
import collections

from .eval import Callback, LazyArg, NotSupported, RError, _Literal, _Promise
from .packages import DEFAULT, OTHER_BASE, PACKAGES, is_attached
from .values import MISSING, Lang, RBuiltin, RVector, Sym, head_of, lgl, sym


class Namespace:
    """A loaded package's exports."""
    __slots__ = ("entries", "values", "formals", "preflight", "methods", "help")

    def __init__(self, m):
        self.entries = m.ENTRIES
        self.values = getattr(m, "OBJECTS", {})
        self.formals = getattr(m, "FORMALS", {})
        self.preflight = getattr(m, "CHECKS", {})
        self.methods = getattr(m, "METHODS", {})
        self.help = getattr(m, "HELP", None)


def namespace(sess, name):
    """Load registered package `name` without attaching it: its Namespace, its METHODS registered once."""
    ns = sess.namespaces.get(name)
    if ns is None:
        ns = Namespace(PACKAGES[name].load())
        sess.namespaces[name] = ns
        for key, f in ns.methods.items():
            sess.s3_methods[key] = f
        from .parts import generics
        sess.s3_generics = generics(sess.s3_methods)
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


def _text(sess, part):
    return (part(sess) if callable(part) else part) or ""


class _Key(str):
    """The name of a package's function among the session's builtins, "pkg::name": equal to no text a program has, so
    that exists("dplyr::mutate") and the like find what R does, nothing."""
    __slots__ = ()

    def __eq__(self, other):
        return type(other) is _Key and str.__eq__(self, other)

    def __ne__(self, other):
        return not self == other

    def __hash__(self):
        return ~str.__hash__(self)


def _enter_functions(sess, name, ns):
    """Put a loaded package's functions among the session's builtins, under their own names: {R name: key}."""
    key = {n: _Key(name + "::" + n) for n in ns.entries}
    if key and next(iter(key.values())) not in sess.builtins:
        sess.builtins = _push(sess.builtins, {key[n]: f for n, f in ns.entries.items()})
        sess.formals = _push(sess.formals, {key[n]: ns.formals[n] for n in ns.entries if n in ns.formals})
        sess.preflight = _push(sess.preflight, {key[n]: ns.preflight[n] for n in ns.entries if n in ns.preflight})
    return key


def qualified(sess, e):
    """The value of pkg::name, a package's that Sagebrush provides: loaded, not attached (R's help page ns-dblcolon)."""
    if len(e.args) != 2:
        raise RError("%s takes a package and a name" % head_of(e), e)
    package, name = (a.name if isinstance(a, Sym) else a.data[0] if isinstance(a, RVector) and a.type == "character" and
                     len(a.data) == 1 else None for a in (_expr(v) for _, v in e.args))
    if package is None or name is None:
        raise NotSupported("%s of something other than two names" % head_of(e))
    if package in DEFAULT:
        # (Rill has R's own packages' functions in one table: whether a name is this one's, it can't say)
        raise NotSupported("%s::%s, a name in one of R's own packages (%s alone is looked up in all of them)," % (package, name, name))
    if package not in PACKAGES:
        if package in OTHER_BASE:
            raise NotSupported("package '%s'" % package)
        raise RError("there is no package called %s" % _quote(sess, package))
    ns = namespace(sess, package)
    if name in ns.values:
        return ns.values[name]
    if name not in ns.entries:
        raise RError("package %s has no '%s' that Sagebrush provides" % (_quote(sess, package), name))
    return RBuiltin(_enter_functions(sess, package, ns)[name])


def attach(sess, name, quietly=False, warn_conflicts=True):
    """Attach registered package `name`, its depends first: the text library() writes to stderr ("" if it was
    attached already, or has nothing to say).  A dependency R wouldn't find is R's error; a failure while attaching
    leaves the package unattached."""
    if is_attached(sess, name):
        return ""
    pkg = PACKAGES[name]
    quiet = sess.suppress_startup > 0
    text = []
    for d in pkg.depends:
        if is_attached(sess, d):
            continue
        if d not in PACKAGES:
            # (R's error names no call, even inside a function: R 4.5.3)
            err = RError("package %s required by %s could not be found" % (_quote(sess, d), _quote(sess, name)))
            err.contextualized = True
            raise err
        if not (quietly or quiet):
            text.append("Loading required package: %s\n" % d)
        text.append(attach(sess, d, quietly))
    saved = (list(sess.attached), sess.builtins, sess.values, sess.formals, sess.preflight, sess.searched)
    done = False
    try:
        ns = namespace(sess, name)
        sess.attached.insert(0, name)
        key = _enter_functions(sess, name, ns)
        sess.values = _push(sess.values, dict({n: RBuiltin(key[n]) for n in ns.entries}, **ns.values))
        sess.searched = sess.values.maps[:-1]
        startup = _text(sess, pkg.startup)
        conflicts = _text(sess, pkg.conflicts) if warn_conflicts else ""
        done = True
    finally:
        if not done:
            sess.attached[:], sess.builtins, sess.values, sess.formals, sess.preflight, sess.searched = saved
    if sess.search_path is not None:
        sess.search_path.entered(name, sess.searched[0])
    if not quiet:
        text.append(startup + conflicts)
    return "".join(text)


def attached_names(sess):
    """The attached packages, newest first and base last, as library() returns them."""
    return RVector("character", list(sess.attached) + list(DEFAULT))


# (require()'s warning is library()'s, from the call require makes, R 4.5.3)
_REQUIRE_CALL = Lang(sym("library"), [(None, sym("package")), ("lib.loc", sym("lib.loc")), ("character.only", lgl([True])),
                                      ("logical.return", lgl([True])), ("warn.conflicts", sym("warn.conflicts")),
                                      ("quietly", sym("quietly")), ("mask.ok", sym("mask.ok")),
                                      ("exclude", sym("exclude")), ("include.only", sym("include.only")),
                                      ("attach.required", sym("attach.required"))])
_LENGTH = "'package' must be of length 1"


def _expr(arg):
    """An argument's expression as written: through a forwarded `...` promise, and do.call()'s values."""
    e = arg.expr if isinstance(arg, LazyArg) else arg
    while isinstance(e, _Promise):
        e = e.expr
    return e.value if isinstance(e, _Literal) else e


def _force(args, name):
    """An argument's value (MISSING if not given or empty), forced only when the steps ask: R forces each of
    library()'s and require()'s arguments when it first needs it, and some never.  Forced by the evaluator, in the
    caller's frame, under the call's own (Callback.frame_call)."""
    arg = args.get(name, MISSING)
    if isinstance(arg, LazyArg):
        # (once forced, its value: a promise is forced at most once)
        args[name] = MISSING if arg.expr is MISSING else (yield arg.expr)
        return args[name]
    return arg


def _flag(args, name, call, default=False):
    v = yield from _force(args, name)
    if v is MISSING:
        return default
    # (if (x) and !x's reading: a logical or number, not NA; anything else is refused)
    if isinstance(v, RVector) and v.type in ("logical", "integer", "double") and len(v.data) == 1 and v.data[0] is not None \
            and v.data[0] == v.data[0]:
        return bool(v.data[0])
    raise NotSupported("%s(%s =) other than TRUE or FALSE" % (call.fn.name, name))


def _package(sess, args, call):
    """The package a call names, or None for NA: its symbol or constant as written, or with character.only its
    value; character.only is the first argument forced.  R's length error raised as RError(_LENGTH)."""
    if (yield from _flag(args, "character.only", call)):
        v = yield from _force(args, "package")
        if not (isinstance(v, RVector) and v.type == "character"):
            raise NotSupported("%s(character.only = TRUE) with a package that isn't a string" % call.fn.name)
        if len(v.data) != 1:
            raise RError(_LENGTH, call)
        return v.data[0]
    e = _expr(args["package"])
    if isinstance(e, Sym):
        return e.name
    if head_of(e) is not None:
        # (as.character(substitute(package)): a call gives its function's name and each argument)
        if e.args:
            raise RError(_LENGTH, call)
        return head_of(e)
    if isinstance(e, RVector) and len(e.data) == 1 and e.type in ("character", "logical", "integer", "double") \
            and not e.attrs:
        # (a constant's as.character(): "TRUE", "1", "1.5", "1e+20", "Inf", "NaN"; NA is no name)
        from .access import as_character
        return as_character(sess, call, [(None, e)]).data[0]
    raise NotSupported("%s() of a package given other than as a name or a string" % call.fn.name)


def _attach_flags(sess, args, call, name):
    """Attach registered package `name`: quietly and warn.conflicts forced only now, as R forces them."""
    quietly = yield from _flag(args, "quietly", call)
    warn_conflicts = yield from _flag(args, "warn.conflicts", call, True)
    text = attach(sess, name, quietly, warn_conflicts)
    if text:
        sess.write_err(text)


def _shown(call):
    # (the call R names: a do.call() value as itself)
    return Lang(call.fn, [(t, v.value if isinstance(v, _Literal) else v) for t, v in call.args])


def _closure(steps, name):
    """A builtin that is a closure in R: its steps run under the call's frame (Callback.frame_call), and an error
    the steps raise themselves is under it on Rscript's "Calls:" line."""
    def framed(sess, call, args):
        try:
            return (yield from steps(sess, call, args))
        except RError as err:
            if err.call is call and not err.frames:
                err.frames = [name]
            raise

    def run(sess, call, args):
        shown = _shown(call)
        if sess.options.get("warnPartialMatchArgs") and len(call.args) == len(args):
            # (matching a closure's arguments warns of each partial name, R 4.5.3)
            for (written, _), (formal, _) in zip(call.args, args):
                if written and formal and written != formal:
                    sess.warn("partial argument match of '%s' to '%s'" % (written, formal), shown)
        return Callback(framed(sess, shown, dict(args)), preserve_visibility=True, frame_call=shown)
    return run


def _library(sess, call, args):
    name = yield from _package(sess, args, call)
    logical = yield from _flag(args, "logical.return", call)
    if name is None or name == "":
        raise RError("invalid package name", call)
    ok = is_attached(sess, name)
    if not ok:
        if name in OTHER_BASE:
            raise NotSupported("package '%s'" % name)
        if name in PACKAGES:
            yield from _attach_flags(sess, args, call, name)
            ok = True
        else:
            msg = "there is no package called %s" % _quote(sess, name)
            if not logical:
                raise RError(msg, call)
            if not (yield from _flag(args, "quietly", call)):
                sess.warn(msg, call)
    sess.visible = logical
    return lgl([ok]) if logical else attached_names(sess)


_NO_NAME = object()


def _require(sess, call, args):
    try:
        name = yield from _package(sess, args, call)
    except RError as err:
        if err.message != _LENGTH:
            raise
        name = _NO_NAME
    if isinstance(name, str) and is_attached(sess, name):
        sess.visible = False
        return lgl([True])
    quietly = yield from _flag(args, "quietly", call)
    if not (quietly or sess.suppress_startup):
        # (R's announcement of character(0) is its value printed alone, R 4.5.3)
        sess.write_err("character(0)\n" if name is _NO_NAME else
                       "Loading required package: %s\n" % ("NA" if name is None else name))
    failure = None
    ok = False
    if name is _NO_NAME:
        failure = _LENGTH
    elif name is None or name == "":
        failure = "invalid package name"
    elif name in OTHER_BASE:
        raise NotSupported("package '%s'" % name)
    elif name not in PACKAGES:
        if not quietly:
            sess.warn("there is no package called %s" % _quote(sess, name), _REQUIRE_CALL)
    else:
        try:
            yield from _attach_flags(sess, args, call, name)
            ok = True
        except RError as err:
            failure = err.message
    if failure is not None and not quietly:
        # (require() reports library()'s error and answers FALSE, R 4.5.3)
        sess.write_err("Failed with error:  %s\n" % _quote(sess, failure))
    sess.visible = False
    return lgl([ok])


library = _closure(_library, "library")
require = _closure(_require, "require")


def _suppress(sess, call, args):
    """suppressPackageStartupMessages(expr): expr's value and visibility, with what attaching writes dropped."""
    args = dict(args)
    if "expr" not in args or args["expr"].expr is MISSING:
        err = RError('argument "expr" is missing, with no default', call)
        err.frames = ["suppressPackageStartupMessages", "withCallingHandlers"]
        raise err
    sess.suppress_startup += 1
    try:
        return (yield from _force(args, "expr"))
    finally:
        sess.suppress_startup -= 1


# (R evaluates suppressPackageStartupMessages()'s expr inside this call of its own, which its errors and warnings
# name, R 4.5.3)
_HANDLERS = 'withCallingHandlers(expr, packageStartupMessage = function(c) tryInvokeRestart("muffleMessage"))'
_HANDLERS_CALL = []


def suppress_startup(sess, call, args):
    if not _HANDLERS_CALL:
        from .parse import parse
        _HANDLERS_CALL.append(parse(_HANDLERS)[0])
    return Callback(_suppress(sess, call, args), preserve_visibility=True, frame_call=_HANDLERS_CALL[0],
                    frame_names=("suppressPackageStartupMessages", "withCallingHandlers"))


ENTRIES = {"library": library, "require": require, "suppressPackageStartupMessages": suppress_startup}
