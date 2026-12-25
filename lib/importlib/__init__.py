"""importlib, as much of CPython 3.14's Lib/importlib/__init__.py as this
runtime's import system supports (PSF License; see cdn/LICENSE-CPython.txt).

CPython's importlib is its import system written in Python (_bootstrap,
_bootstrap_external); Sagebrush's import system is its own, so this module
is not a copy: import_module() keeps CPython's checks, messages and
relative-name resolution (import_module, _bootstrap._sanity_check and
_bootstrap._resolve_name, ported), then imports with the runtime's own
import operation (_pyjs_import.find_and_load), never through
builtins.__import__ or importlib.__import__, whoever replaced them, and
returns the module itself, as _bootstrap._gcd_import does. What this runtime can't do is refused, never
approximated: reload() (a module is not re-executed here), and the
submodules util and resources have what this runtime can do, and the ones it
does not have (machinery, abc) are missing,
an ImportError.
"""
import sys
from _pyjs_import import find_and_load as _find_and_load, invalidate_caches as _invalidate_path_caches

__all__ = ["__import__", "import_module", "invalidate_caches", "reload"]

# (CPython's importlib.__import__ is the import statement's own function)
from builtins import __import__


def invalidate_caches():
    """Call the invalidate_caches() method on all meta path finders stored in
    sys.meta_path (where implemented)."""
    # (this runtime's own path finder isn't on sys.meta_path: its part, CPython's PathFinder.invalidate_caches,
    # advancing the generation namespace packages recompute their portions by)
    _invalidate_path_caches()
    for finder in sys.meta_path:
        if hasattr(finder, "invalidate_caches"):
            finder.invalidate_caches()


def _sanity_check(name, package, level):
    """Verify arguments are "sane"."""
    if not isinstance(name, str):
        raise TypeError(f"module name must be str, not {type(name)}")
    if level < 0:
        raise ValueError("level must be >= 0")
    if level > 0:
        if not isinstance(package, str):
            raise TypeError("__package__ not set to a string")
        elif not package:
            raise ImportError("attempted relative import with no known parent package")
    if not name and level == 0:
        raise ValueError("Empty module name")


def _resolve_name(name, package, level):
    """Resolve a relative module name to an absolute one."""
    bits = package.rsplit(".", level - 1)
    if len(bits) < level:
        raise ImportError("attempted relative import beyond top-level package")
    base = bits[0]
    return f"{base}.{name}" if name else base


def import_module(name, package=None):
    """Import a module.

    The 'package' argument is required when performing a relative import. It
    specifies the package to use as the anchor point from which to resolve the
    relative import to an absolute import.

    """
    level = 0
    if name.startswith("."):
        if not package:
            raise TypeError("the 'package' argument is required to perform a "
                            f"relative import for {name!r}")
        for character in name:
            if character != ".":
                break
            level += 1
    name = name[level:]
    # (as _bootstrap._gcd_import: checked, resolved, then the module itself,
    # not the top-level package __import__ returns)
    _sanity_check(name, package, level)
    if level > 0:
        name = _resolve_name(name, package, level)
    return _find_and_load(name)


def reload(module):
    """Reload the module and return it.

    The module must have been successfully imported before. Its file is read
    again and run in the module's own namespace, as CPython's reload does: the
    module object stays the same, names the new code defines replace the old
    ones, and names it no longer defines stay. What is returned is
    sys.modules[name] afterwards (a module may replace itself there). A module
    with no source file Sagebrush can read again (a builtin or library module,
    or one made in memory) is refused with NotImplementedError.

    """
    try:
        name = module.__spec__.name
    except AttributeError:
        try:
            name = module.__name__
        except AttributeError:
            raise TypeError("reload() argument must be a module") from None

    if sys.modules.get(name) is not module:
        raise ImportError(f"module {name} not in sys.modules", name=name)
    path = getattr(module, "__file__", None)
    src = None
    # (the library's own modules are refused wherever they live, on disk in a checkout or embedded in the
    # bundle: its root is this package's parent folder)
    import os as _os
    lib = _os.path.dirname(_os.path.dirname(__file__)) + _os.sep
    if isinstance(path, str) and path.endswith((".py", ".sage")) and not path.startswith(lib):
        try:
            # (bytes: compile() reads them in the codec their coding declaration names)
            with open(path, "rb") as fh:
                src = fh.read()
        except OSError:
            src = None
    if src is None:
        raise NotImplementedError(f"importlib.reload({name}): the module has no source file Sagebrush can read "
                                  "again (a builtin or library module, or one made in memory)")
    # (the notebook's import rule, as for an import: a run the person didn't start may not run this source unless
    # one they did start loaded these very bytes; web/worker.ts)
    import _fs
    _fs.admit_module(name, path, src)
    # (CPython's: the code runs in the existing namespace; an exception leaves the module in sys.modules, as
    # far as it got)
    exec(compile(src, path, "exec"), module.__dict__)
    return sys.modules[name]
