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
# (the same files by the file they write, its real path (_key): path -> {id: file}, so a lookup touches only that
# file's writers)
_by_path = {}


def _flush_all():
    for f in list(_unwritten.values()):
        try:
            f.flush()
        except Exception:
            _unwritten.pop(id(f), None)
            _forget(f)
    # (a writer written early is owed to its own flush or close, _early; one still bound in __main__ is held, not
    # dropped, so it is written as CPython's finalizer would write it at the end: over a reopen that truncated it)
    import sys
    m = sys.modules.get("__main__")
    for v in list(getattr(m, "__dict__", {}).values()):
        if isinstance(v, _Mixin) and getattr(v, "_dirty", False) and not v.closed:
            try:
                v.flush()
            except Exception:
                pass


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


def _key(p):
    # (the file a path names, as the OS resolves it: symlinks and "..", so "sub/../p", "./p" and a link to p are one
    # file's writers; a path that cannot be resolved stands for itself: _fs.key)
    try:
        return _fs.key(p)
    except Exception:
        return p


# (os.rename/replace moves since the program began, (the file or directory moved, where it went), both as _key; a writer
# opened before a move follows it at its next write, _follow, as a descriptor follows its file; a move is kept only
# while a writer is open (_live), so a program that closes its files keeps none)
_moves = []
_live = [0]
# (CPython 3.14's write buffer, io.DEFAULT_BUFFER_SIZE, 128 KiB: open() takes the larger of it and the file system's
# block size, which is smaller on common file systems)
_BUFFER = 131072
_NONE = 1 << 62


def _moved(src, dst):
    # (src and dst as _key, resolved by os.rename/replace before the move (dst None: os.remove/unlink, after it),
    # src/runtime/modules.ts: a file replaced at dst is gone as a removed one is, its writers bound to no path, as a
    # descriptor of an unlinked file; then the moved file's writers follow it to dst)
    if _live[0] > 0 and src != dst:
        if dst is not None:
            _moves.append((dst, None))
        _moves.append((src, dst))


def _size(p):
    # (the file's size, -1 when it is gone: an appender's early write then counts as lost with it)
    import os
    try:
        return os.stat(p).st_size
    except OSError:
        return -1


def _forget(f):
    key = getattr(f, "_key", None)
    group = _by_path.get(key)
    if group is not None:
        group.pop(id(f), None)
        if not group:
            del _by_path[key]


def _flush_path(file, under=False, _u=_unwritten, _p=_by_path):
    # (a file dropped without close() is closed at once by CPython's reference counting, so the next open() of its
    # path reads what it wrote: json.dump(x, open(p, "w")) then json.load(open(p)). Without reference counts, the
    # unwritten files of that path are written before it is opened again. A file still held and unflushed is written
    # too, where CPython's buffer would hold it back: the documented divergence, design/python-deviations.md)
    # (by the file each one writes, recorded when it was opened, so a relative name keeps its directory across a
    # chdir and two spellings of one file are one; _u and _p are the registries themselves, bound once: the compiled
    # open(F, M).write(S) site and os.remove and rename call this through the runtime before they touch F,
    # src/runtime/index.ts. A write that fails leaves the file unwritten, for a later open or the end of the program,
    # rather than dropping its data)
    # (written early (_early), each still owed to its own flush() or close() what CPython's buffer would hold: a
    # reopen for writing that truncated it in between loses nothing. Before os.remove, unlink, rename or replace,
    # under: every writer under F too, so a dropped file in a renamed directory reads back under its new name; the
    # writers then follow the file, _moved)
    if not _u or not isinstance(file, str):
        return
    k = _key(_norm(file))
    files = list(_p.get(k, {}).values())
    if under:
        prefix = k.rstrip("/") + "/"
        for path, group in list(_p.items()):
            if isinstance(path, str) and path.startswith(prefix):
                files.extend(group.values())
    for f in files:
        try:
            f._early()
        except Exception:
            pass


class _Mixin:
    def _setup(self, name, mode, append):
        self.name = name
        # (the path as opened, absolute: written there whatever the working directory is by then)
        self._path = _norm(name)
        # (the file it writes, for _flush_path: resolved once, at open, for a file that may be written; the moves made
        # before it, which it does not follow)
        self._writer = "r" not in mode or "+" in mode
        self._key = _key(self._path) if self._writer else self._path
        self._gen = len(_moves)
        if self._writer:
            _live[0] += 1
        self.mode = mode
        self._append = append
        self._dirty = False
        # (an appender written early: the bytes of its buffer written, and the size of the file just after)
        self._sent = 0
        self._mark = 0
        # (written early, and owed its own flush() or close(): _owed_data. CPython's buffer, _write: the bytes it holds
        # (_vpend) and the lowest position among them (_vlow, _NONE when it holds none); _olow, the lowest position
        # CPython has yet to write since the last early write: what it held then, and every position written since)
        self._owed = False
        self._vpend = 0
        self._vlow = _NONE
        self._olow = _NONE

    def _data(self):
        data = self.getvalue()
        if isinstance(data, str):
            data = data.encode(self.encoding, self.errors)
        return data

    def _follow(self):
        # (the moves made since it was opened, of its file or a directory above it: its path is where the file went,
        # as a descriptor's writes go, and a file made at the old name is not touched; None once its file is removed
        # or replaced, its writes going nowhere, as a descriptor's to an unlinked file)
        moves = _moves
        if self._gen == len(moves):
            return
        k = self._key
        for src, dst in moves[self._gen:]:
            if k is None:
                break
            if isinstance(k, str) and (k == src or k.startswith(src.rstrip("/") + "/")):
                k = None if dst is None else dst + k[len(src):]
        self._gen = len(moves)
        if k != self._key:
            group = _by_path.get(self._key)
            held = group is not None and id(self) in group
            _forget(self)
            self._key = self._path = k
            if held and k is not None:
                _by_path.setdefault(k, {})[id(self)] = self

    def _obytes(self):
        # (_olow as an offset in the data's bytes)
        v = self._olow
        if v == _NONE:
            return _NONE
        if v and self.encoding is not None:
            v = len(self.getvalue()[:v].encode(self.encoding, self.errors))
        return v

    def _vsync(self):
        # (CPython's seek and truncate write what its buffer holds)
        self._vpend = 0
        self._vlow = _NONE

    def _owed_data(self, data):
        # (what an owed writer writes at its flush or close, or another early write: from the lowest position CPython
        # has yet to write since the last early write (_olow), over the file as it is now, the bytes before and beyond
        # kept: another writer's truncation or data in between stays where CPython's had written before it; None when
        # there is none)
        v = self._obytes()
        if v >= len(data):
            return None
        try:
            cur = _fs.read(self._path)
        except Exception:
            cur = b""
        head = cur[:v]
        if len(head) < v:
            head = head + b"\0" * (v - len(head))
        return head + data[v:] + cur[len(data):]

    def _early(self):
        # (written before another open of its file, and owed to its own flush() or close() only: still dirty, so
        # they write again what CPython's buffer would still hold (_owed_data), but out of _unwritten and _by_path,
        # so neither a later open nor the end of the cell or program writes it over what another writer put there
        # since; a dropped file is never written again, as CPython's was closed when dropped. A write after this
        # registers it again. An appender writes only what it has not written yet)
        # (out of the registries only once written: a write that fails leaves it unwritten, for a later open or the
        # end of the program, as _flush_path says)
        self._follow()
        if self._dirty and self._path is not None:
            data = self._data()
            if self._append:
                _fs.write(self._path, data[self._sent:], True)
                self._sent = len(data)
                self._mark = _size(self._path)
            else:
                out = self._owed_data(data) if self._owed else data
                if out is not None:
                    _fs.write(self._path, out, False)
                self._owed = True
            self._olow = self._vlow
        _unwritten.pop(id(self), None)
        _forget(self)

    def flush(self):
        if self._dirty:
            self._follow()
            if self._path is not None:
                data = self._data()
                if self._append and self._sent:
                    # (truncated since its early write: what CPython's buffer still holds; else what is not written)
                    data = data[self._sent:] if _size(self._path) >= self._mark else data[min(self._obytes(), len(data)):]
                    if data:
                        _fs.write(self._path, data, True)
                elif self._owed:
                    out = self._owed_data(data)
                    if out is not None:
                        _fs.write(self._path, out, False)
                else:
                    _fs.write(self._path, data, self._append)
            if self._append:
                self._reset()
                self._sent = 0
            self._owed = False
            self._vsync()
            self._olow = _NONE
            self._dirty = False
        _unwritten.pop(id(self), None)
        _forget(self)

    def _write(self, s):
        self._follow()
        # (CPython 3.14's buffer, _BUFFER, counted in encoded bytes: a write of at least its size goes through with what
        # it held; one that does not fit writes what it held and is held itself. Measured against CPython 3.14.10:
        # test/file_dropped_cases.py, test/file_dropped_end_cases.py)
        pos = super().tell()
        n = len(s)
        if self.encoding is not None and not s.isascii():
            try:
                n = len(s.encode(self.encoding, self.errors))
            except Exception:
                pass
        if n >= _BUFFER:
            self._vsync()
        elif self._vpend + n > _BUFFER:
            self._vpend = n
            self._vlow = pos
        else:
            self._vpend += n
            self._vlow = min(self._vlow, pos)
        self._olow = min(self._olow, pos)
        if self._path is None:
            return super().write(s)
        self._dirty = True
        _unwritten[id(self)] = self
        _by_path.setdefault(self._key, {})[id(self)] = self
        return super().write(s)

    def close(self):
        if not self.closed:
            self.flush()
            if self._writer:
                _live[0] -= 1
                if not _live[0]:
                    del _moves[:]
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
        self._vsync()
        return super().seek(pos, whence)

    def tell(self):
        self._closed_check()
        return super().tell()

    def truncate(self, size=None):
        self._closed_check()
        self._vsync()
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
        self._vsync()
        return super().seek(pos, whence)

    def tell(self):
        self._closed_check(_PLAIN)
        return super().tell()

    def truncate(self, size=None):
        self._closed_check("truncate of closed file")
        self._vsync()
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
