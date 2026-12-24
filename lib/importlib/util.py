"""importlib.util, as far as Sagebrush's import system has it (PSF License; see cdn/LICENSE-CPython.txt).

CPython's importlib.util works on module specs and loaders (find_spec, module_from_spec, LazyLoader, ...).
Sagebrush's import system is its own and gives its modules no specs (their __spec__ is None), so those are refused
with NotImplementedError naming them, never answered with something that looks right. resolve_name is CPython
3.14's, copied unchanged.
"""
from . import _resolve_name

__all__ = ["resolve_name"]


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


# (CPython's names this module does not have: module specs and loaders)
_NOT_YET = {
    "find_spec", "module_from_spec", "spec_from_loader", "spec_from_file_location", "LazyLoader", "Loader",
    "MAGIC_NUMBER", "cache_from_source", "source_from_cache", "decode_source", "source_hash", "_LazyModule",
    "_incompatible_extension_module_restrictions",
}


def __getattr__(name):
    if name in _NOT_YET:
        raise NotImplementedError(f"importlib.util.{name} is not supported yet: Sagebrush's modules have no "
                                  "specs; importlib.import_module imports a module")
    raise AttributeError(f"module 'importlib.util' has no attribute {name!r}")
