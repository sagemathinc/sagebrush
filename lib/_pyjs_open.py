"""open() for the pyjs runtime: whole-file reads, writes on flush/close; a FIFO
or a character device is read as its bytes come (_StreamRaw).

Without reference counting a file object is not closed when the last
reference goes, so files with unwritten data are remembered and _flush_all()
writes them: after each notebook cell and when a program ends.
(`open(f, "w").write(s)` with plain operands makes no file object: the
compiler writes and closes it at the statement, src/runtime/file-once.ts)"""

import io
import _fs

_unwritten = {}


def _flush_all():
    for f in list(_unwritten.values()):
        try:
            f.flush()
        except Exception:
            _unwritten.pop(id(f), None)


class _Mixin:
    def _setup(self, name, mode, append):
        self.name = name
        self.mode = mode
        self._append = append
        self._dirty = False

    def flush(self):
        if self._dirty:
            data = self.getvalue()
            if isinstance(data, str):
                data = data.encode(self.encoding, self.errors)
            _fs.write(self.name, data, self._append)
            if self._append:
                self._reset()
            self._dirty = False
        _unwritten.pop(id(self), None)

    def _write(self, s):
        self._dirty = True
        _unwritten[id(self)] = self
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


class _StreamRaw(io.RawIOBase):
    # (a FIFO's or a character device's host descriptor, read as the bytes come, as CPython's FileIO: open() reads
    # it whole at open no more, which waited for the writer to close, or for ever (#6547); src/runtime/modules.ts's
    # _fs.open_stream. A terminal's descriptor is opened by open() and held to the close, as a descriptor given is; a
    # FIFO's is opened by open() and closed at its end; another device's (/dev/null, /dev/zero, from its real path) is
    # opened at the first read and closed at its end, so that an open() read to its end holds none, with no reference
    # counting to close it (#14002))
    def __init__(self, name, fd, seekable, tty, closefd, path, lent):
        self.name = name
        self.mode = "rb"
        self.closefd = closefd
        self._fd = fd
        # (closed at its end: a device's opened at the first read, a FIFO's opened by open() (path given with it))
        self._lazy = fd is None or path is not None
        self._path = path
        self._lent = lent
        self._ended = False
        self._seekable = seekable
        self._tty = tty

    def _closed_check(self):
        if self.closed:
            raise ValueError(_PLAIN)

    def readable(self):
        self._closed_check()
        return True

    def seekable(self):
        self._closed_check()
        return self._seekable

    def isatty(self):
        self._closed_check()
        return self._tty

    def readinto(self, b):
        # (a buffer it can't write is refused before anything is read, as CPython's)
        try:
            m = memoryview(b)
        except TypeError:
            m = None
        if m is None or m.readonly:
            raise TypeError("readinto() argument 1 must be read-write bytes-like object, not %s" % type(b).__name__)
        m = m.cast("B")
        self._closed_check()
        if not len(m) or self._ended:
            return 0
        if self._fd is None:
            self._fd = _fs.stream_open(self._path)
        data = _fs.read_fd(self._fd, len(m))
        if data is None:
            return None
        m[: len(data)] = data
        if not data and self._lazy:
            self._ended = True
            fd, self._fd = self._fd, None
            _fs.close_fd(fd, False, True)
        return len(data)

    def seek(self, pos, whence=0):
        # (a device that seeks, as /dev/zero, is always at 0; a pipe or a terminal doesn't: ESPIPE, as lseek says)
        self._closed_check()
        if not self._seekable:
            raise OSError(29, "Illegal seek")
        if whence not in (0, 1, 2):
            raise OSError(22, "Invalid argument")
        return 0

    def tell(self):
        return self.seek(0, 1)

    def fileno(self):
        # (asked for, the descriptor is the program's to use: opened if it isn't yet, and kept to the close)
        self._closed_check()
        if self._fd is None:
            # (after the end, reopened without waiting: a FIFO's open would wait for another writer, where CPython's
            # descriptor, never closed, is there at once)
            self._fd = _fs.stream_open(self._path, self._ended)
        self._lazy = False
        return self._fd

    def close(self):
        if not self.closed:
            self.closed = True
            if self._fd is not None:
                _fs.close_fd(self._fd, self._lent, self.closefd)

    def __repr__(self):
        if self.closed:
            return "<_io.FileIO [closed]>"
        return "<_io.FileIO name=%r mode='rb' closefd=%r>" % (self.name, self.closefd)


# (its type's name and module, CPython's raw file's: repr and type() say FileIO)
_StreamRaw.__name__ = _StreamRaw.__qualname__ = "FileIO"
_StreamRaw.__module__ = "_io"


def _stream(s, file, mode, buffering, encoding, errors, newline, closefd):
    # (CPython's open() of it: a BufferedReader, under a TextIOWrapper in text mode, its mode open()'s own; with
    # buffering=0 the raw file itself; a terminal's text line buffered)
    fd, seekable, tty, path = s
    lent = isinstance(file, int)
    raw = _StreamRaw(file, fd, seekable, tty, closefd or not lent, path, lent)
    try:
        binary = "b" in mode
        if buffering == 1 and binary:
            import warnings

            warnings.warn("line buffering (buffering=1) isn't supported in binary mode, the default buffer size will be used", RuntimeWarning, 3)
            buffering = -1
        if buffering == 0:
            if binary:
                return raw
            raise ValueError("can't have unbuffered text I/O")
        f = io.BufferedReader(raw, buffering if buffering > 1 else io.DEFAULT_BUFFER_SIZE)
        if binary:
            return f
        t = io.TextIOWrapper(f, encoding or "utf-8", errors, newline, buffering == 1 or (buffering < 0 and tty))
        t.mode = mode
        return t
    except BaseException:
        raw.close()
        raise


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
    # (an unclosed file of the same path is not written first: a held file's
    # data is CPython's buffer, not yet on disk; open(f, "w").write(s) with
    # plain operands writes and closes at once instead, src/emit.ts's
    # fileOnceCall)
    if "x" in mode and _fs.exists(file):
        raise FileExistsError(17, "File exists", file)
    if "r" in mode and "+" not in mode:
        s = _fs.open_stream(file)
        if s is not None:
            return _stream(s, file, mode, buffering, encoding, errors, newline, closefd)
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
