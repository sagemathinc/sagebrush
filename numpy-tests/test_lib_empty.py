# as_strided of an array without elements (it spans no byte), and object reductions with out=... whose value is an array
import numpy as np
S=np.lib.stride_tricks.as_strided
def show(f):
    try: r=f(); print(repr(r), getattr(r,'shape',None), getattr(r,'size',None), type(r).__name__)
    except Exception as e: print(type(e).__name__+':', str(e)[:300])
def w():
    b=bytearray([10,20,30]); x=np.frombuffer(b,'u1',count=0,offset=1)
    try: S(x,(1,),check_bounds=True)[0]=99
    except Exception as e: print(type(e).__name__, e)
    print(list(b)); print(S(x,(0,),check_bounds=True), S(x,(3,0),check_bounds=True).shape)
w()
for a in (np.arange(0),np.zeros((0,3)),np.zeros((3,0)),np.array([],object),np.array([],"U3"),np.array([],"c16")):
    for sh in ((1,),(0,),(2,2),(),(0,5)): show(lambda: S(a,sh,check_bounds=True))
    show(lambda: S(a,(2,),(0,),check_bounds=True))
b=np.arange(6.);
for x in (b[2:2],b[6:],b[:0],b.reshape(2,3)[:0],b[3:3][::-1]):
    show(lambda: S(x,(0,),check_bounds=True)); show(lambda: S(x,(1,),check_bounds=True) if x.base is b and x.size==0 and 0 else x.shape)
show(lambda: S(b[2:2],(2,),check_bounds=True)); show(lambda: S(b[2:2],(5,),check_bounds=True)); show(lambda: S(b[2:2],(2,),(-8,),check_bounds=True))
U=np.frompyfunc(np.union1d,2,1)
for a in ([3,1,3,2],[[3,1],[3,2]],[5],[]):
    for kw in ({},{"out":...},{"axis":None},{"axis":None,"out":...},{"keepdims":True},{"keepdims":True,"out":...},{"axis":(),"out":...},{"axis":(0,),"out":...},{"initial":7,"out":...},{"axis":-1,"out":...}):
        show(lambda: U.reduce(a,**kw))
Z=np.frompyfunc(lambda a,b: np.array(5),2,1); show(lambda: Z.reduce([1,2,3],out=...)); show(lambda: Z.reduce([1,2,3]))
L=np.frompyfunc(lambda a,b: [a,b],2,1); show(lambda: L.reduce([1,2,3],out=...)); show(lambda: L.reduce([[1,2,3]]*2,out=...)); show(lambda: L.accumulate([1,2,3],out=...)); show(lambda: L.reduceat([1,2,3],[0,1],out=...))
o=np.empty(2,object); o[0]=np.arange(2); o[1]=np.arange(2,4)
for f in (np.add,np.multiply,np.maximum,np.logical_or): show(lambda: f.reduce(o,out=...)); show(lambda: f.reduce(o)); show(lambda: f.reduce(np.array([1,2],object),out=...))
show(lambda: np.add.reduce([1,2],out=...)); show(lambda: np.add.reduce(3,out=...)); show(lambda: np.add.reduce([1,2],dtype=object,out=...)); show(lambda: np.greater.reduce(np.array([1,2],object),out=...)); show(lambda: np.sum(o));
