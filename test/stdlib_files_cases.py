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
