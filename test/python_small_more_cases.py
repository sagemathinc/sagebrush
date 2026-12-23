"""Small differences from CPython put right: a module's __dict__ is its code's globals(), compile()'s flags and optimize,
importlib.metadata's distributions on sys.path, zlib's Z_BLOCK and Z_PARTIAL_FLUSH. test/python_small_more_cases.out is
what CPython 3.14.10 prints (python3 -I)."""
# ---- module dicts and compile()
import ast,__main__,sys,types
print(__main__.__dict__ is globals(), vars(__main__) is globals(), len({id(__main__.__dict__),id(globals())}))
__main__.zz=5; print(zz, globals()["zz"]); globals()["yy"]=6; print(__main__.yy); del __main__.__dict__["yy"]
try: yy
except NameError as e: print(e)
import json as j; print(j.__dict__ is j.dumps.__globals__, j.__dict__ is vars(j), type(j.__dict__).__name__)
m=types.ModuleType("m"); exec("def f(): return q", m.__dict__); m.q=3; print(m.f(), m.f.__globals__ is m.__dict__)
for a in ("del m.__dict__","m.__dict__={}"):
    try: exec(a)
    except Exception as e: print(type(e).__name__, e)
class K(str): pass
m.__dict__[K("kk")]=1; print(m.kk, [k for k in m.__dict__ if k=="kk"])
print(sorted(k for k in m.__dict__ if k[0]!="_"), dir(m)[-3:]); m.__dict__.update(a=1); print(m.a); m.__dict__.pop("a"); print(hasattr(m,"a"))
def t(*a,**k):
    try: r=compile(*a,**k); print(type(r).__name__)
    except Exception as e: print(type(e).__name__,e)
    else: return r
t("1","s","eval",flags=1<<30); t("1","s","eval",optimize=3); t("1","s","func_type"); t("1","s","zz",0x400); t("1","s","zz"); t("1","s",mode="eval"); t("1",filename="s",source="2",mode="eval"); t("1","s","eval",bad=1); t("1","s","eval","x"); t("1","s","eval",0,None); t("1","s","eval",2**40); t("1"); t(source="1",filename="s",mode="eval",flags=0,dont_inherit=True,optimize=2,_feature_version=-1);t("1","s","eval",_feature_version="x"); t("1","s","eval",0,0,0,0); t("(","s","eval",0x400);t("1","s","eval",1.5);t("x=1","s","exec",ast.PyCF_ONLY_AST);t(b"1+2","s","eval",1024); t(filename="s",mode="eval"); t("1","s",3); t("1",3,"exec"); t(3,"s","exec",1024); t("1","s","exec",flags=None)
print(ast.dump(compile("1+2", "<s>", "eval", 1024)))
s='''"doc"
def f(x):
    "fdoc"
    assert x, "no"
    if __debug__: return "debug"
    return "opt"
def g():
    assert (yield)
class C:
    "cdoc"
    def h(self): "hdoc"
def loc():
    assert (u := 1)
    return "u" in locals(), loc.__code__ is not None
lam = lambda: __debug__
'''
for o in (-1,0,1,2):
    n={}; exec(compile(s,"s","exec",optimize=o),n)
    try: r=n["f"](0)
    except AssertionError as e: r="AE %s"%e
    print(o,r,n["f"].__doc__,n["C"].__doc__,n["C"].h.__doc__,type(n["g"]()).__name__,n["loc"](),n["lam"]())
    try: print(eval(compile("__debug__","s","eval",0,False,o)))
    except AssertionError as e: print("AE")
exec(compile("assert 0","s","single",optimize=1)); print("done")
exec(compile("def q():\n  assert 0, 1\n  return 5\nprint(q())","s","exec",optimize=1))
# ---- importlib.metadata
import sys,os,tempfile,importlib.metadata as M
d=tempfile.mkdtemp(); e=tempfile.mkdtemp()
def w(p,t):
    os.makedirs(os.path.dirname(p),exist_ok=True); open(p,"w").write(t)
w(d+"/review_demo-1.0.dist-info/METADATA","Metadata-Version: 2.1\nName: review-demo\nVersion: 1.0\n\nVersion: 9\n")
w(d+"/review_demo-1.0.dist-info/entry_points.txt","[review.examples]\ndemo = my_plugin:hi\n")
w(e+"/Review.Demo-2.0.dist-info/METADATA","Name: review-demo\nVersion: 2.0\n")
w(e+"/Review.Demo-2.0.dist-info/entry_points.txt","[review.examples]\nold = x:y\n")
w(e+"/other-3.egg-info/PKG-INFO","Name: other\nVersion: 3\n")
w(e+"/other-3.egg-info/entry_points.txt","[review.examples]\nb = z:q [ex]\n")
w(e+"/one-4-py3.egg-info","Name: one\nVersion: 4\n")
w(e+"/noep-4.dist-info/METADATA","Name: noep\nVersion: 4\n")
sys.path[:0]=[d,e,"/nonexistent"]
print(M.entry_points(group="review.examples"))
for n in ("review-demo","Review_Demo","other","one","noep","nothere"):
    try: print(M.version(n))
    except Exception as x: print(type(x).__name__,x)
sys.path.pop(0); print(M.version("review.demo"),list(M.entry_points(name="old")))
import shutil; shutil.rmtree(d); shutil.rmtree(e)
# ---- zlib
import zlib,random
bad=0; out=[]
for seed in range(60):
    r=random.Random(seed); wb=r.choice([15,-15,31,-9,9]); c=zlib.compressobj(0,8,wb); o=[]; data=b""
    for _ in range(r.randint(1,12)):
        k=r.random()
        if k<.45: x=bytes(r.randrange(256) for _ in range(r.choice([0,1,3,50]))); data+=x; o.append(c.compress(x).hex())
        elif k<.55: c2=c.copy(); o.append(c2.flush().hex())
        else: o.append(c.flush(r.choice([0,1,1,1,2,3,5,5])).hex())
    o.append(c.flush().hex())
    s=bytes.fromhex("".join(x for i,x in enumerate(o)))
    out.append(repr(o))
print("\n".join(out))
d=zlib.compressobj(0,8,-15); s=b""
for i in range(9): s+=d.compress(b"ab%d"%i)+d.flush(1)
s+=d.flush(); print(s.hex(), zlib.decompress(s,-15))
c=zlib.compressobj(6); s=c.compress(b"hello"*9)+c.flush(5)+c.compress(b"more")+c.flush(1)+c.flush(3)+c.flush(); print(zlib.decompress(s))
# ---- module dicts: live iterators, str subclass keys, module subclasses
import pathlib,warnings,__future__
def run(f):
    try: return f()
    except BaseException as e: return "%s: %s"%(type(e).__name__,e)
m=types.ModuleType("m"); d=vars(m)
def fresh(): d.clear(); d.update(a=1,b=2,c=3)
fresh(); it=iter(d.values()); next(it); m.b=99; print(next(it))
fresh(); it=iter(d.items()); next(it); m.b=98; print(next(it))
fresh(); it=iter(d); next(it); del m.b; m.z=1; print(list(it))
fresh(); it=iter(d); next(it); m.z=1; print(run(lambda:next(it)))
class KH(str): __hash__=lambda self: hash(str(self))
m.__dict__[KH("k")]=1; print(m.k,m.__dict__[KH("k")],KH("k") in d,d.pop(KH("k")),hasattr(m,"k")); globals()[KH("kq")]=3; print(kq)
class Mod(types.ModuleType):
    x=1
    @property
    def pp(self): return 5
mm=Mod("mm"); mm.q=1; exec("def f(): return q, globals()",mm.__dict__); print(sorted(vars(mm)),mm.pp,mm.f()[0],mm.f()[1] is mm.__dict__); mm.q=4; print(mm.f()[0])
t2=types.ModuleType("t2"); exec("import sys,types\nclass M(types.ModuleType): pass\ndef g(): return globals()",t2.__dict__); t2.__class__=t2.M; print(t2.__dict__ is t2.g())
# ---- compile()'s optimize, flags, _feature_version, modes and arguments
exec(compile("'hi'","s","single",0,False,2))
exec(compile("from __future__ import annotations\ndef f(x: __debug__): pass\nprint(f.__annotations__)","s","exec",0,False,1))
n={}; exec(compile('class C: "doc"\nclass E:\n "a"\n "b"\ndef f():\n "a"\n "b"\n',"s","exec",0,False,2),n); print([("__doc__" in vars(n[c]),n[c].__doc__) for c in "CE"],n["f"].__doc__)
for s in ("assert (yield 1)","assert (yield from 1)","class C:\n assert __debug__, (yield)","async def f():\n assert (yield from x)","assert lambda: await x"): print(repr(s),type(run(lambda:compile(s,"s","exec",optimize=1))).__name__)
T="def f(x: int): pass"
def ann(c,**k): n={}; exec(c,n,**k); return n["f"].__annotations__
print(ann(compile(T,"s","exec",__future__.annotations.compiler_flag)),ann(compile(T,"s","exec")))
exec("""from __future__ import annotations
print(ann(compile(T,"s","exec")),ann(compile(T,"s","exec",0,True)),ann(compile(T,filename="s",mode="exec")))
n={}; exec(T,n); print(n["f"].__annotations__); n={}; exec(*[T,n]); print(n["f"].__annotations__)
def g(): n={}; exec(T,globals=n); return n["f"].__annotations__
print(g()); n={}; exec("exec(T)",dict(T=T)|n); c=compile("1","s","eval"); print(eval(c),eval("2"))
""")
def tree(*a,**k):
    try: r=compile(*a,**k)
    except SyntaxError as e: return "%s %s %r"%(type(e).__name__,e.msg,(e.lineno,e.offset,e.text,e.end_lineno,e.end_offset))
    except Exception as e: return "%s %s"%(type(e).__name__,e)
    return ast.dump(r)
for s in ("(a:=3)","1_000","match x:\n case 1: pass\n","async def f(): pass","x: int","def f(a,/): pass","try: pass\nexcept* E: pass\n","try: pass\nexcept A, B: pass\n","type X = int","def f[T](): pass","class A[T=int]: pass","a @ b","f'{a}'","match x:\n"):
    p=None
    for v in range(3,15):
        a=tree(s,"s","exec",1024,_feature_version=v)
        if a!=p: print(repr(s),v,a)
        p=a
for s in ("x=1","x=1;y=2","x=1\ny=2","x=1\n#c\n","if 1:\n x\n","if 1: x\ny","","#c","def f():\n pass\n","(","x=","x=1\n  y=2","  x","class A: pass","if 1:\n x","x\n(","with a: b\n;"): print(repr(s),tree(s,"s","single",1024))
for s in ("(int) -> str","() -> x","(int, *str, **a) -> List[int]","(int)","int -> str","(int) -> str #c","(int) -> str\nx"): print(repr(s),tree(s,"s","func_type",1024))
for v in ((3,7),(3,14),7,(2,7),-1,14.5,"x",2**40): print(v,run(lambda:ast.dump(ast.parse("(a:=3)",feature_version=v))))
class I:
    def __init__(s,n): s.n=n
    def __index__(s): print("idx",s.n,end=" "); return 0
class P:
    def __fspath__(s): print("fsp",end=" "); return "f"
class B:
    def __bool__(s): print("bool",end=" "); return False
print(run(lambda:type(compile("x",42,"eval",_feature_version=None)).__name__))
print(run(lambda:type(compile(foo=1)).__name__))
print(run(lambda:type(compile("1","s","eval",0,0,0,0)).__name__))
print(run(lambda:type(compile("1","s","eval",0,0,0,0,0)).__name__))
print(run(lambda:type(compile("1","s","eval",0,0,0,_feature_version=1,foo=2)).__name__))
print(run(lambda:type(compile("1","s","eval",0,0,0,foo=1)).__name__))
print(run(lambda:type(compile("1","s","eval",0,0,0,flags=1)).__name__))
print(run(lambda:type(compile("1","s","eval",flag=1)).__name__))
print(run(lambda:type(compile("1","s","eval",flags=1,flag=1)).__name__))
print(run(lambda:type(compile("1","s",foo=1)).__name__))
print(run(lambda:type(compile("1","s",source=1)).__name__))
print(run(lambda:type(compile("1",mode="eval",source=1)).__name__))
print(run(lambda:type(compile("1",mode="eval",filename="s",source=1)).__name__))
print(run(lambda:type(compile()).__name__))
print(run(lambda:type(compile(1,2,3,4,5,6,7,8)).__name__))
print(run(lambda:type(compile(source=1,filename=2,mode=3,flags=4,dont_inherit=5,optimize=6,_feature_version=7,x=8)).__name__))
print(run(lambda:type(compile("1",P(),"eval",I(1),B(),I(2),_feature_version=I(3))).__name__))
print(run(lambda:type(compile("1",P(),"evalx",I(1),B(),I(2),_feature_version=I(3))).__name__))
print(run(lambda:type(compile("1",P(),3,I(1),B(),I(2),_feature_version=I(3))).__name__))
print(run(lambda:type(compile("1",P(),"eval",1<<30,B(),7,_feature_version=I(3))).__name__))
print(run(lambda:type(compile("1",P(),"eval",0,0,7,_feature_version=2**40)).__name__))
print(run(lambda:type(compile("1",P(),"eval",0,0,7,_feature_version=1.5)).__name__))
print(run(lambda:type(compile("1",P(),"evalx",1<<30,B(),7)).__name__))
print(run(lambda:type(compile("1",P(),"evalx",0,B(),7)).__name__))
print(run(lambda:type(compile("1",P(),"func_type",0,B(),0)).__name__))
print(run(lambda:type(compile(5,P(),"evalx",0,B(),0)).__name__))
print(run(lambda:type(compile("1","a","ev\0al",0,B(),0)).__name__))
print(run(lambda:type(compile("1","a","eval",True)).__name__))
print(run(lambda:type(compile("1","a","eval",_feature_version=-5)).__name__))
print(run(lambda:type(compile("1","a","eval",1024,_feature_version=-5)).__name__))
print(run(lambda:type(compile("1","a","eval",1024,_feature_version=99)).__name__))
print(run(lambda:type(compile("1","a","eval",1024,_feature_version=1)).__name__))
# ---- importlib.metadata's headers and path objects
import tempfile,importlib.metadata as M
warnings.simplefilter("ignore")
cases={"fold":"Name: app\nVersion:\n 1.23\n","none":"Name: app\n","empty":"","trail":"Name: a\nVersion: 1.0  \n","tab":"Version:\t2\n","up":"VERSION: 3\nVersion: 4\n","body":"Name: x\n\nVersion: 5\n","junk":"Name: x\njunk\nVersion: 6\n","multi":"Version: 7\n  b\n    c\nName: q\n","crlf":"Name: a\r\nVersion: 8\r\n\r\n","sp":"Name : a\nVersion: 9\n","blankv":"Version:\nName: e\n","lead":" x\nVersion: 10\n","noeol":"Version: 11","from":"From me\nVersion: 12\n","u":"Name: é\nVersion: é1\n","colon":": x\nVersion: 13\n","spv":"Version : 14\n","ff":"Name: a\x0cb\nVersion: 15\n","empty2":"\nVersion: 16\n","u2":"Néme: x\nVersion: 17\n"}
d=tempfile.mkdtemp()
for k,t in cases.items():
    os.makedirs(f"{d}/{k}-1.dist-info"); open(f"{d}/{k}-1.dist-info/METADATA","w",newline="").write(t)
open(f"{d}/fold-1.dist-info/entry_points.txt","w").write("[probe]\na = eg:test\n")
os.makedirs(d+"/bare-1.dist-info")
sys.path.insert(0,pathlib.Path(d))
for k in [*cases,"bare"]:
    try: print(k,ascii(M.version(k)))
    except Exception as e: print(k,type(e).__name__,e)
print(M.entry_points(group="probe"))
with warnings.catch_warnings(record=True) as w:
    warnings.simplefilter("always"); M.version("none"); print([(str(x.message),x.category.__name__) for x in w])
sys.path.pop(0)
# ---- zlib: a partial flush's bits before a full stored block
c=zlib.compressobj(0,8,-15); s=b"".join(c.flush(i) for i in (1,5,1,5,1))+c.compress(b"x"*65531)+c.flush(5)+c.flush(); print(len(s),s[:9].hex())
c=zlib.compressobj(0,8,-15); s=c.flush(1)+c.compress(b"x"*65531)+c.flush(5)+c.flush(); print(len(s),s[:9].hex())
