# A file dropped without close() is closed at once by CPython's reference counting, so reading its path back in the
# same run sees what it wrote (#13676). Sagebrush writes a dropped file's data before its path is opened again
# (lib/_pyjs_open.py _flush_path). test/file-dropped.test.ts; the .out is CPython 3.14.10's.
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
# binary, append and a relative spelling of the same path
open(P("b.bin"), "wb").write(b"\x00\x01"); show("binary", lambda: open(P("b.bin"), "rb").read())
h = open(P("ap.txt"), "a"); h.write("A"); h = None
k = open(P("ap.txt"), "a"); k.write("B"); k = None
show("append twice", lambda: open(P("ap.txt")).read())
cwd = os.getcwd(); os.chdir(d)
m = open("rel.txt", "w"); m.write("rel"); m = None
show("relative and absolute spelling", lambda: open(os.path.join(d, "rel.txt")).read())
os.chdir(cwd)
# a loop writing one file per item, never closed
for i in range(3):
    q = open(P("loop%d.txt" % i), "w"); q.write(str(i) * 3)
q = None
show("loop files", lambda: [open(P("loop%d.txt" % i)).read() for i in range(3)])
# (TESTS check at 3d0eb3f2: a dropped writer is written before the compiled open(F, M).write(S) statement opens the
# same path, so the newer statement's data wins; before os.remove and rename touch its path; and at the path it was
# opened with, whatever the working directory is later)
p = P("site.txt")
w = open(p, "w"); w.write("LONGLONG"); w = None
open(p, "w").write("s")
show("dropped writer then a write statement", lambda: open(p).read())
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
a, b = P("src.txt"), P("dst.txt")
w = open(a, "w"); w.write("moved"); w = None
v = open(b, "w"); v.write("stale"); v = None
os.rename(a, b)
show("dropped writers then os.rename", lambda: (os.path.exists(a), open(b).read()))
sub = P("sub"); os.mkdir(sub)
cwd = os.getcwd(); os.chdir(sub)
w = open("here.txt", "w"); w.write("in sub"); w = None
os.chdir(d)
show("relative writer, then chdir", lambda: (open(os.path.join(sub, "here.txt")).read(), os.path.exists(P("here.txt"))))
os.chdir(cwd)
# (ENGINE check at 95015c3c: a pathlib.Path reads back too, through read_text and open(Path))
import pathlib
p = P("path.json")
json.dump({"p": 1}, open(p, "w"))
show("Path.read_text after a dropped writer", lambda: pathlib.Path(p).read_text())
json.dump({"p": 2}, open(pathlib.Path(p), "w"))
show("open(Path) after a dropped Path writer", lambda: json.load(open(pathlib.Path(p))))
# (Codex check at 4abd9a1d: an absolute open still works after the working directory is removed; os.remove resolves a path-like
# once; a write that fails at an open is kept for a later one)
q = P("absolute.txt")
with open(q, "w") as f0:
    f0.write("other")
gone = P("cwdgone"); os.mkdir(gone)
cwd = os.getcwd(); os.chdir(gone); os.rmdir(gone)
show("absolute open after the working directory is removed", lambda: open(q).read())
os.chdir(cwd)
for n in ("first", "second"):
    with open(P(n), "w") as f0:
        f0.write(n)
paths = iter([P("first"), P("second")])
class PathOnce:
    def __fspath__(self):
        return next(paths)
os.remove(PathOnce())
show("os.remove resolves a path-like once", lambda: (os.path.exists(P("first")), os.path.exists(P("second"))))
dd = P("dd"); os.mkdir(dd)
w = open(os.path.join(dd, "f"), "w"); w.write("kept"); w = None
os.rename(dd, P("away"))
def missing():
    try:
        return open(os.path.join(dd, "f")).read()
    except FileNotFoundError as e:
        return type(e).__name__
show("open while the directory is away", missing)
os.rename(P("away"), dd)
show("the dropped write kept, read after the directory is back", lambda: open(os.path.join(dd, "f")).read())
# a held writer closed after another open truncated its file: its close writes what it holds, as CPython's buffer
p6 = P("held.txt")
h = open(p6, "w"); h.write("A"); open(p6, "w").close(); h.close()
show("held writer closed after a truncating reopen", lambda: open(p6).read())
h = open(p6, "w"); h.write("A")
try:
    open(p6, "w").write(1 / 0)
except ZeroDivisionError:
    pass
h.close()
show("held writer closed after a failed statement write", lambda: open(p6).read())
p7 = P("held-a.txt")
h = open(p7, "a"); h.write("A"); open(p7, "w").close(); h.close()
show("held appender closed after a truncating reopen", lambda: open(p7).read())
h = open(p7, "a"); h.write("B"); open(p7).close(); h.write("C"); h.close()
show("held appender read early, then closed", lambda: open(p7).read())
# a dropped writer named through "..", then the plain name written: the newer write stays
os.mkdir(P("s11"))
f = open(os.path.join(d, "s11", "..", "p11"), "w"); f.write("old"); del f
with open(P("p11"), "w") as g:
    g.write("new")
show("dropped writer through '..', then a with block", lambda: open(P("p11")).read())
# a writer held inside a directory that is renamed: its data goes with the file, the recreated directory kept
od = P("old"); os.mkdir(od)
cwd = os.getcwd(); os.chdir(od)
h = open("item", "w"); h.write("item")
os.rename(od, P("new")); os.mkdir(od)
with open(os.path.join(od, "item"), "w") as g:
    g.write("KEEP")
h.close(); os.chdir(cwd)
show("held writer in a renamed directory", lambda: (open(os.path.join(P("new"), "item")).read(), open(os.path.join(od, "item")).read()))
# a write after the directory is renamed follows the file, as a descriptor's; a directory made at the old name kept
os.mkdir(P("o2")); os.chdir(P("o2"))
f = open("item", "w"); f.write("item")
os.rename("../o2", "../n2"); os.mkdir("../o2")
with open("../o2/item", "w") as k:
    k.write("KEEP")
f.write("+more"); f.close(); os.chdir(cwd)
show("write after the directory is renamed", lambda: (open(os.path.join(P("n2"), "item")).read(), open(os.path.join(P("o2"), "item")).read()))
os.mkdir(P("o3")); os.chdir(P("o3"))
f = open("item", "w"); f.write("a")
os.rename("../o3", "../n3")
f.write("b"); f.close(); os.chdir(cwd)
show("write after the directory is renamed, none made again", lambda: (open(os.path.join(P("n3"), "item")).read(), os.path.exists(P("o3"))))
f = open(P("mv1"), "w"); f.write("a"); f.flush()
os.replace(P("mv1"), P("mv2"))
f.write("b"); f.close()
show("a flushed writer follows its renamed file", lambda: (open(P("mv2")).read(), os.path.exists(P("mv1"))))
f = open(P("mv3"), "w"); f.write("a"); f.flush()
os.rename(P("mv3"), P("mv4"))
f.write("b"); del f
show("a dropped writer read back under its file's new name", lambda: open(P("mv4")).read())
# a writer is bound to the file it opened, not its path: os.replace over it leaves its writes to the replaced file
p8 = P("rp")
h = open(p8, "w"); h.write("old"); open(p8).close()
with open(P("rp-tmp"), "w") as t:
    t.write("NEW DATA")
os.replace(P("rp-tmp"), p8); h.close()
show("held writer, its file replaced", lambda: open(p8).read())
h = open(p8, "w"); h.write("a"); h.flush(); os.remove(p8); h.write("b"); h.close()
def gone():
    try:
        return open(p8).read()
    except FileNotFoundError as e:
        return type(e).__name__
show("held writer, its file removed, then written and closed", gone)
# its close writes only what CPython's buffer still holds, at its position: a large write went through at once
# (9 MiB: above CPython's buffer on any file system)
p9 = P("big")
h = open(p9, "w"); h.write("x" * (9 << 20)); open(p9).close()
with open(p9, "w") as g:
    g.write("new")
h.close()
show("large held writer, truncated by a later writer", lambda: open(p9).read())
# a dropped writer in a renamed directory reads back under the new name; a held writer whose file was renamed writes
# its buffer at its close over what another writer put there since, as CPython's
os.mkdir(P("o4")); f = open(os.path.join(P("o4"), "item"), "w"); f.write("dropped"); del f
os.rename(P("o4"), P("n4"))
show("dropped writer in a renamed directory, read under the new name", lambda: open(os.path.join(P("n4"), "item")).read())
h = open(P("rn1"), "w"); h.write("A")
os.rename(P("rn1"), P("rn2")); open(P("rn2"), "w").write("BBBB"); h.close()
show("held writer, its file renamed, then rewritten under the new name", lambda: open(P("rn2")).read())
