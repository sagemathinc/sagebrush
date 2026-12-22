"""open() for the pyjs runtime: whole-file reads, writes on flush/close; a FIFO
or a character device is read as its bytes come (_StreamRaw).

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
# (the same files by (appends, the file's _ident), for _show: thousands of dropped files cost an open nothing)
_by_file = {}


def _add(f):
    i = id(f)
    if i not in _unwritten:
        _unwritten[i] = f
        _by_file.setdefault((f._append, f._ino), {})[i] = f


def _done(f):
    f._hot = False
    i = id(f)
    if _unwritten.pop(i, None) is not None:
        k = (f._append, f._ino)
        d = _by_file.get(k)
        if d is not None:
            d.pop(i, None)
            if not d:
                del _by_file[k]


# (each file's truncations, by _ident: how many there have been, and [number, size] of each that no later one was
# smaller than, so the first numbered n or more has the smallest size since the n-th: a writer opened before one shows only
# what the smallest left, _show)
_truncs = {}


def _cut(k, size=0):
    # (a file truncated to size bytes, by open(F, "w") or a write statement (0) or a truncate() call: a writer opened
    # before shows only its first size bytes, as CPython's dropped writer, written before, is cut to them)
    if k is not None:
        t = _truncs.setdefault(k, [0, []])
        while t[1] and t[1][-1][1] >= size:
            t[1].pop()
        t[1].append((t[0], size))
        t[0] += 1
        for f in list(_by_file.get((False, k), {}).values()):
            if size == 0:
                # (nothing is left of what it holds, now or at the end: only its own flush() or close() writes it)
                _done(f)
            else:
                f._hot = False


def _cuts(k):
    t = _truncs.get(k)
    return 0 if t is None else t[0]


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


def _show(file, append=False):
    # (a file dropped without close() is closed at once by CPython's reference counting, so json.dump(x, open(p, "w"))
    # then json.load(open(p)) reads x. Without reference counts, before a file is opened for reading, updating or
    # appending, each unclosed writer that would write it writes what it holds there. An appender's is written for good, as
    # its flush() does, except for another appender's open, since appenders write in turn anyway; another's stays unwritten, _shown, so its own flush() or close() writes it again as CPython's held
    # file does, but the end of the cell or program doesn't, over what was written since (_flush_all). A held file shows
    # too, where CPython's buffer would hold it back: the documented divergence, design/python-deviations.md)
    # (only a writer of the very file opened, the one it opened, by device and inode; only what the file's truncations
    # since its open left of it (_truncs: an open for writing, "w", leaves nothing), as CPython's dropped writer would
    # have been written before and cut by them; and, for one that doesn't append, only while the file holds what that
    # writer last left there (_left): a file removed or replaced since is not written by a read, nor is another file now at
    # the writer's name, nor a file another writer or statement has written since, whose data is newer than what this
    # one holds)
    if not _by_file:
        return
    k = _ident(file)
    if k is None:
        return
    cur = None
    fs = list(_by_file.get((False, k), {}).values())
    if not append:
        fs += _by_file.get((True, k), {}).values()
    for f in fs:
        if not f._dirty or f._shown:
            continue
        w = f._where()
        if w is None or _ident(w) != k:
            continue
        lim = f._lim()
        if f._append:
            # (an appender's bytes go to the file's end, whoever has written it since; two live appenders keep the order of
            # their own flushes, as CPython's)
            if lim is None or f._at < lim:
                try:
                    f.flush()
                    cur = None
                except Exception:
                    pass
            continue
        if lim == 0:
            continue
        if cur is None:
            try:
                cur = _fs.read(file)
            except Exception:
                return
        if not f._left(cur):
            continue
        # (a writer whose write fails is not shown: its own flush() raises it, never a reader's open())
        try:
            data = f.getvalue()
            if lim is not None:
                data = data[:lim]
            _fs.write(w, data, False)
        except Exception:
            continue
        f._disk = cur = data
        f._shown = True
        f._hot = False


def _flush_all():
    # (the writers left at the end of a cell or program are most often dropped ones, json.dump(x, open(p, "w")), which
    # CPython wrote and closed long before: so one shown to a later open (_show) is not written again over what has been
    # written since, and of another's bytes only those the file's later truncations left are written, #14351. (An
    # appender's are always written: f = open(p, "w") drops the appender f was only after the truncation.) It stays
    # dirty: if it is held after all, its own flush() or close() in a later cell writes all it holds, as CPython's)
    for f in list(_unwritten.values()):
        try:
            lim = f._lim()
            if f._append:
                f.flush()
            elif f._shown or lim == 0:
                pass
            elif lim is None:
                f.flush()
            elif f._where() is not None:
                f._put(f._where(), lim)
        except Exception:
            pass
        _done(f)


class _Mixin:
    def _setup(self, name, mode, append):
        self.name = name
        self.mode = mode
        self._append = append
        self._dirty = False
        # (what it holds has been written for a later open, _show, and nothing written to it since)
        self._shown = False
        # (it is unwritten, and its last write ended where its bytes end: the next one is appended as it is, _writer)
        self._hot = False
        # (the file a writer opened, its truncating opens then, and what it holds as far as this writer knows, for
        # _show: set by open())
        self._ino = _ident(name) if ("r" not in mode or "+" in mode) else None
        self._trunc = 0
        # (what the writer last left in its file: _disk, or where that is None the buffer's first _dn bytes, _left)
        self._disk = None
        self._dn = 0
        # (an appender's writes, in order, as O_APPEND puts them in the file, #14217; None for another mode, whose unwritten
        # bytes are its buffer's from _lo to _hi)
        self._pend = None
        self._lo = self._hi = None
        # (its path, absolute, kept right by os.rename and os.replace, None once the file is removed or replaced, and the
        # file's key: _fs.track, set by open())
        self._slot = [name, None]
        self._bufsize = _BUFFER

    def _where(self):
        # (the path to write: the file's, wherever it has been moved, #14444; None when it has no name any more, where what is
        # written is lost, as CPython's to a removed file)
        return self._slot[0]

    def _lim(self):
        # (the smallest size the file has been cut to since this writer opened it, None if it hasn't been)
        t = _truncs.get(self._ino)
        if t is not None and t[0] > self._trunc:
            for n, size in t[1]:
                if n >= self._trunc:
                    return size
        return None

    def _left(self, cur):
        # (cur, the file's bytes, are what this writer last left there)
        return cur == (self._disk if self._disk is not None else self.getvalue()[:self._dn])

    def _put(self, w, lim=None):
        # (the unwritten bytes, written where they are in the file, w, and nothing else, as CPython's flush: what another
        # writer has put elsewhere in it stays, and a flush costs what was written since the last)
        if self._slot[1] is None or _ident(w) != self._ino:
            # (a descriptor; or a file removed or replaced by another program: made again, whole)
            _fs.write(w, self.getvalue()[:lim], False)
        elif self._lo is not None:
            data = bytes(self.getbuffer()[self._lo:self._hi if lim is None else min(self._hi, lim)])
            if not data:
                return
            if self._lo == _size(w):
                _fs.write(w, data, True)
            else:
                _fs.write_at(w, data, self._lo)

    def _wrote(self):
        self._hot = False
        self._lo = self._hi = None
        self._dirty = False
        self._disk = None
        self._dn = self._buflen()

    def _reshow(self, n=None):
        # (a writer that is truncated: what it holds is written, and the file cut or extended to n bytes, at once, as
        # CPython's truncate does, #14252. Only the file it opened, by device and inode)
        w = self._where()
        if self._append or self._ino is None or w is None or _ident(w) != self._ino:
            return
        try:
            if self._dirty:
                self._put(w)
            cur = _fs.read(w)
            data = bytes(cur[:n]) + b"\0" * max(0, n - len(cur))
            _fs.write(w, data, False)
        except Exception:
            return
        self._wrote()
        self._disk = data
        _done(self)

    def flush(self):
        if self._dirty:
            w = self._where()
            if self._pend is None:
                if w is not None:
                    self._put(w)
                self._wrote()
            else:
                if w is not None:
                    _fs.write(w, self._pending_bytes(), True)
                    # (where O_APPEND left the appender: the file's end after its write)
                    self._at = _size(w)
                else:
                    self._at += len(self._pending_bytes())
                self._disk = None
                self._reset()
                self._dirty = False
        _done(self)

    def _write(self, s):
        n = len(s)
        if self._pend is not None:
            # (a binary appender's write goes to the end of the file whatever its position, as O_APPEND does, #14217;
            # its buffer still shows it where it was written, as CPython's buffered reader and tell() do, until a seek,
            # truncate or flush writes it: _refresh)
            self._dirty = True
            _add(self)
            r = super().write(s)
            if n:
                self._pend.append(bytes(s))
            return r
        # (CPython's buffer: a write it has room for is held; else what it holds is written, and the write too if it is as
        # large as the buffer)
        held = self._hi - self._lo if self._dirty else 0
        full = held + n > self._bufsize or not held and n >= self._bufsize
        if full and held:
            self.flush()
        p = io.BytesIO.tell(self)
        if self._disk is None and p < self._dn:
            self._disk = self.getvalue()[:self._dn]
        # (written since the file was last cut: held then, so its bytes go in after that cut)
        self._trunc = _cuts(self._ino)
        self._dirty = True
        self._shown = False
        _add(self)
        self._lo = p if self._lo is None else min(self._lo, p)
        self._hi = p + n if self._hi is None else max(self._hi, p + n)
        r = super().write(s)
        if full and n >= self._bufsize:
            self.flush()
        else:
            self._hot = self._hi == self._pos == len(self._buf)
        return r

    def close(self):
        if not self.closed:
            try:
                self.flush()
            finally:
                super().close()
                if self._slot[1] is not None:
                    _fs.untrack(self._slot)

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
        return "<_io.BufferedReader name=%r mode=%r>" % (self.name, self.mode)

    def __del__(self):
        pass


# What a closed file says (CPython's TextIOWrapper, BufferedReader/Writer):
# test/closed_io_cases.py
_DOT = "I/O operation on closed file."
_PLAIN = "I/O operation on closed file"


# (characters between the points of a reader's index)
_STEP = 2048


class TextFile(_Mixin, io.StringIO):
    # (a text file opened for reading only: its decoded text. A position is CPython's, the offset in the file's bytes,
    # #15565; an open that can write is an io.TextIOWrapper, _update)
    def __init__(self, name, mode, data, raw, encoding, errors, newline):
        self.encoding = encoding or "UTF-8"
        self.errors = errors or "strict"
        # (off between a next() and the end, as CPython's)
        self._telling = True
        self._data, self._raw, self._newline = data, raw, newline
        self._idx = self._wrapped = None
        if newline is None and "\r" in raw:
            raw = raw.replace("\r\n", "\n").replace("\r", "\n")
        io.StringIO.__init__(self, raw)
        if newline == "" or newline == "\r" or newline == "\r\n":
            # (a line ends at newline, or for "" at any of "\r\n", "\r" and "\n")
            self._readnl = newline
        self._setup(name, mode, False)

    def __repr__(self):
        return "<_io.TextIOWrapper name=%r mode=%r encoding=%r>" % (self.name, self.mode, self.encoding)

    def __next__(self):
        self._telling = False
        line = self.readline()
        if not line:
            self._telling = True
            raise StopIteration
        return line

    def write(self, s):
        # (the argument first, as CPython's TextIOWrapper)
        if not isinstance(s, str):
            raise TypeError("write() argument must be str, not %s" % type(s).__name__)
        self._closed_check()
        raise io.UnsupportedOperation("not writable")

    def readlines(self, hint=None):
        self._telling = False
        lines = super().readlines(hint)
        self._telling = hint is None or hint <= 0 or sum(map(len, lines)) < hint
        return lines

    def truncate(self, size=None):
        self.flush()
        raise io.UnsupportedOperation("truncate")

    def flush(self):
        self._closed_check()
        self._telling = True

    def _index(self):
        # (points (position, offset in the undecoded text, offset in the file) every _STEP characters, never inside a
        # "\r\n", and the encoding without its byte-order mark; False where the parts don't add up to the file's bytes)
        if self._idx is None:
            data, raw = self._data, self._raw
            e = str(self.encoding).lower().replace("_", "-")
            enc, mark = self.encoding, 0
            if e in ("utf-8-sig", "utf8-sig"):
                enc, mark = "utf-8", 3 if data[:3] == b"\xef\xbb\xbf" else 0
            elif e in ("utf-16", "utf16"):
                enc = "utf-16-be" if data[:2] == b"\xfe\xff" else "utf-16-le"
                mark = 2 if data[:2] in (b"\xfe\xff", b"\xff\xfe") else 0
            elif e in ("utf-32", "utf32"):
                enc = "utf-32-be" if data[:4] == b"\0\0\xfe\xff" else "utf-32-le"
                mark = 4 if data[:4] in (b"\0\0\xfe\xff", b"\xff\xfe\0\0") else 0
            pts, p, i, b = [], 0, 0, mark
            try:
                while i < len(raw):
                    pts.append((p, i, b))
                    j = i + _STEP
                    if raw[j - 1:j + 1] == "\r\n":
                        j += 1
                    part = raw[i:j]
                    p += len(part) - (part.count("\r\n") if self._newline is None else 0)
                    i += len(part)
                    b += len(part.encode(enc))
            except UnicodeError:
                b = -1
            self._idx = (pts, enc) if b == len(data) else False
        return self._idx

    def _point(self, k, v):
        # (the last point whose k-th number is at most v)
        pts = self._idx[0]
        lo, hi = 0, len(pts) - 1
        while lo < hi:
            mid = (lo + hi + 1) // 2
            if pts[mid][k] <= v:
                lo = mid
            else:
                hi = mid - 1
        return pts[lo]

    def _wrapper(self):
        # (CPython's own, for a position the index can't give: an encoding with a state, bytes replaced or ignored. Kept,
        # with its place in the text and each position tell() gave, so telling after each line reads the file once)
        if self._wrapped is None:
            self._wrapped, self._wpos, self._told = io.TextIOWrapper(io.BytesIO(self._data), self.encoding, self.errors, self._newline), 0, {}
        return self._wrapped

    def tell(self):
        self._closed_check()
        if not self._telling:
            raise OSError("telling position disabled by next() call")
        p, n, size = super().tell(), self._len, len(self._data)
        if p <= 0:
            return p
        if p >= n:
            return size + p - n
        if n == size:
            return p  # (a byte for each character)
        if not self._index():
            w = self._wrapper()
            if p < self._wpos:
                w.seek(0)
                self._wpos = 0
            if p > self._wpos:
                w.read(p - self._wpos)
                self._wpos = p
            c = w.tell()
            self._told[c] = p
            return c
        q, i, b = self._point(0, p)
        j = k = p - q
        part = self._raw[i:i + 2 * _STEP + 2]
        if self._newline is None and "\r" in part:
            while True:
                m = k + part.count("\r\n", 0, j)
                if m == j:
                    break
                j = m
            if part[j - 1:j + 1] == "\r\n":
                j += 1
        return b + len(part[:j].encode(self._idx[1]))

    def seek(self, cookie, whence=0):
        self._closed_check()
        # (a text file seeks only to a position tell() gave, or by 0 from the current position or the end, as CPython's
        # TextIOWrapper)
        if whence == 1:
            if cookie != 0:
                raise io.UnsupportedOperation("can't do nonzero cur-relative seeks")
            return self.tell()
        if whence == 2:
            if cookie != 0:
                raise io.UnsupportedOperation("can't do nonzero end-relative seeks")
            super().seek(0, 2)
            self._telling = True
            return len(self._data)
        if whence != 0 or not _intarg(cookie):
            return super().seek(cookie, whence)
        c = cookie.__index__()
        if c < 0:
            raise ValueError("negative seek position %r" % (cookie,))
        super().seek(self._pos_of(c))
        self._telling = True
        return cookie

    def _pos_of(self, c):
        data, n = self._data, self._len
        if c == 0 or n == len(data):
            return c
        if len(data) <= c < 1 << 64:
            return n + c - len(data)
        if c < 1 << 64 and self._index():
            q, i, b = self._point(2, c)
            if c <= b:
                return q
            try:
                part = data[b:c].decode(self._idx[1])
            except UnicodeDecodeError:
                part = None  # (inside a character)
            if part is not None:
                if self._newline is not None:
                    return q + len(part)
                # (between a "\r" and its "\n", the "\n" is still to be read)
                return q + len(part) - part.count("\r\n") - (self._raw[i + len(part) - 1:i + len(part) + 1] == "\r\n")
        w = self._wrapper()
        p = self._told.get(c)
        w.seek(c)
        if p is None:
            p = n - len(w.read())
            w.seek(c)
        self._wpos = p
        return p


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
            self._before_read(past=True, whole=kind == "all")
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
        if not len(b):
            return 0  # (nothing written: a position past the end extends nothing)
        return self._store(b)

    def _store(self, b):
        held = self._pn if self._pend is not None else 0
        full = self._pend is not None and (held + len(b) > self._bufsize or not held and len(b) >= self._bufsize)
        if full and held:
            self.flush()
        st = io.BytesIO.tell(self)
        r = self._write(b)
        if self._pend is not None and len(b):
            # (the writes held are one span of the buffer, as CPython's write buffer: from the first byte written to
            # the last, _wstart to _wend; a later write inside it overwrites, and what is written is the span's bytes)
            e = io.BytesIO.tell(self)
            self._wend = e if self._wend is None else max(self._wend, e)
            self._wstart = st if self._wstart is None else min(self._wstart, st)
            self._pn += len(b)
            if full and len(b) >= self._bufsize:
                self.flush()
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
        if self._pend is None and self._dirty and "+" in self.mode and whence in (0, 1):
            # (a seek back within what it holds stays in CPython's buffer)
            p = super().tell()
            if self._lo <= (0 if whence == 0 else p) + pos.__index__() <= p == self._hi:
                return super().seek(pos, whence)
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
        if self._pend is None:
            if self._dirty:
                self.flush()
            self._reread()
            return
        if not self._same():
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

    def _reread(self):
        # (a writer, nothing unwritten, before a seek, a truncate or a read past what it holds: where another writer has made
        # its file longer or shorter, it holds the file as it is now)
        w = self._where()
        if self._slot[1] is None or w is None or _size(w) == self._buflen() or _ident(w) != self._ino:
            return
        p = io.BytesIO.tell(self)
        io.BytesIO.__init__(self, _fs.read(w))
        io.BytesIO.seek(self, p)
        self._disk = None
        self._dn = self._buflen()

    def _before_read(self, past=False, whole=False):
        # (CPython's buffered appender writes what it holds before it reads. Its read buffer, filled by a read since its
        # last seek or truncate (_rbuf), still shows what it read, and its file position is then where O_APPEND left it,
        # the file's end, moved on by what is read from the buffer: _skew, the file's position less the buffer's.
        # Without a read buffer it reads on from the file's end)
        if self._pend is None:
            if self._dirty:
                self.flush()
            if self._slot[1] is not None and (whole or io.BytesIO.tell(self) >= self._buflen()):
                self._reread()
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
                    and _size(self._where()) <= n):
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
            return _fs.read(self._where())
        except Exception:
            if self._fid is None and _fileid(self._where()) is None:
                return b""
            return None

    def _same(self):
        # (its path still names the file it opened, by device and inode, _where; not where it was removed or replaced. A file that did not
        # exist at its open is its own (CPython's open made it): this appender's first write makes it, and it is that
        # file from then on)
        w = self._where()
        fid = None if w is None else _fileid(w)
        if w is None:
            return False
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
        _fs.write(self._where(), self._pending_bytes(), True)
        if self._fid is None:
            self._fid = _fileid(self._where())
        self._at = _size(self._where())
        # (CPython's flush leaves the file position at O_APPEND's end less how far the buffer's position is from the
        # end of the writes it held, _wend: the buffer's position plus _wskew)
        self._wskew = self._at - (self._wend if self._wend is not None else io.BytesIO.tell(self))
        self._wend = self._wstart = None
        self._pend = []
        self._pn = 0
        self._dirty = False
        _done(self)
        return True

    def tell(self):
        self._closed_check(_PLAIN)
        p = super().tell()
        if self._pend is not None and self._skew and not (self._rbuf and p < self._rend):
            # (its read buffer used up, CPython's appender reports its file position, _before_read)
            return p + self._skew
        if self._pend is not None and not self._whole:
            # (holding none of the file yet: its buffer starts at the end it opened at)
            return self._at + p
        return p

    def truncate(self, size=None):
        self._closed_check("truncate of closed file")
        if not self._w():
            raise io.UnsupportedOperation("truncate")
        self._refresh()
        n = size if size is not None else super().tell()
        if self._pend is None or not self._whole or not self._same():
            # (a file renamed, replaced or removed since: CPython cuts the file it opened, no longer at this name, so
            # the name's file is left alone; the buffer is cut)
            r = super().truncate(size)
            if self._pend is None:
                # (a writer: the buffer is extended with zero bytes too, and the file cut or extended at once, _reshow)
                e = self._buflen()
                if r > e:
                    p = super().tell()
                    super().seek(e)
                    super().write(bytes(r - e))
                    super().seek(p)
        else:
            # (an appender's truncate cuts or extends the file itself, at once, as CPython's does; its position stays)
            p = super().tell()
            old = self.getvalue()
            r = super().truncate(size)
            new = old[:r] + bytes(max(0, r - len(old)))
            _fs.write(self._where(), new, False)
            if self._fid is None:
                self._fid = _fileid(self._where())
            io.BytesIO.__init__(self, new)
            super().seek(p)
        if _unwritten and self._ino is not None:
            _cut(self._ino, n)
            self._trunc = _truncs[self._ino][0]
        self._reshow(n)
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
            _done(self)
            return
        _Mixin.flush(self)

    def __init__(self, name, mode, initial, append, bufsize=None):
        io.BytesIO.__init__(self, initial)
        self.encoding = None
        self._setup(name, mode, append)
        if bufsize is not None:
            self._bufsize = bufsize
        if append:
            self._reset()

    def _reset(self):
        io.BytesIO.__init__(self, b"")
        self._pend = []
        self._pn = 0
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


def _update(file, mode, data, append, encoding, errors, newline, bufsize=None, line=False):
    # (a text file that can write: CPython's TextIOWrapper on the binary file. Its position is the file's, a
    # write changes only the bytes it covers, whatever line endings the rest has, #22486, and a read after a seek is of
    # the file, an appender's too, #14316)
    b = _opened(BinaryFile(file, mode.replace("t", "").replace("+", "") + ("b+" if "+" in mode else "b"), data, append, bufsize), file, data, append)
    f = _writer()(b, encoding or "UTF-8", errors, newline, line)
    f.mode = mode
    # (a file only written, in an encoding with no byte-order mark, its line ends as they are: write() encodes and stores)
    from _io_text import _StatelessEncoder
    if "+" not in mode and "r" not in mode and not line and newline in (None, "", "\n") and isinstance(
            f._encoder or f._get_encoder(), _StatelessEncoder):
        f._plain = True
    return f


_Writer = None


def _writer():
    global _Writer
    if _Writer is None:
        class TextIOWrapper(io.TextIOWrapper):
            _plain = False

            def write(self, *args, **kw):
                if self._plain and len(args) == 1 and type(args[0]) is str and not kw:
                    b = self._buffer
                    if b is not None and not b.closed:
                        s = args[0]
                        data = s.encode(self._encoding, self._errors)
                        if b._hot:
                            h = b._hi
                            e = h + len(data)
                            if b._pos == h and e - b._lo <= b._bufsize:
                                b._buf += data
                                b._pos = b._hi = e
                                return len(s)
                        if data:
                            b._store(data)
                        return len(s)
                return super().write(*args, **kw)

            def reconfigure(self, **kw):
                self._plain = False
                return super().reconfigure(**kw)

        TextIOWrapper.__qualname__ = "TextIOWrapper"
        TextIOWrapper.__module__ = "_io"
        _Writer = TextIOWrapper
    return _Writer


def _opened(f, file, data, append):
    f._disk = data
    if f._ino is not None:
        f._slot = _fs.track(file)
    f._trunc = _cuts(f._ino)
    if append:
        # (an appender opens at the file's end, as CPython's)
        f._at = _size(file)
        f._fid = _fileid(file)
    return f


def open(file, mode="r", buffering=-1, encoding=None, errors=None, newline=None, closefd=True, opener=None):
    if not isinstance(file, str):
        file = getattr(file, "__fspath__", lambda: file)()
        if isinstance(file, bytes):
            # (a bytes path names the same file, and stays the file's name, #13691)
            import os
            f = open(os.fsdecode(file), mode, buffering, encoding, errors, newline, closefd, opener)
            b = f if "b" in mode else getattr(f, "buffer", f)
            b.name = file
            return f
    if not isinstance(mode, str) or not set(mode) <= set("rwxabt+"):
        raise ValueError("invalid mode: %r" % (mode,))
    binary = "b" in mode
    # (encoding="locale", io.text_encoding's answer for None: the locale's encoding, UTF-8 here, as
    # locale.getencoding() is CPython's)
    if encoding == "locale":
        encoding = "UTF-8"
    # (opened for reading or appending: an unclosed file that would write it shows what it holds first, _show; open(f, "w").write(s)
    # with plain operands writes and closes at once, src/emit.ts's fileOnceCall)
    if "r" in mode or "a" in mode:
        _show(file, "a" in mode)
    if "x" in mode and _fs.exists(file):
        raise FileExistsError(17, "File exists", file)
    if "r" in mode and "+" not in mode:
        s = _fs.open_stream(file)
        if s is not None:
            return _stream(s, file, mode, buffering, encoding, errors, newline, closefd)
    # (how much a writer holds before it writes: nothing for buffering=0, #14345)
    size = None
    if buffering != -1:
        if buffering == 1 and binary:
            import warnings
            warnings.warn("line buffering (buffering=1) isn't supported in binary mode, the default buffer size will be used", RuntimeWarning, 2)
        elif buffering == 0 and not binary:
            raise ValueError("can't have unbuffered text I/O")
        elif buffering == 0 or buffering > 1:
            size = buffering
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
        return _opened(BinaryFile(file, mode, data, append, size), file, data, append)
    if "+" in mode or "r" not in mode:
        return _update(file, mode, data, append, encoding, errors, newline, size, buffering == 1)
    try:
        text = data.decode(encoding or "utf-8", errors or "strict")
    except UnicodeDecodeError:
        text = ""
    if data and not text:
        # (bytes the encoding cannot decode raise at the read that reaches them, as CPython's, not at the open)
        return _update(file, mode, data, append, encoding, errors, newline)
    return TextFile(file, mode, data, text, encoding, errors, newline)
