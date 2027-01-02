# np.pad: every mode, dtype, width and keyword, against NumPy 2.5.1 (results, dtypes, memory order, errors)
import random
import warnings
import numpy as np
warnings.simplefilter("ignore")
def show(tag, f):
    try:
        r = f()
        print(tag, repr(r.tolist()), r.dtype, r.shape, r.flags.c_contiguous, r.flags.f_contiguous, r.flags.owndata, type(r).__name__)
    except Exception as e: print(tag, type(e).__name__ + ':', e)
MODES = ["constant","edge","empty","linear_ramp","maximum","mean","median","minimum","reflect","symmetric","wrap"]
arrs = {}
for dt in ["i1","u1","i4","i8","u8","f4","f8","c8","c16","?","O"]:
    arrs["v"+dt] = np.array([1,3,0,2,7]).astype(dt)
    arrs["m"+dt] = np.array([[5,1,2],[0,4,9]]).astype(dt)
arrs["F"] = np.asfortranarray(np.arange(6.).reshape(2,3)); arrs["T"] = np.arange(24).reshape(2,3,4).transpose(2,0,1)
arrs["neg"] = np.arange(7)[::-2]; arrs["one"] = np.array([4]); arrs["1x3"] = np.array([[1,2,4]]); arrs["0d"] = np.array(3.5)
arrs["e"] = np.zeros((0,)); arrs["e2"] = np.zeros((2,0)); arrs["nan"] = np.array([1.,np.nan,3.]); arrs["big"]=np.arange(1.,60).reshape(1,59)*0.1
arrs["mat"] = np.matrix([[1,2],[3,4]]); arrs["l"] = [1,2,4]
W = [0, 1, 2, (1,3), (7,0), (0,11), ((1,2),(3,0)), ((1,),(2,)), 25, ((1,1),(0,0),(2,3))]
def empt(a, w):
    r = np.pad(a, w, mode="empty"); r = r.copy(order="K"); return np.zeros(r.shape, r.dtype)
for k, a in arrs.items():
    for m in MODES:
        for w in W if k[1:] in ("i8","u1","f4","c16","O") or k in ("F","e2","1x3") else W[2:8]:
            if m == "empty": show((k,m,w), lambda: empt(a,w))
            else: show((k,m,w), lambda: np.pad(a,w,mode=m) if m!="constant" else np.pad(a,w))
KW = [("reflect",dict(reflect_type="odd")),("symmetric",dict(reflect_type="odd")),("reflect",dict(reflect_type="even")),("reflect",dict(reflect_type="xx")),
 ("linear_ramp",dict(end_values=5)),("linear_ramp",dict(end_values=(5,-4))),("linear_ramp",dict(end_values=((5,-4),(1,2)))),("linear_ramp",dict(end_values=2.5)),("linear_ramp",dict(end_values=1j)),("linear_ramp",dict(end_values=[[1],[2]])),
 *[(m,dict(stat_length=s)) for m in ("maximum","minimum","mean","median") for s in (0,1,2,(3,2),(2,1),((1,2),(2,1)),100,None,-1,1.5,(0,2))],
 ("edge",dict(stat_length=1)),("constant",dict(end_values=1)),("constant",dict(constant_values=(1,2))),("wrap",dict(foo=1)),("nope",{}),(None,{}),(3,{}),(["edge"],{})]
for k in ("vu1","vi8","vf4","vc16","v?","vO","mf8","F","one","0d","e","nan","neg"):
    for m, kw in KW:
        for w in (1,(2,3),9,((0,2),(3,1))): show((k,m,w,sorted(kw.items())), lambda: np.pad(arrs[k],w,m,**kw))
class I(int): pass
E3 = np.arange(6).reshape(2,3)
for w in ({0:1},{1:(1,2)},{-1:(1,2),0:0},{},{0:(1,)},{0:[1,2]},{0:1.0},{2:1},{0:True},{0:I(2)},{0:-1},{0:np.int64(1)},{"a":1},1.0,[1.0],"a",None,-1,(1,-1),((1,2),(3,-4)),[1,2,3],[[1,2,3]],[],np.uint8(1),np.int8(2),True,[[[1,2]]],((1,2),(3,4),(5,6))):
        for m in ("constant","wrap","mean"): show((repr(w),m), lambda: np.pad(E3,w,m))
log=[]
def f(v, pw, ax, kw):
    log.append((v.tolist(), tuple(int(i) for i in pw), ax, dict(kw), v.shape)); p = kw.get("padder", 10); v[:pw[0]] = p;
    if pw[1]: v[-pw[1]:] = p+1
show("fn", lambda: np.pad(E3, 2, f)); show("fn2", lambda: np.pad(E3, ((1,0),(0,2)), f, padder=100)); show("fn0", lambda: np.pad(np.array(3), 1, f)); print(log)
def bad(v, pw, ax, kw): raise KeyError("x")
show("bad", lambda: np.pad(E3, 1, bad)); show("ret", lambda: np.pad(E3, 1, lambda *a: 5))
for a in (lambda: np.pad(E3), lambda: np.pad(), lambda: np.pad(E3,1,"constant",0), lambda: np.pad(array=E3,pad_width=1,mode="edge"), lambda: np.pad(E3,1,constant_values=None), lambda: np.pad([[1],[2,3]],1), lambda: np.pad(["ab","c"],1,"edge"), lambda: np.pad(["ab","c"],1,constant_values="xyz"), lambda: np.pad(["ab","c"],2,"wrap"), lambda: np.pad(["ab","c"],2,"symmetric")): show("sig", a)
print(np.pad.__module__, np.pad.__name__)
a = np.arange(5.); a.flags.writeable = False; b = np.pad(a, 0, "wrap"); print(b.flags.writeable, np.shares_memory(a,b), np.pad(a,0) is a)
R = random.Random(5)
for i in range(300):
    sh = tuple(R.randint(1,5) for _ in range(R.randint(1,3))); x = np.array([R.randint(-9,9) for _ in range(int(np.prod(sh)))], R.choice(["i4","f8","u1","f4","i8"]) if 0 else R.choice(["i4","f8","f4","i8"])).reshape(sh)
    if R.random()<.3: x = x.T
    w = [(R.randint(0,8),R.randint(0,8)) for _ in sh]; m = R.choice(MODES[1:2]+MODES[3:]); kw = {}
    if m in ("reflect","symmetric"): kw = dict(reflect_type=R.choice(["even","odd"]))
    if m in ("mean","median","minimum","maximum") and R.random()<.7: kw = dict(stat_length=[(R.randint(1,6),R.randint(1,6)) for _ in sh])
    if m == "linear_ramp": kw = dict(end_values=[(R.randint(-9,9),R.randint(-9,9)) for _ in sh])
    show(i, lambda: np.pad(x,w,m,**kw))
for dt in ("i1","u1","i4","u4","i8","u8","f4","c8","?","O"):
    for c in (-1.5, 1e10, 300, -1, np.float64(2.7), np.float32(-3.5), np.int8(-2), np.uint8(200), True, 1+2j, np.nan, np.inf, 1e300, "3", None, (1.5,-1), ((1.5,2.5),(-3.5,4))):
        for k in ("constant_values", "end_values")[:1 if c in ("3", None, 1e10, np.inf, 1e300) or c != c else 2]:
            if c is None and dt[0] in "iu" or dt == "u8" and "-" in repr(c):
                continue
            show((dt, c, k), lambda: np.pad(np.array([[1,2],[3,4]], dt), 1, "constant" if k[0]=="c" else "linear_ramp", **{k: c}))


# what a function gets, and constants converted at each assignment: their warnings and errors, and an unused one
def show(name, f):
    with warnings.catch_warnings(record=True) as w:
        warnings.simplefilter("always")
        try: a = f(); r = (a.dtype.str, a.tolist(), [type(x).__name__ for x in a.ravel().tolist()[:2]])
        except NotImplementedError: r = "not implemented"
        except Exception as e: r = (type(e).__name__, str(e))
    print(name, r, [(x.category.__name__, str(x.message)) for x in w])
def scale(v, w, axis, kw): v[:w[0]] = v[w[0]] * w[0] // 2
def fill(v, w, axis, kw): v[:w.copy()[0]] = 3
seen = []
def look(v, w, axis, kw): seen.append((type(w).__name__, [type(x).__name__ for x in w], [int(x) for x in w], axis))
show("scale", lambda: np.pad(np.array([100], np.int8), (2, 0), scale)); show("fill", lambda: np.pad([[1]], ((1, 0), (0, 1)), fill))
for w in (1, (1, 2), ((1, 2),), ((1,), (2,)), ((1, 0), (0, 1)), {0: 1}, {1: (1, 2)}, [1, 2], np.int8(1), np.array([[1, 2]], "i2")):
    show("look %r" % (w,), lambda: np.pad(np.ones((1, 2), "i1"), w, look))
print(seen)
C = [1+1j, (1+1j, 2-3j), 300+1j, complex(np.nan, 1), complex(1, np.nan), complex(np.inf, 0), -1.0, (-1.0, 2.0), (-1, 2), (2, -1), -1, 300, (300, 1), 2.7, -2.7, np.nan, 1e300, np.complex64(5+2j),
     ((1+1j, 2), (3, 4)), ((1, 2), (3, 4)), ((1.5, 2), (3, 4)), True, [[1+1j], [2]]]
for dt in "?bBhHiIqQfdFDO":
    for k, c in enumerate(C):
        for w in (1, (0, 1), (1, 0), 0):
            if dt in "BHIQ" and k in (3, 5, 15, 16) or dt == "Q" and k in (6, 7, 8, 9, 10, 14) and w != 0 or dt in "fF" and k == 16:
                continue  # (C leaves the first cast undefined; the second gives integers past 2**53, refused here; float32's overflow has no warning here)
            show("%s %r %r" % (dt, c, w), lambda: np.pad(np.array([1], dt), w, constant_values=c))
        if k not in (3, 5, 15, 16) and not (dt == "Q" and k in (6, 7, 8, 9, 10, 14)):
            show("2d %s %r" % (dt, c), lambda: np.pad(np.ones((1, 2), dt), ((0, 1), (1, 0)), constant_values=c))
show("Q unused", lambda: np.pad(np.array([1], np.uint64), (0, 1), constant_values=(-1.0, 2.0)))
show("Q unused", lambda: np.pad(np.array([1], np.uint64), (1, 0), constant_values=(2, -1)))
