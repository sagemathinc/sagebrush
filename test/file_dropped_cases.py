# A file dropped without close() is closed at once by CPython's reference counting, so reading its path back in the
# same run sees what it wrote (#13676). Sagebrush's unclosed writers of a file show what they hold before it is opened
# to read, update or append (lib/_pyjs_open.py _show). test/file-dropped.test.ts; the .out is CPython 3.14.10's.
import hashlib, json, os, tempfile
d = tempfile.mkdtemp()
P = lambda n: os.path.join(d, n)
def show(label, f):
    try: print(label, repr(f()))
    except Exception as e: print(label, type(e).__name__, e)

# json.dump into a temporary file object, then json.load
json.dump({"a": 1, "b": [2, 3]}, open(P("t.json"), "w"))
show("json round trip", lambda: json.load(open(P("t.json"))))
# a named file deleted without close
f = open(P("u.txt"), "w"); f.write("x"); del f
show("del then read", lambda: open(P("u.txt")).read())
# a name rebound to another file
f = open(P("v.txt"), "w"); f.write("first"); f = open(P("w.txt"), "w"); f.write("second"); f = None
show("rebound then read", lambda: (open(P("v.txt")).read(), open(P("w.txt")).read()))
# a function's local file, never closed
def save(p, s):
    g = open(p, "w")
    g.write(s)
save(P("fn.txt"), "from a function")
show("function local then read", lambda: open(P("fn.txt")).read())
# binary, and a relative spelling of the same path
open(P("b.bin"), "wb").write(b"\x00\x01"); show("binary", lambda: open(P("b.bin"), "rb").read())
cwd = os.getcwd(); os.chdir(d)
m = open("rel.txt", "w"); m.write("rel"); m = None
show("relative and absolute spelling", lambda: open(os.path.join(d, "rel.txt")).read())
os.chdir(cwd)
# a loop writing one file per item, never closed
for i in range(3):
    q = open(P("loop%d.txt" % i), "w"); q.write(str(i) * 3)
q = None
show("loop files", lambda: [open(P("loop%d.txt" % i)).read() for i in range(3)])
# a dropped writer whose file is removed: nothing made again by a read
p = P("gone.txt")
w = open(p, "w"); w.write("data"); w = None
os.remove(p)
show("dropped writer then os.remove", lambda: (os.path.exists(p), sorted(n for n in os.listdir(d) if n == "gone.txt")))
def reopen_removed():
    try:
        return open(p).read()
    except FileNotFoundError as e:
        return type(e).__name__
show("reopened after os.remove", reopen_removed)
# a pathlib.Path reads back too, through read_text and open(Path)
import pathlib
p = P("path.json")
json.dump({"p": 1}, open(p, "w"))
show("Path.read_text after a dropped writer", lambda: pathlib.Path(p).read_text())
json.dump({"p": 2}, open(pathlib.Path(p), "w"))
show("open(Path) after a dropped Path writer", lambda: json.load(open(pathlib.Path(p))))
# a dropped writer, then a write statement to its file: the newer data is what a read sees
p = P("newer.txt")
w = open(p, "w"); w.write("older"); w = None
open(p, "w").write("newer")
show("dropped writer, then a write statement, then read", lambda: open(p).read())
# a dropped writer's file replaced by an empty one: the replacement is what a read sees
p = P("replaced.txt")
w = open(p, "w"); w.write("AAA"); w = None
open(P("empty.txt"), "w").close()
os.replace(P("empty.txt"), p)
show("dropped writer's file replaced by an empty file, then read", lambda: open(p).read())
# two dropped writers of one file in turn: the later one is what a read sees
p = P("twice.json")
json.dump(1, open(p, "w")); json.dump(2, open(p, "w"))
show("two dropped json writers, then load", lambda: json.load(open(p)))
# a dropped writer, then an empty write open of its file: the empty file is what a read sees
p = P("emptied.txt")
f = open(p, "w"); f.write("old"); del f
open(p, "w").close()
show("dropped writer, then an emptying open, then read", lambda: open(p).read())
# a dropped writer, then an empty write statement to its file: the empty file is what a read sees
p = P("emptied2.json")
json.dump(2, open(p, "w"))
open(p, "w").write("")
show("dropped writer, then an empty write statement, then read", lambda: open(p).read())
# a dropped writer, then another handle truncates the file: the truncated file is what a read sees
p = P("cut.txt")
w = open(p, "w"); w.write("old"); w = None
t = open(p, "r+"); t.truncate(0)
show("dropped writer, then a truncate() by another handle, then read", lambda: open(p).read())
t.close()
# an append open makes its file at once: a read of the path finds it, empty until something is written (#14113)
p = P("appended.txt")
ap = open(p, "a")
show("append open, then read", lambda: open(p).read())
ap.write("held"); ap.close()
show("append open closed, then read", lambda: open(p).read())
# a dropped binary writer, then a binary handle truncates the file: the truncated file is what a read sees
p = P("cutb.bin")
a = open(p, "wb"); a.write(b"old"); a = None
t = open(p, "rb+"); t.truncate(0); t.close()
show("dropped binary writer, then a binary truncate(), then read", lambda: open(p, "rb").read())
# a dropped writer, then another handle truncates the file to a size: what is left of it is what a read sees
p = P("cut3.txt")
print("abc", file=open(p, "w"))
with open(p, "r+") as t:
    t.truncate(3)
show("dropped print writer, then truncate(3), then readlines", lambda: open(p).readlines())
p = P("cut3.bin")
a = open(p, "wb"); a.write(b"abcdef"); a = None
t = open(p, "rb+"); t.truncate(4); t.close()
show("dropped binary writer, then truncate(4), then read", lambda: open(p, "rb").read())
p = P("cut42.bin")
a = open(p, "wb"); a.write(b"abcdef"); a = None
t = open(p, "rb+"); t.truncate(4); t.truncate(2); t.close()
show("dropped binary writer, then truncate(4) and truncate(2), then read", lambda: open(p, "rb").read())
# a truncate() at the end of a CRLF text file, and a refused truncate(-1): nothing is cut
for text, size in (("a\r\nb\r\nend", None), ("abc", -1)):
    p = P("cr%s" % (size,))
    print(text, end="", file=open(p, "w"))
    open(p).close()
    with open(p, "r+") as t:
        t.seek(0, 2)
        try:
            t.truncate(size)
        except (OSError, ValueError):
            pass
    open(p).close()
    show("truncate(%s) at the end after a dropped writer, then read" % (size,), lambda: open(p, "rb").read())
p = P("crb")
a = open(p, "wb"); a.write(b"abc"); a = None
open(p, "rb").close()
with open(p, "rb+") as t:
    try:
        t.truncate(-1)
    except (OSError, ValueError):
        pass
open(p, "rb").close()
show("binary truncate(-1) refused after a dropped writer, then read", lambda: open(p, "rb").read())
# a truncate() before the first CRLF of a dropped CRLF writer's file (and after a lone "\r"): cut there
for text in ("first\r\nsecond", "a\rb\r\nc"):
    p = P("crpre%d" % len(text))
    print(text, end="", file=open(p, "w"))
    first = open(p).readline().strip()
    with open(p, "r+") as t:
        t.seek(len(first) if "\r\n" in text[:len(first) + 2] else 3)
        print(t.truncate())
    show("truncate() before the first CRLF after a dropped writer, then read", lambda: open(p, "rb").read())
# a partial text read, then truncate() with no size: CPython's read-ahead buffer is at the end, so nothing is cut,
# after a dropped writer or not
for how in ("read(5)", "read(2)", "readline()", "plain read(5)"):
    p = P("ra%d" % len(how))
    if how.startswith("plain"):
        with open(p, "w") as w:
            w.write("first\r\nsecond")
    else:
        print("first\r\nsecond", end="", file=open(p, "w"))
        open(p).close()
    with open(p, "r+") as t:
        got = t.read(5) if "5" in how else t.read(2) if "2" in how else t.readline()
        print(repr(got), t.truncate())
    show("%s, then truncate(), then read" % how, lambda: open(p, "rb").read())
# truncate() with no size after a text read cuts where CPython's read-ahead stopped: max(8192, characters still
# needed) bytes at a time (readline 8192), until it has them or the file ends; read(0) reads nothing; a seek starts
# over; past the end the file grows. Files at and around 8 KiB and larger, CRLF and UTF-8
def ahead(data, ops, mode="r+"):
    p = P("ra")
    with open(p, "wb") as w:
        w.write(data)
    f = open(p, mode) if mode != "w+" else None
    if f is None:
        f = open(p, "w+")
        f.write(data.decode())
        f.seek(0)
    got = []
    for op in ops:
        if op == "L":
            got.append(len(f.readline()))
        elif op == "A":
            got.append(len(f.read()))
        elif isinstance(op, tuple):
            f.seek(op[1])
        else:
            got.append(len(f.read(op)))
    t = f.truncate()
    f.close()
    # (the position truncate() cut at; what reaches the disk is #14252's)
    return got, t
for n in (8191, 8192, 8193, 10000, 20000):
    for k in (0, 1, 8192, 8193, 10000, 16384):
        if k <= n:
            show("%d bytes: read(%d), truncate()" % (n, k), lambda: ahead(b"x" * n, [k]))
show("w+ 10000 bytes written, seek(0), read(8192), truncate()", lambda: ahead(b"x" * 10000, [8192], "w+"))
show("20000 bytes: read(1), read(9000)", lambda: ahead(b"x" * 20000, [1, 9000]))
show("20000 bytes: read(8192), read(1)", lambda: ahead(b"x" * 20000, [8192, 1]))
show("20000 bytes: read(1), seek(0), truncate() (a seek starts over)", lambda: ahead(b"x" * 20000, [1, ("s", 0)]))
show("20000 bytes: seek(100), read(1)", lambda: ahead(b"x" * 20000, [("s", 100), 1]))
show("lines: readline() twice", lambda: ahead(b"ab\n" * 5000, ["L", "L"]))
show("a 20001-byte line: readline()", lambda: ahead(b"a" * 20000 + b"\n", ["L"]))
show("10 bytes: seek(20), read(2) (past the end: grows)", lambda: ahead(b"x" * 10, [("s", 20), 2]))
show("CRLF 15000 bytes: read(5), read(9000) apart", lambda: (ahead(b"a\r\n" * 5000, [5]), ahead(b"a\r\n" * 5000, [9000])))
show("UTF-8 12000 bytes: read(5), read(5000) apart", lambda: (ahead("\u00e9".encode() * 6000, [5]), ahead("\u00e9".encode() * 6000, [5000])))
show("20000 bytes: read()", lambda: ahead(b"x" * 20000, ["A"]))
# the same through a handle that wrote the text itself (w+, a+), so the cut is what the file keeps: the persisted bytes,
# their count and last bytes. CPython's chunks after the first scale by the last chunk's bytes per character
def ahead_written(text, ops, mode="w+"):
    p = P("rw")
    open(p, "wb").close()
    f = open(p, mode)
    f.write(text)
    f.seek(0)
    got = []
    for op in ops:
        got.append(len(f.readline()) if op == "L" else len(f.read(op)))
    t = f.truncate()
    f.close()
    with open(p, "rb") as r:
        data = r.read()
    return got, t, len(data), data[-6:]
for label, text, ops, mode in (
        ("CRLF, read(1)", "first\r\nsecond", [1], "w+"),
        ("UTF-8 then ASCII, read(10000)", "\u00e9" * 5000 + "x" * 9000, [10000], "w+"),
        ("UTF-8 then ASCII, read(1), read(6000)", "\u00e9" * 5000 + "x" * 9000, [1, 6000], "w+"),
        ("ASCII then UTF-8, read(10000)", "x" * 9000 + "\u00e9" * 5000, [10000], "w+"),
        ("UTF-8 then ASCII, readline()", "\u00e9" * 5000 + "x" * 9000, ["L"], "w+"),
        ("UTF-8, read(100), read(5000) twice", "\u00e9" * 10000, [100, 5000, 5000], "w+"),
        ("CRLF 15000 bytes, read(9000)", "a\r\n" * 5000, [9000], "w+"),
        ("10000 bytes, read(8192)", "x" * 10000, [8192], "w+"),
        ("20000 bytes, read(1)", "x" * 20000, [1], "w+"),
        ("a+ 'abcdef', read(1)", "abcdef", [1], "a+")):
    show("written %s: truncate(), what the file keeps" % label, lambda: ahead_written(text, ops, mode))
# a text appender's truncate() after a read cuts nothing, and with no write since its seek leaves it where it read to
# (a write since moves it to the end, as O_APPEND does: CPython's appender reads nothing after it)
def appender_after_truncate():
    p = P("ap")
    open(p, "wb").close()
    f = open(p, "a+")
    f.write("X" * 6)
    f.seek(0)
    a = f.read(1)
    t = f.truncate()
    b = f.read()
    f.close()
    with open(p, "rb") as r:
        return a, t, b, r.read()
show("a+: write, seek(0), read(1), truncate(), read()", appender_after_truncate)
# a writer whose bytes a reader has seen, then more writes, a truncate and a rename before close: the file keeps the
# cut under its new name (CPython flushes before it cuts, so the close has nothing left to write; master's close wrote
# its buffer by the old name and left the new one empty). The old name written again at close is #14541's
def shown_then_truncated(mode, size):
    p, q = P("sh1"), P("sh2")
    f = open(p, mode)
    f.write(b"\r\rYYYY" if "b" in mode else "\r\rYYYY")
    open(p, "rb").read()
    f.write(b"\r\n" if "b" in mode else "\r\n")
    f.truncate(size)
    os.replace(p, q)
    f.close()
    with open(q, "rb") as r:
        return r.read()
for mode, size in (("w+", 0), ("w", 0), ("w+", 3), ("wb+", 0), ("wb", 2)):
    show("%s: write, shown, write, truncate(%d), rename, close" % (mode, size), lambda: shown_then_truncated(mode, size))
# a truncate, a read to the end, then truncate() again: the second cuts at what the cut file holds (nothing), not at
# what was read before the first; a text file cut to empty keeps no byte-order mark, and an appender's write, even an
# empty one, writes it as CPython's first write does
def trunc_read_trunc(mode, enc):
    p = P("rt")
    open(p, "wb").write("hello world\nline two\n".encode(enc))
    h = open(p, mode, encoding=enc)
    h.seek(0); a = h.truncate(); h.read(); r = h.truncate(); h.write("zz\n"); h.close()
    return a, r, open(p, "rb").read()
def cut_to_empty(mode, enc):
    p = P("ce")
    open(p, "wb").write("hello\n".encode(enc))
    h = open(p, mode, encoding=enc)
    h.read(); h.seek(0); a = h.truncate(); h.write("q"); h.seek(0); b = h.truncate(); h.close()
    return a, b, open(p, "rb").read()
def appender_bom(enc, text, n):
    p = P("ab")
    open(p, "wb").close()
    h = open(p, "a+", encoding=enc)
    h.write(text); h.seek(0); got = h.read(n); t = h.truncate(); h.close()
    return got, t, open(p, "rb").read()
# a shown writer truncated after another writer has rewritten its file: the cut is made at once, from this writer's
# view (CPython flushes it, then cuts); a file replaced over its name since is not written
def shown_overwritten(mode):
    p, q = P("so1"), P("so2")
    f = open(p, mode)
    f.write(b"AAAA" if "b" in mode else "AAAA")
    open(p, "rb").read()
    with open(p, "w") as g: g.write("BBBBBBBB")
    f.truncate(2)
    os.replace(p, q)
    f.close()
    return open(q, "rb").read()
def shown_replaced(mode):
    p, o = P("sr1"), P("sr2")
    f = open(p, mode)
    f.write(b"AAAA" if "b" in mode else "AAAA")
    open(p, "rb").read()
    with open(o, "w") as g: g.write("other")
    os.replace(o, p)
    f.truncate(2)
    seen = open(p, "rb").read()
    f.close()
    return seen
for enc in ("utf-8", "latin-1", "utf-16", "utf-8-sig"):
    for mode in ("r+", "w+"):
        show("%s %s: seek(0), truncate(), read(), truncate(), write, close" % (mode, enc), lambda: trunc_read_trunc(mode, enc))
        show("%s %s: read, seek(0), truncate(), write, seek(0), truncate(), close" % (mode, enc), lambda: cut_to_empty(mode, enc))
    show("a+ %s: write 'abcdef', seek(0), read(1), truncate()" % enc, lambda: appender_bom(enc, "abcdef", 1))
    show("a+ %s: write '', seek(0), read(), truncate()" % enc, lambda: appender_bom(enc, "", -1))
# text this handle wrote, flushed or not, as CPython's read-ahead reads it back: from the file, newlines translated,
# read(size) asking for size characters; the cut is where those bytes end in what it wrote
def written_ahead(mode, data, k, flush=False, shown=False):
    p, q = P("wa1"), P("wa2")
    for n in (p, q):
        if os.path.exists(n): os.remove(n)
    with open(p, mode) as t:
        t.write(data)
        t.seek(0)
        if shown:
            open(p, "rb").read()
        if flush:
            t.flush()
        got = t.read(k)
        n = t.truncate()
        # (renamed only once flushed: an unflushed writer renamed before its close is #14541's)
        if flush:
            os.rename(p, q)
    data = open(q if flush else p, "rb").read()
    return len(got), n, len(data), data[-6:]
for label, mode, data, k, fl, sh in (
        ("CRLF, shown, flush, read(1)", "w+", "first\r\nsecond", 1, True, True),
        ("CRLF, flush, read(1)", "w+", "first\r\nsecond", 1, True, False),
        ("10000 x + CRLF, read(8192)", "w+", "x" * 10000 + "\r\n", 8192, False, False),
        ("CRLF lines 24000 bytes, read(8192)", "w+", "ab\r\ncd\r\n" * 3000, 8192, False, False),
        ("CRLF lines 24000 bytes, read(9000)", "w+", "ab\r\ncd\r\n" * 3000, 9000, False, False),
        ("CRLF at 8191, read(8192)", "w+", "x" * 8191 + "\r\n" + "y" * 100, 8192, False, False),
        ("a+ 10000 x, read(8192)", "a+", "x" * 10000, 8192, False, False),
        ("a+ CRLF lines, read(1)", "a+", "ab\r\n" * 5000, 1, False, False)):
    show("written %s: truncate(), what the file keeps" % label, lambda: written_ahead(mode, data, k, fl, sh))
# a held writer in another encoding, and a reader of that file opened, not read: the open succeeds, as CPython's
# (a read would see the held writer's text, shown, and raise: the documented held-writer divergence)
def held_undecodable(enc, renc):
    p = P("hu")
    h = open(p, "w+", encoding=enc)
    h.write("caf\u00e9 \u00fc\n")
    try:
        g = open(p, "r", encoding=renc)
        g.close()
        got = "opened"
    except Exception as e:
        got = type(e).__name__
    h.close()
    return got, open(p, "rb").read()
for enc, renc in (("latin-1", "utf-8"), ("utf-16", "utf-8"), ("latin-1", "ascii")):
    show("w+ %s writer held, %s reader opened" % (enc, renc), lambda: held_undecodable(enc, renc))
# a shown writer, flushed, then a newer writer rewrites the file: the first's truncate() has nothing to write, and
# cuts the file as it is now, the newer bytes kept
def flushed_then_rewritten(size):
    p = P("fr")
    with open(p, "w") as t:
        t.write("AAAA")
        open(p, "rb").read()
        t.flush()
        with open(p, "w") as u:
            u.write("BBBBBB")
        n = t.truncate(size)
    return n, open(p, "rb").read()
for size in (None, 2, 8):
    show("w: written, shown, flushed, rewritten by another, truncate(%r)" % (size,), lambda: flushed_then_rewritten(size))
# the read-ahead with a byte-order mark: the mark is the first chunk's first bytes
def bom_ahead(enc, k):
    p = P("bo")
    with open(p, "w+", encoding=enc) as t:
        t.write("x" * 10000)
        t.seek(0)
        got = len(t.read(k))
        n = t.truncate()
    return got, n, os.path.getsize(p)
for enc, k in (("utf-8-sig", 8192), ("utf-8-sig", 1), ("utf-16", 4096), ("utf-16", 1), ("utf-16", 9000)):
    show("w+ %s: 10000 x, read(%d), truncate()" % (enc, k), lambda: bom_ahead(enc, k))
# a dropped writer in another encoding: the reader's read raises, as CPython's, so a fallback to that encoding reads it
def dropped_latin1():
    p = P("dl")
    print("caf\u00e9", file=open(p, "w", encoding="latin-1"))
    try:
        s = open(p, encoding="utf-8").read()
    except UnicodeDecodeError:
        s = open(p, encoding="latin-1").read()
    return s
show("a dropped latin-1 writer, read as utf-8, then latin-1", dropped_latin1)
# newline="" reads universal newlines untranslated: a "\r" ending a chunk waits for the next, so the cut after
# read(8192) is past the "\r\n" at 8191, as with newline=None; "\n" and "\r\n" do not wait
def crlf_at_chunk(nl, enc):
    p = P("cc")
    with open(p, "w+", newline=nl, encoding=enc) as t:
        t.write("x" * 8191 + "\r\nyy")
        t.seek(0)
        open(p, "rb").read()
        t.flush()
        t.read(8192)
        n = t.truncate()
    data = open(p, "rb").read()
    return n, len(data), data[-4:]
for nl, enc in (("", "utf-8"), ("", "latin-1"), (None, "utf-8"), ("\n", "utf-8"), ("\r\n", "utf-8")):
    show("w+ newline=%r %s: CRLF at 8191, shown, flush, read(8192), truncate()" % (nl, enc), lambda: crlf_at_chunk(nl, enc))
# truncate(size) at a position tell() gave: nothing written before it is cut, in any encoding (a saved position rolled
# back to); past the end adds zero bytes. (A size in a text file is a position as tell() gives it: in non-ASCII or
# CRLF text Sagebrush's positions are characters, not CPython's byte cookies, design/python-deviations.md)
def rollback(enc, mode):
    p = P("rb")
    with open(p, mode, encoding=enc) as t:
        t.write("caf\u00e9")
        keep = t.tell()
        t.write(" extra")
        r = t.truncate(keep)
    return r == keep, open(p, "rb").read()
for enc in ("utf-8", "utf-16", "utf-8-sig", "latin-1"):
    for mode in ("w", "w+"):
        show("%s %s: write, tell(), write, truncate(tell)" % (mode, enc), lambda: rollback(enc, mode))
# (a position from seek(0, 2), one saved before a reopen, and one saved before many tell() calls: each rolled back to)
def seek_rollback(enc):
    p = P("sk")
    with open(p, "w", encoding=enc) as t:
        t.write("caf\u00e9")
    with open(p, "r+", encoding=enc) as t:
        end = t.seek(0, 2)
        t.write("X")
        t.truncate(end)
    return open(p, "rb").read()
def reopen_rollback(enc):
    p = P("ro")
    with open(p, "w", encoding=enc) as t:
        t.write("caf\u00e9")
        keep = t.tell()
    with open(p, "r+", encoding=enc) as t:
        t.seek(0, 2)
        t.write("X")
        t.truncate(keep)
    return open(p, "rb").read()
def many_tells_rollback():
    p = P("mt")
    with open(p, "w", encoding="utf-8") as t:
        t.write("caf\u00e9")
        keep = t.tell()
        for i in range(4097):
            t.write("x\n")
            t.tell()
        t.truncate(keep)
    return open(p, "rb").read()
for enc in ("utf-8", "utf-16"):
    show("r+ %s: seek(0, 2), write, truncate(the seek's result)" % enc, lambda: seek_rollback(enc))
    show("r+ %s: a tell() saved, reopened, seek(0, 2), write, truncate(it)" % enc, lambda: reopen_rollback(enc))
show("w utf-8: tell() saved, 4,097 records each with tell(), truncate(it)", many_tells_rollback)
def sized_cut(data, size, more):
    p = P("sc")
    open(p, "wb").write(data)
    h = open(p, "r+", encoding="utf-8")
    a = h.truncate(size)
    h.seek(0, 2)
    b = h.read(5)
    c = h.truncate() if more else None
    h.write("Z")
    h.close()
    return a, b, c, open(p, "rb").read()
show("r+ 'abc': truncate(10), seek(0, 2), read(5), write", lambda: sized_cut(b"abc", 10, False))
# truncate(size) ending at a "\r": the file ends there, so the "\r" reads as a newline (what the file keeps after a
# truncate and close with no write is the backlog's: an r+ handle that writes nothing does not cut its file)
def sized_cut_cr(data, size):
    p = P("sr")
    open(p, "wb").write(data)
    h = open(p, "r+")
    n = h.truncate(size)
    s = h.read()
    h.close()
    return n, s
show("r+ 'xy\\r\\nz': truncate(3), read()", lambda: sized_cut_cr(b"xy\r\nz", 3))
# readline's read-ahead, CRLF lines written by this handle: 8192-byte chunks of the file's bytes, newlines translated
def crlf_readlines(k):
    p = P("cr")
    with open(p, "w+") as t:
        t.write("ab\r\n" * 6000)
        t.seek(0)
        for i in range(k):
            t.readline()
        n = t.truncate()
    return n, os.path.getsize(p)
for k in (2046, 2047, 2048, 2049):
    show("w+ CRLF lines: %d readline(), truncate()" % k, lambda: crlf_readlines(k))
# a byte-order mark is the first chunk's first bytes after a write too
def bom_after_write():
    p = P("bw")
    with open(p, "w+", encoding="utf-16") as t:
        t.write("x" * 9000)
        t.seek(0)
        t.read(1)
        n = t.truncate()
    return n, os.path.getsize(p)
show("w+ utf-16 9000 x: read(1), truncate()", bom_after_write)
# an appender's flushed write is the file's, its byte-order mark too: cut by another open, the appender's truncate()
# gives the empty file's 0
def appender_flushed_bom(enc):
    p = P("af")
    open(p, "wb").write("abc".encode(enc))
    h = open(p, "a+", encoding=enc)
    h.write("def"); h.flush()
    open(p, "w").close()
    h.seek(0)
    got = h.read()
    t = h.truncate()
    h.close()
    return got, t, open(p, "rb").read()
for enc in ("utf-8", "utf-16", "utf-8-sig"):
    show("a+ %s: write, flush, cut by another open, seek(0), read(), truncate()" % enc, lambda: appender_flushed_bom(enc))
for mode in ("w", "w+", "wb"):
    show("%s: shown, overwritten, truncate(2), rename, close" % mode, lambda: shown_overwritten(mode))
    show("%s: shown, replaced, truncate(2): the name's file" % mode, lambda: shown_replaced(mode))
# (end in the cases' own folder: a dropped writer is also written when the program ends, by its name, as on master, and
# "rel.txt" above was opened by a relative name)
os.chdir(d)
# (TESTS rows: a truncate at tell() after a partial read of non-ASCII text, then at the end; a buffer overwritten after
# a read, then read and truncated again (no stale counts); a read again after a seek back, over CRLF across 8 KiB
# chunks; utf-8-sig's mark counted with the first chunk. Positions are not printed: they are characters here,
# design/python-deviations.md)
def t1_cut_at_tell():
    p = P("t1")
    open(p, "wb").write(("é" * 50).encode())
    h = open(p, "r+", encoding="utf-8")
    h.read(10); a = h.truncate(h.tell()); h.seek(0, 2); b = h.truncate(); h.write("Z"); h.close()
    return len(open(p, "rb").read())
show("r+ utf-8 'é'*50: read(10), truncate(tell()), seek(0, 2), truncate(), write", t1_cut_at_tell)
def s_overwritten():
    p = P("s1")
    h = open(p, "w+", encoding="utf-8")
    h.write("a" * 30000); h.seek(0); h.read(20000); h.seek(0); h.write("é" * 9000); h.seek(0); h.read(12000)
    r = h.truncate(); h.close()
    return r, len(open(p, "rb").read())
show("w+ 'a'*30000: read(20000), seek(0), write('é'*9000), seek(0), read(12000), truncate()", s_overwritten)
def seek_back_crlf(nl):
    p = P("sb")
    open(p, "wb").write(b"x" * 8191 + b"\r\n" + b"y" * 9000 + b"\r\nend")
    h = open(p, "r+", newline=nl)
    h.read(9000); h.seek(0); h.read(9000); h.truncate(); h.write("Z"); h.close()
    b = open(p, "rb").read()
    return len(b), b[-4:]
# (newline="" only: with newline=None an r+ writer writes back its translated buffer, "\r\n" as "\n", as on master)
show("r+ newline='' CRLF at 8191: read(9000), seek(0), read(9000), truncate(), write", lambda: seek_back_crlf(""))
def sig_first_chunk():
    p = P("sg")
    with open(p, "w+", encoding="utf-8-sig") as t:
        t.write("é" * 8190 + "\r\nyy\r\nzz"); open(p, "rb").read(); t.flush(); t.seek(0); t.read(8192); r = t.truncate()
    b = open(p, "rb").read()
    return r, len(b), b[-6:]
show("w+ utf-8-sig 'é'*8190 + CRLF lines: shown, flush, seek(0), read(8192), truncate()", sig_first_chunk)
# (truncate() twice after reading lines: the second cuts where the first did, CPython's file position being unchanged
# by a truncate, not at the text's position; generator seed 27266)
def twice_after_lines(enc):
    p = P("tw")
    h = open(p, "w+", encoding=enc)
    h.write("".join("L%d %s\n" % (i, "é" * (i % 7)) for i in range(600))); h.seek(0)
    next(h); next(h)
    a = h.truncate(); b = h.truncate(); h.close()
    return a, b, len(open(p, "rb").read())
for enc in ("latin-1", "utf-8"):
    show("w+ %s: 600 lines, seek(0), two lines read, truncate() twice" % enc, lambda: twice_after_lines(enc))
# (r+ rewrite, then truncate to the text's encoded length or past it: a size past the text's end is the file's
# length, zero bytes only past the file's bytes; a rewritten JSON file still loads. Codex at 76c3f827)
def rewrite_truncate(enc, s, size):
    p = P("rw")
    with open(p, "w", encoding=enc) as t:
        t.write("old")
    with open(p, "r+", encoding=enc) as t:
        t.write(s)
        r = t.truncate(len(s.encode(enc)) if size is None else size)
    return r, open(p, "rb").read()
for enc, s in (("utf-8", "café"), ("utf-16", "café"), ("latin-1", "café"), ("utf-8", "abc")):
    for size in (None, 12):
        show("r+ %s %r: rewrite, truncate(%s)" % (enc, s, "len(encoded)" if size is None else size), lambda: rewrite_truncate(enc, s, size))
def json_rewrite():
    p = P("js")
    open(p, "w").write("{}")
    with open(p, "r+", encoding="utf-8") as t:
        d = json.dumps({"city": "Montréal"}, ensure_ascii=False); t.write(d); t.truncate(len(d.encode("utf-8")))
    return json.load(open(p, encoding="utf-8"))
show("r+ utf-8: a JSON file rewritten, truncate(len(encoded)), json.load", json_rewrite)
# (a read after a rewind sizes its chunks from the bytes per character the earlier reads saw, as CPython's: the
# truncate() after them cuts where CPython's does, its result and the bytes left; Codex at 8e923c42)
def rewind_then_read(mode):
    p = P("rr")
    if mode != "w+":
        open(p, "w").close()
    with open(p, mode, encoding="utf-8") as f:
        f.write("世界\n" * 1200 + "hello\n" * 2000); f.seek(0); f.readline(); f.seek(0); f.read(10000); r = f.truncate()
    return r, len(open(p, "rb").read())
for mode in ("w+", "r+", "a+"):
    show("%s utf-8: write, seek(0), readline, seek(0), read(10000), truncate()" % mode, lambda: rewind_then_read(mode))
# (a read that reaches the end before its size, or lines read to the end, leave CPython's bytes per character at 0:
# its last chunk read nothing; a rewind then read(10000) starts from the smallest chunk, and truncate() cuts there.
# A read its size satisfies does not; Codex at 073c0a0d)
def eof_then_rewind(mode, first):
    p = P("er")
    if mode != "w+":
        open(p, "w").close()
    with open(p, mode, encoding="utf-8") as f:
        f.write("é\n" * 12000); f.seek(0)
        if first == "lines":
            while f.readline():
                pass
        else:
            f.read(first)
        f.seek(0); f.read(10000); r = f.truncate()
    return r, len(open(p, "rb").read())
for mode in ("w+", "r+", "a+"):
    for first in (65536, 24000, "lines"):
        show("%s utf-8: read(%s) from 0, seek(0), read(10000), truncate()" % (mode, first), lambda: eof_then_rewind(mode, first))
# (positions through the index of a file's characters (2 KiB steps): saved tell()s gone back to in falling order,
# each read on then cut there by truncate() in turn on a copy, across encodings, CRLF and a write between; TESTS at
# 972e0718. The reads and truncate()'s result: an r+ handle that writes nothing does not cut its file, as on master)
def index_positions(enc, nl, body):
    out = []
    p = P("ix")
    with open(p, "w", encoding=enc, newline="") as w:
        w.write(body)
    f = open(p, "r+", encoding=enc, newline=nl)
    tells = []
    for i in range(0, 600, 37):
        tells.append(f.tell()); f.readline()
        if i % 74 == 0:
            f.read(i % 9 + 1)
    for x in reversed(tells[-6:]):
        f.seek(x); out.append(len(f.readline()))
    f.seek(tells[3]); f.read(5000); out.append(f.truncate())
    f.close()
    return out
for enc in ("utf-8", "utf-16", "utf-32", "utf-8-sig", "latin-1"):
    for nl in (None, ""):
        body = "".join("ligne %d %s\r\n" % (i, "é" * (i % 5)) for i in range(900))
        show("r+ %s newline=%r: tell()s to the end, back in falling order, read(5000), truncate()" % (enc, nl), lambda: index_positions(enc, nl, body))
def index_after_write(enc):
    p = P("iw")
    with open(p, "w", encoding=enc) as w:
        w.write("abcé\n" * 3000)
    f = open(p, "r+", encoding=enc)
    f.readline(); t = f.tell(); f.read(9000); f.seek(t); f.write("ZZ\n"); f.seek(t); f.read(4000); r = f.truncate(); f.close()
    b = open(p, "rb").read()
    return r, len(b), b[-6:]
for enc in ("utf-8", "utf-16"):
    show("r+ %s: read on, seek back, write, seek, read(4000), truncate()" % enc, lambda: index_after_write(enc))
# (the index's own points: every line that starts within 12 bytes of a 2 KiB step, seeked to on a fresh handle
# over a fresh copy, a readline, then truncate()'s result, which is where the read-ahead began plus its chunk;
# CRLF across the steps, a held "\r", byte-order marks. And a readline(3) cut at the file's end keeps the
# bytes per character. TESTS at 972e0718)
def index_near_points(enc, nl, lines, head=""):
    raw = (head + "".join(lines)).encode(enc)
    bom = len("".encode(enc))
    near, b = set(), bom + len(head.encode(enc)) - (bom if head else 0)
    for i, s in enumerate(lines):
        if abs(b - round(b / 2048) * 2048) <= 12:
            near.add(i)
        b += len(s.encode(enc)) - bom
    p = P("ie")
    with open(p, "wb") as w:
        w.write(raw)
    tells = []
    with open(p, encoding=enc, newline=nl) as r:
        if head:
            r.readline()
        for i in range(len(lines)):
            t = r.tell(); r.readline()
            if i in near:
                tells.append(t)
    out = []
    for t in tells:
        with open(p, "wb") as w:
            w.write(raw)
        with open(p, "r+", encoding=enc, newline=nl) as f:
            f.seek(t); n = len(f.readline()); out.append((n, f.truncate()))
    return len(tells), hashlib.sha256(repr(out).encode()).hexdigest()[:16]
short = ["%d%s\r\n" % (i % 10, "é" * (i % 3)) for i in range(4000)]
crlf = ["l%d\r\n" % i for i in range(3000)]
for enc in ("utf-8", "utf-16", "utf-32", "utf-8-sig", "latin-1"):
    for nl in (None, ""):
        show("r+ %s newline=%r: short CRLF lines, starts near the index's points, a fresh handle each, seek, readline, truncate()" % (enc, nl), lambda: index_near_points(enc, nl, short))
        show("r+ %s newline=%r: 'é'*8190 then CRLF lines, the same" % (enc, nl), lambda: index_near_points(enc, nl, crlf, "é" * 8190 + "\r\n"))
def sig_line_cut(mode):
    p = P("sl")
    text = "é\n" * 12000 + "tail"
    with open(p, "w", encoding="utf-8-sig") as w:
        w.write(text)
    with open(p, mode, encoding="utf-8-sig") as f:
        if mode == "w+":
            f.write(text); f.seek(0)
        f.read(len(text) - 3); a = f.readline(3); f.seek(0); f.read(10000)
        return a, f.truncate()
for mode in ("w+", "r+"):
    show("%s utf-8-sig 'é\\n'*12000 + 'tail': read(L-3), readline(3), seek(0), read(10000), truncate()" % mode, lambda: sig_line_cut(mode))
# (a file with an undecodable byte, errors="replace": the counter strict up to it, "replace" pieces past it.
# read(n) around the 2 KiB and 8 KiB steps then a line, and fresh handles at every line that starts near a step
# or near the byte, a readline, then truncate()'s result. TESTS at a7dcc7ff)
def bad_byte(enc, nl, end, at):
    bad = {"utf-8": b"\xff", "utf-16": b"\x00\xd8", "cp1252": b"\x81"}[enc]
    text = "".join("l%d é%s%s" % (i, "中" * (i % 3) if enc != "cp1252" else "ü" * (i % 3), end) for i in range(2500))
    raw = text.encode(enc)
    cut = at + (at % 2 if enc == "utf-16" else 0)
    raw = raw[:cut] + bad + raw[cut:]
    p = P("bb")
    def fresh():
        with open(p, "wb") as w:
            w.write(raw)
        return open(p, "r+", encoding=enc, errors="replace", newline=nl)
    out = []
    for n in (2040, 2050, 8180, 8200, 20000):
        with fresh() as f:
            f.read(n); f.readline(); out.append(f.truncate())
    fresh().close()
    tells, starts = [], []
    with open(p, encoding=enc, errors="replace", newline=nl) as r:
        while True:
            t = r.tell()
            if not r.readline():
                break
            tells.append(t)
    # (line starts in bytes, as written, the bad byte counted after its offset)
    b = len("".encode(enc)) if enc == "utf-16" else 0
    lines = text.split(end)
    for s in lines[:-1]:
        starts.append(b + (len(bad) if b > cut else 0))
        b += len((s + end).encode(enc)) - (2 if enc == "utf-16" else 0)
    pick = [i for i, s in enumerate(starts) if abs(s - round(s / 2048) * 2048) <= 12 or abs(s - cut) <= 40]
    res = []
    for i in pick:
        with fresh() as f:
            f.seek(tells[i]); res.append((len(f.readline()), f.truncate()))
    return out, len(pick), hashlib.sha256(repr(res).encode()).hexdigest()[:16]
for enc in ("utf-8", "utf-16", "cp1252"):
    for nl, end in ((None, "\r\n"), ("\n", "\r"), ("", "\r\n")):
        if enc == "utf-16" and nl != "\n":
            continue
        for at in (30, 2047, 2048, 8190, 12000):
            if at == 8190 and enc == "utf-8" and nl != "\n":
                # (the line after the byte, at 8192: CPython's cookie there restarts its read-ahead a byte early, from
                # its decoder's state; a position here is characters, design/python-deviations.md)
                continue
            show("r+ %s errors='replace' newline=%r lines ending %r, an undecodable byte at %d" % (enc, nl, end, at), lambda: bad_byte(enc, nl, end, at))
# (the bad byte the last of the source after a cut: truncate() at 8192 with the byte at 8191, then a read from
# there, whose strict decode can't hold the byte back as a cut character; and the position saved at the file's
# end, a whole file one line (CR lines with newline='\n'), sought on a fresh handle. TESTS at a7dcc7ff: the
# byte located a byte late recursed; a position at the text's end must be the file's length)
def bad_at_cut(enc, err):
    bad = {"utf-8": b"\xff", "utf-16": b"\x00\xd8", "cp1252": b"\x81"}[enc]
    raw = "".join("ligne %d é\r\n" % i for i in range(1500)).encode(enc)
    raw = raw[:8191 - (1 if enc == "utf-16" else 0)] + bad + raw[8191 - (1 if enc == "utf-16" else 0):]
    p = P("bc")
    with open(p, "wb") as w:
        w.write(raw)
    out = []
    with open(p, "r+", encoding=enc, errors=err, newline="\n") as f:
        out.append(len(f.readline())); out.append(len(f.readline())); out.append(f.truncate())
        out.append(len(f.read(1))); out.append(len(f.readline())); out.append(f.truncate())
    return out
for enc in ("cp1252", "utf-8", "utf-16"):
    for err in ("replace", "surrogateescape", "ignore"):
        if enc == "utf-16" and err != "replace":
            continue
        show("r+ %s errors=%r newline='\\n': a bad byte just before 8192: readline() twice, truncate(), read(1), readline(), truncate()" % (enc, err), lambda: bad_at_cut(enc, err))
def end_position(enc, end, at):
    bad = {"utf-8": b"\xff", "utf-16": b"\x00\xd8", "cp1252": b"\x81"}[enc]
    raw = "".join("row %d é%s" % (i, end) for i in range(3000)).encode(enc)
    cut = at + (at % 2 if enc == "utf-16" else 0)
    raw = raw[:cut] + bad + raw[cut:]
    p = P("ep")
    with open(p, "wb") as w:
        w.write(raw)
    tells = []
    with open(p, encoding=enc, errors="replace", newline="\n") as r:
        while True:
            tells.append(r.tell())
            if not r.readline():
                break
    out = [len(tells)]
    for t in (tells[-1], tells[-2]):
        with open(p, "wb") as w:
            w.write(raw)
        with open(p, "r+", encoding=enc, errors="replace", newline="\n") as f:
            f.seek(t); out.append((len(f.readline()), f.truncate()))
    return out
for enc in ("utf-16", "utf-8", "cp1252"):
    for end in ("\r", "\n"):
        for at in (30, 12000):
            show("r+ %s errors='replace' newline='\\n' lines ending %r, a bad byte at %d: the position saved at the end, seek, readline(), truncate()" % (enc, end, at), lambda: end_position(enc, end, at))

# files dropped one after the other, and what each file holds once the program has ended (#14351): a longer writer under a
# shorter one, an update, a rename, an append or a truncation after a dropped writer
AT_END = """
import json, os, shutil
json.dump([1]*50, open('a', 'w')); json.dump([2], open('a', 'w'))
f = open('b', 'w'); f.write('header\\n'); f = None; g = open('b', 'a'); g.write('line\\n'); g = None
f = open('c', 'w'); f.write('old'); f = None; g = open('c', 'r+'); g.write('NEW'); g.close()
f = open('d', 'w'); f.write('AAA'); f = None; os.rename('d', 'e'); g = open('e', 'w'); g.write('N'); g.close()
f = open('h', 'w'); f.write('held1'); open('h', 'w').close(); f.write('held2'); f.close()
f = open('i', 'w'); f.write('xx'); f = None; g = open('i', 'a+'); g.write('yy'); g.seek(0); print(g.read()); g = None
for c in '123': f = open('j', 'a'); f.write(c); f = None
print(open('j').read())
f = open('k', 'w'); f.write('long text here'); f = None; f = open('k', 'w'); f.write('s'); f = None; print(open('k').read())
f = open('l', 'w'); f.write('tail'); f = None; f = open('l', 'r+'); f.truncate(2); f = None
f = open('m', 'w'); f.write('M'); f = None; shutil.copy('m', 'm2')
f = open('n', 'w'); f.write('N'); f = None; os.remove('n'); f = open('n', 'w'); f.write('new'); f = None
f = open('o', 'w'); f.write('O'*5); f = None; os.replace('o', 'o2'); f = open('o', 'w'); f.write('o'); f = None
"""
os.mkdir(P("end")); os.chdir(P("end"))
exec(AT_END)
f = g = None
try:
    import _pyjs_open
    _pyjs_open._flush_all()  # (what the end of a program or cell does)
except ImportError:
    pass
print("at the end", sorted((n, open(n).read()) for n in os.listdir(".")))
# random programs over three files, every file dropped as soon as it is written (a dropped appender is shown to a read before
# its file is truncated: its bytes are always written, design/python-deviations.md)
import random
def dropped(seed):
    R = random.Random(seed); N = ["f0", "f1", "f2"]; out = []; app = set()
    for n in N:
        if os.path.exists(n): os.remove(n)
    for _ in range(R.randint(2, 7)):
        n = R.choice(N); op = R.randrange(8); t = "".join(R.choice("abcdef\n") for _ in range(R.choice([1, 3, 9, 30])))
        k = R.randint(0, 12); b = "b" if R.random() < .3 else ""; x = t.encode() if b else t
        try:
            if op < 3:
                if n in app: open(n).close(); app.discard(n)
                f = open(n, "w" + b); f.write(x)
            elif op == 3: f = open(n, "a" + b); f.write(x); app.add(n)
            elif op == 4: f = open(n, "r+" + b); f.seek(k); f.write(x)
            elif op == 5: out.append(open(n).read())
            elif op == 6: f = open(n, "r+" + b); f.truncate(k)
            else:
                m = R.choice(N); os.replace(n, m)
                if n in app: app.discard(n); app.add(m)
        except OSError as e: out.append(type(e).__name__)
        f = None
    try: _pyjs_open._flush_all()
    except NameError: pass
    return out, [open(n, "rb").read() if os.path.exists(n) else None for n in N]
print("dropped files, 400 programs", hashlib.sha256(repr([dropped(i) for i in range(400)]).encode()).hexdigest()[:16])
os.chdir(cwd)

# what a file says it can do, before and after an undecodable byte makes tell() read it again
with open(P("ab"), "wb") as f: f.write(b"a\xffb\n")
def asks(m, **kw):
    with open(P("ab"), m, **kw) as f:
        a = (f.readable(), f.writable(), f.seekable(), f.isatty())
        if "r" in m: f.read(2); f.tell()
        return a, (f.readable(), f.writable(), f.seekable())
for m in ("r", "rb", "r+", "rb+", "a", "ab+", "w"):
    show("readable, writable, seekable %s" % m, lambda: asks(m, **({} if "b" in m else {"encoding": "utf-8", "errors": "replace"})))
