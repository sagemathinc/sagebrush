"""R's packages in Rill (design/rill.md §5.8): the one registry library() and require() attach from.  This module
is the registry, in Rill's start; what library(), require() and suppressPackageStartupMessages() do with it is
library.py, imported at the first of them.

A package is registered by name with its loader, a function in Rill's code that imports the package's module (a
relative import: Rill imports no module by a computed name) and returns it, called when the package is first
loaded.  The module exports ENTRIES (R name -> builtin), and optionally OBJECTS (R name -> value), FORMALS (R name
-> args.Closure), CHECKS (R name -> preflight check) and METHODS (S3 methods, "generic.class" -> builtin): base's
own tables' names stay base's (scripts/rill-gates.mjs reads them).

Loading a package (namespace()) imports its module and registers its METHODS, as R registers S3 methods when a
namespace loads.  Attaching it (attach()) puts its names on the session's search path, newest first and ahead of the
default packages: R's masking.  Its functions are the session's builtins by QUALIFIED names, so a function value keeps its
identity (old <- nchar before a package masks nchar still calls base's), and nothing of a masked function (its
formals, its preflight) applies to the one masking it.

What attaching writes, as R 4.5.3 writes it: "Loading required package: x" for each dependency attached on the way
(not with quietly = TRUE), the package's startup text (string or callable(sess) -> text or None), then its conflict
report (callable(sess) -> text or None; not with warn.conflicts = FALSE).  suppressPackageStartupMessages() drops
all three.

    def _load_pkg():
        from .pkg import attach
        return attach

    register("pkg", _load_pkg, depends=("dep",), startup=None, conflicts=None, version="1.0.0")
"""
from .eval import NotSupported
from .values import RVector

# (attached in every session from its start, in search()'s order: R 4.5.3's default packages, base last)
DEFAULT = ("stats", "graphics", "grDevices", "utils", "datasets", "methods", "base")
# (R's other base packages: installed with every R, never attached at start; Rill provides none of them)
OTHER_BASE = ("compiler", "grid", "parallel", "splines", "stats4", "tcltk", "tools")


class Package:
    __slots__ = ("name", "load", "depends", "startup", "conflicts", "version")

    def __init__(self, name, load, depends, startup, conflicts, version):
        self.name = name
        self.load = load
        self.depends = tuple(depends)
        self.startup = startup
        self.conflicts = conflicts
        self.version = version


PACKAGES = {}
# (a package's function among the session's builtins: no name of an R program is one, since its strings have no NUL)
QUALIFIED = "%s::\0%s"


def register(name, load, depends=(), startup=None, conflicts=None, version=None):
    """Add package `name`, whose module load() imports and returns (at its first library(), never before)."""
    PACKAGES[name] = Package(name, load, depends, startup, conflicts, version)


def is_attached(sess, name):
    # (as R 4.5.3 reads it, by the search path's names: after attach(list(a = 1), name = "package:x"), library(x) is done)
    return name in DEFAULT or any(n == name or getattr(n, "name", None) == "package:" + name for n in sess.attached)


# (the arguments Rill reads: any other one R's library() or require() has is refused before any runs)
_READ = ("package", "character.only", "logical.return", "quietly", "warn.conflicts")


def preflight_library(call, plan):
    for name in plan or ():
        if name is not None and name not in _READ:
            raise NotSupported("%s(%s =)" % (call.fn.name, name))
    if plan is None or "package" not in plan:
        raise NotSupported("%s() without a package" % call.fn.name)


def search(sess, call, args):
    # (an attached data frame, list or environment by its own name, searchpath.Database; a package as package:name)
    return RVector("character", [".GlobalEnv"] + [n.name if not isinstance(n, str) else "package:" + n
                                                  for n in sess.attached]
                   + ["package:" + n for n in DEFAULT[:-1]] + ["Autoloads", "package:base"])


# ---------------------------------------------------------------- the packages Rill provides (design §5.8)
# (phase D's: their modules are the rill-dplyr group, imported at the first library(), never at Rill's start;
# dplyr/exports.py names them)

def _phase_d(table, name):
    from .dplyr import exports
    return getattr(exports, table)[name]


register("dplyr", lambda: _phase_d("PACKAGES", "dplyr"), conflicts=lambda sess: _phase_d("STARTUP", "dplyr")(sess),
         version="1.2.1")
register("tibble", lambda: _phase_d("PACKAGES", "tibble"), version="3.3.1")
register("tidyr", lambda: _phase_d("PACKAGES", "tidyr"), version="1.3.2")
register("tidyverse", lambda: _phase_d("PACKAGES", "tidyverse"),
         startup=lambda sess: _phase_d("STARTUP", "tidyverse")(sess), version="2.0.0")
