"""unittest.mock.patch where Sagebrush has no unittest.mock
(pypi-tests/harness.py): patch("module.name", new), as a decorator or a context
manager. Anything else fails loudly."""
import functools
import importlib


class _Patch:
    def __init__(self, target, new):
        self._where, self._name = target.rsplit(".", 1)
        self._new = new

    def __enter__(self):
        # (the longest part of it that is a module, then attributes)
        parts = self._where.split(".")
        o = importlib.import_module(parts[0])
        for i, p in enumerate(parts[1:], 2):
            if not hasattr(o, p):
                importlib.import_module(".".join(parts[:i]))
            o = getattr(o, p)
        self._o, self._was = o, getattr(o, self._name)
        setattr(o, self._name, self._new)
        return self._new

    def __exit__(self, *exc):
        setattr(self._o, self._name, self._was)
        return False

    def __call__(self, function):
        @functools.wraps(function)
        def patched(*args, **kwargs):
            with _Patch(self._where + "." + self._name, self._new):
                return function(*args, **kwargs)

        return patched


def patch(target, new):
    return _Patch(target, new)
