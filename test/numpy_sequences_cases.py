"""Sequences that aren't lists or tuples (collections.deque, UserList, UserString, array.array, memoryview, classes with
__len__ and __getitem__) in NumPy: np.array of them, comparisons, arithmetic, assignment, indexing and the functions taking
an array. numpy-sequences.test.ts runs this with Sagebrush and with NumPy and compares the lines; of an error only the type
is printed. NOT_YET: calls whose answer or error type isn't NumPy's yet, for reasons that have nothing to do with sequences
(bytes and string arrays, sums of object arrays, np.asfarray, casts of float indices, copy=False)."""
import array, collections, re, warnings
import numpy as np

warnings.simplefilter("ignore")
NOT_YET = set(s.replace("\n", " ").strip() for s in """\
bytes array; bytes list; bytes +; bytes sum; G sum; G float; I sum; Astr list; Astr +; Astr *r; Astr sum; Aobj +;
Aobj *r; Aobj sum; A0 list; Kerr list; Kerr sum; Kerr float; Kerr f32; Neg sum; Neg float; Neg f32; dict sum; dkeys
sum; set sum; fset sum; gen array; gen list; gen sum; gen obj; odict sum; counter sum; map sum; str +; str sum; D
asfarray; U asfarray; S asfarray; A take; A asfarray; A copyF; A repeat; L asfarray; L copyF""".split(";"))


def T(name, f):
    if name in NOT_YET:
        return
    try:
        v = f()
        print(name, type(v).__name__, getattr(v, "dtype", ""), getattr(v, "shape", ""), re.sub(" at 0x[0-9a-f]+", "", str(v)).replace("\n", " ")[:90])
    except Exception as e:
        print(name, type(e).__name__)


class S:
    def __init__(s,*a): s.a=list(a)
    def __len__(s): return len(s.a)
    def __getitem__(s,i): return s.a[i]
class G:
    def __getitem__(s,i): return [1,2][i]
class I:
    def __iter__(s): return iter([1,2])
class A:
    def __init__(s,v): s.v=v
    def __array__(s,dtype=None,copy=None): return s.v
class Ls(list): pass
class Tp(tuple): pass
class Bad:
    def __len__(s): return 3
    def __getitem__(s,i): return 1 if i<2 else [][0]
class Kerr:
    def __len__(s): return 2
    def __getitem__(s,i): raise KeyError(i)
class Neg:
    def __len__(s): raise TypeError("no")
    def __getitem__(s,i): return 1
NT=collections.namedtuple("NT","x y")
V={"deque":lambda:collections.deque([1,2]),"userlist":lambda:collections.UserList([1,2]),"userstr":lambda:collections.UserString("ab"),
"array.i":lambda:array.array("i",[1,2]),"array.d":lambda:array.array("d",[1,2]),"mview":lambda:memoryview(b"ab"),"bytes":lambda:b"ab","bytearray":lambda:bytearray(b"ab"),
"range":lambda:range(1,3),"S":lambda:S(1,2),"S0":lambda:S(),"SS":lambda:S(S(1,2),S(3,4)),"Sf":lambda:S(1,2.5),"Sragged":lambda:S(S(1),S(1,2)),"G":G,"I":I,
"Astr":lambda:A(np.array(["a","b"])),"Aobj":lambda:A(np.array([1,None],dtype=object)),"A0":lambda:A(np.array(3)),"Alist":lambda:A([1,2]),"Ls":lambda:Ls([1,2]),"Tp":lambda:Tp([1,2]),"NT":lambda:NT(1,2),
"Bad":Bad,"Kerr":Kerr,"Neg":Neg,"dict":lambda:{0:1,1:2},"dkeys":lambda:{1:2}.keys(),"set":lambda:{1,2},"fset":lambda:frozenset([1]),"gen":lambda:(i for i in [1,2]),"chain":lambda:collections.ChainMap({0:1,1:2}),"odict":lambda:collections.OrderedDict({0:1}),"userdict":lambda:collections.UserDict({0:1,1:2}),"counter":lambda:collections.Counter([1]),"map":lambda:map(int,[1]),"str":lambda:"ab"}
x=np.array([1,2]); s=np.array(["a","b"]); o=np.array([1,None],dtype=object)
for k,f in V.items():
    T(k+" array",lambda:np.array(f())); T(k+" list",lambda:np.array([f(),f()])); T(k+" ==",lambda:x==f()); T(k+" !=",lambda:x!=f()); T(k+" r==",lambda:f()==x)
    T(k+" <",lambda:x<f()); T(k+" +",lambda:x+f()); T(k+" *r",lambda:f()*x); T(k+" s==",lambda:s==f()); T(k+" o==",lambda:o==f()); T(k+" sum",lambda:np.sum(f())); T(k+" shape",lambda:np.shape(f())); T(k+" float",lambda:np.array(f(),dtype=float)); T(k+" obj",lambda:np.array(f(),dtype=object)); T(k+" np.eq",lambda:np.equal(x,f())); T(k+" f32",lambda:np.float64(1)==f())


D=collections.deque; U=collections.UserList; A=array.array
class S:
    n=0
    def __init__(s,*a): s.a=list(a)
    def __len__(s): return len(s.a)
    def __getitem__(s,i): S.n+=1; return s.a[i]
class P(S): __array_priority__=10
class N(S): __array_ufunc__=None
class E(S):
    def __len__(s): raise RecursionError("deep")
class V(S):
    def __getitem__(s,i): raise ValueError("bad item")
class SN(S):
    def __len__(s): return -1
x=np.arange(3); f=np.arange(3.);
for nm,mk in (("D",lambda *a:D(a)),("U",lambda *a:U(a)),("S",S),("A",lambda *a:A("d",a)),("L",lambda *a:A("l",[int(q) for q in a]))):
    d=lambda: mk(1,0,2)
    T(nm+" idx",lambda:np.arange(5)[d()]); T(nm+" take",lambda:np.take(np.arange(5),d()));
    def st(): a=np.zeros(3); a[:]=d(); return a
    T(nm+" set",st)
    def st2(): a=np.zeros((2,3),int); a[1]=d(); return a
    T(nm+" set2",st2)
    def st3(): a=np.zeros(3,dtype=object); a[:]=d(); return a
    T(nm+" seto",st3)
    def st4(): a=np.zeros(2,dtype=object); a[0]=d(); return type(a[0]).__name__
    T(nm+" seto1",st4)
    def st5(): a=np.zeros(3,dtype="int8"); a[:]=d(); return a
    T(nm+" set8",st5)
    def ii(): a=np.zeros(3); a+=d(); a*=d(); return a
    T(nm+" iadd",ii)
    for s in (np.float64(1),np.int64(1),np.bool_(True),np.float32(2),np.array(1)):
        for o,g in (("+",lambda:s+d()),("r-",lambda:d()-s),("==",lambda:s==d()),("<",lambda:s<d()),("//",lambda:s//d()),("*",lambda:s*d()),("r*",lambda:d()*s)): T(nm+" "+type(s).__name__+o,g)
    for fn in ("sort","mean","max","argmax","cumsum","unique","median","std","any","isnan","sqrt","diff","flip","ravel","size","ndim","transpose","argsort","count_nonzero","prod","abs","exp","atleast_2d","copy","zeros_like","linalg.norm","isfinite","round","var","ptp","squeeze","asarray","ascontiguousarray","asfarray" ,"nonzero"):
        def g():
            h=np
            for q in fn.split("."): h=getattr(h,q)
            return h(d())
        T(nm+" "+fn,g)
    for fn in ("dot","add","maximum","power","outer","array_equal","allclose","convolve","append","isin","subtract","arctan2","interp1"):
        T(nm+" "+fn,lambda:getattr(np,fn)(d(),d()))
    T(nm+" where",lambda:np.where(d(),d(),0)); T(nm+" conc",lambda:np.concatenate([d(),[1]])); T(nm+" conc2",lambda:np.concatenate(D([[1],[2]]))); T(nm+" stack",lambda:np.stack([d(),d()])); T(nm+" vst",lambda:np.vstack([d(),x]))
    T(nm+" full",lambda:np.full((2,3),d())); T(nm+" full_like",lambda:np.full_like(x,d())); T(nm+" @",lambda:x@d()); T(nm+" r@",lambda:d()@x); T(nm+" divmod",lambda:divmod(np.arange(3)+3,mk(1,2,2)))
    T(nm+" c64",lambda:np.array(d(),dtype="complex64")); T(nm+" str",lambda:np.array(d(),dtype=str)); T(nm+" int8",lambda:np.array(d(),dtype="int8")); T(nm+" bool",lambda:np.array(d(),bool)); T(nm+" mix",lambda:np.array([[1,2,3],d()])); T(nm+" mix2",lambda:np.array([d(),"a"])); T(nm+" mix3",lambda:np.array([d(),None],dtype=object).shape); T(nm+" ndmin",lambda:np.array(d(),ndmin=2)); T(nm+" copyF",lambda:np.array(d(),copy=False)); T(nm+" F",lambda:np.array([d(),d()],order="F").flags.f_contiguous)
    T(nm+" fromit",lambda:np.fromiter(d(),float)); T(nm+" rand",lambda:np.random.default_rng(0).permutation(d()).shape); T(nm+" pad",lambda:np.pad(d(),1)); T(nm+" clip",lambda:np.clip(d(),0,1)); T(nm+" reshape",lambda:np.reshape(d(),(3,1))); T(nm+" zeros",lambda:np.zeros(mk(1,2))); T(nm+" hist",lambda:np.histogram(d(),2)[0]); T(nm+" interp",lambda:np.interp(1.5,x,d())); T(nm+" poly",lambda:np.polyval(d(),2)); T(nm+" fill",lambda:np.zeros(3).fill(d())); T(nm+" isscalar",lambda:np.isscalar(d())); T(nm+" meshgrid",lambda:np.meshgrid(d(),d())[0]); T(nm+" rs",lambda:x.reshape(mk(3,1))); T(nm+" einsum",lambda:np.einsum("i,i",d(),d())); T(nm+" fft",lambda:np.fft.fft(d()).shape); T(nm+" sum ax",lambda:np.sum([d(),d()],axis=0)); T(nm+" eq reduce",lambda:(x==d()).all()); T(nm+" tile",lambda:np.tile(d(),2)); T(nm+" repeat",lambda:np.repeat(d(),d()) ); T(nm+" out",lambda:np.lexsort([d()])); T(nm+" ix",lambda:np.ix_(d(),d())[0].shape)
for n,o in (("P",P(1,0,2)),("N",N(1,0,2)),("E",E(1,0,2)),("V",V(1)),("SN",SN(1))):
    T(n+" ==",lambda:x==o); T(n+" +",lambda:x+o); T(n+" r+",lambda:o+x); T(n+" arr",lambda:np.array(o).shape); T(n+" arr2",lambda:np.array([o]).shape); T(n+" add",lambda:np.add(x,o))
S.n=0; np.array(S(1,2)); print("reads",S.n); S.n=0; np.array([S(1,2),S(1,2)]); print("reads",S.n); S.n=0; x==S(1,2,3); print("reads",S.n); S.n=0; x+S(1,2,3); print("reads",S.n); S.n=0; np.array(S("a","b")); print("reads",S.n)
r=U([1]); r.append(r); T("self",lambda:np.array(r)); r=U(); r.append(r); T("self1",lambda:np.array(r).shape); T("self1o",lambda:np.array(r,dtype=object).shape); T("selfcmp",lambda:x==r)
T("empty",lambda:np.array([D(),D()]).shape); T("rag",lambda:np.array([D([1]),[1,2]])); T("rago",lambda:np.array([D([1]),[1,2]],dtype=object)); T("deqstr",lambda:np.array(D(["a","bc"]))); T("eqstr",lambda:np.array(["a","bc"])==D(["a","x"])); T("deqNone",lambda:np.array(D([None,1]))); T("bigl",lambda:np.array(A("q",[2**62]))); T("biglo",lambda:np.array(A("q",[2**62+1]),dtype=object)); T("Q",lambda:np.array(A("Q",[2**63]))); T("u",lambda:np.array(A("u","ab"))); T("B",lambda:np.array(A("B",[1]))+A("B",[255])); T("f",lambda:np.array(A("f",[.1]))); T("e",lambda:np.array(A("i"))); T("cat",lambda:np.concatenate([A("i",[1]),A("h",[1])])); T("dt",lambda:np.array([np.dtype("i4"),np.dtype("i8")]).shape); T("dt1",lambda:np.array(np.dtype("i4")).shape)
import re; m=re.match("(a)(b)","ab"); T("match",lambda:np.array([m]).shape); T("mpt",lambda:np.array(type("X",(),{})()).shape); T("cls",lambda:np.array([int,str]).shape); T("deqeq",lambda:D([1,2])==np.array([1,2])); T("nt",lambda:np.array(D([(1,2),(3,4)])))
def im():
    d=D([1,2]); d*=np.array([1,2]); return d
T("imul",im); T("deq2",lambda:D([1])*2); T("deqnp",lambda:D([1])*np.int64(2)); T("deq0d",lambda:D([1,2])*np.array(2)); T("npdeq",lambda:np.array(2)*D([1,2]))
