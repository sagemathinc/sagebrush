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
