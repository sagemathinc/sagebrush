"""R's packages in Rill (design/rill.md §5.8): the one registry library() and require() attach from.

A package is registered by name with its loader, a function in Rill's code that imports the package's module (a
relative import: Rill imports no module by a computed name) and returns it, called when the package is first
loaded.  The module exports ENTRIES (R name -> builtin), and optionally OBJECTS (R name -> value), FORMALS (R name
-> args.Closure), CHECKS (R name -> preflight check) and METHODS (S3 methods, "generic.class" -> builtin): base's
own tables' names stay base's (scripts/rill-gates.mjs reads them).
Loading a package (namespace()) imports its module and registers its METHODS, as R registers S3 methods when a
namespace loads; attaching it (attach()) puts its names on the session's search path, newest first and ahead of the
default packages: R's masking.  A package's startup text is a string, or a callable(sess) -> text or None that
attach() calls once the package is attached (what it masks depends on what is attached already).

    def _load_pkg():
        from .pkg import attach
        return attach

    register("pkg", _load_pkg, depends=("dep",), startup=None, version="1.0.0")
"""
import collections

from .eval import LazyArg, NotSupported, RError, force_arg
from .values import Lang, RVector, Sym, lgl, sym

# (attached in every session from its start, in search()'s order: R 4.5.3's default packages, base last)
DEFAULT = ("stats", "graphics", "grDevices", "utils", "datasets", "methods", "base")
# (R's other base packages: installed with every R, never attached at start; Rill provides none of them)
OTHER_BASE = ("compiler", "grid", "parallel", "splines", "stats4", "tcltk", "tools")


class Package:
    __slots__ = ("name", "load", "depends", "startup", "version")

    def __init__(self, name, load, depends, startup, version):
        self.name = name
        self.load = load
        self.depends = tuple(depends)
        self.startup = startup
        self.version = version


class Namespace:
    """A loaded package's exports."""
    __slots__ = ("entries", "values", "formals", "preflight", "methods")

    def __init__(self, m):
        self.entries = m.ENTRIES
        self.values = getattr(m, "OBJECTS", {})
        self.formals = getattr(m, "FORMALS", {})
        self.preflight = getattr(m, "CHECKS", {})
        self.methods = getattr(m, "METHODS", {})


PACKAGES = {}


def register(name, load, depends=(), startup=None, version=None):
    """Add package `name`, whose module load() imports and returns (at its first library(), never before)."""
    PACKAGES[name] = Package(name, load, depends, startup, version)


def is_attached(sess, name):
    return name in DEFAULT or name in sess.attached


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


def _push(current, new):
    return collections.ChainMap(new, *(current.maps if isinstance(current, collections.ChainMap) else (current,)))


def attach(sess, name):
    """Attach registered package `name` (its depends first, each announced as R does): the text library() writes
    to stderr, or None if it was attached already or has nothing to say."""
    if is_attached(sess, name):
        return None
    pkg = PACKAGES[name]
    text = []
    for d in pkg.depends:
        if not is_attached(sess, d):
            text.append("Loading required package: %s\n" % d)
            text.append(attach(sess, d) or "")
    ns = namespace(sess, name)
    sess.attached.insert(0, name)
    sess.builtins = _push(sess.builtins, ns.entries)
    sess.values = _push(sess.values, ns.values)
    sess.formals = _push(sess.formals, ns.formals)
    sess.preflight = _push(sess.preflight, ns.preflight)
    startup = pkg.startup(sess) if callable(pkg.startup) else pkg.startup
    if startup:
        text.append(startup)
    return "".join(text) or None


def attached_names(sess):
    """The attached packages, newest first and base last, as library() returns them."""
    return RVector("character", list(sess.attached) + list(DEFAULT))


# ---------------------------------------------------------------- library(), require(), search()

# (require()'s warning is library()'s, from the call require makes, R 4.5.3)
_REQUIRE_CALL = Lang(sym("library"), [(None, sym("package")), ("lib.loc", sym("lib.loc")), ("character.only", lgl([True])),
                                      ("logical.return", lgl([True])), ("warn.conflicts", sym("warn.conflicts")),
                                      ("quietly", sym("quietly")), ("mask.ok", sym("mask.ok")),
                                      ("exclude", sym("exclude")), ("include.only", sym("include.only")),
                                      ("attach.required", sym("attach.required"))])
# (the arguments Rill reads: any other one R's library() or require() has is refused before any runs)
_READ = ("package", "character.only", "logical.return", "quietly", "warn.conflicts")


def preflight_library(call, plan):
    for name in plan or ():
        if name is not None and name not in _READ:
            raise NotSupported("%s(%s =)" % (call.fn.name, name))
    if plan is None or "package" not in plan:
        raise NotSupported("%s() without a package" % call.fn.name)


def _flag(sess, args, name, call):
    v = force_arg(sess, dict(args).get(name, lgl([False])))
    if not (isinstance(v, RVector) and v.type == "logical" and len(v.data) == 1 and v.data[0] is not None):
        raise NotSupported("%s(%s =) other than TRUE or FALSE" % (call.fn.name, name))
    return v.data[0]


def _package(sess, args, call, character_only):
    """The package a call names: its unevaluated symbol or string, or with character.only its value."""
    arg = dict(args)["package"]
    if character_only:
        v = force_arg(sess, arg)
        if not (isinstance(v, RVector) and v.type == "character" and not v.attrs):
            raise NotSupported("%s(character.only = TRUE) with a package that isn't a string" % call.fn.name)
        if len(v.data) != 1:
            raise RError("'package' must be of length 1", call)
        name = v.data[0]
    else:
        e = arg.expr if isinstance(arg, LazyArg) else arg
        if isinstance(e, Sym):
            name = e.name
        elif isinstance(e, RVector) and e.type == "character" and len(e.data) == 1 and not e.attrs:
            name = e.data[0]
        elif isinstance(e, RVector) and e.type == "logical" and e.data == [None]:
            name = None
        else:
            raise NotSupported("%s() of a package given other than as a name or a string" % call.fn.name)
    if name is None or name == "":
        raise RError("invalid package name", call)
    return name


def _load(sess, call, name, quietly):
    """Attach `name`: True; False when R has no such package (a package R installs with itself is refused)."""
    if is_attached(sess, name):
        return True
    if name in OTHER_BASE:
        raise NotSupported("package '%s'" % name)
    if name not in PACKAGES:
        return False
    text = attach(sess, name)
    if text and not quietly:
        sess.write_err(text)
    return True


def library(sess, call, args):
    try:
        return _library(sess, call, args)
    except RError as err:
        # (library is a closure in R: an error it raises is under its frame on Rscript's "Calls:" line)
        if err.call is call and not err.frames:
            err.frames = ["library"]
        raise


def _library(sess, call, args):
    quietly = _flag(sess, args, "quietly", call)
    if "warn.conflicts" in dict(args):
        _flag(sess, args, "warn.conflicts", call)
    logical = _flag(sess, args, "logical.return", call)
    name = _package(sess, args, call, _flag(sess, args, "character.only", call))
    ok = _load(sess, call, name, quietly)
    if not ok:
        msg = "there is no package called ‘%s’" % name
        if not logical:
            raise RError(msg, call)
        sess.warn(msg, call)
    sess.visible = logical
    return lgl([ok]) if logical else attached_names(sess)


def require(sess, call, args):
    quietly = _flag(sess, args, "quietly", call)
    if "warn.conflicts" in dict(args):
        _flag(sess, args, "warn.conflicts", call)
    try:
        name = _package(sess, args, call, _flag(sess, args, "character.only", call))
    except RError as err:
        if err.message != "invalid package name":
            raise
        # (require() reports library()'s error and answers FALSE, R 4.5.3)
        sess.write_err("Loading required package: \nFailed with error:  ‘invalid package name’\n")
        sess.visible = False
        return lgl([False])
    if not is_attached(sess, name) and not quietly:
        sess.write_err("Loading required package: %s\n" % name)
    ok = _load(sess, call, name, quietly)
    if not ok and not quietly:
        sess.warn("there is no package called ‘%s’" % name, _REQUIRE_CALL)
    sess.visible = False
    return lgl([ok])


def search(sess, call, args):
    return RVector("character", [".GlobalEnv"] + ["package:" + n for n in sess.attached]
                   + ["package:" + n for n in DEFAULT[:-1]] + ["Autoloads", "package:base"])


# ---------------------------------------------------------------- the packages Rill provides (design §5.8)
# (phase D's: their modules are the rill-dplyr group, imported at the first library(), never at Rill's start)

def _load_dplyr():
    from .dplyr import attach
    return attach


def _load_tibble():
    from .dplyr import tibblepkg
    return tibblepkg


def _load_tidyr():
    from .dplyr import tidyr
    return tidyr


def _load_tidyverse():
    from .dplyr import tidyverse
    return tidyverse


def _dplyr_startup(sess):
    from .dplyr.startup import dplyr_startup
    return dplyr_startup(sess)


def _tidyverse_startup(sess):
    from .dplyr.startup import tidyverse_startup
    return tidyverse_startup(sess)


register("dplyr", _load_dplyr, conflicts=_dplyr_startup, version="1.2.1")
register("tibble", _load_tibble, version="3.3.1")
register("tidyr", _load_tidyr, version="1.3.2")
register("tidyverse", _load_tidyverse, startup=_tidyverse_startup, version="2.0.0")
