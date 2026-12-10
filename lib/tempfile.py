"""A small tempfile: gettempdir, mktemp, mkstemp, mkdtemp, NamedTemporaryFile, TemporaryFile,
TemporaryDirectory (names from os.urandom; no O_EXCL races handled)."""

import os

tempdir = None
template = "tmp"


def gettempdir():
    return tempdir or os.environ.get("TMPDIR") or "/tmp"


def _name(prefix, suffix, dir):
    return os.path.join(dir or gettempdir(), (prefix if prefix is not None else template) + os.urandom(6).hex() + (suffix or ""))


def mktemp(suffix="", prefix=template, dir=None):
    return _name(prefix, suffix, dir)


def mkstemp(suffix=None, prefix=None, dir=None, text=False):
    name = _name(prefix, suffix, dir)
    open(name, "x").close()
    return (-1, name)


def mkdtemp(suffix=None, prefix=None, dir=None):
    name = _name(prefix, suffix, dir)
    os.mkdir(name)
    return name


def _open_new(name, mode, buffering, encoding, errors, newline):
    # (the file just made, opened in the mode asked for (one "x" read as "w": the file is new), the built-in open()
    # validating the rest; removed again if that fails, as CPython leaves no file behind)
    try:
        if len(set(mode)) != len(mode) or set(mode) - set("rwxabt+"):
            raise ValueError("invalid mode: %r" % mode)
        return open(name, mode.replace("x", "w", 1), buffering, encoding=encoding, errors=errors, newline=newline)
    except BaseException:
        os.remove(name)
        raise


class _TemporaryFileWrapper:
    """A NamedTemporaryFile: its file's attributes, and removal on close (once, as CPython's
    _TemporaryFileCloser: a later close() never removes a file made since at that name) or at the end of a with
    block when delete_on_close is false."""

    def __init__(self, file, name, delete=True, delete_on_close=True):
        self.file = file
        self.name = name
        self.delete = delete
        self._delete_on_close = delete_on_close
        self._close_called = False
        self._cleaned = False

    def _cleanup(self):
        if not self._cleaned:
            self._cleaned = True
            try:
                os.remove(self.name)
            except FileNotFoundError:
                pass

    def __getattr__(self, name):
        return getattr(self.__dict__["file"], name)

    def __iter__(self):
        return iter(self.file)

    def __next__(self):
        return next(self.file)

    def close(self):
        if not self._close_called:
            self._close_called = True
            try:
                self.file.close()
            finally:
                if self.delete and self._delete_on_close:
                    self._cleanup()

    def __enter__(self):
        self.file.__enter__()
        return self

    def __exit__(self, exc, value, tb):
        result = self.file.__exit__(exc, value, tb)
        self._close_called = True
        if self.delete:
            self._cleanup()
        return result


def NamedTemporaryFile(mode="w+b", buffering=-1, encoding=None, newline=None, suffix=None, prefix=None, dir=None,
                       delete=True, *, errors=None, delete_on_close=True):
    """A temporary file with a name in the file system, removed when it is closed (delete=True) or, with
    delete_on_close=False, at the end of its with block."""
    name = _name(prefix, suffix, dir)
    open(name, "x").close()
    file = _open_new(name, mode, buffering, encoding, errors, newline)
    return _TemporaryFileWrapper(file, name, delete, delete_on_close)


def TemporaryFile(mode="w+b", buffering=-1, encoding=None, newline=None, suffix=None, prefix=None, dir=None, *, errors=None):
    """A temporary file, removed when it is first closed. (CPython's has no name in the file system on POSIX; here a
    file is written back by its name when closed, so the name is removed then, once: a later close() removes
    nothing.)"""
    name = _name(prefix, suffix, dir)
    open(name, "x").close()
    file = _open_new(name, mode, buffering, encoding, errors, newline)
    return _TemporaryFileWrapper(file, name, True, True)


class TemporaryDirectory:
    def __init__(self, suffix=None, prefix=None, dir=None, **kw):
        self.name = mkdtemp(suffix, prefix, dir)

    def cleanup(self):
        def rm(p):
            if os.path.isdir(p):
                for c in os.listdir(p):
                    rm(os.path.join(p, c))
                os.rmdir(p)
            else:
                os.remove(p)
        if os.path.exists(self.name):
            rm(self.name)

    def __enter__(self):
        return self.name

    def __exit__(self, *a):
        self.cleanup()
