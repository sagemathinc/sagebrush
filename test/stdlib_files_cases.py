# tempfile.TemporaryFile and NamedTemporaryFile (written, then read back), and codecs.open (deprecated in 3.14),
# as CPython 3.14.10. test/stdlib-files.test.ts; the .out is CPython's.
import codecs
import os
import tempfile
import warnings

f = tempfile.TemporaryFile()
f.write(b"abc\n")
f.seek(0)
print("TemporaryFile", f.read())
f.close()
print("closed", f.closed)

with tempfile.TemporaryFile("w+", encoding="utf-8") as t:
    t.write("héllo\nwörld\n")
    t.seek(0)
    print("text", list(t))

n = tempfile.NamedTemporaryFile(suffix=".dat")
n.write(b"xy")
n.flush()
n.seek(0)
name = n.name
print("named", n.read(), name.endswith(".dat"), os.path.exists(name))
n.close()
print("named closed", os.path.exists(name))

k = tempfile.NamedTemporaryFile("w", delete=False)
k.write("kept")
k.close()
print("kept", open(k.name).read())
os.remove(k.name)

path = os.path.join(tempfile.gettempdir(), "sb_codecs_case.txt")
with warnings.catch_warnings(record=True) as rec:
    warnings.simplefilter("always")
    w = codecs.open(path, "w", "utf-8")
    w.write("héllo\r\nend")
    w.close()
    r = codecs.open(path, "r", encoding="utf-8")
    print("codecs", repr(r.read()))
    r.close()
    b = codecs.open(path, "rb")
    print("codecs bytes", b.read())
    b.close()
print("warnings", [(w.category.__name__, str(w.message)) for w in rec])
try:
    codecs.open(path, "r", "no-such-codec")
except LookupError as e:
    print("LookupError", e)
os.remove(path)


# (round 2, Codex on #9095: removal once, on the first close; nothing left after an error; the mode checked;
# delete_on_close; a closed file can't be re-entered; codecs.open opening the file first, any codec open() knows)
d = tempfile.mkdtemp()
f = tempfile.TemporaryFile(dir=d); f.write(b"a\nb"); f.seek(0); print("next", next(f), list(f)); f.close()
print("entries after close", os.listdir(d))
n = tempfile.NamedTemporaryFile(dir=d); nm = n.name; n.close()
open(nm, "wb").write(b"replacement"); n.close(); print("replacement kept", open(nm, "rb").read()); os.remove(nm)
for bad in [dict(encoding="not-a-codec", mode="w")]:
    try: tempfile.TemporaryFile(dir=d, **bad)
    except LookupError as e: print("LookupError", e)
    try: tempfile.NamedTemporaryFile(dir=d, **bad)
    except LookupError as e: print("LookupError", e)
print("entries after errors", os.listdir(d))
try: tempfile.NamedTemporaryFile(mode="wxx", dir=d)
except ValueError as e: print("ValueError", e)
print("entries after wxx", os.listdir(d))
with tempfile.NamedTemporaryFile(dir=d, delete_on_close=False) as k:
    k.close(); print("deferred", os.path.exists(k.name))
print("after with", os.path.exists(k.name))
try: tempfile.NamedTemporaryFile(delte=False)
except TypeError as e: print("TypeError")
c = tempfile.TemporaryFile(dir=d); c.close()
try:
    with c: pass
except ValueError as e: print("ValueError", e)
p = os.path.join(d, "c.txt")
open(p, "wb").write(b"\xef\xbb\xbfA")
r = codecs.open(p, "r", "utf-8-sig"); print("utf-8-sig", repr(r.read())); r.close()
open(p, "wb").write(b"\x80")
r = codecs.open(p, "r", "cp1252"); print("cp1252", repr(r.read())); r.close()
for m in ("rt", "wt", "rbb"):
    try: codecs.open(p, m, "utf-8")
    except ValueError as e: print("ValueError", m, e)
try: codecs.open(os.path.join(d, "missing"), "r", "no-such")
except FileNotFoundError as e: print("FileNotFoundError")
open(p, "wb").write(b"old")
try: codecs.open(p, "w", "no-such")
except LookupError as e: print("LookupError", e, open(p, "rb").read())
os.remove(p); os.rmdir(d)


# (round 3, Codex on #9095: codecs.open's r+ writes where the read left it; open()'s mode rules, in its words)
d3 = tempfile.mkdtemp()
p3 = os.path.join(d3, "r.txt")
open(p3, "wb").write(b"abcdef")
with warnings.catch_warnings():
    warnings.simplefilter("ignore")
    c3 = codecs.open(p3, "r+", "utf-8")
    c3.read(1)
    c3.write("x")
    c3.close()
    print("r+", open(p3, "rb").read())
    for m3 in ("wx", "xw", "rwx", "xwb", ""):
        try:
            tempfile.NamedTemporaryFile(mode=m3, dir=d3)
        except ValueError as e:
            print("mode", repr(m3), e)
    try:
        codecs.open(p3, "", "utf-8")
    except ValueError as e:
        print("codecs mode", e)
print("left", sorted(os.listdir(d3)))
os.remove(p3)
os.rmdir(d3)
