"""open() for the pyjs runtime: whole-file reads, writes on flush/close.

Without reference counting a file object is not closed when the last
reference goes, so files with unwritten data are remembered and _flush_all()
writes them: after each notebook cell and when a program ends.
(`open(f, "w").write(s)` with plain operands makes no file object: the
compiler writes and closes it at the statement, src/runtime/file-once.ts)"""

import io
import _fs

_unwritten = {}


def _size(p):
    # (a file's size, 0 when there is none yet)
    import os
    try:
        return os.stat(p).st_size
    except (OSError, TypeError, ValueError):
        return 0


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
        # (an appender's buffer holds only what it has not written: _base is the file's size where it starts, so its
        # position is the file's, as CPython's, #13864)
        self._base = _size(name) if append else 0
        # (an appender's position after a seek, as the file's: what tell() and seek() say until the next write, which
        # goes to the end)
        self._seek_at = None

    def flush(self):
        if self._dirty:
            data = self.getvalue()
            if isinstance(data, str):
                data = data.encode(self.encoding, self.errors)
            _fs.write(self.name, data, self._append)
            if self._append:
                self._reset()
                self._base = _size(self.name)
                self._seek_at = None
            self._dirty = False
        _unwritten.pop(id(self), None)

    def _write(self, s):
        # (a write that comes to no bytes changes nothing: not the position, nor whether the file has anything to
        # write. Empty, or text its error handler drops entirely ("ignore"), which still counts what it consumed)
        if not len(s):
            return 0
        if self.encoding is not None and self.errors != "strict" and not s.encode(self.encoding, self.errors):
            return len(s)
        self._dirty = True
        _unwritten[id(self)] = self
        if self._append:
            # (an append-mode file writes at the end whatever its position, as O_APPEND does, #14217)
            super().seek(0, 2)
            # (a binary appender's position after a seek moves on by what it buffers, until a flush puts it at the end,
            # as CPython's BufferedWriter; a text tell() flushes first, so a text appender's is at the end)
            if self._seek_at is not None and self.encoding is None:
                self._seek_at += len(s)
            else:
                self._seek_at = None
        return super().write(s)

    def _aseek(self, pos, whence):
        # (an appender's seek, in the file's positions, after writing what it holds, as CPython's seek flushes first:
        # from its start, from the current position, or from the file's end as it is now, past any other handle's
        # writes; the buffer's own position stays where it is)
        if self._dirty:
            _Mixin.flush(self)
        if whence == 0:
            at = pos
        elif whence == 1:
            at = self._atell() + pos
        else:
            at = _size(self.name) + pos
        if at < 0:
            raise ValueError("negative seek position %d" % at)
        self._seek_at = at
        return at

    def _atell(self):
        return self._seek_at if self._seek_at is not None else self._apos(super().tell())

    def _aread(self, size, line=False):
        # (an appender opened for reading too ("a+"): it reads the file itself, from its file position, after writing
        # what it holds, as CPython's does; the position then moves past what was read)
        if self._dirty:
            _Mixin.flush(self)
        pos = self._atell()
        try:
            raw = _fs.read(self.name)[pos:]
        except OSError:
            raw = b""
        if self.encoding is None:
            if line:
                i = raw.find(b"\n")
                raw = raw if i < 0 else raw[:i + 1]
            if size is not None and size >= 0:
                raw = raw[:size]
            self._seek_at = pos + len(raw)
            return raw
        text = raw.decode(self.encoding, self.errors)
        if line:
            i = text.find("\n")
            text = text if i < 0 else text[:i + 1]
        if size is not None and size >= 0:
            text = text[:size]
        self._seek_at = pos + len(text.encode(self.encoding, self.errors))
        if getattr(self, "_readnl", None) is None:
            text = text.replace("\r\n", "\n").replace("\r", "\n")
        return text

    def _apos(self, pos):
        # (an appender's position as the file's: its size where the buffer starts, then the buffer's bytes before pos)
        v = self.getvalue()[:pos]
        if isinstance(v, str):
            v = v.encode(self.encoding, self.errors)
        return self._base + len(v)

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
        if self._append:
            return self._aread(size)
        return super().read(size)

    def readline(self, size=-1):
        self._readcheck()
        if self._append:
            return self._aread(size, True)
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
        if self._append:
            return self._aseek(pos, whence)
        return super().seek(pos, whence)

    def tell(self):
        self._closed_check()
        if self._append:
            # (a text tell() flushes what it holds first, as CPython's TextIOWrapper: the position is then the file's
            # end, past what any other appender has flushed)
            if self._seek_at is None and self._dirty:
                _Mixin.flush(self)
            return self._atell()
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
        if self._append:
            return self._aread(size)
        return super().read(size)

    read1 = read

    def readinto(self, b):
        self._readcheck("readinto")
        if self._append:
            m = memoryview(b).cast("B")
            data = self._aread(len(m))
            m[:len(data)] = data
            return len(data)
        return super().readinto(b)

    def readline(self, size=-1):
        self._readcheck("readline")
        if self._append:
            return self._aread(size, True)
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
        if self._append:
            return self._aseek(pos, whence)
        return super().seek(pos, whence)

    def tell(self):
        self._closed_check(_PLAIN)
        return self._atell() if self._append else super().tell()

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
    # (an unclosed file of the same path is not written first: a held file's
    # data is CPython's buffer, not yet on disk; open(f, "w").write(s) with
    # plain operands writes and closes at once instead, src/emit.ts's
    # fileOnceCall)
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
