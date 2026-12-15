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
        # (a binary appender's writes, in order, as O_APPEND puts them in the file, #14217; None for a text file or
        # another mode, which writes its buffer)
        self._pend = None

    def flush(self):
        if self._dirty:
            data = self.getvalue() if self._pend is None else self._pending_bytes()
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
        if whence == 0 and _intarg(pos) and pos.__index__() < 0:
            # (before anything is written, as CPython's TextIOWrapper checks it before its flush)
            raise ValueError("negative seek position %r" % (pos,))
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


def _has_nl(buf, i, j):
    # (a b"\n" in buf[i:j], buf a BytesIO's getbuffer(): looked for in windows from i, doubling, so a line costs about
    # its own length, not the buffer's (the runtime's bytearray.find reads the whole bytearray, whatever its range))
    if isinstance(buf, memoryview):
        with buf:
            return b"\n" in bytes(buf[i:j])
    w = 256
    while i < j:
        k = min(j, i + w)
        if b"\n" in bytes(buf[i:k]):
            return True
        i, w = k, w * 2
    return False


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
            kind = "all" if size is None or size < 0 else "read"
            if self._served(kind, size):
                return super().read(size)
            self._before_read(past=True)
            r = super().read(size)
            self._filled(kind, size, len(r))
            return r
        return super().read(size)

    def read1(self, size=-1):
        self._readcheck("read1")
        if size != 0 and (size is None or _intarg(size)):
            # (read1() is read1 of a buffer's size, as CPython's: what is buffered, else one read of the file)
            n = _BUFFER if size is None or size < 0 else size
            if self._served("read1", n):
                return super().read(min(n, self._rend - io.BytesIO.tell(self)))
            self._before_read()
            r = super().read(n)
            self._filled("read1", n, len(r))
            return r
        return super().read(size)

    def readinto(self, b):
        self._readcheck("readinto")
        if isinstance(b, (bytes, str)) or not hasattr(b, "__setitem__"):
            # (a buffer it cannot write into raises before anything is written, its position as it was, CPython's
            # error)
            raise TypeError("readinto() argument must be read-write bytes-like object, not %s" % type(b).__name__)
        if self._served("read", len(b)):
            return super().readinto(b)
        self._before_read(past=True)
        n = super().readinto(b)
        self._filled("read", len(b), n or 0)
        return n

    def readline(self, size=-1):
        self._readcheck("readline")
        if size != 0 and (size is None or _intarg(size)):
            if self._served("line", size):
                return super().readline(size)
            self._before_read(past=True)
            # (at the end of what it holds a line is empty, without searching the buffer)
            r = b"" if io.BytesIO.tell(self) >= self._buflen() else super().readline(size)
            self._filled("line", size, len(r))
            return r
        return super().readline(size)

    def _served(self, kind, n):
        # (a read the live read buffer can serve whole: CPython's buffered reader then writes nothing pending and reads
        # nothing from the file)
        if self._pend is None or not self._rbuf:
            return False
        p = io.BytesIO.tell(self)
        a = self._rend - p
        if a <= 0:
            return False
        if kind in ("read", "read1"):
            ok = kind == "read1" or (n is not None and 0 <= n <= a)
        elif kind == "line":
            # (a line's end looked for in the lim bytes ahead, _has_nl: the buffer is not copied for each line)
            lim = a if n is None or n < 0 else min(a, n)
            ok = (n is not None and 0 <= n <= a) or _has_nl(self.getbuffer(), p, p + lim)
        else:
            ok = False
        return ok

    def _filled(self, kind, n, got):
        # (where CPython's read buffer ends after the read, _rend: a read of n past what the buffer holds reads whole
        # buffer-sized blocks from the file itself and fills the buffer only for the rest; a read to the end leaves it
        # empty; read1 and readline fill it a block at a time. A buffer with nothing ahead is empty)
        if self._pend is None:
            return
        B = _BUFFER
        end = self._buflen()
        q, a = self._rq, self._ra
        if kind == "all":
            rend = q + got
        elif kind == "read1":
            # (an empty buffer: one read of the file, the buffer left empty)
            rend = q + a if a > 0 else q + got
        elif kind == "read":
            if n <= a:
                rend = q + a
            else:
                m = n - a
                k = m - m % B
                rend = q + a + k + (B if m % B else 0)
        else:
            if got <= a:
                rend = q + a
            else:
                need = got - a
                rend = q + a + B * (-(-need // B))
        self._rend = min(rend, end)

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
        st = io.BytesIO.tell(self)
        r = self._write(b)
        if self._pend is not None and len(b):
            # (the writes held are one span of the buffer, as CPython's write buffer: from the first byte written to
            # the last, _wstart to _wend; a later write inside it overwrites, and what is written is the span's bytes)
            e = io.BytesIO.tell(self)
            self._wend = e if self._wend is None else max(self._wend, e)
            self._wstart = st if self._wstart is None else min(self._wstart, st)
        return r

    def seek(self, pos, whence=0):
        self._closed_check("seek of closed file")
        if not _intarg(pos) or not _intarg(whence) or whence not in (0, 1, 2):
            # (a bad argument raises before anything is written, as CPython's checks come first)
            return super().seek(pos, whence)
        if (self._pend is not None and self._rbuf and whence in (0, 1) and super().tell() < self._rend
                and self._same()):
            # (with no writes pending too: the read buffer stays, and still starts where it was filled)
            # (writes pending since a read, the read buffer not used up, and a target within what it holds: CPython's
            # seek moves within the buffer, its writes written at the file's end, and the file position stays where
            # O_APPEND left it: _skew, the file's position less the buffer's, so a later truncate() cuts there. A write
            # that reached the buffer's end leaves nothing ahead in it: CPython then flushes and seeks the file)
            try:
                target = (0 if whence == 0 else super().tell()) + pos.__index__()
            except (AttributeError, TypeError):
                target = -1
            # (the read buffer starts where the read that filled it began, _rstart: a target before it is not in it)
            if self._rstart <= target <= self._rend:
                # (the writes stay pending, as CPython's seek within its buffer writes nothing)
                return super().seek(target)
        self._refresh()
        if self._pend is not None and self._whole and whence in (0, 1, 2):
            # (a position before the file's start is refused, as CPython's raw seek: OSError, the file and position
            # as they were)
            base = 0 if whence == 0 else super().tell() if whence == 1 else self._buflen()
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
        q = super().tell()
        p = q + self._skew
        self._skew = 0
        io.BytesIO.__init__(self, data)
        # (holding none of the file yet, it is where it was opened or last flushed, _at: CPython's position, even if
        # another writer has changed the file since)
        super().seek(q + self._wskew if moved else self._at if not self._whole else p)
        self._whole = True
        self._rbuf = False
        self._rstart = 0
        self._rend = 0

    def _before_read(self, past=False):
        # (CPython's buffered appender writes what it holds before it reads. Its read buffer, filled by a read since its
        # last seek or truncate (_rbuf), still shows what it read, and its file position is then where O_APPEND left it,
        # the file's end, moved on by what is read from the buffer: _skew, the file's position less the buffer's.
        # Without a read buffer it reads on from the file's end)
        if self._pend is None:
            return
        p = super().tell()
        # (a read buffer is live while it holds bytes ahead of the position, _rend)
        live = self._rbuf and p < self._rend
        self._rq, self._ra = p, (self._rend - p if live else 0)
        if live and past and not self._pend and self._whole and self._same():
            # (a read past what the live buffer holds reads the rest from the file, as CPython's does after copying what
            # is buffered: the bytes after the buffer's end are the file's as it is now, another writer's included)
            data = self._file_now()
            if data is not None:
                at = self._rend + self._skew
                io.BytesIO.__init__(self, self.getvalue()[:self._rend] + data[at:])
                io.BytesIO.seek(self, p)
        wrote = self._write_pending()
        if wrote and live:
            self._skew = self._wskew
        elif (wrote or not self._whole or not live) and self._same():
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
                pos = p + self._wskew if wrote else self._at if not self._whole else p + self._skew
                self._rstart = pos
                io.BytesIO.__init__(self, data)
                self._whole = True
                self._skew = 0
                super().seek(pos)
                self._rq, self._ra = pos, 0
            elif not live:
                self._rq, self._ra = super().tell(), 0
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

    def _pending_bytes(self):
        # (what the held writes put in the file: the buffer's bytes over their span, while the buffer is the file's;
        # else each write in turn, as O_APPEND puts them)
        if self._whole and self._wstart is not None and self._wend is not None:
            return bytes(self.getvalue()[self._wstart:self._wend])
        return b"".join(self._pend)

    def _write_pending(self):
        # (a binary appender's pending writes, written at the file's end as CPython's buffer is before a read, seek or
        # truncate; _at: the end they leave. True when there were any)
        if not self._pend or not self._same():
            return False
        _fs.write(self.name, self._pending_bytes(), True)
        if self._fid is None:
            self._fid = _fileid(self.name)
        self._at = _size(self.name)
        # (CPython's flush leaves the file position at O_APPEND's end less how far the buffer's position is from the
        # end of the writes it held, _wend: the buffer's position plus _wskew)
        self._wskew = self._at - (self._wend if self._wend is not None else io.BytesIO.tell(self))
        self._wend = self._wstart = None
        self._pend = []
        self._dirty = False
        _unwritten.pop(id(self), None)
        return True

    def tell(self):
        self._closed_check(_PLAIN)
        p = super().tell()
        if self._pend is not None and self._skew and not (self._rbuf and p < self._rend):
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
        if self._pend is not None and self._whole and self._same():
            # (holding the file, a flush writes what is held and keeps the position, as CPython's: the read buffer is
            # emptied, and the file position is the buffer's moved on by _wskew)
            if self._write_pending():
                self._skew = self._wskew
            self._rbuf = False
            self._dirty = False
            _unwritten.pop(id(self), None)
            return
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
        self._rend = 0
        self._rq = self._ra = 0
        self._wend = None
        self._wstart = None
        self._wskew = 0
        if not hasattr(self, "_fid"):
            self._fid = None
        if not hasattr(self, "_at"):
            self._at = 0


# (CPython 3.14's buffer size for a file, io.DEFAULT_BUFFER_SIZE: what a buffered read fills at a time)
_BUFFER = 131072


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
