# An append-mode file writes at the end of the file whatever its position (O_APPEND), and its position counts from the
# file's size (#14217, #13864, #13805). test/file-append.test.ts; the .out is CPython 3.14.10's.
import os, tempfile
d = tempfile.mkdtemp()
P = lambda n: os.path.join(d, n)
def show(label, f):
    try: print(label, repr(f()))
    except Exception as e: print(label, type(e).__name__, e)

def seek_then_write(mode, data):
    p = P("s" + mode)
    h = open(p, mode); h.write(data("abc")); h.seek(0); h.write(data("Z")); h.close()
    return open(p, "rb").read()
show("text append: seek(0) then write", lambda: seek_then_write("a", str))
show("binary append: seek(0) then write", lambda: seek_then_write("ab", str.encode))
show("a+: seek(0) then write", lambda: seek_then_write("a+", str))
def tells(mode, data):
    p = P("t" + mode)
    with open(p, "wb") as w:
        w.write(b"xy")
    h = open(p, mode); a = h.tell(); h.write(data("abc")); b = h.tell(); h.flush(); h.write(data("d")); c = h.tell(); h.close()
    return a, b, c, open(p, "rb").read()
show("text append: tell() from the file's size", lambda: tells("a", str))
show("binary append: tell() from the file's size", lambda: tells("ab", str.encode))
def tell_after_reader():
    p = P("r")
    open(p, "w").close()
    h = open(p, "a"); h.write("abc"); open(p).close(); t = h.tell(); h.close()
    return t
show("append: tell() after another open of the file", tell_after_reader)
def two_writes_after_seek():
    p = P("w2")
    with open(p, "w") as w:
        w.write("12")
    h = open(p, "a"); h.write("ab"); h.seek(1); h.write("c"); h.seek(0); h.write("d"); h.close()
    return open(p).read()
show("append: writes after seeks all land at the end", two_writes_after_seek)
def tell_after_seek(mode, data):
    p = P("ts" + mode)
    with open(p, "wb") as w:
        w.write(b"xy")
    h = open(p, mode); h.write(data("ab"))
    out = [h.seek(0), h.tell(), h.seek(0, 2), h.tell()]
    h.write(data("c")); out.append(h.tell())
    out += [h.seek(1), h.tell()]
    h.close()
    return out, open(p, "rb").read()
show("text append: tell() after seeks", lambda: tell_after_seek("a", str))
show("binary append: tell() after seeks", lambda: tell_after_seek("ab", str.encode))
def tell_after_seek_write(mode, data):
    p = P("tw" + mode)
    with open(p, "wb") as w:
        w.write(b"xy")
    h = open(p, mode); h.seek(0); a = h.tell(); h.write(data("Z")); b = h.tell(); h.flush(); c = h.tell(); h.close()
    return a, b, c, open(p, "rb").read()
for m in ("a", "a+", "ab", "ab+"):
    show("append %s: seek(0), write, tell, flush, tell" % m, lambda: tell_after_seek_write(m, str.encode if "b" in m else str))
def two_text_appenders():
    p = P("two")
    with open(p, "w") as w:
        w.write("xy")
    h1 = open(p, "a"); h2 = open(p, "a")
    h1.write("A"); h2.write("BB")
    t = (h1.tell(), h2.tell())
    h1.close(); h2.close()
    return t, open(p).read()
show("two text appenders: tell() flushes, then the file's end", two_text_appenders)
def seek_flushes(mode, data):
    p = P("sf" + mode)
    with open(p, "wb") as w:
        w.write(b"xy")
    h = open(p, mode); h.write(data("ab")); h.seek(0); size = os.path.getsize(p); h.flush(); t = h.tell(); h.close()
    return t, size, open(p, "rb").read()
def seek_end_after_other(mode, data):
    p = P("se" + mode)
    with open(p, "wb") as w:
        w.write(b"xy")
    h = open(p, mode); k = open(p, mode)
    k.write(data("ABC")); k.flush()
    t = (h.seek(0, 2), h.tell())
    h.close(); k.close()
    return t
for m in ("a", "a+", "ab", "ab+"):
    enc = str.encode if "b" in m else str
    show("append %s: seek flushes what it holds; flush after seek keeps the position" % m, lambda: seek_flushes(m, enc))
    show("append %s: seek(0, 2) is the file's end after another handle's write" % m, lambda: seek_end_after_other(m, enc))
def empty_write(mode, data):
    p = P("ew" + mode)
    with open(p, "wb") as w:
        w.write(b"xy")
    h = open(p, mode); h.seek(0); n = h.write(data("")); a = h.tell(); h.flush(); b = h.tell(); h.close()
    return n, a, b, open(p, "rb").read()
for m in ("a", "a+", "ab", "ab+"):
    enc = str.encode if "b" in m else str
    show("append %s: an empty write after seek(0) changes nothing" % m, lambda: empty_write(m, enc))
def zero_byte_write(mode):
    p = P("zb" + mode)
    with open(p, "wb") as w:
        w.write(b"xy")
    h = open(p, mode, encoding="ascii", errors="ignore"); h.seek(0); n = h.write("\u00e9"); a = h.tell(); h.flush(); b = h.tell(); h.close()
    return n, a, b, open(p, "rb").read()
for m in ("a", "a+"):
    show("append %s: a write that encodes to no bytes changes nothing" % m, lambda: zero_byte_write(m))
def read_back(mode, data):
    p = P("rb" + mode.replace("+", "x"))
    with open(p, "wb") as w:
        w.write(b"xy\n12")
    h = open(p, mode)
    a = h.read()
    h.write(data("abc")); h.seek(0)
    b = h.read()
    h.seek(1); c = h.readline(); d = h.read(2); t = h.tell()
    h.close()
    return a, b, c, d, t
for m in ("a+", "ab+"):
    enc = str.encode if "b" in m else str
    show("append %s: reads read the file from the handle's position" % m, lambda: read_back(m, enc))
def seek_flushes_before_other_open():
    p = P("so")
    open(p, "w").write("xy")
    h1 = open(p, "a"); h1.write("A"); h1.seek(0)
    h2 = open(p, "a"); h2.write("B"); t = h2.tell()
    h1.close(); h2.close()
    return t, open(p).read()
show("append: a seek writes what it holds before another appender opens", seek_flushes_before_other_open)
