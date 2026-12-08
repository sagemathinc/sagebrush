"""importlib.resources, as far as Sagebrush's import system has it (PSF License; see cdn/LICENSE-CPython.txt).

CPython's reads a package's resources through its module spec's loader. Sagebrush's modules have no specs, but a
package or module loaded from a file has its directory, which is what CPython's file reader gives too: files(anchor)
is that directory as a pathlib.Path (a module's, its folder), and as_file(path) yields a Path as it is. The rest
(the functional API read_text, open_binary, ..., and resources of namespace packages, builtin modules or zip
archives) is refused with NotImplementedError naming it.
"""
import contextlib
import importlib
import pathlib
import sys
import types

__all__ = ["files", "as_file"]


def _not_yet(what):
    raise NotImplementedError(f"importlib.resources: {what} is not supported yet in Sagebrush")


def files(anchor=None):
    """
    Get a Traversable resource for an anchor.
    """
    if anchor is None:
        anchor = sys._getframe(1).f_globals["__name__"]
    module = importlib.import_module(anchor) if isinstance(anchor, str) else anchor
    if not isinstance(module, types.ModuleType):
        raise AttributeError(f"{type(module).__name__!r} object has no attribute '__spec__'")
    path = getattr(module, "__path__", None)
    if path is not None:
        portions = list(path)
        if len(portions) != 1:
            _not_yet(f"the resources of namespace package {module.__name__!r}")
        return pathlib.Path(portions[0])
    file = getattr(module, "__file__", None)
    if not file:
        _not_yet(f"the resources of module {module.__name__!r}, which has no file")
    return pathlib.Path(file).parent


@contextlib.contextmanager
def _as_path(path):
    yield path


def as_file(path):
    """
    Given a Traversable object, return that object as a
    path on the local file system in a context manager.
    """
    if isinstance(path, pathlib.Path):
        return _as_path(path)
    _not_yet(f"as_file() of a {type(path).__name__}")


_NOT_YET = {
    "Anchor", "Package", "Resource", "ResourceReader", "abc", "contents", "is_resource", "open_binary", "open_text",
    "path", "read_binary", "read_text",
}


def __getattr__(name):
    if name in _NOT_YET:
        _not_yet(f"importlib.resources.{name}")
    raise AttributeError(f"module 'importlib.resources' has no attribute {name!r}")
