"""importlib.util, as far as Sagebrush's import system has it (PSF License; see cdn/LICENSE-CPython.txt).

CPython's importlib.util works on module specs and loaders. Sagebrush's import system is its own and gives its
modules no specs (their __spec__ is None) and no loaders. find_spec answers where a module is: CPython's checks and
errors, and a ModuleSpec with the module's name, origin and submodule_search_locations; reading that spec's loader
raises NotImplementedError, as do the names that work on loaders (module_from_spec, LazyLoader, ...), never answered
with something that looks right. resolve_name and ModuleSpec are CPython 3.14's.
"""
import sys

from . import _resolve_name
from _pyjs_import import is_builtin as _is_builtin, locate as _locate

__all__ = ["resolve_name", "find_spec"]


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
    """The specification for a module, used for loading.

    A module's spec is the source for information about the module.  For
    data associated with the module, including source, use the spec's
    loader.

    `name` is the absolute name of the module.  `loader` is the loader
    to use when loading the module.  `parent` is the name of the
    package the module is in.  The parent is derived from the name.

    `is_package` determines if the module is considered a package or
    not.  On modules this is reflected by the `__path__` attribute.

    `origin` is the specific location used by the loader from which to
    load the module, if that information is available.  When filename is
    set, origin will match.

    `has_location` indicates that a spec's "origin" reflects a location.
    When this is True, `__file__` attribute of the module is set.

    `cached` is the location of the cached bytecode file, if any.  It
    corresponds to the `__cached__` attribute.

    `submodule_search_locations` is the sequence of path entries to
    search when importing submodules.  If set, is_package should be
    True--and False otherwise.
    """

    def __init__(self, name, loader, *, origin=None, loader_state=None, is_package=None):
        self.name = name
        self.loader = loader
        self.origin = origin
        self.loader_state = loader_state
        self.submodule_search_locations = [] if is_package else None
        self._uninitialized_submodules = []

        # file-location attributes
        self._set_fileattr = False
        self.cached = None

    def __getattr__(self, name):
        # (a spec find_spec made has no loader in its __dict__)
        if name == "loader":
            raise NotImplementedError(f"the loader of {self.name!r} is not supported yet: Sagebrush's import system "
                                      "has no loader objects; importlib.import_module imports a module")
        raise AttributeError(f"{type(self).__name__!r} object has no attribute {name!r}")

    def __repr__(self):
        args = [f'name={self.name!r}']
        if "loader" in self.__dict__:
            args.append(f'loader={self.loader!r}')
        if self.origin is not None:
            args.append(f'origin={self.origin!r}')
        if self.submodule_search_locations is not None:
            args.append(f'submodule_search_locations={self.submodule_search_locations}')
        return f'{self.__class__.__name__}({", ".join(args)})'

    def __eq__(self, other):
        smsl = self.submodule_search_locations
        try:
            return (self.name == other.name and
                    self.__dict__.get("loader") == other.__dict__.get("loader") and
                    self.origin == other.origin and
                    smsl == other.submodule_search_locations and
                    self.cached == other.cached and
                    self.has_location == other.has_location)
        except AttributeError:
            return NotImplemented

    __hash__ = None

    @property
    def parent(self):
        """The name of the module's parent."""
        if self.submodule_search_locations is None:
            return self.name.rpartition('.')[0]
        else:
            return self.name

    @property
    def has_location(self):
        return self._set_fileattr

    @has_location.setter
    def has_location(self, value):
        self._set_fileattr = bool(value)


ModuleSpec.__module__ = "_frozen_importlib"


def _spec(name, file, path):
    # (what CPython's finders put in a spec, without its loader: a builtin module's origin "built-in", a file's its
    # path, a namespace package's None)
    spec = ModuleSpec(name, None, origin=file, is_package=path is not None)
    del spec.loader
    if path is not None:
        spec.submodule_search_locations[:] = path
    if file is not None and file != "built-in":
        spec.has_location = True
    return spec


def _loaded_spec(name, module):
    # the spec of a module this runtime's import system loaded, or None for any other object in sys.modules (made by
    # hand, or a script's __main__): CPython's import system sets __spec__ on what it loads
    if name == "__main__":
        return None
    if _is_builtin(name):
        return _spec(name, "built-in", None)
    path = getattr(module, "__path__", None)
    file = getattr(module, "__file__", None)
    if isinstance(file, str) or (file is None and path is not None):
        return _spec(name, file, path)
    return None


def find_spec(name, package=None):
    """Return the spec for the specified module.

    First, sys.modules is checked to see if the module was already imported. If
    so, then sys.modules[name].__spec__ is returned. If that happens to be
    set to None, then ValueError is raised. If the module is not in
    sys.modules, then sys.meta_path is searched for a suitable spec with the
    value of 'path' given to the finders. None is returned if no spec could
    be found.

    If the name is for submodule (contains a dot), the parent module is
    automatically imported.

    The name and package arguments work the same as importlib.import_module().
    In other words, relative module names (with leading dots) work.

    """
    fullname = resolve_name(name, package) if name.startswith('.') else name
    if fullname not in sys.modules:
        parent_name = fullname.rpartition('.')[0]
        if parent_name:
            parent = __import__(parent_name, fromlist=['__path__'])
            try:
                parent_path = parent.__path__
            except AttributeError as e:
                raise ModuleNotFoundError(
                    f"__path__ attribute not found on {parent_name!r} "
                    f"while trying to find {fullname!r}", name=fullname) from e
        else:
            parent_path = None
        for finder in list(sys.meta_path):
            find = getattr(finder, "find_spec", None)
            spec = None if find is None else find(fullname, parent_path, None)
            if spec is not None:
                return spec
        if _is_builtin(fullname):
            return _spec(fullname, "built-in", None)
        at = _locate(fullname)
        return None if at is None else _spec(fullname, *at)
    else:
        module = sys.modules[fullname]
        if module is None:
            return None
        try:
            spec = module.__spec__
        except AttributeError:
            raise ValueError(f'{name}.__spec__ is not set') from None
        else:
            if spec is None:
                spec = _loaded_spec(fullname, module)
            if spec is None:
                raise ValueError(f'{name}.__spec__ is None')
            return spec


# (CPython's names this module does not have: they make modules from specs, or load them)
_NOT_YET = {
    "module_from_spec", "spec_from_loader", "spec_from_file_location", "LazyLoader", "Loader",
    "MAGIC_NUMBER", "cache_from_source", "source_from_cache", "decode_source", "source_hash", "_LazyModule",
    "_incompatible_extension_module_restrictions",
}


def __getattr__(name):
    if name in _NOT_YET:
        raise NotImplementedError(f"importlib.util.{name} is not supported yet: Sagebrush's import system has no "
                                  "loader objects; importlib.import_module imports a module")
    raise AttributeError(f"module 'importlib.util' has no attribute {name!r}")
