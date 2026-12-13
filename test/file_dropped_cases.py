# A file dropped without close() is closed at once by CPython's reference counting, so reading its path back in the
# same run sees what it wrote (#13676). Sagebrush's unclosed writers of a file show what they hold before it is opened
# for reading (lib/_pyjs_open.py _show). test/file-dropped.test.ts; the .out is CPython 3.14.10's.
import json, os, tempfile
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
# an append open makes its file at once: a read of the path finds it, empty while the appender holds its data (#14113)
p = P("appended.txt")
ap = open(p, "a"); ap.write("held")
show("append open, then read", lambda: open(p).read())
ap.close()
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
# (end in the cases' own folder: a dropped writer is also written when the program ends, by its name, as on master, and
# "rel.txt" above was opened by a relative name)
os.chdir(d)
