"""open()'s arguments, its opener=, files over descriptors (os.fdopen, fileno, ftruncate, fsync) and CPython's tempfile.
test/open_descriptor_cases.out is what CPython 3.14.10 prints (python3 -I)."""
import os, sys, tempfile, gc, io, warnings
base = tempfile.mkdtemp()
def say(*a):
    # (the folder's own name, random, left out)
    print(*(str(x).replace(base, "BASE") for x in a))
p=base+"/fdq"; open(p,"w").write("hello\nworld\n")
def bad(fd):
    try: os.fstat(fd); return "open"
    except OSError as e: return "closed %d"%e.errno
def t(n,f):
    try: say(n, f())
    except BaseException as e: say(n, type(e).__name__, e)
for m in ("r","rb"):
    fd=os.open(p,os.O_RDONLY); f=open(fd,m); say(m,f.name==fd,f.read(3),bad(fd),f.fileno()==fd,f.writable(),f.mode); t("w",lambda: f.write("x" if m=="r" else b"x")); f.close(); say(bad(fd))
    fd=os.open(p,os.O_RDONLY); f=open(fd,m,closefd=False); f.read(); f.close(); say(bad(fd)); os.close(fd)
    fd=os.open(p,os.O_RDONLY); os.lseek(fd,6,0); f=open(fd,m); say(f.read(),f.tell()); f.close()
f=open(p,opener=lambda n,fl:(say(n,oct(fl)),os.open(n,fl))[1]); say(f.name,f.read(),f); f.close()
for m in ("w","a","x+","r+b","wb"):
    def op(n,fl): say(m,n,oct(fl)); return os.open(n,fl,0o600)
    if m=="x+": os.unlink(p)
    f=open(p,m,opener=op); f.write("q" if "b" not in m else b"q"); say(f.name); f.close(); say(open(p).read())
t("o1",lambda: open(p,opener=lambda *a: "x")); t("o2",lambda: open(p,opener=lambda *a: -3)); t("o3",lambda: open(p,opener=lambda *a: os.open(*a),closefd=False)); t("o4",lambda: open(p,opener=lambda *a: 1/0))
fd=os.open(p,os.O_RDWR); t("fdo",lambda: os.fdopen(fd,"r+").read())
t("e1",lambda: os.fdopen("x")); t("e2",lambda: os.fdopen(999))
fd=os.open(p,os.O_RDWR); os.ftruncate(fd,5); say(os.fstat(fd).st_size, os.read(fd,9)); os.close(fd); t("e4",lambda: os.ftruncate(fd,1))
d=tempfile.mkdtemp(); say(os.listdir(d))
with tempfile.TemporaryFile(dir=d) as f:
    say(os.listdir(d)); f.write(b"sample"); f.flush(); f.seek(0); say(f.read(), type(f.name).__name__, f.mode)
f=tempfile.TemporaryFile("w+",dir=d); f.write("t\nu\n"); f.seek(0); say(list(f)); del f; gc.collect(); say(os.listdir(d))
f=tempfile.TemporaryFile(dir=os.fsencode(d),prefix=b"p",suffix=b".b"); f.write(b"1"); f.close()
fd,q=tempfile.mkstemp(".s","pp",d); say(fd>2,os.path.basename(q)[:2],q[-2:],oct(os.stat(q).st_mode)); os.write(fd,b"abc"); os.close(fd); say(open(q).read()); os.unlink(q)
fd,q=tempfile.mkstemp(dir=d); f=os.fdopen(fd,"w"); f.write("via fdopen"); f.close(); say(open(q).read()); os.unlink(q)
with tempfile.NamedTemporaryFile("w+",dir=d,suffix=".txt") as f:
    f.write("n"); f.flush(); say(open(f.name).read(), os.path.exists(f.name), f.name.endswith(".txt")); n=f.name
say(os.path.exists(n))
f=tempfile.NamedTemporaryFile(dir=d,delete=False); f.close(); say(os.path.exists(f.name)); os.unlink(f.name)
with tempfile.NamedTemporaryFile(dir=d,delete_on_close=False) as f: f.write(b"z"); f.close(); say(open(f.name,"rb").read())
with tempfile.TemporaryDirectory(dir=d) as td: open(td+"/a","w").close(); os.mkdir(td+"/b"); open(td+"/b/c","w").close()
say(os.path.exists(td), os.listdir(d))
s=tempfile.SpooledTemporaryFile(max_size=10,mode="w+",dir=d); s.write("abc"); say(s._rolled); s.write("x"*20); say(s._rolled); s.seek(0); say(s.read()); s.close()

try: tempfile.mkstemp(dir="/nonexistent")
except FileNotFoundError as e: say("m1", os.path.dirname(e.filename))
t("m0",lambda: 0); t("m2",lambda: tempfile.mkdtemp(prefix=b"a",suffix="b")); t("m3",lambda: tempfile.NamedTemporaryFile("q",dir=d)); say(os.listdir(d))
say(tempfile.gettempdir() == tempfile.tempdir, os.fsdecode(tempfile.gettempdirb()) == tempfile.tempdir, tempfile.gettempprefix(), tempfile.TMP_MAX, sorted(tempfile.__all__)); os.rmdir(d)
p=base+"/fdq"
for m in ("w","r+","a","wb","ab+"):
    f=open(p,m); fd=f.fileno(); f.write("one" if "b" not in m else b"one"); f.flush(); os.write(fd,b"two"); f.write("3" if "b" not in m else b"3"); f.close(); say(m, open(p,"rb").read(), bad(fd))
f=open(p,"w"); f.write("abc"); f.flush(); say(os.fstat(f.fileno()).st_size, os.lseek(f.fileno(),0,1)); os.close(f.fileno()); t("closed",f.close)
h=open(base+"/fdq3","w"); h.write("zz")
h.close(); say(open(base+"/fdq3").read()); f=open(p,"w"); f.close(); t("cf",f.fileno)
os.truncate(p,3) if hasattr(os,"truncate") else None; say(os.stat(p).st_size); t("tr",lambda: os.truncate(base+"/none",3)); os.truncate(p,1); say(os.stat(p).st_size)
f=open(p,"w"); say(os.fsync(f),os.fsync(f.fileno()),os.fdatasync(f)); f.close(); t("fs",lambda: os.fsync(999)); t("fs2",lambda: os.fsync("a")); t("fs3",lambda: os.fsync(f))

warnings.simplefilter("ignore")
p=base+"/fdz"; open(p,"w").write("old")
for m in ("","b","t","+","r","rr","rw","wa","rt","rtb","r+b","br","+r","r++","U","rU","wxx","q","xw","r b",None,3,b"r","ab+","tr","t+w"):
    for kw in ({},{"encoding":"utf-8"},{"errors":"strict"},{"newline":""},{"buffering":0},{"buffering":-5},{"buffering":None},{"newline":"x"},{"newline":3},{"encoding":3},{"encoding":"no-such"},{"errors":4},{"closefd":False}):
        try: f=open(p,m,**kw); r=f.mode; f.close()
        except Exception as e: r=type(e).__name__,str(e)
        say(repr(m),kw,r,os.path.getsize(p))
    open(p,"w").write("old")

import shutil; shutil.rmtree(base)

# ---- a reader opened on an empty file sees what is appended to it after
base = tempfile.mkdtemp(); p = base + "/e"
w = open(p, "a"); r = open(p); b = open(p, "rb"); w.write("x\n"); w.flush(); say(repr(r.read()), b.read(), r.name, r.mode, b.mode, r.tell())
w.write("y\nz"); w.flush(); say(list(r), b.readline(), b.tell()); w.close(); r.close(); b.close(); t("closed", r.read)
open(p, "w").close(); r = open(p); say(repr(r.read()), repr(r.readline()), list(r), r.seek(0), r.writable()); t("w", lambda: r.write("a")); r.close()
shutil.rmtree(base)
