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
