"""Moving elements keeps their bytes: signaling NaNs, and 64-bit integers no double holds, in arrays over a buffer in
either byte order and in views of them in the other (NumPy 2.5.1)."""
import numpy as np

# (not here: sorting plain floats, whose NaNs NumPy makes quiet, and what makes a new array of a 64-bit integer's value,
# still refused past 2**53)
SKIP = {(d, m) for d in ("f4", "f8", "i8", "u8") for m in ("srt",)} | {(d, m) for d in ("i8", "u8") for m in ("where", "full", "lst", "emb", "item")}

S='7f800001'; N='00000000'
def mk(d, how):
    # payload arrays in raw storage: how=view (through .view) or buf (frombuffer directly)
    w={'f4':4,'c8':8,'f8':8,'c16':16,'i8':8,'u8':8,'i4':4,'i2':2}[d]
    if d=='f4': h=[S,'3f800000','ffc00005','7fa00002']
    elif d=='c8': h=[S+N,'3f800000'+S,'40000000ffa00001','c0000000'+N]
    elif d=='f8': h=['7ff0000000000001','3ff0000000000000','fff8000000000005','7ff4000000000002']
    elif d=='c16': h=['7ff0000000000001'+N*2,'3ff0000000000000'+'7ff0000000000001','4000000000000000fff4000000000001','c000000000000000'+N*2]
    elif d in('i8','u8'): h=['fffffffffffffffe','0000000000000005','fffffffffffffffd','0102030405060708']
    elif d=='i4': h=['fffffffe','00000005','fffffffd','01020304']
    else: h=['fffe','0005','fffd','0102']
    b=bytearray.fromhex(''.join(h))
    if how=='view': return b,np.frombuffer(b,'<'+d).view('>'+d)
    if how=='back': return b,np.frombuffer(b,'>'+d).view('<'+d)
    return b,np.frombuffer(b,('>' if how=='buf>' else '<')+d)
def st(b,v): return b.hex()
def scal(v): v[0]=v[2]
def selfs(v): v[0]=v[0]
def rev(v): v[:]=v[::-1]
def revc(v): v[:]=v[::-1].copy()
def flat(v): v.flat[:]=v[::-1].copy()
def flat1(v): v.flat[0]=v.flat[2]
def flats(v): v.flat[1:3]=v[2:4].copy()
def ov(v): v[1:]=v[:-1]
def fancy(v): v[np.array([0,1,2,3])]=v[np.array([3,2,1,0])]
def mask(v): v[np.array([True,False,True,False])]=v[np.array([False,True,False,True])]
def mask0(v): v[np.array([True,False,True,False])]=v[3]
def shuf(v): np.random.default_rng(3).shuffle(v)
def shuf0(v): np.random.RandomState(3).shuffle(v)
def swap(v): v[[0,1]]=v[[1,0]]
def tup(v): v[0],v[3]=v[3],v[0]
def fill(v): v.fill(v[2])
def rsh(v): v.reshape(2,2)[:]=v.reshape(2,2).T.copy()
def rs2(v): v.reshape(2,2)[0]=v.reshape(2,2)[1]
def item0(v): v.reshape(2,2)[0,1]=v.reshape(2,2)[1,0]
def zd(v): v[0:1].reshape(())[...]=v[2:3].reshape(())
def srt(v): v.sort()
M=[scal,selfs,rev,revc,flat,flat1,flats,ov,fancy,mask,mask0,shuf,shuf0,swap,tup,fill,rsh,rs2,item0,zd,srt]
R=dict(copy=lambda v:v.copy(),idx=lambda v:v[[2,0]],msk=lambda v:v[np.array([True,False,True,True])],take=lambda v:v.take([2,0]),nptake=lambda v:np.take(v,[2,0]),
 conc=lambda v:np.concatenate([v,v]),stack=lambda v:np.stack([v,v]),rep=lambda v:np.repeat(v,2),roll=lambda v:np.roll(v,1),flip=lambda v:v[::-1].copy(),T=lambda v:v.reshape(2,2).T.copy(),
 flatg=lambda v:v.flat[1:],flatc=lambda v:v.flat.copy(),arr=lambda v:np.array(v),asc=lambda v:np.ascontiguousarray(v[::2]),tile=lambda v:np.tile(v,2),where=lambda v:np.where([True,False,True,True],v,v),
 perm=lambda v:np.random.default_rng(1).permutation(v),swapb=lambda v:v.astype(v.dtype.newbyteorder()),full=lambda v:np.full(2,v[2],v.dtype),lst=lambda v:np.array([v[2],v[0]],v.dtype),
 emb=lambda v:np.array([v[:2],v[2:]]),dele=lambda v:np.delete(v,0),ins=lambda v:np.append(v,v[:1]),ch=lambda v:v[::2].copy(),strd=lambda v:v[1::2].copy(),
 real=lambda v:v.real.copy(),imag=lambda v:v.imag.copy() if v.dtype.kind=='c' else None,item=lambda v:v[2],tob=lambda v:v[::-1].tobytes(),vv=lambda v:v.view(v.dtype.newbyteorder()).copy())
for d in ('f4','c8','f8','c16','i8','u8','i4','i2'):
    for how in ('view','back','buf>','buf<'):
        for m in M:
            if (d, m.__name__) in SKIP:
                continue
            b,v=mk(d,how)
            try: m(v); r=b.hex()
            except Exception as e: r=type(e).__name__+' '+b.hex()
            print(d,how,m.__name__,r)
        for k,f in R.items():
            if (d, k) in SKIP:
                continue
            b,v=mk(d,how)
            try:
                x=f(v); r=x.hex() if isinstance(x,bytes) else 'None' if x is None else x.dtype.str+' '+x.tobytes().hex()
            except Exception as e: r=type(e).__name__
            print(d,how,k,r)

# a buffer re-sized under a view, and an array that starts inside its buffer
b = bytearray.fromhex("7f800001000000050000000700000009")
v = np.frombuffer(b, "<f4", offset=4).view(">f4")
print("offset", v.tobytes().hex(), v.view("<f4").tobytes().hex())
v[0] = v[1]
print("offset written", b.hex())
