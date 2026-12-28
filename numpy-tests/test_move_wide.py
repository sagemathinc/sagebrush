# roll, delete, insert, append, tile and pad move 64-bit integers past 2**53 that lie in a buffer, exactly
import numpy as np
W=2**53+1
for d in ("i8","u8"):
    b=np.array([W,5,W+2,7],object).tolist(); buf=b"".join(int(x).to_bytes(8,"big") for x in b)
    v=np.frombuffer(buf,">"+d).view("<"+d)
    u=np.frombuffer(b"".join(int(x).to_bytes(8,"little") for x in b),"<"+d)
    for n,x in (("v",v),("u",u),("m",u.reshape(2,2)),("F",u.reshape(2,2).T),("r",u[::-1])):
        for t,f in (("roll",lambda: np.roll(x,1)),("roll0",lambda: np.roll(x,1,0)),("rolln",lambda: np.roll(x,0)),("del",lambda: np.delete(x,0)),("del0",lambda: np.delete(x,0,0)),("dels",lambda: np.delete(x,slice(0,1))),("dell",lambda: np.delete(x,[0,1],0)),("delm",lambda: np.delete(x,[True]+[False]*(x.size-1))),
          ("ins",lambda: np.insert(x,1,3)),("insx",lambda: np.insert(x,1,x[:1].ravel()[:1])),("insl",lambda: np.insert(x,[0,2],3)),
          ("app",lambda: np.append(x,x)),("tile",lambda: np.tile(x,2)),("pad",lambda: np.pad(x,1)),("edge",lambda: np.pad(x,1,"edge"))):
            try: r=f(); print(d,n,t,r.tobytes().hex(),r.shape,r.dtype,r.flags.fnc)
            except Exception as e: print(d,n,t,type(e).__name__,str(e)[:100])
