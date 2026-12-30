# The memory order of joined arrays: concatenate, stack and its kind, append, block, r_, c_, insert, delete, roll, tile and pad
# of operands in C order, Fortran order, transposed, reversed, with steps and broadcast. As NumPy 2.5.1.
import random
import numpy as np
def st(r): return r.shape,r.strides,bool(r.flags.c_contiguous),bool(r.flags.f_contiguous),bool(r.flags.owndata)
rnd=random.Random(4)
def mk(shape,kind,dt):
    n=int(np.prod(shape)); a=np.arange(n).reshape(shape).astype(dt)
    if kind=='F': return np.asfortranarray(a)
    if kind=='P' and len(shape)>1:
        p=list(range(len(shape))); rnd.shuffle(p); inv=np.argsort(p); return np.ascontiguousarray(a.transpose(p)).transpose(inv)
    if kind=='R': return a[::-1]
    if kind=='S': return np.repeat(a,2,axis=-1)[...,::2]
    if kind=='B': return np.broadcast_to(a[:1],shape)
    return a
n=0
for dt in ('f8','i4','c16','f4','?','U3','O'):
    for t in range(60):
        nd=rnd.choice((1,2,2,3,3,4)); ax=rnd.randrange(nd); base=[rnd.choice((1,2,3,4)) for _ in range(nd)]; xs=[]; ks=[]
        for _ in range(rnd.choice((1,2,2,3))):
            s=list(base); s[ax]=rnd.choice((0,1,2,3)) if rnd.random()<.5 else s[ax]; k=rnd.choice('CFFPPRSB'); ks.append(k)
            if s[ax]==0 and k=='B': k='F'
            xs.append(mk(s,k,dt))
        r=np.concatenate(xs,axis=ax); print(n,dt,ks,[x.strides for x in xs],ax,st(r),r.ravel().tolist() if r.size<30 else ''); n+=1
        if t%5==0:
            for nm,f in (('stack',lambda: np.stack([xs[0],xs[0]],axis=ax)),('v',lambda: np.vstack(xs[:1]*2)),('h',lambda: np.hstack(xs[:1]*2)),('d',lambda: np.dstack(xs[:1]*2)),('col',lambda: np.column_stack(xs[:1]*2)),('app',lambda: np.append(xs[0],xs[0],axis=ax)),('none',lambda: np.concatenate(xs,axis=None)),('dt',lambda: np.concatenate(xs,axis=ax,dtype=object)),('block',lambda: np.block([xs[0],xs[0]])),('r_',lambda: np.r_[xs[0],xs[0]]),('c_',lambda: np.c_[xs[0],xs[0]]),('ins',lambda: np.insert(xs[0],0,xs[0].take(0,axis=ax),axis=ax)),('del',lambda: np.delete(xs[0],0,axis=ax)),('roll',lambda: np.roll(xs[0],1,axis=ax)),('tile',lambda: np.tile(xs[0],2)),('pad',lambda: np.pad(xs[0],1) if dt!='U3' else None),('mix',lambda: np.concatenate([xs[0],xs[0].astype(object)],axis=ax))):
                try: r=f(); print(n,nm,None if r is None else st(r))
                except Exception as e: print(n,nm,type(e).__name__)
