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
