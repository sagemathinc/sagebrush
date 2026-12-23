"""What a file on disk is left as when open() and the os calls on descriptors are refused or raise, who closes a
descriptor then, and where a file over one stands. test/file_refused_cases.out is what CPython 3.14.10 prints (python3 -I)."""
import os, sys, tempfile, io, warnings, stat, gc
base = tempfile.mkdtemp()
p = base + "/f"
def fresh(data=b"abcdef"):
    with open(p, "wb") as f: f.write(data)
def size(): return os.path.getsize(p) if os.path.exists(p) else None
def state(fd):
    try: os.fstat(fd); return "open"
    except OSError as e: return "closed"
def say(*a): print(*(str(x).replace(base, "BASE") for x in a))
def t(name, f, *fds):
    try: r = f()
    except BaseException as e:
        r = ("%s: %s " % (type(e).__name__, e)).replace("directory: %s " % (fds[:1] or (-1,)), "directory: FD ")
        e = None
    if hasattr(r, "close"): r.close(); r = "a file"
    say(name, "->", r, "| size", size(), *[state(fd) for fd in fds])
class I:
    def __init__(self, n): self.n = n
    def __index__(self): return self.n
class P:
    def __init__(self, n): self.n = n
    def __fspath__(self): return self.n
class F:
    def __init__(self, n): self.n = n
    def fileno(self): return self.n

# ---- arguments refused before the file is touched, and those refused after
for m in ("w", "r", "a", "r+", "wb", "x"):
    for kw in ({"buffering": 2**31}, {"buffering": -2**31 - 1}, {"buffering": 2**70}, {"errors": "\0"}, {"newline": "\0"}, {"encoding": "\0"}, {"encoding": "a\0"},
               {"encoding": ""}, {"encoding": "no-such"}, {"errors": ""}, {"errors": "no-such"}, {"buffering": 0}, {"newline": "q"}, {"encoding": "", "buffering": 0}):
        fresh(); t("%s %r" % (m, kw), lambda: open(p, m, **kw))
for m in ("r", "w", "r+", "a", "rb", "x"):
    t("missing %s buffering=0" % m, lambda: open(base + "/none/x", m, buffering=0))
fresh(); t("mode NUL", lambda: open(p, "w\0"))
for name, a in (("None", None), ("-1", -1), ("NUL", p + "\0"), ("bytes NUL", os.fsencode(p) + b"\0"), ("float", 1.5), ("2**40", 2**40), ("-2**40", -2**40), ("list", []), ("I(-1)", I(-1)),
                ("P(int)", P(3)), ("P(None)", P(None)), ("P(NUL)", P("a\0")), ("complex", 1j)):
    for m in ("r", "w", "rb+"): t("open(%s, %r)" % (name, m), lambda: open(a, m))
calls = []
def op(n, fl): calls.append(1); return os.open(p, fl)
t("NUL path, opener", lambda: open("a\0b", "w", opener=op)); say(calls)
t("NUL path, 'r', opener", lambda: open("a\0b", opener=op)); say(calls)

# ---- a descriptor given to open(): what is refused, and who closes it
for m in ("r", "w", "a", "r+", "rb", "wb", "ab", "r+b", "x"):
    for kw in ({"buffering": 0}, {"newline": "q"}, {"encoding": "no-such"}, {"buffering": 1}, {"closefd": False}, {"closefd": False, "buffering": 0}):
        fresh(); fd = os.open(p, os.O_RDWR); t("fd %s %r" % (m, kw), lambda: open(fd, m, **kw), fd)
        try: os.close(fd)
        except OSError: pass
        got = []
        def opener(n, fl): got.append(os.open(n, fl & ~os.O_EXCL)); return got[0]
        if "closefd" not in kw: fresh(); t("opener %s %r" % (m, kw), lambda: open(p, m, opener=opener, **kw), *got[:1]); say([state(x) for x in got])
try: fd = os.open(base, os.O_RDONLY)
except NotImplementedError: fd = None  # (the browser's file system opens no folder)
for m in ("r", "rb") if fd is not None else ():
    t("a folder's %s" % m, lambda: open(fd, m), fd); t("a folder's %s, closefd=False" % m, lambda: open(fd, m, closefd=False), fd); t("a folder's fdopen", lambda: os.fdopen(fd, m), fd)
if fd is not None: os.close(fd)
t("a folder, opener", lambda: open(base, opener=os.open)); t("a folder", lambda: open(base)); t("a folder w", lambda: open(base, "w"))
for n in (-1, 2**31, 2**45, -2**45, True, 999, "x", None, 1.0): t("opener gives %r" % (n,), lambda: open(p, "r", opener=lambda *a: n, closefd=True) if n is not True else "skipped")
for n in (-1, 2**31, 999): t("fdopen(%r)" % n, lambda: os.fdopen(n))
fd = os.open(p, os.O_RDONLY); t("open(I(fd))", lambda: open(I(fd), "rb", closefd=False).read(), fd); os.close(fd)

# ---- a warning made an error is raised before the file is opened
with warnings.catch_warnings():
    warnings.simplefilter("error")
    for m in ("wb", "ab", "rb", "r+b"):
        fresh(); calls.clear(); t("warning %s" % m, lambda: open(p, m, buffering=1)); t("warning, opener", lambda: open(p, m, buffering=1, opener=op)); say(calls)
        fd = os.open(p, os.O_RDWR); t("warning, fd", lambda: open(fd, m, 1), fd); os.close(fd)

# ---- appending over a descriptor that doesn't
for m in ("a", "ab", "a+", "a+b"):
    for kw in ({}, {"buffering": 0} if "b" in m else {"buffering": 1}):
        Z = b"Z" if "b" in m else "Z"
        fresh(); fd = os.open(p, os.O_RDWR); f = os.fdopen(fd, m, **kw); at = f.tell(); r = f.read() if "+" in m else None; f.write(Z); f.close(); say(m, kw, at, repr(r), open(p, "rb").read())
        fresh(); f = open(p, m, opener=lambda n, fl: os.open(n, os.O_RDWR), **kw); at = f.tell(); f.write(Z); f.close(); say(m, kw, at, open(p, "rb").read())
        fresh(); fd = os.open(p, os.O_RDWR); f = os.fdopen(fd, m, **kw); f.seek(1); f.write(Z); f.close(); say(m, kw, "seek(1)", open(p, "rb").read())
fresh(); fd = os.open(p, os.O_RDWR | os.O_APPEND); f = os.fdopen(fd, "r+b"); f.write(b"Z"); say(f.tell()); f.close(); say(open(p, "rb").read())

# ---- a refused read takes nothing
for how in ({"buffering": 0}, {}):
    for meth in ("readinto", "readinto1"):
        fresh(); f = open(os.open(p, os.O_RDONLY), "rb", **how)
        if hasattr(f, meth): t(meth, lambda: getattr(f, meth)(b"xx")); t(meth, lambda: getattr(f, meth)("xx")); t(meth, lambda: getattr(f, meth)(5))
        say(f.tell(), f.read()); f.close(); t("closed", lambda: f.readinto(bytearray(2)))
fresh(); f = open(p, "r+b", buffering=0); t("r+b", lambda: f.readinto(b"xx")); say(f.tell()); t("whence", lambda: f.seek(0, 999)); t("whence", lambda: f.seek(0, 2)); t("neg", lambda: f.seek(-1)); f.close()
fresh(); f = open(p, "wb", buffering=0); t("wb", lambda: f.readinto(bytearray(3))); f.close()

# ---- the position a descriptor and its file share
for m in ("r+b", "rb"):
    fresh(b"abc"); f = os.fdopen(os.open(p, os.O_RDWR), m); f.read(1); os.lseek(f.fileno(), 0, 0); say(m, f.tell()); os.lseek(f.fileno(), 2, 0); say(f.tell(), f.read()); f.close()
fresh(); f = open(p, "wb", buffering=0); f.write(b"abc"); os.close(f.fileno()); t("closed below", f.tell); t("closed below", lambda: f.write(b"x")); t("closed below", f.close)
fresh(); f = open(os.open(p, os.O_RDONLY), "rb", buffering=0); f.read(2); os.close(f.fileno()); t("closed below", f.tell); t("closed below", lambda: f.read(1)); t("closed below", f.close)

# ---- os.truncate and os.ftruncate
fresh(); t("3 args", lambda: os.truncate(p, 2, 3)); t("1 arg", lambda: os.truncate(p)); t("0 args", lambda: os.truncate()); t("kw", lambda: os.truncate(path=p, length=4)); t("bad kw", lambda: os.truncate(p, size=1)); t("twice", lambda: os.truncate(p, 1, length=1))
fresh(); fd = os.open(p, os.O_RDWR); t("index", lambda: os.truncate(I(fd), 5)); t("fd", lambda: os.truncate(fd, 4)); t("ftruncate kw", lambda: os.ftruncate(fd, length=3)); t("ftruncate kw", lambda: os.ftruncate(fd=fd, length=2))
t("ftruncate(I)", lambda: os.ftruncate(I(fd), 1)); t("ftruncate 1", lambda: os.ftruncate(fd)); t("ftruncate 3", lambda: os.ftruncate(fd, 1, 2)); t("length", lambda: os.truncate(p, "a")); t("length", lambda: os.truncate(p, 1.0)); t("length", lambda: os.truncate(p, I(1))); t("length", lambda: os.truncate(p, 2**70)); t("neg", lambda: os.truncate(p, -1)); t("neg fd", lambda: os.truncate(fd, -1)); os.close(fd)
t("NUL", lambda: os.truncate(p + "\0", 1)); t("None", lambda: os.truncate(None, 1)); t("list", lambda: os.truncate([], 1)); t("-1", lambda: os.truncate(-1, 1)); t("2**40", lambda: os.truncate(2**40, 1)); t("folder", lambda: os.truncate(base, 0)); t("bytes", lambda: os.truncate(os.fsencode(p), 0)); t("P", lambda: os.truncate(P(p), 3)); t("P(int)", lambda: os.truncate(P(3), 3))
fd = os.open(p, os.O_RDONLY); t("read only", lambda: os.truncate(fd, 0), fd); t("read only", lambda: os.ftruncate(fd, 0), fd); os.close(fd)
say(os.truncate in os.supports_fd)

# ---- fsync and fdatasync
fd = os.open(p, os.O_RDWR)
for f in (os.fsync, os.fdatasync):
    for name, a in (("fd", fd), ("F(fd)", F(fd)), ("I(fd)", I(fd)), ("F(I)", F(I(fd))), ("F('a')", F("a")), ("-1", -1), ("F(-1)", F(-1)), ("2**31", 2**31), ("F(2**31)", F(2**31)), ("None", None), ("1.5", 1.5)): t("%s %s" % (f.__name__, name), lambda: f(a))
    t("kw", lambda: f(fd=fd)); t("none", lambda: f()); t("two", lambda: f(fd, fd)); t("bad kw", lambda: f(x=fd))
os.close(fd)

# ---- a dropped file's bytes and a later truncation
def dropped(what, then):
    f = open(p, "w"); f.write("abcdef"); del f; gc.collect()
    then(); say(what, open(p, "rb").read())
def through(n):
    fd = os.open(p, os.O_RDWR); os.ftruncate(fd, n); os.close(fd)
dropped("truncate(3)", lambda: os.truncate(p, 3)); dropped("truncate(0)", lambda: os.truncate(p, 0)); dropped("truncate(8)", lambda: os.truncate(p, 8)); dropped("ftruncate(2)", lambda: through(2))
def raw(flags, data):
    fd = os.open(p, flags); r = os.read(fd, 3) if flags & 2 else None; os.write(fd, data); os.close(fd); say(r)
dropped("os.open, truncated", lambda: raw(os.O_WRONLY | os.O_TRUNC, b"XY"))
f = open(p, "w"); f.write("abc"); os.ftruncate(f.fileno(), 2); f.close(); say(open(p, "rb").read())
# (a file still open for appending: what it has not written goes after the cut)
for m, x in (("ab", b"XYZ"), ("a", "XYZ"), ("a+b", b"XYZ"), ("a+", "XYZ")):
    for what, cut in (("ftruncate", lambda f: os.ftruncate(f.fileno(), 1)), ("truncate", lambda f: os.truncate(p, 1)), ("truncate(fd)", lambda f: os.truncate(f.fileno(), 1)), ("another's", lambda f: through(1)), ("to 0", lambda f: os.truncate(p, 0)), ("to 9", lambda f: os.truncate(p, 9))):
        fresh(b"abc")
        with open(p, m) as f: f.write(x); cut(f); f.write(x)
        say(m, what, open(p, "rb").read())

# ---- modes, and folders with names that aren't UTF-8
def mode(q): return oct(stat.S_IMODE(os.stat(q).st_mode))
old = os.umask(0o002) if hasattr(os, "umask") else None
d = tempfile.mkdtemp(dir=base); say(mode(d))
with tempfile.NamedTemporaryFile(dir=base) as f: say(mode(f.name))
fd, q = tempfile.mkstemp(dir=base); os.close(fd); say(mode(q)); os.unlink(q)
os.mkdir(base + "/m1", 0o700); say(mode(base + "/m1")); os.makedirs(base + "/m2/m3", 0o700); say(mode(base + "/m2/m3")); os.mkdir(base + "/m4", mode=0o500); say(mode(base + "/m4"))
os.close(os.open(base + "/m5", os.O_CREAT | os.O_WRONLY, 0o600)); say(mode(base + "/m5"))
if old is not None: os.umask(old)
with tempfile.TemporaryDirectory(dir=base) as td:
    open(os.fsencode(td) + b"/\xff", "w").close(); os.mkdir(os.fsencode(td) + b"/d\xfe"); open(os.fsencode(td) + b"/d\xfe/\xfd", "w").close()
    say(sorted(ascii(x) for x in os.listdir(td)), sorted(os.listdir(os.fsencode(td))), os.path.exists(os.fsencode(td) + b"/\xff"), os.path.isfile(td + "/\udcff"))
say(os.path.exists(td))
import shutil; shutil.rmtree(base); say(os.path.exists(base))

# ---- left to the end of the program: the last lines of the test read these files after it
if len(sys.argv) > 1:
    print("abcdef", end="", file=open(sys.argv[1] + "/e1", "w")); os.truncate(sys.argv[1] + "/e1", 3)
    f = open(sys.argv[1] + "/e2", "w"); f.write("abcdef"); del f; fd = os.open(sys.argv[1] + "/e2", os.O_RDWR); os.ftruncate(fd, 2)
    f = open(sys.argv[1] + "/e3", "w"); f.write("abc"); os.ftruncate(f.fileno(), 2)
    print("abc", end="", file=open(sys.argv[1] + "/e4", "w")); fd = os.open(sys.argv[1] + "/e4", os.O_WRONLY | os.O_TRUNC); os.write(fd, b"XY")
