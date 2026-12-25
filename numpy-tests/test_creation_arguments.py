# The order=, dtype= and ndmin= arguments of the creation functions, against NumPy 2.5.1: the usual ones take a short path
import numpy as np
class S(str):
    def __eq__(s,o): return True
    __hash__=str.__hash__
class B: pass
for f in (np.array, np.zeros, np.ones, np.empty, np.asarray, np.full):
    for o in ("C","K","F","A","c","k","X","","CC",b"C",None,1,S("C"),S("x")):
        try: r=f(*(([[1,2],[3,4]],) if f in (np.array,np.asarray) else ((2,2),7) if f is np.full else ((2,2),)), order=o); print(f.__name__, repr(o), r.flags.f_contiguous, r.dtype)
        except Exception as e: print(f.__name__, repr(o), type(e).__name__, str(e)[:120])
    for d in (None,float,int,bool,complex,np.float64,np.float32,"f8","float","int","i8","uint8","f4","bool","c16","complex",object,str,"U3",np.dtype("f4"),np.dtype,B,"nope",np.integer,np.number,"d","=f8","<i4","B","single","long"):
        try: r=f(*(([[1,2],[3,4]],) if f in (np.array,np.asarray) else ((2,2),7) if f is np.full else ((2,2),)), dtype=d); print(f.__name__, d, r.dtype, r.dtype.char)
        except Exception as e: print(f.__name__, d, type(e).__name__, str(e)[:120])
for n in (0,1,2,3,True,False,np.int64(0),0.0,None,-1,"0"):
    try: print(repr(n), np.array([1,2],ndmin=n).shape)
    except Exception as e: print(repr(n), type(e).__name__, str(e)[:120])
