"""open() for the pyjs runtime: whole-file reads, writes on flush/close.

Without reference counting a file object is not closed when the last
reference goes, so files with unwritten data are remembered and _flush_all()
writes them: after each notebook cell and when a program ends. Before a file
is opened for reading, the unwritten files that would write it show what they
hold (_show), so a dropped file reads back as CPython's does.
(`open(f, "w").write(s)` with plain operands makes no file object: the
compiler writes and closes it at the statement, src/runtime/file-once.ts)"""

import io
import _fs

_unwritten = {}


# (each file's truncations, by _ident, as the sizes it was cut to: a writer opened before one shows only what the
# smallest left, _show)
_truncs = {}


def _cut(k, size=0):
    # (a file truncated to size bytes, by open(F, "w") or a write statement (0) or a truncate() call: a writer opened
    # before shows only its first size bytes, as CPython's dropped writer, written before, is cut to them)
    if k is not None:
        _truncs.setdefault(k, []).append(size)


def _truncated(file):
    # (an open(F, "w").write(S) statement truncated F, src/runtime/file-once.ts: counted as a truncating open() is, while
    # a writer is unwritten)
    if _unwritten:
        _cut(_ident(file))


def _ident(p):
    # (the file a path names now, as (device, inode); None when there is none)
    import os
    try:
        st = os.stat(p)
    except (OSError, TypeError, ValueError):
        return None
    return (st.st_dev, st.st_ino)


def _show(file, _u=_unwritten):
    # (a file dropped without close() is closed at once by CPython's reference counting, so json.dump(x, open(p, "w"))
    # then json.load(open(p)) reads x. Without reference counts, before a file is opened for reading, each unclosed
    # writer that would write it (not an appender) writes what it holds there, as its flush() would, but stays
    # unwritten: its own flush() or close(), or the end of the cell or program, writes it again as before, so what the
    # files hold afterwards is unchanged. A held file shows too, where CPython's buffer would hold it back: the
    # documented divergence, design/python-deviations.md)
    # (only a writer of the very file opened, the one it opened, by device and inode; only what the file's truncations
    # since its open left of it (_truncs: an open for writing, "w", leaves nothing), as CPython's dropped writer would
    # have been written before and cut by them; and only while the file holds what that writer last left there (_disk): a file removed, renamed or
    # replaced since is not written by a read, nor is another file now at the writer's name, nor a file another writer
    # or statement has written since, whose data is newer than what this one holds)
    if not _u:
        return
    k = _ident(file)
    if k is None:
        return
    cur = None
    for f in list(_u.values()):
        if f._append or not f._dirty or f._ino != k or _ident(f.name) != k:
            continue
        cuts = _truncs.get(k, ())[f._trunc:]
        lim = min(cuts) if cuts else None
        if lim == 0:
            continue
        if cur is None:
            try:
                cur = _fs.read(file)
            except Exception:
                return
        if cur != f._disk:
            continue
        # (a writer whose text its encoding can't hold, or whose write fails, is not shown: its own flush() raises it,
        # as on master, never a reader's open())
        try:
            data = f.getvalue()
            if isinstance(data, str):
                data = data.encode(f.encoding, f.errors)
            if lim is not None:
                data = data[:lim]
            _fs.write(f.name, data, False)
        except Exception:
            continue
        f._disk = cur = data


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
        # (the file a writer opened, its truncating opens then, and what it holds as far as this writer knows, for
        # _show: set by open())
        self._ino = _ident(name) if ("r" not in mode or "+" in mode) else None
        self._trunc = 0
        self._disk = None
        self._crlf = None
        self._ahead = False

    def flush(self):
        if self._dirty:
            data = self.getvalue()
            if isinstance(data, str):
                data = data.encode(self.encoding, self.errors)
            _fs.write(self.name, data, self._append)
            self._disk = None if self._append else data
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

    # (_ahead: read since the last seek, write or truncate. CPython's TextIOWrapper reads its file 8 KiB at a time, so
    # its buffer's position, where truncate() with no size cuts, is past what was read: the end of a file that size or
    # smaller. Here the end of the file: more than CPython keeps of a larger one, never less)
    def read(self, size=-1):
        self._readcheck()
        self._ahead = True
        return super().read(size)

    def readline(self, size=-1):
        self._readcheck()
        self._ahead = True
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
        self._ahead = False
        return self._write(s)

    def seek(self, pos, whence=0):
        self._closed_check()
        self._ahead = False
        return super().seek(pos, whence)

    def tell(self):
        self._closed_check()
        return super().tell()

    def truncate(self, size=None):
        self._closed_check()
        # (CPython's truncate cuts the file itself to size, or to the position: an older unclosed writer's data, written
        # when it was dropped, is cut to it. Recorded once the truncate is done, so a refused size cuts nothing; and
        # with no size, only when the position is the file's bytes: past a "\r\n" read as "\n" the text holds fewer
        # characters than the file has bytes, so its position would cut too much)
        n = size
        pos = super().tell()
        if size is None and self._ahead:
            # (after a read: at the end, as CPython's read-ahead buffer is; nothing is cut)
            pos = len(self.getvalue())
            n = len(self._disk) if not self._dirty and self._disk is not None else len(self.getvalue().encode(self.encoding, self.errors))
            super().truncate(pos)
            self._ahead = False
            return n
        if n is None and (self._crlf is None or pos <= self._crlf):
            n = len(self.getvalue()[:pos].encode(self.encoding, self.errors))
        r = super().truncate(size)
        self._ahead = False
        if _unwritten and self._ino is not None and n is not None:
            _cut(self._ino, n)
            self._trunc = len(_truncs[self._ino])
        return r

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
        n = size if size is not None else super().tell()
        r = super().truncate(size)
        if _unwritten and self._ino is not None:
            _cut(self._ino, n)
            self._trunc = len(_truncs[self._ino])
        return r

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
    # (opened for reading: an unclosed file that would write it shows what it holds first, _show; open(f, "w").write(s)
    # with plain operands writes and closes at once, src/emit.ts's fileOnceCall)
    if "r" in mode and "+" not in mode:
        _show(file)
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
            _cut(_ident(file))
        elif "a" in mode:
            # (an append open makes its file at once, as CPython's: a missing directory or a read-only file raises
            # here, and a later open of the path finds it; nothing is written, #14113)
            _fs.write(file, b"", True)
    append = "a" in mode
    if binary:
        f = BinaryFile(file, mode, data, append)
        f._disk = data
        f._trunc = len(_truncs.get(f._ino, ()))
        return f
    text = data.decode(encoding or "utf-8", errors or "strict")
    # (where the first "\r\n" read as "\n" is: past it, the buffer's positions are not the file's bytes, _show's cuts.
    # Before it the text is as long as the file, a lone "\r" being read as one "\n")
    crlf = text.find("\r\n") if newline is None else -1
    if newline is None:
        text = text.replace("\r\n", "\n").replace("\r", "\n")
    f = TextFile(file, mode, text, append, encoding, errors)
    f._disk = data
    f._crlf = crlf if crlf >= 0 else None
    f._trunc = len(_truncs.get(f._ino, ()))
    if newline == "" or newline == "\r" or newline == "\r\n":
        # (a line ends at newline, or for "" at any of "\r\n", "\r" and "\n")
        f._readnl = newline
    return f
