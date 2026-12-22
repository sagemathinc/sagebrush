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


def _check_mode(mode):
    # (the mode as CPython's open() checks it, in its order and words)
    modes = set(mode)
    if modes - set("axrwb+t") or len(mode) > len(modes):
        raise ValueError("invalid mode: %r" % mode)
    if "t" in modes and "b" in modes:
        raise ValueError("can't have text and binary mode at once")
    kinds = sum(c in modes for c in "xrwa")
    if kinds > 1:
        raise ValueError("must have exactly one of create/read/write/append mode")
    if kinds == 0:
        raise ValueError("Must have exactly one of create/read/write/append mode and at most one plus")


def _create(prefix, suffix, dir):
    # (a new file of its own, readable and writable by its owner only, as CPython's mkstemp makes it (0600))
    name = _name(prefix, suffix, dir)
    open(name, "x").close()
    try:
        os.chmod(name, 0o600)
    except OSError:
        pass
    return name


def _open_new(name, mode, buffering, encoding, errors, newline):
    # (the file just made, opened in the mode asked for (an "x" read as "w": the file is new); removed again if that
    # fails, as CPython leaves no file behind)
    try:
        _check_mode(mode)
        return open(name, mode.replace("x", "w", 1), buffering, encoding=encoding, errors=errors, newline=newline)
    except BaseException:
        os.remove(name)
        raise


class NamedTemporaryFile:
    """A temporary file with a name in the file system, removed when it is first closed (delete=True) or, with
    delete_on_close=False, at the end of its with block; once only, as CPython's _TemporaryFileCloser, so a later
    close() never removes a file made since at that name. Its file's attributes are its own."""

    def __init__(self, mode="w+b", buffering=-1, encoding=None, newline=None, suffix=None, prefix=None, dir=None,
                 delete=True, *, errors=None, delete_on_close=True):
        name = _create(prefix, suffix, dir)
        file = _open_new(name, mode, buffering, encoding, errors, newline)
        self._setup(file, name, delete, delete_on_close)

    def _setup(self, file, name, delete, delete_on_close):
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


class _TemporaryFile(NamedTemporaryFile):
    # (TemporaryFile's: a file as CPython's unnamed one behaves, next() included)
    def __next__(self):
        return next(self.file)


def TemporaryFile(mode="w+b", buffering=-1, encoding=None, newline=None, suffix=None, prefix=None, dir=None, *, errors=None):
    """A temporary file, removed when it is first closed. (CPython's has no name in the file system on POSIX; here a
    file is written back by its name when closed, so the name is removed then, once; it is made readable and writable
    by its owner only.)"""
    name = _create(prefix, suffix, dir)
    file = _open_new(name, mode, buffering, encoding, errors, newline)
    t = _TemporaryFile.__new__(_TemporaryFile)
    t._setup(file, name, True, True)
    return t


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
