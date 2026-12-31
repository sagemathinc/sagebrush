"""open() for the pyjs runtime: a file opened only to read is read whole at the
open; one that can write holds a descriptor (FileIO) under CPython's buffers
(BufferedWriter, BufferedRandom, a TextIOWrapper); a FIFO or a character device
is read as its bytes come (_StreamRaw).

Without reference counting a file object is not closed when the last
reference goes, so files with unwritten data are remembered and _flush_all()
writes them: after each notebook cell and when a program ends. Before a file
is opened to read, update or append, the unwritten files that would write it show
what they hold (_show), so a dropped file reads back as CPython's does.
(`open(f, "w").write(s)` with plain operands makes no file object: the
compiler writes and closes it at the statement, src/runtime/file-once.ts)"""

import io
import _fs
from _fs import utf8_size as _utf8_size

_unwritten = {}
# (the same files by (appends, the file's _ident), for _show: thousands of dropped files cost an open nothing)
_by_file = {}


def _add(f):
    i = id(f)
    if i not in _unwritten:
        _unwritten[i] = f
        _by_file.setdefault((f._append, f._key), {})[i] = f


def _done(f):
    f._hot = False
    i = id(f)
    if _unwritten.pop(i, None) is not None:
        k = (f._append, f._key)
        d = _by_file.get(k)
        if d is not None:
            d.pop(i, None)
            if not d:
                del _by_file[k]


# (each file's truncations, by _ident: how many there have been, and [number, size] of each that no later one was
# smaller than, so the first numbered n or more has the smallest size since the n-th: a writer opened before one shows only
# what the smallest left, _show. Forgotten at the end of a cell, _flush_all, when no file is unwritten)
_truncs = {}


def _cut(k, size=0, fd=None):
    # (a file truncated to size bytes, by open(F, "w") or a write statement (0) or a truncate() call: a writer opened
    # before shows only its first size bytes, as CPython's dropped writer, written before, is cut to them)
    if k is None or not _unwritten:
        return
    t = _truncs.setdefault(k, [0, []])
    while t[1] and t[1][-1][1] >= size:
        t[1].pop()
    t[1].append((t[0], size))
    t[0] += 1
    for f in list(_by_file.get((False, k), {}).values()):
        if fd is not None and f._raw._fd == fd:
            # (truncated through its own descriptor, so held: all it has not written goes in after)
            f._trunc = t[0]
            f._stamp = _fs.stamp(f._raw._h)
        elif size == 0:
            # (nothing is left of what it holds, now or at the end: only its own flush() or close() writes it)
            _done(f)
        else:
            f._hot = False
            if f._stamp is not None:
                f._stamp = _fs.stamp(f._raw._h)


def _cuts(k):
    t = _truncs.get(k)
    return 0 if t is None else t[0]


def _statement(file, append):
    # (an open(F, M).write(S) statement, src/runtime/file-once.ts: "a" shows what is unwritten before it opens F, as an
    # open() does, and "w" has truncated F)
    if _unwritten:
        if append:
            _show(file)
        else:
            _cut(_ident(file))


def _ident(p):
    # (the file a path names now, as (device, inode); None when there is none)
    return _fs.ident(p) if isinstance(p, str) else None


def _show(file):
    # (a file dropped without close() is closed at once by CPython's reference counting, so json.dump(x, open(p, "w"))
    # then json.load(open(p)) reads x. Without reference counts, before a file is opened for reading, updating or
    # appending, each unclosed writer of it writes what it holds. An appender's is written for good, as its flush()
    # does; another's stays unwritten, _shown, so its own flush() or close() writes it again as CPython's held
    # file does, but the end of the cell or program doesn't, over what was written since (_flush_all). A held file shows
    # too, where CPython's buffer would hold it back: the documented divergence, design/python-deviations.md)
    # (only what the file's truncations since its open left of it (_truncs: an open for writing, "w", leaves nothing),
    # as CPython's dropped writer would have been written before and cut by them; and, for one that doesn't append,
    # only while nothing else has written the file since this writer's last write (_stamp), whose data is newer)
    if not _by_file:
        return
    k = _ident(file)
    if k is not None:
        _show_file(k)


def _show_file(k, fd=None):
    for f in list(_by_file.get((False, k), {}).values()):
        if fd is not None and f._raw._fd == fd:
            continue
        lim = f._lim()
        # (a writer whose write fails is not shown: its own flush() raises it, never a reader's open())
        try:
            if f._shown or lim == 0 or f._stamp is None or f._stamp != _fs.stamp(f._raw._h, True):
                continue
            f._put(lim)
            f._shown = True
            f._hot = False
            f._stamp = _fs.stamp(f._raw._h)
        except Exception:
            pass
    if fd is not None:
        # (a truncation: an appender still held writes what waits after it, at the new end, and one dropped can't be told
        # from it, so that is never written before and cut off)
        return
    for f in list(_by_file.get((True, k), {}).values()):
        lim = f._lim()
        if lim is None or f._at < lim:
            try:
                f._sync()
            except Exception:
                pass


def _touching(k, size, fd):
    # (os.truncate and os.ftruncate on the file k, src/runtime/modules.ts: size None before it, what is unwritten
    # then shown as before an open(); then the size the file is cut to. fd: the descriptor ftruncate was given. os.open
    # with O_TRUNC tells only the cut)
    if _unwritten:
        if size is None:
            _show_file(k, fd)
        else:
            _cut(k, size, fd)


_fs.on_touch(_touching)


def _waiting(raw):
    # (raw's descriptor is about to be put away, more files being open than may hold one, src/runtime/modules.ts: what
    # waits in its buffers is written while the file is still at hand, by _flush_all's rules)
    f = raw._buffer
    if f is None or id(f) not in _unwritten:
        return
    lim = f._lim()
    if f._append or lim is None and not f._shown:
        f._sync()
    elif lim and not f._shown:
        f._put(lim)
        f._shown = True
        f._hot = False


_fs.on_put_away(_waiting)


def _flush_all():
    # (the writers left at the end of a cell or program are most often dropped ones, json.dump(x, open(p, "w")), which
    # CPython wrote and closed long before: so one shown to a later open (_show) is not written again over what has been
    # written since, and of another's bytes only those the file's later truncations left are written, #14351. (An
    # appender's are always written: f = open(p, "w") drops the appender f was only after the truncation.) It keeps
    # what it holds: if it is held after all, its own flush() or close() in a later cell writes all of it, as CPython's.
    # In the order they were first written to: an appender, then a newer open(p, "w"), which writes over it from the
    # start, as CPython's f = open(p, "w") over the appender f)
    for f in list(_unwritten.values()):
        try:
            lim = f._lim()
            if f._append or not f._shown and lim is None:
                f._sync()
            elif not f._shown and lim:
                f._put(lim)
        except Exception:
            pass
        _done(f)
    _truncs.clear()


def _index(v):
    # (an offset or a size, as CPython's file takes it: an int or an __index__, within 64 bits)
    try:
        n = v.__index__()
    except AttributeError:
        raise TypeError("'%s' object cannot be interpreted as an integer" % type(v).__name__) from None
    if not -(1 << 63) <= n < 1 << 63:
        raise OverflowError("Python int too large to convert to C long")
    return n


def _room(b):
    # (readinto's buffer: one it can't write is refused before anything is read, as CPython's)
    try:
        m = memoryview(b)
    except TypeError:
        m = None
    if m is None or m.readonly:
        raise TypeError("readinto() argument 1 must be read-write bytes-like object, not %s" % type(b).__name__)
    return m.cast("B")


class FileIO(io.RawIOBase):
    # (a file that can write: its descriptor, held from the open until close() or, dropped, until it is collected, so
    # that a rename, a removal or a change of its permissions leaves it the file it opened, src/runtime/modules.ts's
    # _fs.hold)
    # (own: file is a descriptor an opener gave, closed if it can't be a file)
    def __init__(self, file, name, mode, closefd, own=False):
        self.name = name
        self.closefd = closefd
        self._can_read = "r" in mode or "+" in mode
        self._can_write = "r" not in mode or "+" in mode
        c = "x" if "x" in mode else "a" if "a" in mode else "r" if self._can_read else "w"
        self.mode = c + ("b+" if "+" in mode else "b")
        # (its handle, whether it seeks, whether it is a terminal, and the regular file it is, as _ident has it)
        self._buffer = None  # (the BufferedWriter over it, _waiting)
        try:
            self._h, self._seeks, self._tty, self._key = _fs.hold(file, mode, self, closefd)
        except BaseException:
            self.closed = True
            if own:
                import os
                try:
                    os.close(file)
                except OSError:
                    pass
            raise
        # (its descriptor's number, when the program has it: one it gave, or fileno()'s)
        self._fd = None if isinstance(file, str) else file

    def _closed_check(self):
        if self.closed:
            raise ValueError(_PLAIN)

    def readable(self):
        self._closed_check()
        return self._can_read

    def writable(self):
        self._closed_check()
        return self._can_write

    def seekable(self):
        self._closed_check()
        return self._seeks

    def isatty(self):
        self._closed_check()
        return self._tty

    def fileno(self):
        self._closed_check()
        self._fd = _fs.hfileno(self._h)
        return self._fd

    def _read(self, n):
        if not self._can_read:
            raise io.UnsupportedOperation("File not open for reading")
        return _fs.hread(self._h, n)

    def read(self, size=-1):
        self._closed_check()
        size = -1 if size is None else _index(size)
        return self.readall() if size < 0 else self._read(size)

    def readall(self):
        self._closed_check()
        parts = []
        while True:
            data = self._read(-1)
            if not data:
                return b"".join(parts)
            parts.append(data)

    def readinto(self, b):
        m = _room(b)
        self._closed_check()
        data = self._read(len(m))
        m[:len(data)] = data
        return len(data)

    def write(self, b):
        b = io._bytes_like(b)
        self._closed_check()
        if not self._can_write:
            raise io.UnsupportedOperation("File not open for writing")
        n = _fs.hwrite(self._h, b)
        # (what another writer of the file wrote before is older than this: it doesn't show until it writes again)
        for f in _by_file.get((False, self._key), {}).values():
            if f._raw is not self:
                f._hot = False
                f._stamp = None
        return n

    def seek(self, pos, whence=0):
        self._closed_check()
        return _fs.hseek(self._h, _index(pos), _index(whence))

    def tell(self):
        return self.seek(0, 1)

    def truncate(self, size=None):
        self._closed_check()
        if not self._can_write:
            raise io.UnsupportedOperation("File not open for writing")
        size = self.tell() if size is None else _index(size)
        _fs.htruncate(self._h, size)
        _cut(self._key, size)
        return size

    def close(self):
        if not self.closed:
            self.closed = True
            _fs.unhold(self._h, self.closefd)

    def __repr__(self):
        if self.closed:
            return "<_io.FileIO [closed]>"
        return "<_io.FileIO name=%r mode=%r closefd=%r>" % (self.name, self.mode, self.closefd)


class BufferedWriter(io.BufferedIOBase):
    # (CPython's buffered file, Modules/_io/bufferedio.c, field for field: _b the buffer, _pos the position in it, _rp
    # where the raw file's position is in it, _wp to _we what is unwritten in it (_we -1: nothing), _re where what was
    # read into it ends (-1: nothing was). A write goes over what was read, so what a program sees of the file, and
    # when, is CPython's)
    def __init__(self, raw, size):
        self._raw = raw
        raw._buffer = self
        self._bufsize = _BUFFER if size is None else size
        self._b = bytearray()
        self._pos = self._rp = self._wp = 0
        self._we = self._re = -1
        self._key = raw._key
        self._append = raw.mode[0] == "a"
        # (the text file over it, whose text not yet handed to it is unwritten too, _writer)
        self._text = None
        # (_hot: a write needs only to be stored; _shown, _stamp, _trunc: _show's, set by _touch. _at: an appender's end
        # of the file at its open or last write)
        self._hot = self._shown = False
        self._stamp = None
        self._trunc = _cuts(self._key)
        self._at = raw.seek(0, 1) if self._append and raw._seeks else 0

    @property
    def raw(self):
        return self._raw

    @property
    def closed(self):
        return self._attached().closed

    @property
    def name(self):
        return self._attached().name

    @property
    def mode(self):
        return self._attached().mode

    def _attached(self):
        if self._raw is None:
            raise ValueError("raw stream has been detached")
        return self._raw

    def _open(self, what):
        if self._attached().closed:
            raise ValueError(what + " of closed file")

    def readable(self):
        self._attached()
        return False

    def writable(self):
        return self._attached().writable()

    def seekable(self):
        return self._attached().seekable()

    def isatty(self):
        return self._attached().isatty()

    def fileno(self):
        return self._attached().fileno()

    def __repr__(self):
        return "<_io.%s name=%r>" % (type(self).__name__, self.name)

    # -- what is unwritten, and showing it (_show)

    def _touch(self):
        # (written to: unwritten, not shown, held since the file was last cut, so its bytes go in after that cut)
        if self._key is not None:
            self._shown = False
            self._trunc = _cuts(self._key)
            if self._stamp is None:
                self._stamp = _fs.stamp(self._raw._h)
        _add(self)
        self._hot = True

    def _lim(self):
        # (the smallest size the file has been cut to since this writer opened it, None if it hasn't been)
        t = _truncs.get(self._key)
        if t is not None and t[0] > self._trunc:
            for n, size in t[1]:
                if n >= self._trunc:
                    return size
        return None

    def _put(self, lim):
        # (what is unwritten put in the file, its first lim bytes only (None: all of it), nothing here changed)
        raw = self._raw
        at = raw.seek(0, 1) - self._offset()
        parts = []
        if self._we > self._wp:
            parts.append((at - self._pos + self._wp, bytes(self._b[self._wp:self._we])))
        if self._text is not None and self._text._held:
            parts.append((at, self._text._joined()))
        for p, data in parts:
            data = data if lim is None else data[:max(0, lim - p)]
            if data:
                _fs.hput(raw._h, data, p)

    def _sync(self):
        if self._text is not None:
            self._text._hand()
        self.flush()

    # -- the buffer

    def _offset(self):
        # (how far the raw file's position is past this one's)
        return self._rp - self._pos if self._re != -1 or self._we != -1 else 0

    def _out(self):
        # (what is unwritten in the buffer, written)
        raw = self._raw
        if self._we != -1:
            if self._wp < self._we:
                back = self._offset() + self._pos - self._wp
                if back:
                    raw.seek(-back, 1)
                    self._rp -= back
                self._stamp = None
                self._hot = False
                while self._wp < self._we:
                    self._wp += raw.write(self._b[self._wp:self._we])
                    self._rp = self._wp
                if self._append:
                    self._at = raw.seek(0, 1) if raw._seeks else 0
            self._wp = 0
            self._we = -1
        if self._text is None or not self._text._held:
            _done(self)

    def _back(self):
        # (nothing read ahead: the raw file's position is this one's)
        if self._re != -1:
            off = self._offset()
            if off:
                self._raw.seek(-off, 1)
            self._re = -1

    def write(self, b):
        b = io._bytes_like(b)
        if self._attached().closed:
            raise ValueError("write to closed file")
        n = len(b)
        if not n:
            return 0
        if self._re == -1 and self._we == -1:
            self._pos = self._rp = 0
        p = self._pos
        if n < self._bufsize and p + n <= self._bufsize:
            self._b[p:p + n] = b
            if self._we == -1 or self._wp > p:
                self._wp = p
            self._pos = p = p + n
            if -1 != self._re < p:
                self._re = p
            if self._we < p:
                self._we = p
            if not self._hot:
                self._touch()
            return n
        raw = self._raw
        self._out()
        off = self._offset()
        if off:
            raw.seek(-off, 1)
            self._rp -= off
        k = 0
        while n - k >= self._bufsize:
            k += raw.write(b[k:] if k else b)
        if self._append and k and raw._seeks:
            self._at = raw.seek(0, 1)
        self._re = -1
        self._b = bytearray(b[k:])
        self._pos = self._we = n - k
        self._wp = self._rp = 0
        if n > k:
            self._touch()
        return n

    def flush(self):
        self._open("flush")
        self._out()
        self._back()

    def seek(self, pos, whence=0):
        whence = _index(whence)
        if whence not in (0, 1, 2):
            raise ValueError("whence value %d unsupported" % whence)
        self._open("seek")
        raw = self._raw
        if not raw._seeks:
            raise io.UnsupportedOperation("File or stream is not seekable.")
        pos = _index(pos)
        if whence != 2 and self._re > self._pos:
            # (within what was read: nothing written, nothing read)
            now = raw.seek(0, 1) - self._offset()
            by = pos if whence else pos - now
            if -self._pos <= by <= self._re - self._pos:
                self._pos += by
                return now + by
        self._out()
        if whence == 1:
            pos -= self._offset()
        n = raw.seek(pos, whence)
        self._re = -1
        return n

    def tell(self):
        self._attached()
        # (never negative, where its descriptor was moved below it, as CPython's)
        return max(0, self._raw.seek(0, 1) - self._offset())

    def truncate(self, pos=None):
        self._open("truncate")
        self._out()
        self._back()
        return self._raw.truncate(pos)

    def detach(self):
        self._attached()
        self.flush()
        raw, self._raw = self._raw, None
        raw._buffer = None
        return raw

    def close(self):
        raw = self._attached()
        if not raw.closed:
            try:
                self.flush()
            finally:
                _done(self)
                raw.close()


class BufferedRandom(BufferedWriter):
    def __init__(self, raw, size):
        if not raw._seeks:
            raise io.UnsupportedOperation("File or stream is not seekable.")
        BufferedWriter.__init__(self, raw, size)

    def readable(self):
        return self._attached().readable()

    def _fill(self):
        # (one read of the raw file into what is left of the buffer; how much came)
        s = self._re if self._re != -1 else 0
        data = self._raw._read(self._bufsize - s)
        n = len(data)
        if n:
            self._b[s:s + n] = data
            self._re = self._rp = s + n
        return n

    def _take(self, n):
        p = self._pos
        self._pos = p + n
        return bytes(self._b[p:p + n])

    def _ahead(self):
        return self._re - self._pos if self._re != -1 else 0

    def read(self, size=-1):
        size = -1 if size is None else _index(size)
        if size < -1:
            raise ValueError("read length must be non-negative or -1")
        self._open("read")
        a = self._ahead()
        if 0 <= size <= a:
            return self._take(size)
        out = [self._take(a)] if a > 0 else []
        self._out()
        self._back()
        if size == -1:
            out.append(self._raw.readall())
            return b"".join(out)
        left = size - a
        B = self._bufsize
        while left >= B:
            # (whole blocks straight from the file)
            data = self._raw._read(left - left % B)
            if not data:
                return b"".join(out)
            out.append(data)
            left -= len(data)
        self._pos = self._rp = self._re = 0
        while left > 0 and self._re < B:
            n = self._fill()
            if not n:
                break
            n = min(n, left)
            out.append(self._take(n))
            left -= n
        return b"".join(out)

    def read1(self, size=-1):
        size = _index(size)
        if size < 0:
            size = self._bufsize
        self._open("read")
        if not size:
            return b""
        a = self._ahead()
        if a > 0:
            return self._take(min(a, size))
        self._out()
        self._back()
        return self._raw._read(size)

    def peek(self, size=0):
        self._open("peek")
        self._out()
        self._back()
        self._pos = 0
        self._fill()
        return bytes(self._b[:max(self._re, 0)])

    def readinto(self, b):
        return self._into(b, False)

    def readinto1(self, b):
        return self._into(b, True)

    def _into(self, b, once):
        try:
            m = memoryview(b)
        except TypeError:
            m = None
        if m is None or m.readonly:
            raise TypeError("readinto%s() argument must be read-write bytes-like object, not %s"
                            % ("1" if once else "", type(b).__name__))
        m = m.cast("B")
        self._open("readinto")
        n = len(m)
        a = max(self._ahead(), 0)
        k = min(a, n)
        m[:k] = self._take(k)
        if k == n:
            return n
        self._out()
        self._back()
        self._pos = 0
        while k < n:
            if n - k > self._bufsize:
                data = self._raw._read(n - k)
                got = len(data)
            elif once and k:
                break
            else:
                # (read into the buffer after what it has: it is empty at the first)
                got = min(self._fill(), n - k)
                data = self._take(got)
            if not got:
                break
            m[k:k + got] = data
            k += got
            if once:
                break
        return k

    def readline(self, size=-1):
        size = -1 if size is None else _index(size)
        self._open("readline")
        out = []
        a = max(self._ahead(), 0)
        while True:
            lim = a if size < 0 else min(a, size)
            p = self._pos
            i = self._b.find(b"\n", p, p + lim) + 1
            if i:
                out.append(self._take(i - p))
                break
            if out or lim:
                out.append(self._take(lim))
            if size >= 0:
                size -= lim
                if not size:
                    break
            if len(out) < 2:
                self._out()
                self._back()
            self._re = -1
            self._pos = 0
            a = self._fill()
            if not a:
                break
        return out[0] if len(out) == 1 else b"".join(out)


# (CPython 3.14's buffer size for a file, io.DEFAULT_BUFFER_SIZE: what a buffered read fills at a time)
_BUFFER = 131072
# (more bytes than a file has: _Mixin's _got of one that isn't looked at again)
_ALL = 1 << 62


# (the attributes of a TextFile or a BinaryFile that are its own)
_OURS = frozenset("""name mode encoding errors closed _telling _newline _readnl _data _raw _idx _wrapped _wpos _told _lone
_parts _len _pos _lim _ratio _anew _edge _wide _seen _got _size _standard _start _buf""".split())


class _Mixin:
    _standard = None  # (the standard stream's descriptor it closes, open()'s _standard)
    # (the file is read whole at the open, where CPython reads it a buffer at a time, when its bytes are asked for. So
    # that what is written to it meanwhile is seen as there: _seen is what _fs.look said of the file before it was read
    # (None: it isn't looked at again), and _got how many of its bytes CPython would have by now. A read past them looks
    # at the file; if it has changed the object becomes CPython's own reader of it, with the bytes it would have, _live.
    # A method bound before that, `readline = f.readline`, is still one of these: each passes its call on then; the ones called
    # for each line or few bytes know it by _lim or _got, -1 then: __class__ takes longer to look up)
    _seen = None
    _got = _ALL
    _size = _BUFFER

    def _bare(self):
        # (what the program itself has set on the object, which stays: the rest is this class's)
        kept = {k: v for k, v in self.__dict__.items() if k not in _OURS}
        self.__dict__.clear()
        return kept

    def _watch(self, seen, size=_BUFFER):
        if seen is not None:
            self._seen = seen
            self._got = 0
            self._size = size
        return self

    def _changed(self, had):
        # (the file opened to read on from _got if it no longer holds had, else None. One replaced or removed since stays
        # what it was at the open)
        seen = self._seen
        if seen is None:
            return None
        now = _fs.look(seen[0])
        if now is not None and now[1] == seen[1] and now[4] == seen[4]:
            try:
                if now[2] == len(had):
                    if now[3] is not None and now[3] == seen[3] or _fs.read(seen[0]) == had:
                        self._seen = now
                        return None
                raw = FileIO(seen[0], self.name, "rb", True)
            except OSError:
                return None
            if raw._key is not None and "%d:%d" % raw._key == seen[1]:
                raw.seek(self._got)
                return raw
            raw.close()
        self._unwatch()
        return None

    def _unwatch(self):
        self._seen = None
        self._got = _ALL

    def close(self):
        if not isinstance(self, _Mixin):
            return self.close()
        super().close()
        if self._standard is not None:
            fd, self._standard = self._standard, None
            _fs.close_standard(fd)

    # (what a file opened only to read shares: TextFile and BinaryFile)
    def readable(self):
        if not isinstance(self, _Mixin):
            return self.readable()
        self._closed_check(_PLAIN)
        return True

    def writable(self):
        if not isinstance(self, _Mixin):
            return self.writable()
        return False

    def seekable(self):
        if not isinstance(self, _Mixin):
            return self.seekable()
        self._closed_check(_PLAIN)
        return True

    def isatty(self):
        if not isinstance(self, _Mixin):
            return self.isatty()
        self._closed_check(_PLAIN)
        return False

    def _closed_check(self, msg=None):
        if self.closed:
            raise ValueError(msg or _DOT)

    def __iter__(self):
        if not isinstance(self, _Mixin):
            return iter(self)
        self._closed_check()
        return self

    def __enter__(self):
        if not isinstance(self, _Mixin):
            return self.__enter__()
        self._closed_check()
        return self

    def __exit__(self, *exc):
        if not isinstance(self, _Mixin):
            return self.__exit__(*exc)
        self.close()

    def readlines(self, hint=None):
        if not isinstance(self, _Mixin):
            return self.readlines(hint)
        # (the hint first, then closed, as CPython's IOBase.readlines)
        hint = io._index_hint(hint, "argument should be integer or None, not '%s'")
        self._closed_check()
        return io._readlines(self, hint, False, isinstance(self, io.TextIOBase))

    def writelines(self, lines):
        if not isinstance(self, _Mixin):
            return self.writelines(lines)
        self._closed_check()
        for line in lines:
            self.write(line)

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
        self._newline = newline
        self._set(data, raw)
        if newline == "" or newline == "\r" or newline == "\r\n":
            # (a line ends at newline, or for "" at any of "\r\n", "\r" and "\n")
            self._readnl = newline
        self.name = name
        self.mode = mode

    def _set(self, data, raw):
        newline = self._newline
        self._data, self._raw = data, raw
        self._idx = self._wrapped = None
        # (a "\r" alone read as "\n": CPython's decoder holds each until it sees what follows, and tell() says so)
        self._lone = False
        if newline is None and "\r" in raw:
            raw = raw.replace("\r\n", "\n")
            if "\r" in raw:
                self._lone = True
                raw = raw.replace("\r", "\n")
        io.StringIO.__init__(self, raw)

    # (the characters of _got's bytes)
    _lim = _ALL
    _ratio = 0.0
    # (at the end by seek(0, 2), which leaves the decoder as at the start: a byte-order mark appended is one)
    _anew = False
    _edge = None

    def _watch(self, seen, size=_BUFFER):
        super()._watch(seen, size)
        if seen is not None:
            self._lim = 0
            self._wide = self.encoding.lower() in ("utf-8", "utf8")
            if self._wide or len(self._raw) == len(self._data):
                self._edge = 0, 0
        return self

    def _unwatch(self):
        super()._unwatch()
        self._lim = _ALL

    def _take(self, end, line=False):
        # (before a read of the characters up to end, past those there are: the chunks CPython would read, 8192 bytes or
        # what the characters still wanted take at the last chunk's ratio. True: the file has changed, and the object is
        # another now)
        raw = self._changed(self._data)
        if raw is not None:
            self._live(raw)
            return True
        if self._seen is None:
            return False
        got, lim, total = self._got, self._lim, len(self._data)
        if end > self._len and not line:
            got, lim = max(got, total), max(lim, self._len)
        while lim < end and got < total:
            g = min(total, got + (8192 if line else max(8192, int(max(self._ratio, 1.0) * (end - lim)))))
            c = self._chars(g)
            self._ratio = (g - got) / (c - lim) if c > lim else 0.0
            got, lim = g, max(c, lim)
        if got >= total and lim < end:
            # (a read that finds the end: nothing waits any more)
            lim = max(lim, self._len)
        self._got, self._lim = got, lim
        return False

    def _chars(self, g):
        # (how many characters the file's first g bytes give)
        n, data = self._len, self._data
        # (a "\r" at the end waits for what follows, unless newline is a line end's own)
        held = not self._newline and g > 0 and data[g - 1:g] == b"\r"
        if g >= len(data):
            return n - held
        if n == len(data) and not self._lone:
            return g - held
        if self._edge is not None:
            # (UTF-8, or a byte for each character: _edge is a place in the bytes and in the characters, before g; the
            # characters from there)
            b, c = self._edge
            e = g
            if self._wide:
                while e > b and data[e] & 0xC0 == 0x80:
                    e -= 1
            if held and e == g > b:
                e -= 1
            if e <= b:
                return c
            t = data[b:e]
            c -= t.count(b"\r\n") if self._newline is None else 0
            c += len(t.decode("utf-8", self.errors if self.errors in ("ignore", "surrogateescape", "backslashreplace") else "replace")) if self._wide else e - b
            self._edge = e, c
            return c
        if not self._index():
            w = io.TextIOWrapper(io.BytesIO(data[:g]), self.encoding, "ignore", self._newline)
            return min(n, len(w.read()))
        q, i, b = self._point(2, g)
        part = data[b:g].decode(self._idx[1], "ignore")
        if not self._newline:
            q -= (part.count("\r\n") if self._newline is None else 0) + (part[-1:] == "\r")
        return q + len(part)

    def _live(self, raw):
        # (CPython's layers over the file, where this one is: the bytes read and not given yet decoded, the next from raw)
        telling, self._telling = self._telling, True
        c = self.tell()
        start, size, mode, ratio = c & (1 << 64) - 1, self._size, self.mode, self._ratio
        anew = self._anew
        rest = self._data[start:self._got]
        # (the end was found, so a last "\r" doesn't wait for what follows)
        ended = self._lim >= self._len and rest[-1:] == b"\r" and self._got >= len(self._data)
        args = self.encoding, self.errors, self._newline
        b = io.BufferedReader(raw, size)
        b._read_buf = rest
        kept = self._bare()
        self.__class__ = io.TextIOWrapper
        io.TextIOWrapper.__init__(self, b, *args)
        self.mode, self._newline = mode, args[2]
        # (the decoder as it was before rest, then all of rest decoded and the characters given skipped, tell()'s numbers)
        p, flags, feed, eof, skip = self._unpack_cookie(c)
        d = self._get_decoder()
        if (p or flags) and not anew:
            d.setstate((b"", flags))
        if rest:
            self._CHUNK_SIZE = len(rest)
            self._read_chunk()
            del self._CHUNK_SIZE
            if ended:
                self._decoded_chars += d.decode(b"", True)
            self._decoded_chars_used = skip
        self._b2cratio = ratio
        # (CPython's are read past its buffer)
        b._reset_read_buf()
        self._telling = telling
        self.__dict__.update(kept, _lim=-1, _pos=0)

    def __repr__(self):
        if self.__class__ is not TextFile:
            return repr(self)
        return "<_io.TextIOWrapper name=%r mode=%r encoding=%r>" % (self.name, self.mode, self.encoding)

    def __next__(self):
        if self._lim < 0:
            return next(self)
        self._telling = False
        line = self.readline()
        if not line:
            self._telling = True
            raise StopIteration
        return line

    def read(self, size=-1):
        if type(size) is int and 0 < size <= self._lim - self._pos and not self.closed and len(self._parts) == 1:
            # (of what there is, StringIO's read, in line)
            s = self._parts[0][self._pos:self._pos + size]
            self._pos += len(s)
            return s
        if self.__class__ is not TextFile:
            return self.read(size)
        size = -1 if size is None else _index(size)
        self._closed_check()
        end = max(self._len, self._pos) + 1 if size < 0 else self._pos + size
        if end > self._lim and size:
            if self._take(end):
                return self.read(size)
            if size < 0 and self._seen is not None:
                self._got, self._lim = max(self._got, len(self._data)), max(self._lim, self._len)
        return super().read(size)

    def readline(self, size=-1):
        if self._lim < 0:
            return self.readline(size)
        if size != -1 or type(size) is not int:
            size = _index(size)
        if self.closed:
            raise ValueError(_DOT)
        p = self._pos
        if size == -1 and self._readnl != "" and len(self._parts) == 1:
            # (StringIO's readline, in line)
            nl = self._readnl or "\n"
            i = self._parts[0].find(nl, p)
            end = max(p, self._len) if i < 0 else i + len(nl)
            if end > self._lim or i < 0:
                if self._take(end if i >= 0 else self._len + 1, True):
                    return self.readline()
            self._pos = end
            return self._parts[0][p:end]
        if size == 0 and p >= self._lim and self._take(p + 1, True):
            # (a chunk is read all the same)
            return self.readline(0)
        line = super().readline(size)
        if size and self._seen is not None:
            end = self._pos
            nl = self._readnl
            if end >= self._len and not line.endswith(nl or ("\n", "\r")) and not 0 <= size <= len(line):
                end = max(end, self._len) + 1
            if end > self._lim:
                self._pos = p
                if self._take(end, True):
                    return self.readline(size)
                self._pos = p + len(line)
        return line

    def write(self, s):
        if self.__class__ is not TextFile:
            return self.write(s)
        # (the argument first, as CPython's TextIOWrapper)
        if not isinstance(s, str):
            raise TypeError("write() argument must be str, not %s" % ("None" if s is None else type(s).__name__))
        self._closed_check()
        raise io.UnsupportedOperation("not writable")

    def readlines(self, hint=None):
        if self.__class__ is not TextFile:
            return self.readlines(hint)
        hint = io._index_hint(hint, "argument should be integer or None, not '%s'")  # (once)
        self._telling = False
        lines = super().readlines(hint)
        self._telling = not hint or hint < 0 or sum(len(list(s)) for s in lines) <= hint
        return lines

    def truncate(self, size=None):
        if self.__class__ is not TextFile:
            return self.truncate(size)
        self.flush()
        raise io.UnsupportedOperation("truncate")

    def flush(self):
        if self.__class__ is not TextFile:
            return self.flush()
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
        if self.__class__ is not TextFile:
            return self.tell()
        self._closed_check()
        if not self._telling:
            raise OSError("telling position disabled by next() call")
        p, n, size = super().tell(), self._len, len(self._data)
        if p <= 0:
            return p
        if p >= n:
            return size + p - n
        if n == size and not self._lone:
            return p  # (a byte for each character)
        if self._lone or not self._index():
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
        if self.__class__ is not TextFile:
            return self.seek(cookie, whence)
        self._closed_check()
        # (a text file seeks only to a position tell() gave, or by 0 from the current position or the end, as CPython's
        # TextIOWrapper)
        if whence == 1:
            if cookie != 0:
                raise io.UnsupportedOperation("can't do nonzero cur-relative seeks")
            c, anew = self.tell(), self._anew
            self._from(c)
            self._anew = anew
            return c
        if whence == 2:
            if cookie != 0:
                raise io.UnsupportedOperation("can't do nonzero end-relative seeks")
            raw = self._changed(self._data)
            if raw is not None:
                self._live(raw)
                return self.seek(0, 2)
            super().seek(0, 2)
            self._from(len(self._data))
            self._anew = self._telling = True
            return len(self._data)
        if whence != 0 or not _intarg(cookie):
            return super().seek(cookie, whence)
        c = cookie.__index__()
        if c < 0:
            raise ValueError("negative seek position %r" % (cookie,))
        super().seek(self._pos_of(c))
        self._from(c)
        self._telling = True
        return cookie

    def _from(self, c):
        # (what was read is let go: the next read is of the file, from there)
        if self._seen is not None:
            self._got, self._lim, self._anew = c & (1 << 64) - 1, self._pos, False
            if self._edge is not None:
                self._edge = self._got, self._lim

    def _pos_of(self, c):
        data, n = self._data, self._len
        if c == 0 or n == len(data) and not self._lone:
            return c
        if len(data) <= c < 1 << 64:
            return n + c - len(data)
        if c < 1 << 64 and not self._lone and self._index():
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


class BinaryFile(_Mixin, io.BytesIO):
    # (a binary file opened only to read: what the mode allows first, then closed, in the buffered classes' own words)
    def __init__(self, name, mode, data):
        io.BytesIO.__init__(self, data)
        self.name = name
        self.mode = mode

    # (the buffer CPython would have holds the bytes from _start to _got)
    _start = 0

    def _unwatch(self):
        super()._unwatch()
        self._start = 0

    def _take(self, n, line=False):
        # (before a read of n bytes, or with line of those up to the place n, past what the buffer has: the reads CPython
        # would make. True: the file has changed, and the object is another now)
        raw = self._changed(self._buf)
        if raw is not None:
            start, got, size = self._start, self._got, self._size
            buf, p = bytes(self._buf[start:got]), self._pos
            kept = self._bare()
            self.__class__ = io.BufferedReader
            io.BufferedReader.__init__(self, raw, size)
            self._read_buf, self._read_pos = buf, p - start
            self.__dict__.update(kept, _got=-1)
            return True
        if self._seen is None or not n:
            return False
        got, size = self._got, self._size
        total = max(got, len(self._buf))
        if line:
            while got < n:
                self._start = got
                if got == total:
                    break
                got = min(total, got + size)
        elif n < 0:
            self._start = got = total
        else:
            # (whole buffers' lengths straight from the file, then the buffer)
            n -= got - self._pos
            direct = n - n % size
            self._start = min(total, got + direct)
            got = min(total, self._start + size) if n > direct else self._start
        self._got = got
        return False

    def __repr__(self):
        if self.__class__ is not BinaryFile:
            return repr(self)
        return "<_io.BufferedReader name=%r>" % (self.name,)

    def read(self, size=-1):
        if self._got < 0:
            return self.read(size)
        self._closed_check("read of closed file")
        if type(size) is int and 0 < size <= self._got - self._pos:
            b = bytes(self._buf[self._pos:self._pos + size])
            self._pos += len(b)
            return b
        if size is not None and _index(size) < -1:
            raise ValueError("read length must be non-negative or -1")
        size = -1 if size is None else _index(size)
        if size and (size < 0 or self._pos + size > self._got) and self._take(size):
            return self.read(size)
        return super().read(size)

    def read1(self, size=-1):
        if self.__class__ is not BinaryFile:
            return self.read1(size)
        self._closed_check("read of closed file")
        # (read1() is read1 of a buffer's size, as CPython's; what the buffer has, or one read past it)
        size = self._size if _index(size) < 0 else _index(size)
        if self._seen is not None and size:
            if self._pos >= self._got:
                if self._take(0):
                    return self.read1(size)
                b = super().read(size)
                self._start = self._got = self._pos
                return b
            size = min(size, self._got - self._pos)
        return super().read(size)

    def peek(self, size=0):
        if self.__class__ is not BinaryFile:
            return self.peek(size)
        _index(size)
        self._closed_check("peek of closed file")
        p = self._pos
        if p >= self._got and self._take(p + 1, True):
            return self.peek()
        return bytes(self._buf[p:p + _BUFFER if self._seen is None else self._got])

    def readinto1(self, b):
        if self.__class__ is not BinaryFile:
            return self.readinto1(b)
        return self._into(b, "readinto1", True)

    def readinto(self, b):
        if self.__class__ is not BinaryFile:
            return self.readinto(b)
        return self._into(b, "readinto", False)

    def _into(self, b, name, once):
        # (C's _buffered_readinto_generic: what the buffer has, then more than a buffer's length straight from the file,
        # else from the buffer filled again; readinto1 one read at most)
        self._closed_check("readinto of closed file")
        try:
            m = memoryview(b)
        except TypeError:
            m = None
        if m is None or m.readonly or not m.c_contiguous:
            raise TypeError("%s() argument must be read-write bytes-like object, not %s" % (name, type(b).__name__))
        m = m.cast("B")
        n, p = len(m), self._pos
        if p + n > self._got:
            if self._take(0):
                return getattr(self, name)(b)
            if self._seen is not None:
                q, end, total = max(p, self._got), p + n, len(self._buf)
                while q < end:
                    if end - q > self._size:
                        q = self._start = self._got = max(q, min(total, end))
                        break
                    if once and q > p:
                        self._start = self._got = q
                        break
                    self._start, self._got = q, max(q, min(total, q + self._size))
                    if self._got == q:
                        break
                    q = min(end, self._got)
                n = q - p
        data = self._buf[p:p + n]
        m[:len(data)] = data
        self._pos = p + len(data)
        return len(data)

    def readline(self, size=-1):
        if self._got < 0:
            return self.readline(size)
        self._closed_check("readline of closed file")
        p = self._pos
        if type(size) is int and size == -1:
            i = self._buf.find(b"\n", p) + 1
            if 0 < i <= self._got:
                self._pos = i
                return bytes(self._buf[p:i])
        size = io._index_hint(size, "argument should be integer or None, not '%s'")
        line = super().readline(size)
        if self._seen is not None and size != 0:
            whole = line[-1:] == b"\n" or size is not None and 0 <= size <= len(line)
            end = self._pos if whole else max(p, len(self._buf)) + 1
            if end > self._got:
                self._pos = p
                if self._take(end, True):
                    return self.readline(size)
                self._pos = p + len(line)
        return line

    def __next__(self):
        if self._got < 0:
            return next(self)
        line = self.readline()
        if not line:
            raise StopIteration
        return line

    def write(self, b):
        if self.__class__ is not BinaryFile:
            return self.write(b)
        raise io.UnsupportedOperation("write")

    def truncate(self, size=None):
        if self.__class__ is not BinaryFile:
            return self.truncate(size)
        self._closed_check("truncate of closed file")
        raise io.UnsupportedOperation("truncate")

    def flush(self):
        if self.__class__ is not BinaryFile:
            return self.flush()
        self._closed_check()

    def seek(self, pos, whence=0):
        if self.__class__ is not BinaryFile:
            return self.seek(pos, whence)
        whence = _index(whence)
        if whence not in (0, 1, 2):
            raise ValueError("whence value %d unsupported" % whence)
        self._closed_check("seek of closed file")
        pos = _index(pos)
        if whence == 2 and self._seen is not None and self._take(0):
            return self.seek(pos, 2)
        # (before the file's start: OSError, the position as it was, as lseek's)
        if whence:
            pos += self._pos if whence == 1 else len(self._buf)
        if pos < 0:
            raise OSError(22, "Invalid argument")
        if self._seen is not None and (whence == 2 or self._pos >= self._got or not self._start <= pos <= self._got):
            # (outside the buffer, or it is used up: it is let go)
            self._start = self._got = pos
        return super().seek(pos)

    def tell(self):
        if self.__class__ is not BinaryFile:
            return self.tell()
        self._closed_check(_PLAIN)
        return super().tell()


def _intarg(x):
    # (an argument CPython's buffered file takes as an integer)
    try:
        x.__index__()
        return True
    except (AttributeError, TypeError):
        return False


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
        m = _room(b)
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


def _stream(s, file, mode, buffering, encoding, errors, newline, closefd, name=None):
    # (CPython's open() of it: a BufferedReader, under a TextIOWrapper in text mode, its mode open()'s own; with
    # buffering=0 the raw file itself; a terminal's text line buffered)
    fd, seekable, tty, path = s
    lent = isinstance(file, int)
    raw = _StreamRaw(file if name is None else name, fd, seekable, tty, closefd or not lent, path, lent)
    return _over(raw, tty, mode, buffering, encoding, errors, newline)


def _over(raw, tty, mode, buffering, encoding, errors, newline):
    try:
        binary = "b" in mode
        if buffering == 0:
            if binary:
                return raw
            raise ValueError("can't have unbuffered text I/O")
        f = io.BufferedReader(raw, buffering if buffering > 1 else io.DEFAULT_BUFFER_SIZE)
        if binary:
            return f
        t = io.TextIOWrapper(f, "UTF-8" if encoding is None else encoding, errors, newline, buffering == 1 or (buffering < 0 and tty))
        t.mode = mode
        return t
    except BaseException:
        raw.close()
        raise


def _update(file, name, mode, buffering, encoding, errors, newline, closefd, own):
    # (open() of a file that can write: CPython's layers. A text file's position is the file's, a write changes only the
    # bytes it covers, whatever line endings the rest has, #22486, and a read after a seek is of the file, an
    # appender's too, #14316)
    raw = FileIO(file, name, mode, closefd, own)
    if raw._key is not None and isinstance(file, str) and ("w" in mode or "x" in mode):
        _cut(raw._key)
    try:
        if buffering == 0:
            if "b" not in mode:
                raise ValueError("can't have unbuffered text I/O")
            return raw
        b = (BufferedRandom if "+" in mode else BufferedWriter)(raw, buffering if buffering > 1 else None)
        if "b" in mode:
            return b
        return _text(b, mode, encoding, errors, newline, buffering == 1 or buffering < 0 and raw._tty)
    except BaseException:
        raw.close()
        raise


def _text(b, mode, encoding, errors, newline, line=False):
    f = _writer()(b, "UTF-8" if encoding is None else encoding, errors, newline, line)
    f.mode = mode
    if isinstance(b, BufferedWriter):
        b._text = f
        f._held = []
        # (a file only written, UTF-8, its line ends as they are: the text is kept, and encoded when it is handed over)
        if "+" not in mode and not line and newline in (None, "", "\n") and errors in (None, "strict") and (
                encoding is None or encoding.lower() in ("utf-8", "utf8")):
            f._plain = True
    return f


_Writer = None


def _writer():
    global _Writer
    if _Writer is None:
        class TextIOWrapper(io.TextIOWrapper):
            _plain = False
            # (what is written and not yet handed to the buffered file, bytes (text when _plain), and its size in bytes:
            # CPython's pending bytes, at most a chunk; None over a file opened only to read)
            _held = None
            _size = 0

            def _joined(self):
                return "".join(self._held).encode() if self._plain else b"".join(self._held)

            def _hand(self):
                if self._held:
                    data = self._joined()
                    self._held = []
                    self._size = 0
                    self._buffer.write(data)

            def _hold(self, data, n):
                if self._size + n > 8192:
                    self._hand()
                if n:
                    self._held.append(data)
                    self._size += n
                    if not self._buffer._hot:
                        self._buffer._touch()
                    if self._size >= 8192:
                        self._hand()

            def write(self, s=_utf8_size, /, *args, **kw):  # (_utf8_size: none given)
                b = self._buffer
                if self._plain and type(s) is str and b is not None and not b._raw.closed:
                    n = _utf8_size(s)
                    if n >= 0 and not args and not kw:
                        # (_hold, in line: a program may write a line at a time)
                        size = self._size + n
                        if n and size < 8192 and b._hot:
                            self._held.append(s)
                            self._size = size
                        else:
                            self._hold(s, n)
                        return len(s)
                if self._held is None or args or kw or not isinstance(s, str) or b is None:
                    return super().write(*(() if s is _utf8_size else (s,)), *args, **kw)
                if b.closed:
                    raise ValueError(_DOT)
                if self._plain:
                    # (a str subclass, or text UTF-8 can't hold: raised here)
                    s.encode(self._encoding, self._errors)
                    s = "".join([s])
                    self._hold(s, _utf8_size(s))
                    return len(s)
                n = len(s)
                lf = (self._writetranslate or self._line_buffering) and "\n" in s
                if lf and self._writetranslate and self._writenl != "\n":
                    s = s.replace("\n", self._writenl)
                data = (self._encoder or self._get_encoder()).encode(s)
                self._hold(data, len(data))
                if self._write_through:
                    self._hand()
                if self._line_buffering and (lf or "\r" in s):
                    self._hand()
                    self._buffer.flush()
                if self._snapshot is not None:
                    self._set_decoded_chars("", False)
                    self._snapshot = None
                if self._decoder:
                    self._decoder.reset()
                return n

            def flush(self):
                if self._held and not self.closed:
                    self._hand()
                return super().flush()

            def _read_chunk(self, *args):
                self._hand()
                return super()._read_chunk(*args)

            def read(self, *args, **kw):
                self._hand()
                return super().read(*args, **kw)

            def detach(self):
                b = super().detach()
                if self._held is not None:
                    b._text = None
                return b

            def reconfigure(self, **kw):
                self.flush()
                self._plain = False
                return super().reconfigure(**kw)

        TextIOWrapper.__qualname__ = "TextIOWrapper"
        TextIOWrapper.__module__ = "_io"
        _Writer = TextIOWrapper
    return _Writer


_MODES = {"r", "w", "a", "rb", "wb", "ab", "rt", "wt", "r+", "x"}


def _opened(opener, name, mode):
    # (its flags, as CPython's FileIO gives them: Linux's O_CLOEXEC with the mode's)
    flags = 2 if "+" in mode else 0 if "r" in mode else 1
    # (and on Windows its own numbers: O_CREAT, O_TRUNC, O_APPEND and O_EXCL, with O_BINARY and O_NOINHERIT)
    import os
    if os.name == "nt":
        flags |= 0 if "r" in mode else 256 | (512 if "w" in mode else 8 if "a" in mode else 1024)
        flags |= 32768 | 128
    else:
        flags |= 0 if "r" in mode else 64 | (512 if "w" in mode else 1024 if "a" in mode else 128)
        flags |= 524288
    fd = opener(name, flags)
    if not isinstance(fd, int):
        raise TypeError("expected integer from opener")
    if not -(1 << 31) <= fd < 1 << 31:
        raise OverflowError("Python int too large to convert to C int")
    if fd < 0:
        raise ValueError("opener returned %d" % fd)
    return int(fd)


def _descriptor(file):
    # (CPython's _io_FileIO___init__: what a number names: an int, or its __index__, that a C int holds)
    try:
        n = file.__index__()
    except AttributeError:
        n = None
    if n is None or not -(1 << 31) <= n < 1 << 31:
        raise TypeError("expected str, bytes or os.PathLike object, not %s" % type(file).__name__)
    if n < 0:
        raise ValueError("negative file descriptor")
    return int(n)


def open(file, mode="r", buffering=-1, encoding=None, errors=None, newline=None, closefd=True, opener=None):
    # (the arguments as CPython's clinic converts them, all before anything is opened)
    if not isinstance(mode, str):
        raise TypeError("open() argument 'mode' must be str, not %s" % ("None" if mode is None else type(mode).__name__))
    if "\0" in mode:
        raise ValueError("embedded null character")
    if buffering != -1 or type(buffering) is not int:
        try:
            buffering = buffering.__index__()
        except AttributeError:
            raise TypeError("'%s' object cannot be interpreted as an integer" % type(buffering).__name__) from None
        if not -(1 << 31) <= buffering < 1 << 31:
            raise OverflowError("Python int too large to convert to C int")
    if encoding is not None or errors is not None or newline is not None:
        for what, v in (("encoding", encoding), ("errors", errors), ("newline", newline)):
            if v is not None and not isinstance(v, str):
                raise TypeError("open() argument '%s' must be str or None, not %s" % (what, type(v).__name__))
            if v is not None and "\0" in v:
                raise ValueError("embedded null character")
    name = file
    number = False
    if not isinstance(file, str):
        t = type(file)
        if hasattr(t, "__index__") or hasattr(t, "__int__") or hasattr(t, "__float__") or t is complex:
            number = True
        else:
            import os
            name = file = os.fspath(file)
            if isinstance(file, bytes):
                # (a bytes path names the same file, and stays the file's name, #13691)
                file = os.fsdecode(file)
    # (CPython's _io_open_impl's checks, in its order)
    mode = "".join(mode)
    if mode not in _MODES:
        chars = set(mode)
        if not chars <= set("rwxabt+") or len(chars) < len(mode):
            raise ValueError("invalid mode: %r" % (mode,))
        if "t" in chars and "b" in chars:
            raise ValueError("can't have text and binary mode at once")
        if len(chars & set("rwxa")) > 1:
            raise ValueError("must have exactly one of create/read/write/append mode")
    binary = "b" in mode
    if binary:
        if encoding is not None:
            raise ValueError("binary mode doesn't take an encoding argument")
        if errors is not None:
            raise ValueError("binary mode doesn't take an errors argument")
        if newline is not None:
            raise ValueError("binary mode doesn't take a newline argument")
    if mode not in _MODES and not set(mode) & set("rwxa"):
        raise ValueError("Must have exactly one of create/read/write/append mode and at most one plus")
    if buffering == 1 and binary:
        import warnings
        warnings.warn("line buffering (buffering=1) isn't supported in binary mode, the default buffer size will be used", RuntimeWarning, 2)
        buffering = -1
    if number:
        if isinstance(file, bool):
            import warnings
            warnings.warn("bool is used as a file descriptor", RuntimeWarning, 2)
        file = _descriptor(file)
    elif "\0" in file:
        raise ValueError("embedded null byte")
    elif not closefd:
        raise ValueError("Cannot use closefd=False with file name")
    # (encoding="locale", io.text_encoding's answer for None: the locale's encoding, UTF-8 here, as
    # locale.getencoding() is CPython's)
    if encoding == "locale":
        encoding = "UTF-8"
    # (opened for reading or appending: an unclosed file that would write it shows what it holds first, _show; open(f, "w").write(s)
    # with plain operands writes and closes at once, src/emit.ts's fileOnceCall)
    if "r" in mode or "a" in mode:
        _show(file)
    own = False
    if opener is not None and not number:
        # (CPython's FileIO: what opener gives is the file's descriptor, and the path stays its name)
        file = _opened(opener, name, mode)
        own = True
    if "r" in mode and "+" not in mode:
        s = _fs.open_stream(file)
        if s is not None:
            return _stream(s, file, mode, buffering, encoding, errors, newline, closefd, name)
        if isinstance(file, int) and file > 2:
            # (a file's descriptor: read from where it is, and closed with the file. A standard stream that is a file
            # is read whole, below)
            raw = FileIO(file, name, mode, closefd, own)
            return _over(raw, raw._tty, mode, buffering, encoding, errors, newline)
    if "+" in mode or "r" not in mode:
        return _update(file, name, mode, buffering, encoding, errors, newline, closefd, own)
    seen = _fs.look(file) if isinstance(file, str) else None
    data = _fs.read(file)
    if buffering == 0 and not binary:
        if closefd and not isinstance(file, str):
            _fs.close_standard(file)
        raise ValueError("can't have unbuffered text I/O")
    if not data and isinstance(file, str):
        # (an empty file: read when it is read, so that what is appended to it meanwhile is seen, as CPython's)
        raw = FileIO(file, name, mode, closefd)
        return _over(raw, raw._tty, mode, buffering, encoding, errors, newline)
    size = buffering if buffering > 1 else 1 if buffering == 0 else _BUFFER
    if binary:
        return _standard(BinaryFile(name, "rb", data)._watch(seen, size), file, closefd)
    if newline is not None and newline not in ("", "\n", "\r", "\r\n"):
        raise ValueError("illegal newline value: %s" % newline)
    try:
        text = data.decode("utf-8" if encoding is None else encoding, errors or "strict")
    except UnicodeDecodeError:
        text = ""
    if data and not text:
        # (bytes the encoding cannot decode raise at the read that reaches them, as CPython's, not at the open)
        return _text(_standard(BinaryFile(name, "rb", data)._watch(seen, size), file, closefd), mode, encoding, errors, newline)
    return _standard(TextFile(name, mode, data, text, encoding, errors, newline)._watch(seen, size), file, closefd)


def _standard(f, file, closefd):
    # (a standard stream that is a file, read whole: closed with it)
    if closefd and not isinstance(file, str):
        f._standard = file
    return f
