"""open() for the pyjs runtime: whole-file reads, writes on flush/close.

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
        # (a binary appender's writes, in order, as O_APPEND puts them in the file, #14217; None for a text file or
        # another mode, which writes its buffer)
        self._pend = None

    def flush(self):
        if self._dirty:
            data = self.getvalue() if self._pend is None else b"".join(self._pend)
            if self._pend is None and self._append:
                # (a text appender: only what it has not written yet, _text_pending)
                data = data[self._tw:]
            if isinstance(data, str):
                data = data.encode(self.encoding, self.errors)
            _fs.write(self.name, data, self._append)
            if self._pend is not None:
                # (where O_APPEND left a binary appender: the file's end after its write)
                self._at = _size(self.name)
            if self._append:
                self._reset()
            self._dirty = False
        _unwritten.pop(id(self), None)

    def _write(self, s):
        self._dirty = True
        _unwritten[id(self)] = self
        if self._pend is not None:
            # (a binary appender's write goes to the end of the file whatever its position, as O_APPEND does, #14217;
            # its buffer still shows it where it was written, as CPython's buffered reader and tell() do, until a seek,
            # truncate or flush writes it: _refresh)
            r = super().write(s)
            if len(s):
                self._pend.append(bytes(s))
            return r
        if self._append and len(s):
            # (a text appender writes at the end whatever its position, as O_APPEND does and as CPython's tell() and
            # read() then see, its TextIOWrapper having written it; an empty write has nothing to append and leaves the
            # position where it was. A position past what this appender holds is in the file before it, which the
            # buffer does not hold: the write ends that far on, as the file's end there)
            p = super().tell()
            end = super().seek(0, 2)
            r = super().write(s)
            if p > end:
                super().seek(p + len(s))
            return r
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
        self._text_pending()
        return super().read(size)

    def readline(self, size=-1):
        self._readcheck()
        self._text_pending()
        return super().readline(size)

    def _text_pending(self):
        # (a text appender writes what it holds before a seek, tell or read, as CPython's TextIOWrapper
        # does, so another writer's later rewrite replaces it; its buffer still shows it, and _tw marks how much of it
        # is written. Not for an encoding that begins with a byte-order mark, nor once the file's name names another
        # file (#14541); an unencodable text is left to flush() to report)
        if not self._append:
            return
        tail = self.getvalue()[self._tw:]
        if not tail or self.encoding.lower().replace("_", "-") in ("utf-16", "utf-32", "utf-8-sig", "utf16", "utf32"):
            return
        fid = _fileid(self.name)
        if self._fid is None:
            self._fid = fid
        if fid is None or fid != self._fid:
            return
        try:
            data = tail.encode(self.encoding, self.errors)
        except (UnicodeError, LookupError):
            return
        _fs.write(self.name, data, True)
        self._tw += len(tail)
        self._tw_end = _size(self.name)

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
        # (a text file seeks only to a position tell() gave, or by 0 from the current position or the end, as CPython's
        # TextIOWrapper)
        if whence == 1 and pos != 0:
            raise io.UnsupportedOperation("can't do nonzero cur-relative seeks")
        if whence == 2 and pos != 0:
            raise io.UnsupportedOperation("can't do nonzero end-relative seeks")
        self._text_pending()
        return super().seek(pos, whence)

    def tell(self):
        self._closed_check()
        self._text_pending()
        return super().tell()

    def truncate(self, size=None):
        self._closed_check()
        # (no early write here: CPython's truncate cuts the file itself, which this buffer's cut stands in for until it
        # is written, #14252. A text appender's cut into what it already wrote is made in the file too, when nothing
        # else has written to it since (its size is still what this appender's last write left))
        old = self.getvalue() if self._append else None
        r = super().truncate(size)
        if self._append:
            cut = len(self.getvalue())
            if cut < self._tw and self._tw_end is not None and self._same_text():
                written = len(old[:self._tw].encode(self.encoding, self.errors))
                keep = len(old[:cut].encode(self.encoding, self.errors))
                if _size(self.name) == self._tw_end:
                    data = _fs.read(self.name)
                    n = self._tw_end - (written - keep)
                    _fs.write(self.name, data[:n], False)
                    self._tw_end = n
            self._tw = min(self._tw, cut)
        return r

    def _same_text(self):
        fid = _fileid(self.name)
        return fid is not None and fid == self._fid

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
        self._tw = 0
        self._tw_end = None
        if not hasattr(self, "_fid"):
            self._fid = None


class BinaryFile(_Mixin, io.BytesIO):
    # (a binary file: what the mode allows first, then closed, in the
    # buffered classes' own words)
    def _readcheck(self, what):
        if not self._r():
            raise io.UnsupportedOperation("read")
        self._closed_check(what + " of closed file")

    def read(self, size=-1):
        self._readcheck("read")
        # (a read of nothing reads nothing: CPython's buffered read(0) writes nothing pending, nor does readline(0); a
        # bad size raises before anything is written)
        if size != 0 and (size is None or _intarg(size)):
            self._before_read()
        return super().read(size)

    read1 = read

    def readinto(self, b):
        self._readcheck("readinto")
        if isinstance(b, (bytes, str)) or not hasattr(b, "__setitem__"):
            # (a buffer it cannot write into raises before anything is written, its position as it was, CPython's
            # error)
            raise TypeError("readinto() argument must be read-write bytes-like object, not %s" % type(b).__name__)
        self._before_read()
        return super().readinto(b)

    def readline(self, size=-1):
        self._readcheck("readline")
        if size != 0 and (size is None or _intarg(size)):
            self._before_read()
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
        if not _intarg(pos) or not _intarg(whence) or whence not in (0, 1, 2):
            # (a bad argument raises before anything is written, as CPython's checks come first)
            return super().seek(pos, whence)
        if (self._pend and self._rbuf and whence in (0, 1) and super().tell() < self._buflen()
                and self._same()):
            # (writes pending since a read, the read buffer not used up, and a target within what it holds: CPython's
            # seek moves within the buffer, its writes written at the file's end, and the file position stays where
            # O_APPEND left it: _skew, the file's position less the buffer's, so a later truncate() cuts there. A write
            # that reached the buffer's end leaves nothing ahead in it: CPython then flushes and seeks the file)
            try:
                target = (0 if whence == 0 else super().tell()) + pos.__index__()
            except (AttributeError, TypeError):
                target = -1
            # (the read buffer starts where the read that filled it began, _rstart: a target before it is not in it)
            if self._rstart <= target <= self._buflen():
                p = super().tell()
                if self._write_pending():
                    self._skew = self._at - p
                return super().seek(target)
        self._refresh()
        if self._pend is not None and self._whole and whence in (0, 1, 2):
            # (a position before the file's start is refused, as CPython's raw seek: OSError, the file and position
            # as they were)
            base = 0 if whence == 0 else super().tell() if whence == 1 else len(self.getvalue())
            try:
                target = base + pos.__index__()
            except (AttributeError, TypeError):
                target = 0
            if target < 0:
                raise OSError(22, "Invalid argument")
        return super().seek(pos, whence)

    def _refresh(self):
        # (a binary appender before a seek or truncate, as CPython's buffered file is: its writes are written, at the
        # file's end, and it then holds the file itself, so a position is the file's offset. After a write it is at the
        # end O_APPEND left it at)
        if self._pend is None or not self._same():
            return
        moved = self._write_pending()
        data = self._file_now()
        if data is None:
            return
        p = super().tell() + self._skew
        self._skew = 0
        io.BytesIO.__init__(self, data)
        # (holding none of the file yet, it is where it was opened or last flushed, _at: CPython's position, even if
        # another writer has changed the file since)
        super().seek(self._at if moved or not self._whole else p)
        self._whole = True
        self._rbuf = False
        self._rstart = 0

    def _before_read(self):
        # (CPython's buffered appender writes what it holds before it reads. Its read buffer, filled by a read since its
        # last seek or truncate (_rbuf), still shows what it read, and its file position is then where O_APPEND left it,
        # the file's end, moved on by what is read from the buffer: _skew, the file's position less the buffer's.
        # Without a read buffer it reads on from the file's end)
        if self._pend is None:
            return
        p = super().tell()
        wrote = self._write_pending()
        if wrote and self._rbuf:
            self._skew = self._at - p
        elif (wrote or not self._whole or not self._rbuf or p >= self._buflen()) and self._same():
            # (a read buffer read to its end is empty, as CPython's after a read at EOF: the next read reads the file)
            # (it reads the file itself: from where O_APPEND left it after a write, or, holding none of the file yet,
            # from where it was opened or last flushed. Holding the file since a seek or truncate but no read buffer,
            # as CPython's buffer is then empty, it reads the file as it is now, from its position: another writer's
            # bytes since are read, not missed)
            n = self._buflen()
            if (not wrote and self._whole and self._rbuf and not self._skew and p >= n and self._fid is not None
                    and _size(self.name) <= n):
                # (at the end of what it holds, and the file no longer than that: CPython's read reads nothing new
                # from there, so the file need not be read again)
                data = None
            else:
                data = self._file_now()
            if data is not None:
                # (where the file position is: O_APPEND's end after a write, where it was opened or flushed before it
                # holds the file, else the buffer's position moved on by _skew, what pending writes made with a read
                # buffer left)
                pos = self._at if (wrote or not self._whole) else p + self._skew
                self._rstart = pos
                io.BytesIO.__init__(self, data)
                self._whole = True
                self._skew = 0
                super().seek(pos)
        self._rbuf = True

    def _buflen(self):
        # (the buffer's length, without copying it)
        p = io.BytesIO.tell(self)
        n = io.BytesIO.seek(self, 0, 2)
        io.BytesIO.seek(self, p)
        return n

    def _file_now(self):
        # (the file's bytes; a file that does not exist and never has for this appender is empty: CPython's open made
        # it, so a truncate extends it with zero bytes. None if it cannot be read)
        try:
            return _fs.read(self.name)
        except Exception:
            if self._fid is None and _fileid(self.name) is None:
                return b""
            return None

    def _same(self):
        # (its name still names the file it opened, by device and inode. Writes go by name (#14541), so after the file
        # is renamed, replaced or removed, CPython's early writes and truncate (to the file itself, now another name or
        # none) are not made here: the appender keeps what it holds until it is flushed, as before. A file that did not
        # exist at its open is its own (CPython's open made it): this appender's first write makes it, and it is that
        # file from then on)
        fid = _fileid(self.name)
        if self._fid is None:
            self._fid = fid
            return True
        return fid is not None and fid == self._fid

    def _write_pending(self):
        # (a binary appender's pending writes, written at the file's end as CPython's buffer is before a read, seek or
        # truncate; _at: the end they leave. True when there were any)
        if not self._pend or not self._same():
            return False
        _fs.write(self.name, b"".join(self._pend), True)
        if self._fid is None:
            self._fid = _fileid(self.name)
        self._at = _size(self.name)
        self._pend = []
        self._dirty = False
        _unwritten.pop(id(self), None)
        return True

    def tell(self):
        self._closed_check(_PLAIN)
        p = super().tell()
        if self._pend is not None and self._skew and p >= self._buflen():
            # (its read buffer used up, CPython's appender reports its file position, _before_read)
            return p + self._skew
        return p

    def truncate(self, size=None):
        self._closed_check("truncate of closed file")
        self._refresh()
        if self._pend is None or not self._whole or not self._same():
            # (a file renamed, replaced or removed since: CPython cuts the file it opened, no longer at this name, so
            # the name's file is left alone; the buffer is cut)
            return super().truncate(size)
        # (an appender's truncate cuts or extends the file itself, at once, as CPython's does; its position stays)
        p = super().tell()
        old = self.getvalue()
        r = super().truncate(size)
        new = old[:r] + bytes(max(0, r - len(old)))
        _fs.write(self.name, new, False)
        if self._fid is None:
            self._fid = _fileid(self.name)
        io.BytesIO.__init__(self, new)
        super().seek(p)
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
        self._pend = []
        # (_whole: it holds the file itself, since a seek or truncate, _refresh; _at: its file offset until then)
        self._whole = False
        self._rbuf = False
        self._skew = 0
        self._rstart = 0
        if not hasattr(self, "_fid"):
            self._fid = None
        if not hasattr(self, "_at"):
            self._at = 0


def _intarg(x):
    # (an argument CPython's buffered file takes as an integer)
    try:
        x.__index__()
        return True
    except (AttributeError, TypeError):
        return False


def _fileid(file):
    try:
        import os
        st = os.stat(file)
        return (st.st_dev, st.st_ino)
    except (OSError, TypeError, ValueError):
        return None


def _size(file):
    try:
        import os
        return os.stat(file).st_size
    except (OSError, TypeError, ValueError):
        return 0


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
        f = BinaryFile(file, mode, data, append)
        if append:
            # (an appender opens at the file's end, as CPython's)
            f._at = _size(file)
            f._fid = _fileid(file)
        return f
    text = data.decode(encoding or "utf-8", errors or "strict")
    if newline is None:
        text = text.replace("\r\n", "\n").replace("\r", "\n")
    f = TextFile(file, mode, text, append, encoding, errors)
    if append:
        f._fid = _fileid(file)
    if newline == "" or newline == "\r" or newline == "\r\n":
        # (a line ends at newline, or for "" at any of "\r\n", "\r" and "\n")
        f._readnl = newline
    return f
