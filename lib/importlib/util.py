"""importlib.util, as far as Sagebrush's import system has it (PSF License; see cdn/LICENSE-CPython.txt).

CPython's importlib.util works on module specs and loaders (find_spec, module_from_spec, LazyLoader, ...).
Sagebrush's import system is its own and gives its modules no specs (their __spec__ is None). find_spec answers what it
is mostly asked, whether a module is there and where: its spec has no loader. The others are refused with
NotImplementedError naming them, never answered with something that looks right. resolve_name is CPython 3.14's,
copied unchanged.
"""
from . import _resolve_name

import sys

__all__ = ["find_spec", "resolve_name"]


def resolve_name(name, package):
    """Resolve a relative module name to an absolute one."""
    if not name.startswith('.'):
        return name
    elif not package:
        raise ImportError(f'no package specified for {repr(name)} '
                          '(required for relative module names)')
    level = 0
    for character in name:
        if character != '.':
            break
        level += 1
    return _resolve_name(name[level:], package, level)


class ModuleSpec:
    """What find_spec knows of a module: its name, its file (origin) and, for a package, submodule_search_locations. The
    loader is None: Sagebrush's import system has none to give."""

    def __init__(self, name, loader, *, origin=None, loader_state=None, is_package=None):
        self.name, self.loader, self.origin, self.loader_state = name, loader, origin, loader_state
        self.submodule_search_locations = [] if is_package else None
        self.cached, self.has_location = None, False

    @property
    def parent(self):
        return self.name.rpartition(".")[0] if self.submodule_search_locations is None else self.name

    def __repr__(self):
        args = [f"name={self.name!r}", f"loader={self.loader!r}"]
        if self.origin is not None:
            args.append(f"origin={self.origin!r}")
        if self.submodule_search_locations is not None:
            args.append(f"submodule_search_locations={self.submodule_search_locations}")
        return f"ModuleSpec({', '.join(args)})"


def _spec(name, file, package, places):
    spec = ModuleSpec(name, None, origin=file, is_package=package)
    spec.has_location = file is not None
    if package:
        spec.submodule_search_locations = places if places is not None else [file.rpartition("/")[0]] if file else []
    return spec


def find_spec(name, package=None):
    """The spec of a module, or None if there is no module of that name. The module isn't run, its parent package is
    imported. If it isn't there but Sagebrush has what it is known for, standard error says where."""
    from _pyjs_import import locate
    name = resolve_name(name, package) if name.startswith(".") else name
    if name in sys.modules:
        module = sys.modules[name]
        if module is None:
            return None
        spec = getattr(module, "__spec__", None)
        if spec is not None:
            return spec
        path = getattr(module, "__path__", None)
        return _spec(name, getattr(module, "__file__", None), path is not None, None if path is None else list(path))
    parent = name.rpartition(".")[0]
    if parent:
        __import__(parent)
        if not hasattr(sys.modules[parent], "__path__"):
            raise ModuleNotFoundError(f"__path__ attribute not found on {parent!r} while trying to find {name!r}", name=name)
    for finder in sys.meta_path:
        spec = finder.find_spec(name, sys.modules[parent].__path__ if parent else None, None)
        if spec is not None:
            return spec
    found = locate(name)
    if found is not None:
        return _spec(name, *found)
    from _sagebrush_homes import hint
    where = hint(name)
    if where and name not in _told:
        _told.add(name)
        print(f"Note: no module named {name!r}{where}.", file=sys.stderr)
    return None


_told = set()

# (CPython's names this module does not have: module specs and loaders)
_NOT_YET = {
    "module_from_spec", "spec_from_loader", "spec_from_file_location", "LazyLoader", "Loader",
    "MAGIC_NUMBER", "cache_from_source", "source_from_cache", "decode_source", "source_hash", "_LazyModule",
    "_incompatible_extension_module_restrictions",
}


def __getattr__(name):
    if name in _NOT_YET:
        raise NotImplementedError(f"importlib.util.{name} is not supported yet: Sagebrush's modules have no "
                                  "specs; importlib.import_module imports a module")
    raise AttributeError(f"module 'importlib.util' has no attribute {name!r}")
