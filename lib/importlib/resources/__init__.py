"""importlib.resources, as far as Sagebrush's import system has it (PSF License; see cdn/LICENSE-CPython.txt).

CPython's reads a package's resources through its module spec's loader. Sagebrush's modules have no specs, but a
package or module loaded from a file has its directory, which is what CPython's file reader gives too: files(anchor)
is that directory (a module's, its folder), a pathlib.Path for a file of the user's. The library and the packages
Sagebrush carries are at virtual paths no open() reaches: their directory is a Traversable of their files (CPython's
importlib.resources.abc protocol: iterdir, is_dir, is_file, joinpath and /, name, open, read_bytes, read_text), and
as_file() makes a temporary copy, as CPython's as_file does for a resource that isn't a file. The rest (the
functional API read_text, open_binary, ..., and resources of namespace packages and builtin modules) is refused with
NotImplementedError naming it.
"""
import contextlib
import importlib
import io
import os
import pathlib
import posixpath
import sys
import types

from _pyjs_import import resource as _resource, resource_names as _resource_names

__all__ = ["files", "as_file"]


def _not_yet(what):
    raise NotImplementedError(f"importlib.resources: {what} is not supported yet in Sagebrush")


class _CarriedPath:
    """A file or directory of the library or a package Sagebrush carries, by its virtual path: a Traversable."""

    def __init__(self, path):
        # (its segments resolved: "." and ".." are names of no file Sagebrush carries)
        self._path = posixpath.normpath(path)

    def __repr__(self):
        return f"{type(self).__name__}({self._path!r})"

    def __str__(self):
        return self._path

    def __eq__(self, other):
        return isinstance(other, _CarriedPath) and other._path == self._path

    def __hash__(self):
        return hash(self._path)

    @property
    def name(self):
        return posixpath.basename(self._path)

    def is_dir(self):
        return _resource_names(self._path) is not None

    def is_file(self):
        return _resource(self._path) is not None

    def iterdir(self):
        for name in _resource_names(self._path) or ():
            yield _CarriedPath(posixpath.join(self._path, name))

    def joinpath(self, *descendants):
        return _CarriedPath(posixpath.join(self._path, *descendants))

    def __truediv__(self, child):
        return self.joinpath(child)

    def read_bytes(self):
        text = _resource(self._path)
        if text is None:
            raise FileNotFoundError(2, "No such file or directory", self._path)
        return text.encode("utf-8")

    def read_text(self, encoding=None, errors=None):
        with self.open("r", encoding=encoding, errors=errors) as f:
            return f.read()

    def open(self, mode="r", *args, **kwargs):
        # (read-only streams, as a file opened for reading: not writable)
        if mode == "rb":
            return io.BufferedReader(io.BytesIO(self.read_bytes()))
        if mode == "r":
            return io.TextIOWrapper(io.BufferedReader(io.BytesIO(self.read_bytes())), *args, **kwargs)
        raise ValueError(f"Invalid mode value '{mode}', only 'r' and 'rb' are supported")


def _directory(path):
    path = os.fspath(path)
    return _CarriedPath(path) if path.startswith("/$pyjs/") else pathlib.Path(path)


_UNDEFINED = object()


def files(anchor=_UNDEFINED, package=_UNDEFINED):
    """
    Get a Traversable resource for an anchor.
    """
    # (CPython 3.14's package_to_anchor: the old keyword, warned of; passing it at all, None too, is passing it)
    if package is not _UNDEFINED:
        if anchor is not _UNDEFINED:
            raise TypeError("files() takes from 0 to 1 positional arguments but 2 were given")
        import warnings
        warnings.warn("First parameter to files is renamed to 'anchor'", DeprecationWarning, stacklevel=2)
        anchor = package
    elif anchor is _UNDEFINED:
        anchor = None
    if anchor is None:
        anchor = sys._getframe(1).f_globals["__name__"]
    module = importlib.import_module(anchor) if isinstance(anchor, str) else anchor
    if not isinstance(module, types.ModuleType):
        raise AttributeError(f"{type(module).__name__!r} object has no attribute '__spec__'")
    # (the script run as __main__ has no spec in CPython either: its AttributeError; a module run by -m has one, and
    # Sagebrush records that run (src/compile.ts markRunByDashM): its directory, as CPython's)
    run_by_m = getattr(sys.modules["builtins"], "__pyjs_run_by_m__", None)
    if module.__name__ == "__main__" and not (run_by_m is not None and run_by_m(module) and getattr(module, "__file__", None)):
        raise AttributeError("'NoneType' object has no attribute 'name'")
    path = getattr(module, "__path__", None)
    file = getattr(module, "__file__", None)
    if path is not None:
        if not file:
            _not_yet(f"the resources of namespace package {module.__name__!r}")
        return _directory(posixpath.dirname(file) if file.startswith("/$pyjs/") else os.path.dirname(file))
    if not file:
        _not_yet(f"the resources of module {module.__name__!r}, which has no file")
    return _directory(posixpath.dirname(file) if file.startswith("/$pyjs/") else os.path.dirname(file))


def _files_signature(anchor=None):
    """Get a Traversable resource for an anchor."""


# (its signature as CPython 3.14's shows it: files is package_to_anchor's wrapper of files(anchor=None), and
# inspect.signature follows __wrapped__, so anchor's default is None, not the sentinel; the train review of #10956)
files.__wrapped__ = _files_signature


@contextlib.contextmanager
def _as_path(path):
    yield path


@contextlib.contextmanager
def _temp_copy(resource):
    import tempfile

    def copy(source, target):
        if source.is_dir():
            target.mkdir()
            for child in source.iterdir():
                copy(child, target / child.name)
        else:
            target.write_bytes(source.read_bytes())

    with tempfile.TemporaryDirectory() as d:
        target = pathlib.Path(d) / resource.name
        copy(resource, target)
        yield target


def as_file(path):
    """
    Given a Traversable object, return that object as a
    path on the local file system in a context manager.
    """
    if isinstance(path, pathlib.Path):
        return _as_path(path)
    if isinstance(path, _CarriedPath):
        return _temp_copy(path)
    _not_yet(f"as_file() of a {type(path).__name__}")


_NOT_YET = {
    "Anchor", "Package", "Resource", "ResourceReader", "abc", "contents", "is_resource", "open_binary", "open_text",
    "path", "read_binary", "read_text",
}


def __getattr__(name):
    if name in _NOT_YET:
        _not_yet(f"importlib.resources.{name}")
    raise AttributeError(f"module 'importlib.resources' has no attribute {name!r}")
