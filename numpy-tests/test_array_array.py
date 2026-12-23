# np.array and the functions that read data over an array.array of every typecode, empty ones and a subclass's too: its
# items with its dtype. (Where NumPy shares the memory the result is a copy here: neither is written to.)
import array, numpy as np, warnings
A=array.array
def s(f):
    try:
        r=f()
        return "%s %s %s"%(r.dtype.str,r.shape,r.tolist()) if isinstance(r,np.ndarray) else repr(r)
    except Exception as e: return "%s: %s"%(type(e).__name__,str(e)[:160])
class Sub(array.array): pass
for tc in "bBhHiIlLqQfdu":
    v="ab" if tc=="u" else [1,2,3]
    with warnings.catch_warnings():
        warnings.simplefilter("ignore")
        a=A(tc,v); e=A(tc); su=Sub(tc,v)
    for n,f in {"array":lambda x:np.array(x),"asarray":lambda x:np.asarray(x),"asanyarray":lambda x:np.asanyarray(x),"frombuffer":lambda x:np.frombuffer(x,x.typecode),"f4":lambda x:np.asarray(x,'f4'),"i8":lambda x:np.asarray(x,'i8'),"obj":lambda x:np.asarray(x,object),"U":lambda x:np.asarray(x,'U'),"list":lambda x:np.array([x,x]),"mixed":lambda x:np.array([x,[4]*len(x)]),"objlist":lambda x:np.array([x,x],object),"ndmin":lambda x:np.array(x,ndmin=2),"F":lambda x:np.array(x,order="F"),"copyT":lambda x:np.array(x,copy=True),"copyN":lambda x:np.asarray(x,copy=None),"copyFf4":lambda x:np.asarray(x,'c16',copy=False),"zl":lambda x:np.zeros_like(x),"fl":lambda x:np.full_like(x,2),"sum":lambda x:np.sum(x),"add":lambda x:np.add(x,1) ,"full":lambda x:np.full((2,len(x)),x),"full2":lambda x:np.full((2,len(x)),x,'f8'),"fromiter":lambda x:np.fromiter(x,x.typecode),"concat":lambda x:np.concatenate([x,x]),"set":lambda x:(lambda z:(z.__setitem__(slice(None),x),z)[1])(np.zeros(len(x))),"linsp":lambda x:np.linspace(x,1,2),"ndim":lambda x:np.ndim(x),"shape":lambda x:np.shape(x),"dot":lambda x:np.dot(x,x),"empty0":lambda x:np.array(x[:0]),"slice":lambda x:np.array(x[::2]),"mv":lambda x:np.array(memoryview(x)[::2]),"index":lambda x:np.arange(5)[x]}.items():
        if tc == "u" and n in ("f4", "i8", "list", "mixed", "sum", "add", "set", "linsp", "dot", "mv"):
            continue  # (text: other words, or not supported)
        for l,x in (("a",a),("e",e),("sub",su)): print(tc,n,l,"->", s(lambda: f(x)))
g = A("q", [2**62 + 1, 2**53 + 1])
print("wide", s(lambda: np.asarray(g, float)))
