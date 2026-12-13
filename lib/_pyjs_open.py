"""open() for the pyjs runtime: whole-file reads, writes on flush/close.

Without reference counting a file object is not closed when the last
reference goes, so files with unwritten data are remembered and written
before their path is opened again (_flush_path), and by _flush_all() after
each notebook cell and when a program ends.
(`open(f, "w").write(s)` with plain operands makes no file object: the
compiler writes and closes it at the statement, src/runtime/file-once.ts)"""

import io
import _fs

_unwritten = {}
# (the same files by the path they were opened with: path -> {id: file}, so a lookup touches only that path's files)
_by_path = {}


def _flush_all():
    for f in list(_unwritten.values()):
        try:
            f.flush()
        except Exception:
            _unwritten.pop(id(f), None)
            _forget(f)


def _norm(p):
    # (absolute by the working directory at open, without collapsing ".." (a symlinked directory's ".." is not its
    # textual parent), only "." parts and repeated slashes; a missing working directory leaves a relative name as is)
    if not isinstance(p, str):
        return p
    if not p.startswith("/"):
        import os
        try:
            p = os.getcwd() + "/" + p
        except OSError:
            return p
    parts = [x for x in p.split("/") if x not in ("", ".")]
    return "/" + "/".join(parts)


def _forget(f):
    key = getattr(f, "_path", None)
    group = _by_path.get(key)
    if group is not None:
        group.pop(id(f), None)
        if not group:
            del _by_path[key]


def _flush_path(file, _u=_unwritten, _p=_by_path):
    # (a file dropped without close() is closed at once by CPython's reference counting, so the next open() of its
    # path reads what it wrote: json.dump(x, open(p, "w")) then json.load(open(p)). Without reference counts, the
    # unwritten files of that path are written before it is opened again. A file still held and unflushed is written
    # too, where CPython's buffer would hold it back: the documented divergence, design/python-deviations.md)
    # (by the path each file recorded when it was opened, so a relative name keeps its directory across a chdir;
    # _u and _p are the registries themselves, bound once: the compiled open(F, M).write(S) site and os.remove and
    # rename call this through the runtime before they touch F, src/runtime/index.ts. A write that fails leaves the
    # file unwritten, for a later open or the end of the program, rather than dropping its data)
    if not _u or not isinstance(file, str):
        return
    group = _p.get(_norm(file))
    if not group:
        return
    for f in list(group.values()):
        try:
            f.flush()
        except Exception:
            pass


class _Mixin:
    def _setup(self, name, mode, append):
        self.name = name
        # (the path as opened, absolute: written there whatever the working directory is by then)
        self._path = _norm(name)
        self.mode = mode
        self._append = append
        self._dirty = False

    def flush(self):
        if self._dirty:
            data = self.getvalue()
            if isinstance(data, str):
                data = data.encode(self.encoding, self.errors)
            _fs.write(self._path, data, self._append)
            if self._append:
                self._reset()
            self._dirty = False
        _unwritten.pop(id(self), None)
        _forget(self)

    def _write(self, s):
        self._dirty = True
        _unwritten[id(self)] = self
        _by_path.setdefault(self._path, {})[id(self)] = self
        return super().write(s)

    def close(self):
        if not self.closed:
            self.flush()
            super().close()

    def _r(self):
        return "r" in self.mode or "+" in self.mode

    def _w(self):
        return "r" not in self.mode or "+" in self.mode

    # (readable() and writable() answer False for what the mode does not
    # allow, closed or not, and refuse on a closed file otherwise, as CPython's)
    def readable(self):
        if not self._r():
            return False
        self._closed_check(_PLAIN)
        return True

    def writable(self):
        if not self._w():
            return False
        self._closed_check(_PLAIN)
        return True

    def seekable(self):
        self._closed_check(_PLAIN)
        return True

    def isatty(self):
        self._closed_check(_PLAIN)
        return False

    def _closed_check(self, msg=None):
        if self.closed:
            raise ValueError(msg or _DOT)

    def __iter__(self):
        self._closed_check()
        return self

    def __enter__(self):
        self._closed_check()
        return self

    def __exit__(self, *exc):
        self.close()

    def readlines(self, hint=None):
        # (the hint first, then closed, as CPython's IOBase.readlines)
        hint = io._index_hint(hint, "argument should be integer or None, not '%s'")
        self._closed_check()
        return io._readlines(self, hint, False, isinstance(self, io.TextIOBase))

    def writelines(self, lines):
        self._closed_check()
        for line in lines:
            self.write(line)

    def __repr__(self):
        # (a text file says its encoding too, as CPython's TextIOWrapper)
        if isinstance(self, io.TextIOBase):
            return "<_io.TextIOWrapper name=%r mode=%r encoding=%r>" % (self.name, self.mode, self.encoding)
        return "<_io.BufferedReader name=%r mode=%r>" % (self.name, self.mode)

    def __del__(self):
        pass


# What a closed file says (CPython's TextIOWrapper, BufferedReader/Writer):
# test/closed_io_cases.py
_DOT = "I/O operation on closed file."
_PLAIN = "I/O operation on closed file"


class TextFile(_Mixin, io.StringIO):
    # (a text file: closed first, then what the mode allows)
    def _readcheck(self):
        self._closed_check()
        if not self._r():
            raise io.UnsupportedOperation("not readable")

    def read(self, size=-1):
        self._readcheck()
        return super().read(size)

    def readline(self, size=-1):
        self._readcheck()
        return super().readline(size)

    def __next__(self):
        line = self.readline()
        if not line:
            raise StopIteration
        return line

    def write(self, s):
        # (the argument first, as CPython's TextIOWrapper)
        if not isinstance(s, str):
            raise TypeError("write() argument must be str, not %s" % ("None" if s is None else type(s).__name__))
        self._closed_check()
        if not self._w():
            raise io.UnsupportedOperation("not writable")
        return self._write(s)

    def seek(self, pos, whence=0):
        self._closed_check()
        return super().seek(pos, whence)

    def tell(self):
        self._closed_check()
        return super().tell()

    def truncate(self, size=None):
        self._closed_check()
        return super().truncate(size)

    def flush(self):
        self._closed_check()
        _Mixin.flush(self)

    def __init__(self, name, mode, initial, append, encoding, errors):
        io.StringIO.__init__(self, initial)
        self.encoding = encoding or "utf-8"
        # (written with the error handler given, as CPython's TextIOWrapper: ElementTree's write(path) is us-ascii
        # with "xmlcharrefreplace")
        self.errors = errors or "strict"
        self._setup(name, mode, append)
        if append:
            self._reset()
        elif "a" not in mode:
            self.seek(0)

    def _reset(self):
        io.StringIO.__init__(self, "")


class BinaryFile(_Mixin, io.BytesIO):
    # (a binary file: what the mode allows first, then closed, in the
    # buffered classes' own words)
    def _readcheck(self, what):
        if not self._r():
            raise io.UnsupportedOperation("read")
        self._closed_check(what + " of closed file")

    def read(self, size=-1):
        self._readcheck("read")
        return super().read(size)

    read1 = read

    def readinto(self, b):
        self._readcheck("readinto")
        return super().readinto(b)

    def readline(self, size=-1):
        self._readcheck("readline")
        return super().readline(size)

    def __next__(self):
        line = self.readline()
        if not line:
            raise StopIteration
        return line

    def write(self, b):
        if not self._w():
            raise io.UnsupportedOperation("write")
        b = io._bytes_like(b)  # (then closed, as CPython's BufferedWriter)
        self._closed_check("write to closed file")
        return self._write(b)

    def seek(self, pos, whence=0):
        self._closed_check("seek of closed file")
        return super().seek(pos, whence)

    def tell(self):
        self._closed_check(_PLAIN)
        return super().tell()

    def truncate(self, size=None):
        self._closed_check("truncate of closed file")
        return super().truncate(size)

    def flush(self):
        self._closed_check("flush of closed file" if self._w() else None)
        _Mixin.flush(self)

    def __init__(self, name, mode, initial, append):
        io.BytesIO.__init__(self, initial)
        self.encoding = None
        self._setup(name, mode, append)
        if append:
            self._reset()

    def _reset(self):
        io.BytesIO.__init__(self, b"")


def open(file, mode="r", buffering=-1, encoding=None, errors=None, newline=None, closefd=True, opener=None):
    if not isinstance(file, str):
        file = getattr(file, "__fspath__", lambda: file)()
    if not isinstance(mode, str) or not set(mode) <= set("rwxabt+"):
        raise ValueError("invalid mode: %r" % (mode,))
    binary = "b" in mode
    # (encoding="locale", io.text_encoding's answer for None: the locale's encoding, UTF-8 here, as
    # locale.getencoding() is CPython's)
    if encoding == "locale":
        encoding = "UTF-8"
    # (an unclosed file of the same path is written first, as a dropped one is closed by CPython's reference
    # counting: _flush_path; open(f, "w").write(s) with plain operands writes and closes at once, src/emit.ts's
    # fileOnceCall)
    _flush_path(file)
    if "x" in mode and _fs.exists(file):
        raise FileExistsError(17, "File exists", file)
    if "r" in mode:
        data = _fs.read(file)
    else:
        if _fs.isdir(file):
            raise IsADirectoryError(21, "Is a directory", file)
        data = b""
        if "w" in mode or "x" in mode:
            _fs.write(file, b"", False)
        elif "a" in mode:
            _fs.may_append(file)
    append = "a" in mode
    if binary:
        return BinaryFile(file, mode, data, append)
    text = data.decode(encoding or "utf-8", errors or "strict")
    if newline is None:
        text = text.replace("\r\n", "\n").replace("\r", "\n")
    f = TextFile(file, mode, text, append, encoding, errors)
    if newline == "" or newline == "\r" or newline == "\r\n":
        # (a line ends at newline, or for "" at any of "\r\n", "\r" and "\n")
        f._readnl = newline
    return f
