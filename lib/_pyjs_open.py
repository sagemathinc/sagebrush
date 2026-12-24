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


# (each file's truncations, by _ident, as the sizes it was cut to: a writer opened before one shows only what the
# smallest left, _show)
_truncs = {}


# (bytes between the text index's points, _index)
_IDX_STEP = 2048


def _point(pts, b):
    # (the index's last point at or before offset b)
    lo, hi = 0, len(pts) - 1
    while lo < hi:
        mid = (lo + hi + 1) // 2
        if pts[mid][0] <= b:
            lo = mid
        else:
            hi = mid - 1
    return pts[lo]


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


def _enc(f, data):
    # (what a text handle's buffer encodes to in its file: for no text, nothing, where an encoding with a byte-order
    # mark would still give the mark, unless a write was made since the handle's last truncate: CPython's first write
    # writes the mark, even an empty one, and a truncate cuts it)
    if isinstance(data, str):
        data = data.encode(f.encoding, f.errors) if data or getattr(f, "_wcut", False) else b""
    return data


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
            data = _enc(f, f.getvalue())
            if lim is not None:
                data = data[:lim]
            _fs.write(f.name, data, False)
        except Exception:
            continue
        f._disk = cur = data
        f._shown = True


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
        # (the file's bytes as this handle read them, cut by its truncates since: the read-ahead's source until it
        # writes, _src)
        self._srcb = None
        self._crlf = None
        self._ahead = None
        self._nlnone = True
        self._nlempty = False
        self._src_disk = False
        self._b2c = 0.0
        self._wrote = False
        # (a binary appender's writes, in order, as O_APPEND puts them in the file, #14217; None for a text file or
        # another mode, which writes its buffer)
        self._pend = None

    def _reshow(self, n=None):
        # (a writer shown on its file (_show) that is then truncated: the file cut too, at once, as CPython's truncate
        # flushes and cuts it; else what was shown would outlive the cut. Only the file it opened, still at its name
        # (device and inode): a file renamed or replaced over that name since is not written. Whatever another writer
        # has written there since is overwritten, as CPython's flush-then-cut overwrites it from this writer's
        # position, and as this writer's own close() overwrites it anyway. With nothing unwritten (flushed since), the
        # flush writes nothing: the file itself is cut to n bytes, what another writer wrote there since kept)
        if not getattr(self, "_shown", False) or self._append or self._ino is None or _ident(self.name) != self._ino:
            return
        try:
            if self._dirty:
                data = _enc(self, self.getvalue())
            elif n is None:
                return
            else:
                cur = _fs.read(self.name)
                data = bytes(cur[:n]) + b"\0" * max(0, n - len(cur))
            _fs.write(self.name, data, False)
        except Exception:
            return
        self._disk = data
        self._srcb = None

    def flush(self):
        if self._dirty:
            if self._pend is not None:
                data = self._pending_bytes()
            elif self._append:
                # (a text appender: only what it has not written yet, _text_pending)
                data = self.getvalue()[self._tw:]
                if isinstance(data, str):
                    data = data.encode(self.encoding, self.errors)
            else:
                data = _enc(self, self.getvalue())
            _fs.write(self.name, data, self._append)
            self._disk = None if self._append else data
            # (the file is now what the buffer holds, as written: the buffer is the read-ahead's source)
            self._srcb = None
            if self._pend is not None:
                # (where O_APPEND left a binary appender: the file's end after its write)
                self._at = _size(self.name)
            if self._append:
                # (what it wrote is the file's now, a byte-order mark too: its emptied buffer encodes to nothing)
                self._reset()
                self._wcut = False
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
                self._pend.append(bytes(memoryview(s)))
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


_BUF_ENCODINGS = ("utf-8", "utf8", "utf-8-sig", "utf8-sig", "latin-1", "latin1", "iso-8859-1", "iso8859-1", "ascii",
                  "us-ascii", "cp1252", "windows-1252", "utf-16", "utf16", "utf-16-le", "utf-16le", "utf-16-be",
                  "utf-16be", "utf-32", "utf32", "utf-32-le", "utf-32le", "utf-32-be", "utf-32be")


class _BufIndex:
    # (a written buffer's text as its file holds it, kept up to date across writes: per _IDX_STEP characters, their
    # encoded length and the "\r\n" pairs ending in them, counted in the text itself: a slice of a large string that
    # is then counted or measured keeps the whole string alive in the runtime's position cache. A write or truncate marks only the steps it touched
    # (_Tracked), so a write between reads re-encodes one or two steps, not the buffer. Strict errors and the
    # encodings listed only: there each character encodes on its own and the file's bytes decode back to the text)
    def __init__(self, f):
        e = str(f.encoding).lower().replace("_", "-")
        self.key = (f.encoding, f.errors)
        self.rest = {"utf-8-sig": "utf-8", "utf8-sig": "utf-8", "utf-16": "utf-16-le", "utf16": "utf-16-le",
                     "utf-32": "utf-32-le", "utf32": "utf-32-le"}.get(e, f.encoding)
        self.mark = len("".encode(f.encoding))
        self.B, self.R = [], []
        self.dirty = set()
        self.text = None

    def note(self, lo, hi, cut):
        # (characters lo to hi changed; cut: the length changed, so every step from lo's is rebuilt)
        k = lo // _IDX_STEP
        if cut:
            del self.B[k:], self.R[k:]
        for j in range(k, min(len(self.B), hi // _IDX_STEP + 1)):
            self.dirty.add(j)
        self.text = None

    def refresh(self, f, text):
        # (the steps for text, the handle's value; False where the encoding can't hold it)
        if self.text is text:
            self.total = self.mark + self.cb[-1] if text or getattr(f, "_wcut", False) else 0
            return True
        S, rest = _IDX_STEP, self.rest
        try:
            for k in sorted(self.dirty):
                if k < len(self.B):
                    self.B[k] = len(text[k * S:(k + 1) * S].encode(rest))
                    self.R[k] = text.count("\r\n", max(0, k * S - 1), (k + 1) * S)
            self.dirty = set()
            k = len(self.B)
            while k * S < len(text):
                self.B.append(len(text[k * S:(k + 1) * S].encode(rest)))
                self.R.append(text.count("\r\n", max(0, k * S - 1), (k + 1) * S))
                k += 1
        except UnicodeError:
            return False
        cb, cr, a, r = [0], [0], 0, 0
        for x, y in zip(self.B, self.R):
            a += x
            r += y
            cb.append(a)
            cr.append(r)
        self.cb, self.cr = cb, cr
        self.total = self.mark + a if text or getattr(f, "_wcut", False) else 0
        self.text = text
        return True

    def pos_b(self, p):
        # (the file offset of buffer position p)
        text = self.text
        if p <= 0:
            return 0
        if p >= len(text):
            return self.total + (p - len(text))
        k = p // _IDX_STEP
        return self.mark + self.cb[k] + len(text[k * _IDX_STEP:p].encode(self.rest))

    def chars(self, f, b):
        # (as _chars(_enc(text), b): the characters decoded from the first b bytes, newlines translated, a final "\r"
        # held back)
        text = self.text
        if b >= self.total:
            return len(text) - (self.cr[-1] if f._nlnone else 0)
        x = b - self.mark
        if x <= 0:
            return 0
        cb = self.cb
        lo, hi = 0, len(cb) - 1
        while lo < hi:
            mid = (lo + hi + 1) // 2
            if cb[mid] <= x:
                lo = mid
            else:
                hi = mid - 1
        s = lo * _IDX_STEP
        # (the whole characters in the step's first bytes: "ignore" drops only a character the cut leaves unfinished)
        p = s + len(text[s:s + _IDX_STEP].encode(self.rest)[:x - cb[lo]].decode(self.rest, "ignore"))
        n = p
        if (f._nlnone or f._nlempty) and p and text[p - 1] == "\r":
            n -= 1
        if f._nlnone:
            n -= self.cr[lo] + text.count("\r\n", max(0, s - 1), p)
        return n


class _Tracked(io.StringIO):
    # (a text buffer whose changes its _BufIndex hears of)
    _bix = None

    def __init__(self, *a, **k):
        io.StringIO.__init__(self, *a, **k)
        self._bix = None

    def write(self, s):
        pos, old = self._pos, self._len
        r = io.StringIO.write(self, s)
        if self._bix is not None:
            lo = min(pos, old)
            self._bix.note(lo, max(self._pos, lo + 1), self._len != old or pos > old)
        return r

    def truncate(self, size=None):
        old = self._len
        r = io.StringIO.truncate(self, size)
        if self._bix is not None and self._len != old:
            self._bix.note(min(old, self._len), old, True)
        return r


class TextFile(_Mixin, _Tracked):
    # (a text file: closed first, then what the mode allows)
    def _readcheck(self):
        self._closed_check()
        if not self._r():
            raise io.UnsupportedOperation("not readable")
        if getattr(self, "_derr", None) is not None:
            raise self._derr

    # (_ahead: CPython's TextIOWrapper's read-ahead since the last seek or write, [bytes consumed from the file,
    # decoded characters not yet returned]; None before any. It reads max(8192, characters still needed) bytes at a time
    # (readline 8192), until it has the characters or the file ends, and truncate() with no size cuts at the bytes
    # consumed: a file of 8 KiB or less whole after any read, a larger one at its first 8192 bytes after read(1))
    def _src(self):
        # (the file's bytes as this handle knows them: what it read, or, once written or flushed, what it holds, its
        # buffer encoded; _src_disk: the former, whose newlines the buffer holds translated, where the latter holds
        # them as written)
        if not self._dirty and self._srcb is not None:
            self._src_disk = True
            return self._srcb
        self._src_disk = False
        # (the last encoding is kept while the buffer is the same text: a loop of readline() over a large buffer
        # encodes it once)
        text = self.getvalue()
        key = (self.encoding, self.errors, bool(getattr(self, "_wcut", False)))
        c = getattr(self, "_src_memo", None)
        if c is not None and c[0] is text and c[1] == key:
            return c[2]
        src = _enc(self, text)
        self._src_memo = (text, key, src)
        return src

    def _chars(self, src, b):
        # (the characters CPython has decoded from the first b bytes: newlines translated (it reads the file's bytes,
        # however they were written), a final "\r" held back until the next chunk says whether "\n" follows)
        data, final = bytes(src[:b]), b >= len(src)
        t = None
        if not final:
            # (a multibyte character cut by the chunk's end is decoded with the next chunk. utf-8-sig with its mark:
            # the bytes after it as utf-8, so an error's offset is the data's, not counted from after the mark)
            enc, body = self.encoding, data
            if str(enc).lower().replace("_", "-") in ("utf-8-sig", "utf8-sig") and data[:3] == b"\xef\xbb\xbf":
                enc, body = "utf-8", data[3:]
            for k in range(4):
                try:
                    t = body[:len(body) - k].decode(enc)
                    break
                except UnicodeDecodeError as e:
                    if e.end < len(body) - k:
                        break
                except LookupError:
                    break
        if t is None:
            # (all the bytes, with "replace": a mark is stripped once, as the decoder does)
            t = data.decode(self.encoding, "replace")
        # (newline=None and newline="" read universal newlines: a final "\r" waits for the next chunk; only None
        # translates "\r\n" to one character)
        if (self._nlnone or self._nlempty) and b < len(src) and t.endswith("\r"):
            t = t[:-1]
        if self._nlnone:
            return len(t) - t.count("\r\n")
        return len(t)

    def _piece(self, data, enc, final):
        # (_counter's decoding, as _chars decodes: a cut multibyte character waits for the next piece; anything else
        # raises)
        if final:
            return data.decode(enc), b""
        for k in range(4):
            if k > len(data):
                break
            try:
                return data[:len(data) - k].decode(enc), data[len(data) - k:]
            except UnicodeDecodeError as x:
                if x.end < len(data) - k:
                    raise
        raise ValueError("undecodable")

    def _stateless(self, src):
        # (the encoding's stateless form after its mark, and how a byte offset is a clean point (a character starts
        # there) for "replace" decoding, as _chars decodes past an undecodable byte; None for an encoding not listed)
        e = str(self.encoding).lower().replace("_", "-")
        if e in ("utf-8", "utf8", "utf-8-sig", "utf8-sig"):
            return "utf-8", "utf8"
        if e in ("utf-16-le", "utf-16le", "utf-16-be", "utf-16be"):
            return self.encoding, "u16" + ("be" if e.endswith("be") else "le")
        if e in ("utf-16", "utf16"):
            return ("utf-16-be", "u16be") if bytes(src[:2]) == b"\xfe\xff" else ("utf-16-le", "u16le")
        if e in ("utf-32-le", "utf-32le", "utf-32-be", "utf-32be"):
            return self.encoding, "u32"
        if e in ("utf-32", "utf32"):
            return ("utf-32-be" if bytes(src[:4]) == b"\x00\x00\xfe\xff" else "utf-32-le"), "u32"
        try:
            # (a single-byte encoding: every byte one character, any offset a clean point)
            if len(bytes(range(256)).decode(self.encoding, "replace")) == 256 and len("a".encode(self.encoding)) == 1:
                return self.encoding, "byte"
        except (LookupError, UnicodeError, TypeError):
            pass
        return None

    def _clean(self, src, kind, bom, y):
        # (a character starts at offset y, for "replace" decoding of src[:y] and src[y:] to join as of src)
        if y <= bom or y >= len(src):
            return True
        if kind == "utf8":
            return not 0x80 <= src[y] <= 0xBF
        if kind == "byte":
            return True
        unit = 4 if kind == "u32" else 2
        if (y - bom) % unit:
            return False
        if kind.startswith("u16"):
            hi = src[y + 1] if kind == "u16le" and y + 1 < len(src) else src[y]
            return not 0xDC <= hi <= 0xDF
        return True

    def _counter(self, src):
        # (_chars(src, b) for rising b, each byte decoded once: a chunked read-ahead over a large file stays linear.
        # Up to the first undecodable byte (g), pieces decode strictly as _chars does; past it _chars decodes the
        # prefix with "replace", which joins at clean points, so pieces decode with "replace" from one; a few bytes
        # around it go to _chars itself)
        f = self
        sl = self._stateless(src)
        if sl is None:
            return lambda b: f._chars(src, b)
        rest, kind = sl
        e = str(self.encoding).lower().replace("_", "-")
        head = bytes(src[:4])
        bom = 3 if e in ("utf-8-sig", "utf8-sig") and head[:3] == b"\xef\xbb\xbf" else \
            2 if e in ("utf-16", "utf16") and head[:2] in (b"\xff\xfe", b"\xfe\xff") else \
            4 if e in ("utf-32", "utf32") and head in (b"\xff\xfe\x00\x00", b"\x00\x00\xfe\xff") else 0
        piece = self._piece
        st = {"slow": False, "g": None, "r": None}
        sig = e in ("utf-8-sig", "utf8-sig") and bom == 3

        def start():
            st.update(b=3 if sig else 0, carry=b"", first=not sig, n=0, crlf=0, last="")
        start()

        def result(n, crlf, last, final):
            held = 1 if (f._nlnone or f._nlempty) and not final and last == "\r" else 0
            return n - held - (crlf if f._nlnone else 0)

        def rat(b):
            # (past the undecodable byte: "replace" pieces from a clean point, st["r"] = (offset, n, crlf, last))
            gs, ge = st["g"]
            s0 = ge + 4
            while s0 < len(src) and not f._clean(src, kind, bom, s0):
                s0 += 1
            if b <= s0:
                return f._chars(src, b)
            r = st["r"]
            if r is None or b < r[0]:
                t = bytes(src[:s0]).decode(f.encoding, "replace")
                r = (s0, len(t), t.count("\r\n"), t[-1:])
            cb = b
            while cb > r[0] and not f._clean(src, kind, bom, cb):
                cb -= 1
            if cb > r[0]:
                t = bytes(src[r[0]:cb]).decode(rest, "replace")
                if t:
                    r = (cb, r[1] + len(t), r[2] + t.count("\r\n") + (1 if r[3] == "\r" and t[0] == "\n" else 0), t[-1])
                else:
                    r = (cb, r[1], r[2], r[3])
            st["r"] = r
            t = bytes(src[r[0]:b]).decode(rest, "replace")
            n = r[1] + len(t)
            crlf = r[2] + t.count("\r\n") + (1 if r[3] == "\r" and t[:1] == "\n" else 0)
            return result(n, crlf, t[-1:] or r[3], b >= len(src))

        def at(b):
            if st["slow"] or (sig and b <= 3):
                return f._chars(src, b)
            m = getattr(f, "_idx_memo", None)
            ix = m[2] if m is not None and m[0] is src and m[1] == (f.encoding, f._nlnone, f._nlempty, _IDX_STEP) else None
            if ix and st["g"] is None and ix[3] is not None:
                st["g"] = ix[3]
            if st["g"] is not None:
                gs, ge = st["g"]
                if b > gs:
                    if b <= ge + 4:
                        return f._chars(src, b)
                    if ix:
                        b0, c0 = _point(ix[1], b)
                        if b0 > ge + 4 and (st["r"] is None or b < st["r"][0] or b0 > st["r"][0]):
                            st["r"] = (b0, c0, 0, "")
                    return rat(b)
            # (after a seek, from the index's nearest point at or before b, back or forward, not from the start)
            if ix:
                b0, c0 = _point(ix[1], b)
                if b0 > 0 and (st["g"] is None or b0 <= st["g"][0]) and (b < st["b"] or b0 > st["b"]):
                    st.update(b=b0, carry=b"", first=False, n=c0, crlf=0, last="")
            if b < st["b"]:
                start()
            final = b >= len(src)
            try:
                if st["first"]:
                    t, carry = piece(bytes(src[:b]), f.encoding, final)
                    st["n"], st["crlf"], st["last"] = 0, 0, ""
                    st["first"] = b - len(carry) < 4 and not final
                else:
                    t, carry = piece(st["carry"] + bytes(src[st["b"]:b]), rest, final)
            except LookupError:
                st["slow"] = True
                return f._chars(src, b)
            except (UnicodeError, ValueError):
                # (the first undecodable byte: found by a strict decode from the last piece's start)
                base = st["b"] - len(st["carry"])
                # (from the piece's start after the mark, else the whole file with its encoding, mark and all: the
                # error's offsets are then the file's)
                past = base >= bom and not st["first"]
                off = base if past else 0
                try:
                    bytes(src[off:]).decode(rest if past else f.encoding)
                    st["slow"] = True
                    return f._chars(src, b)
                except UnicodeDecodeError as x:
                    st["g"] = (off + x.start, off + x.end)
                except Exception:
                    st["slow"] = True
                    return f._chars(src, b)
                return at(b)
            if t:
                st["crlf"] += t.count("\r\n") + (1 if st["last"] == "\r" and t[0] == "\n" else 0)
                st["n"] += len(t)
                st["last"] = t[-1]
            st["b"], st["carry"] = b, carry
            return result(st["n"], st["crlf"], st["last"], final)
        at.st, at.rest, at.kind, at.bom = st, rest, kind, bom
        return at

    def _index(self, src):
        # (an index of where characters are in src, built once per source with the counter: the character count at
        # clean points (no cut character, no "\r" held back) every _IDX_STEP bytes; None where the counter can't)
        key = (self.encoding, self._nlnone, self._nlempty, _IDX_STEP)
        m = getattr(self, "_idx_memo", None)
        if m is not None and m[0] is src and m[1] == key:
            return m[2]
        at = self._counter(src)
        ix = None
        if hasattr(at, "st"):
            # (the first point after a byte-order mark: from there the stateless encoding counts as _chars does)
            e = str(self.encoding).lower().replace("_", "-")
            head = bytes(src[:3])
            head = bytes(src[:4])
            bom = 3 if e in ("utf-8-sig", "utf8-sig") and head[:3] == b"\xef\xbb\xbf" else \
                2 if e in ("utf-16", "utf16") and head[:2] in (b"\xff\xfe", b"\xfe\xff") else \
                4 if e in ("utf-32", "utf32") and head in (b"\xff\xfe\x00\x00", b"\x00\x00\xfe\xff") else 0
            pts = [(bom, 0)] if bom <= len(src) else [(0, 0)]
            b = _IDX_STEP
            while b < len(src):
                n = at(b)
                st = at.st
                if st["slow"]:
                    break
                g = st["g"]
                if g is None or b <= g[0]:
                    clean = not st["carry"] and st["last"] != "\r"
                elif b > g[1] + 4:
                    # (past the undecodable byte: a point the "replace" pieces stopped at, no "\r" held back)
                    r = st["r"]
                    clean = r is not None and r[0] == b and r[3] != "\r"
                else:
                    clean = False
                if clean:
                    pts.append((b, n))
                b += _IDX_STEP
            else:
                total = at(len(src))
                if not at.st["slow"]:
                    ix = (total, pts, at.rest, at.st["g"])
        self._idx_memo = (src, key, ix)
        return ix

    def _byte_at(self, src, c):
        # (the byte offset of character position c: the fewest bytes decoding to c characters; past the end, beyond it.
        # The start is offset 0 without decoding anything. With the index, only one step of the file is searched)
        if c <= 0:
            return 0
        ix = self._index(src)
        if ix is not None:
            total, pts, rest, g = ix
            if c >= total:
                return len(src) + (c - total)
            lo, hi = 0, len(pts) - 1
            while lo < hi:
                mid = (lo + hi + 1) // 2
                if pts[mid][1] < c:
                    lo = mid
                else:
                    hi = mid - 1
            b0, c0 = pts[lo]
            b1 = pts[lo + 1][0] if lo + 1 < len(pts) else len(src)

            def ch(b):
                if b <= b0:
                    return self._chars(src, b)
                final = b >= len(src)
                if g is not None and b > g[0]:
                    # (past the undecodable byte: "replace" from a point past it, as _chars decodes there; a step
                    # that holds it goes to _chars)
                    if b0 <= g[1] + 4:
                        return self._chars(src, b)
                    t = bytes(src[b0:b]).decode(rest, "replace")
                    held = 1 if (self._nlnone or self._nlempty) and not final and t.endswith("\r") else 0
                    return c0 + len(t) - held - (t.count("\r\n") if self._nlnone else 0)
                try:
                    t, carry = self._piece(bytes(src[b0:b]), rest, final)
                except Exception:
                    return self._chars(src, b)
                held = 1 if (self._nlnone or self._nlempty) and not final and t.endswith("\r") else 0
                return c0 + len(t) - held - (t.count("\r\n") if self._nlnone else 0)
            lo, hi = b0 + 1, b1
            while lo < hi:
                mid = (lo + hi) // 2
                if ch(mid) >= c:
                    hi = mid
                else:
                    lo = mid + 1
            return lo
        total = self._chars(src, len(src))
        if c >= total:
            return len(src) + (c - total)
        lo, hi = 0, len(src)
        while lo < hi:
            mid = (lo + hi) // 2
            if self._chars(src, mid) >= c:
                hi = mid
            else:
                lo = mid + 1
        return lo

    def _pos_b(self, src, p):
        # (the file offset of buffer position p: CPython's characters for read bytes, the buffer's encoding for written)
        if self._src_disk:
            return self._byte_at(src, p)
        # (the file's start is offset 0, a byte-order mark after it: a prefix of no text is no bytes)
        if p <= 0:
            return 0
        text = self.getvalue()
        if p >= len(text):
            # (src is the buffer encoded, _src: its length, not the text encoded again)
            return len(src) + (p - len(text))
        cum = self._text_index(text)
        if cum is None:
            return len(_enc(self, text[:p]))
        k = p // _IDX_STEP
        rest = cum[0]
        return cum[1][k] + len(text[k * _IDX_STEP:p].encode(rest, self.errors))

    def _text_index(self, text):
        # (the encoded length of the buffer's text at every _IDX_STEP characters, built once per text: a position's
        # file offset is then one step encoded. Point k is the bytes of text[:k * step], the mark counted for any
        # text; None for an encoding not listed, or text it can't hold)
        key = (self.encoding, self.errors, _IDX_STEP)
        m = getattr(self, "_tidx_memo", None)
        if m is not None and m[0] is text and m[1] == key:
            return m[2]
        e = str(self.encoding).lower().replace("_", "-")
        rest = {"utf-8-sig": "utf-8", "utf8-sig": "utf-8", "utf-16": "utf-16-le", "utf16": "utf-16-le",
                "utf-32": "utf-32-le", "utf32": "utf-32-le"}.get(e, self.encoding)
        cum = None
        if text and e in ("utf-8", "utf8", "utf-8-sig", "utf8-sig", "latin-1", "latin1", "iso-8859-1", "iso8859-1",
                          "ascii", "us-ascii", "cp1252", "windows-1252", "utf-16", "utf16", "utf-16-le", "utf-16le",
                          "utf-16-be", "utf-16be", "utf-32", "utf32", "utf-32-le", "utf-32le", "utf-32-be",
                          "utf-32be"):
            try:
                total = len(text[:1].encode(self.encoding, self.errors)) - len(text[:1].encode(rest, self.errors))
                pts = [total]
                for i in range(0, len(text), _IDX_STEP):
                    total += len(text[i:i + _IDX_STEP].encode(rest, self.errors))
                    pts.append(total)
                cum = (rest, pts)
            except (UnicodeError, LookupError):
                cum = None
        self._tidx_memo = (text, key, cum)
        return cum

    def _buf_at(self, src, n):
        # (the buffer position of file offset n, within the file)
        if self._src_disk:
            return self._chars(src, n)
        return len(bytes(src[:n]).decode(self.encoding, "ignore"))

    def _ahead_off(self, src):
        # (a file the counter cannot count piece by piece (an encoding not listed, or a byte it cannot decode) keeps
        # no read-ahead, as master: each read would decode the file from its start. A truncate() then cuts at the
        # text's position)
        if self._src_disk and (getattr(self, "_off_src", None) is src or self._index(src) is None):
            self._off_src = src
            self._ahead = None
            return True
        return False

    def _bufix(self):
        # (a written buffer's _BufIndex, up to date; None where it doesn't apply)
        if self.errors != "strict" or str(self.encoding).lower().replace("_", "-") not in _BUF_ENCODINGS:
            return None
        bx = self._bix
        if bx is None or bx.key != (self.encoding, self.errors):
            bx = self._bix = _BufIndex(self)
        if not bx.refresh(self, self.getvalue()):
            self._bix = None
            return None
        return bx

    def _end(self):
        # (the source's length, a buffer position's file offset, and its count of characters at a file offset (None:
        # the counter over the source's bytes); None for a file without read-ahead, _ahead_off. A written buffer's
        # come from its _BufIndex, without encoding it)
        if self._dirty or self._srcb is None:
            bx = self._bufix()
            if bx is not None:
                self._src_disk = False
                return bx.total, bx.pos_b, lambda b: bx.chars(self, b)
        src = self._src()
        if self._ahead_off(src):
            return None
        return len(src), lambda p: self._pos_b(src, p), None

    def _at_pos(self):
        # (a read at or past the end consumed nothing: the read-ahead reaches at least the position the seek gave)
        end = self._end()
        if end is None:
            self._ahead = None
        else:
            self._ahead = [max(self._ahead[0], end[1](super().tell())), 0]

    def _read_ahead(self, got, chunk=None, want=None, start=None, need=None):
        # (got characters were returned: CPython's chunked reads to deliver them, counted as CPython reads them, newlines
        # translated. An appender's reads give start, where the read began, and need, the characters CPython's own read
        # returned there, _cpy_read)
        end = self._end()
        if end is None:
            return
        n_src, pos_b, chars = end
        p = super().tell()
        st = self._ahead or [pos_b(p - got if start is None else start), 0]
        if need is not None:
            pass
        elif not self._src_disk and self._nlnone:
            # (written text reads back here as written, where CPython's read translates it: read(size) asks for size
            # characters as CPython reads them; a line, for its own)
            # (counted in the text, not a slice of it: _BufIndex)
            text = self.getvalue()
            a = max(0, min(p - got, len(text)))
            b = max(a, min(p, len(text)))
            need = want if want is not None and text.find("\r", a, b) >= 0 else (b - a) - text.count("\r\n", a, b)
        else:
            need = got
        take = min(st[1], need)
        need -= take
        st[1] -= take
        if chars is None and need > 0 and st[0] < n_src:
            src = self._src()
            # (the index the counter resumes from after a seek)
            self._index(src)
            # (one counter per source, kept: reading on continues from where the last read-ahead stopped)
            c = getattr(self, "_chars_memo", None)
            if c is None or c[0] is not src or c[1] != (self.encoding, self._nlnone, self._nlempty):
                c = (src, (self.encoding, self._nlnone, self._nlempty), self._counter(src))
                self._chars_memo = c
            chars = c[2]
        while need > 0 and st[0] < n_src:
            prev = st[0]
            # (CPython's chunk: max(8192, the characters still needed scaled by the last chunk's bytes per character))
            st[0] = min(n_src, prev + (chunk or max(8192, int(max(1.0, self._b2c) * need))))
            before = chars(prev)
            new = chars(st[0]) - before
            self._b2c = (st[0] - prev) / new if new > 0 else 0.0
            take = min(new, need)
            need -= take
            st[1] += new - take
        self._ahead = st

    def read(self, size=-1):
        self._readcheck()
        self._text_pending()
        cpy = self._cpy_read(size, False) if self._cpy_on() and size is not None and size >= 0 else None
        if self._cpy_on():
            self._rd = True
        r = super().read(size)
        if not self._w():
            # (a handle that cannot write never truncates: no read-ahead to keep)
            return r
        if size is None or size < 0:
            # (to the end: everything consumed, or the position if a seek put it past the end)
            end = self._end()
            if end is not None:
                self._ahead = [max(end[0], end[1](super().tell())), 0]
        elif size:
            if cpy is not None:
                self._read_ahead(len(r), None, size, cpy[0], cpy[1])
            else:
                self._read_ahead(len(r), None, size)
            if (len(r) if cpy is None else cpy[1]) < size:
                # (short of size, the read reached the end: CPython's last chunk read nothing, so its bytes per character
                # is 0 and the next read's first chunk is the smallest, 8192 bytes)
                self._b2c = 0.0
            if not r and self._ahead is not None:
                # (at or past the end: the read consumed nothing; the position is where the seek put it)
                self._at_pos()
        return r

    def readline(self, size=-1):
        self._readcheck()
        self._text_pending()
        cpy = self._cpy_read(size, True) if self._cpy_on() else None
        if self._cpy_on():
            self._rd = True
        r = super().readline(size)
        if not self._w():
            return r
        if cpy is not None:
            self._read_ahead(len(r), 8192, None, cpy[0], cpy[1])
            ended, n = cpy[2], cpy[1]
        else:
            self._read_ahead(len(r), 8192)
            ended, n = r.endswith(("\n", "\r")), len(r)
        if not ended and (size is None or size < 0 or n < size):
            # (a line without its end, not cut by size, reached the end of the file: as a short read)
            self._b2c = 0.0
        if not r and self._ahead is not None:
            self._at_pos()
        return r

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

    def readlines(self, hint=None):
        # (a hint counts the buffer's lines, not CPython's: with a "\r" in the text they part, so this appender
        # cuts nothing from here, never less than CPython; a closed file reads no text: the base readlines raises,
        # the hint's error first, then CPython's closed-file one)
        if not self.closed and self._cpy_on() and "\r" in self.getvalue():
            self._inexact = True
        return super().readlines(hint)

    def write(self, s):
        # (the argument first, as CPython's TextIOWrapper)
        if not isinstance(s, str):
            raise TypeError("write() argument must be str, not %s" % ("None" if s is None else type(s).__name__))
        self._closed_check()
        if not self._w():
            raise io.UnsupportedOperation("not writable")
        self._ahead = None
        self._rp = None
        # (an empty write moves nothing, an appender's neither)
        self._wcut = True
        if s:
            self._wrote = True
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
        self._ahead = None
        self._wrote = False
        self._rp = None
        if getattr(self, "_rd", False) and self._cpy_on() and "\r" in self.getvalue():
            # (a seek after reads of a text holding a "\r": CPython's position, the one tell() gave or its decoder
            # state after reading, is not the buffer's, so where its later reads stop is not followed exactly; from
            # here this appender cuts nothing, never less than CPython)
            self._inexact = True
        self._rd = False
        return super().seek(pos, whence)

    def tell(self):
        self._closed_check()
        self._text_pending()
        return super().tell()

    def truncate(self, size=None):
        self._closed_check()
        # (CPython's truncate cuts the file itself to size, or to the position: an older unclosed writer's data, written
        # when it was dropped, is cut to it. Recorded once the truncate is done, so a refused size cuts nothing; and
        # with no size, only when the position is the file's bytes: past a "\r\n" read as "\n" the text holds fewer
        # characters than the file has bytes, so its position would cut too much)
        n = size
        pos = super().tell()
        if size is None and self._ahead is not None and self._append and not self._whole():
            # (an appender after a read, of a file that held something before it: its buffer holds only what it
            # appends, not the file, so where CPython's
            # read-ahead stopped is not known here; nothing is cut (CPython's read-ahead reaches at least as far as
            # what it read), #14313/#14316)
            # (after a write since its last seek it is then at the end of what it holds, as CPython's appender is
            # after a write, O_APPEND: a later read reads nothing; with none, where it read to)
            # (the read-ahead is kept, so a second truncate() cuts nothing either and returns the same, as CPython's
            # leaves its file position and decoded text; cleared, the next one would cut the buffer at its position)
            if self._wrote:
                super().seek(len(self.getvalue()))
            return len(_enc(self, self.getvalue()))
        # (anything else cuts: a byte-order mark written before goes with it, _enc)
        self._wcut = False
        cpos = None
        if size is not None and not self._append:
            # (a size is a position as this handle's tell() gives it, its buffer's characters: the buffer is cut there,
            # and the file where those characters end, zero bytes added past it; so truncate(tell()) cuts nothing
            # written before)
            try:
                cpos = size.__index__()
            except AttributeError:
                return super().truncate(size)
            if cpos < 0:
                return super().truncate(size)
        if (size is None and self._ahead is not None) or cpos is not None:
            # (after a read: at the bytes the read-ahead consumed, _read_ahead, cut in the buffer where those bytes end;
            # past the end, zero bytes are added)
            src = self._src()
            text = self.getvalue()
            if cpos is not None:
                if cpos <= len(text):
                    c, n = cpos, self._pos_b(src, cpos)
                else:
                    # (past the text's end a size is the file's length, as CPython's: zero bytes only past the file's
                    # bytes, so truncate(len(text.encode())) after a rewrite adds nothing)
                    n = max(len(src), cpos)
                    e = str(self.encoding).lower().replace("_", "-")
                    w = 4 if e.startswith(("utf-32", "utf32")) else 2 if e.startswith(("utf-16", "utf16")) else 1
                    c = len(text) + (n - len(src)) // w
            else:
                n = self._ahead[0]
                c = self._buf_at(src, n) if n <= len(src) else len(text) + (n - len(src))
                if self._append and n <= len(src) and self._pos_b(src, c) != n:
                    # (CPython's cut falls inside a character: the buffer holds whole characters, so cutting there
                    # would keep less than CPython's file; this appender cuts nothing, never less than CPython)
                    if self._wrote:
                        super().seek(len(text))
                    return len(_enc(self, text))
            p = super().tell()
            if c <= len(text):
                super().truncate(c)
                if self._append:
                    # (what the appender already wrote, _text_pending, is cut in the file too)
                    self._append_cut(text)
            else:
                super().seek(len(text))
                super().write("\0" * (c - len(text)))
                super().seek(p)
            if cpos is not None:
                self._ahead = None
            # (with no size the read-ahead stays: CPython's truncate leaves the file position and what it has decoded,
            # so a second truncate() cuts at the same place, not at the text's position)
            self._cut_src(n)
            if _unwritten and self._ino is not None:
                _cut(self._ino, n)
                self._trunc = len(_truncs[self._ino])
            self._reshow(n)
            return cpos if cpos is not None else n
        if n is None and (self._crlf is None or pos <= self._crlf):
            n = len(_enc(self, self.getvalue()[:pos]))
        # (no early write here: CPython's truncate cuts the file itself, which this buffer's cut stands in for until it
        # is written, #14252. A text appender's cut into what it already wrote is made in the file too, when nothing
        # else has written to it since (its size is still what this appender's last write left))
        old = self.getvalue() if self._append else None
        r = super().truncate(size)
        if self._append:
            self._append_cut(old)
        self._ahead = None
        self._cut_src(n)
        if _unwritten and self._ino is not None and n is not None:
            _cut(self._ino, n)
            self._trunc = len(_truncs[self._ino])
        self._reshow(n)
        return r

    def _whole(self):
        # (an appender whose buffer is its whole file: the file it opened, still at its name, still empty, nothing
        # flushed; CPython's read-ahead then reads what the buffer holds)
        try:
            # (and no write since its last seek: CPython's appender writes at the end, where this buffer wrote at its
            # position, so after one the buffer is not the file)
            # (the file then holds nothing, or only what this appender wrote early, _text_pending)
            if self._wrote or self.getvalue() == "" or self._ino is None or _ident(self.name) != self._ino:
                return False
            if getattr(self, "_inexact", False):
                return False
            # (nothing written early is no bytes, not an encoded empty text: a utf-16, utf-32 or utf-8-sig encoder
            # gives a byte-order mark for "", and _text_pending never writes for those encodings)
            w = self.getvalue()[:self._tw]
            return _fs.read(self.name) == (w.encode(self.encoding, self.errors) if w else b"")
        except Exception:
            return False

    def _cut_src(self, n):
        # (the read bytes cut as the file is: to n bytes, zero-extended; not known (n None), the buffer is the source)
        if self._srcb is not None:
            self._srcb = None if n is None else bytes(self._srcb[:n]) + b"\0" * max(0, n - len(self._srcb))

    def _append_cut(self, old):
        # (a text appender's cut into what it already wrote, _text_pending: made in the file too, when nothing else has
        # written to it since (its size is still what this appender's last write left); old is the buffer before the cut)
        cut = len(self.getvalue())
        if cut < self._tw and self._tw_end is not None and self._same_text():
            written = len(old[:self._tw].encode(self.encoding, self.errors))
            keep = len(old[:cut].encode(self.encoding, self.errors))
            if _size(self.name) == self._tw_end:
                data = _fs.read(self.name)
                m = self._tw_end - (written - keep)
                _fs.write(self.name, data[:m], False)
                self._tw_end = m
        self._tw = min(self._tw, cut)

    def _cpy_on(self):
        # (an appender under newline=None: its reads return its buffer's "\r\n" and "\r" as written, where CPython's
        # translate them, #16886; what CPython's own reads return is followed beside them, _cpy_read, for the read-ahead)
        return self._append and self._nlnone

    def _cpy_read(self, size, line):
        # (what CPython's read(size) or readline(size) returns here, newlines translated, from where CPython's last read
        # stopped (_rp, the buffer's position at the last seek or write): (where it began, its length, whether a line
        # ended); _rp moves past it)
        text = self.getvalue()
        i = self._rp if getattr(self, "_rp", None) is not None else super().tell()
        start, L = i, len(text)
        lim = -1 if size is None or size < 0 else size
        n, ended = 0, False
        if line:
            r, nl = text.find("\r", i), text.find("\n", i)
            j = min(x for x in (r, nl, L) if x >= 0)
            if lim >= 0 and j - i >= lim:
                n, i = lim, i + lim
            else:
                n, i = j - i, j
                if j < L:
                    n += 1
                    ended = True
                    i = j + (2 if text.startswith("\r\n", j) else 1)
        else:
            while (lim < 0 or n < lim) and i < L:
                room = L if lim < 0 else min(L, i + (lim - n))
                j = text.find("\r", i, room)
                if j < 0:
                    n += room - i
                    i = room
                    continue
                n += j - i
                i = j + (2 if text.startswith("\r\n", j) else 1)
                n += 1
        self._rp = i
        return start, n, ended

    def _same_text(self):
        fid = _fileid(self.name)
        return fid is not None and fid == self._fid

    def flush(self):
        self._closed_check()
        _Mixin.flush(self)

    def __init__(self, name, mode, initial, append, encoding, errors):
        _Tracked.__init__(self, initial)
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
        _Tracked.__init__(self, "")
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
        n = size if size is not None else super().tell()
        if self._pend is None or not self._whole or not self._same():
            # (a file renamed, replaced or removed since: CPython cuts the file it opened, no longer at this name, so
            # the name's file is left alone; the buffer is cut)
            r = super().truncate(size)
        else:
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
        if _unwritten and self._ino is not None:
            _cut(self._ino, n)
            self._trunc = len(_truncs[self._ino])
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
    # (opened for reading: an unclosed file that would write it shows what it holds first, _show; open(f, "w").write(s)
    # with plain operands writes and closes at once, src/emit.ts's fileOnceCall)
    if "r" in mode and "+" not in mode:
        _show(file)
    if "x" in mode and _fs.exists_for_create(file):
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
        if append:
            # (an appender opens at the file's end, as CPython's)
            f._at = _size(file)
            f._fid = _fileid(file)
        return f
    # (for a reader, bytes the encoding cannot decode raise at its first read, as CPython's, not at the open)
    derr = None
    try:
        text = data.decode(encoding or "utf-8", errors or "strict")
    except UnicodeDecodeError as e:
        # (a reader only: a handle that can write would write its buffer back over the bytes it could not hold)
        if "+" in mode or "r" not in mode:
            raise
        text, derr = "", e
    # (where the first "\r\n" read as "\n" is: past it, the buffer's positions are not the file's bytes, _show's cuts.
    # Before it the text is as long as the file, a lone "\r" being read as one "\n")
    crlf = text.find("\r\n") if newline is None else -1
    if newline is None:
        text = text.replace("\r\n", "\n").replace("\r", "\n")
    f = TextFile(file, mode, text, append, encoding, errors)
    f._disk = f._srcb = data
    f._derr = derr
    f._crlf = crlf if crlf >= 0 else None
    f._nlnone = newline is None
    f._nlempty = newline == ""
    f._trunc = len(_truncs.get(f._ino, ()))
    if append:
        f._fid = _fileid(file)
    if newline == "" or newline == "\r" or newline == "\r\n":
        # (a line ends at newline, or for "" at any of "\r\n", "\r" and "\n")
        f._readnl = newline
    return f
