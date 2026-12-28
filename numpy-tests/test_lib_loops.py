# np.frompyfunc's calls (outputs given, masks, signatures, casting=, the order of the calls), reduceat of objects, views by
# as_strided and sliding_window_view (memory bounds, writing, overlaps, strides), np.broadcast's iterators, byte_bounds,
# axes. As NumPy 2.5.1.
import numpy as np, warnings
warnings.simplefilter('ignore')
from numpy.lib import array_utils as AU, stride_tricks as ST
F=np.frompyfunc; S=ST.as_strided; W=ST.sliding_window_view
def said(f):
    try: r=f()
    except Exception as e: return "%s: %s"%(type(e).__name__,e)
    if isinstance(r,np.ndarray): return "array %s %s %s"%(r.dtype,r.shape,r.tolist())
    if isinstance(r,tuple): return "("+", ".join(said(lambda: x) for x in r)+")"
    return "%s %r"%(type(r).__name__,r)
x=np.frombuffer(bytearray(range(8)),dtype='u1',count=2,offset=1)
print(1,said(lambda: S(x,(4,),check_bounds=True)),said(lambda: S(x,(2,),check_bounds=True)))
b=np.arange(10)
for y in (b[2:5],b[2:5].copy(),b[::-1],b.reshape(2,5)[1],S(b,(3,)),S(b[2:],(3,)),W(b,3)[1],np.arange(4.)[1:3]):
    print(1,said(lambda: S(y,(4,),(8,),check_bounds=True)),said(lambda: S(y,(12,),(8,),check_bounds=True)),said(lambda: S(y,(2,),(-8,),check_bounds=True)))
a=np.arange(3)
for w in (W(a,2),S(a,(2,2),(8,8),writeable=False),S(a,(2,2),(8,8)),W(a,2,writeable=True),W(a,2)[0],np.broadcast_to(a,(2,3))):
    def g(): w.setflags(write=True); w[0]=8; return a.copy()
    print(2,w.flags.writeable,said(g),a); a[:]=[0,1,2]
    def g(): w.flags.writeable=True; return w.flags.writeable
    print(2,said(g))
r=np.arange(3); r.setflags(write=False); w=S(r,(2,)); print(2,w.flags.writeable,said(lambda: w.setflags(write=True)))
for t in (object,float,int):
    for k in range(8):
        a=np.array([1,2,3,4],t); w=W(a,2,writeable=True)
        def g():
            global w
            if k==0: w+=1
            elif k==1: np.add(w,1,out=w)
            elif k==2: np.negative(w,out=w)
            elif k==3: w*=w
            elif k==4: w+=a[:2]
            elif k==5: w[:]=w[::-1]
            elif k==6: w[...]=w+1
            elif k==7: np.add.at(w,([0,1],[1,0]),1)
            return a
        print(3,t.__name__,k,said(g))
b=bytearray(16)
for d in ('i8','f8','u1','i4','>i4','c16'):
    x,y=[np.frombuffer(b,d) for _ in range(2)]; lo,hi=AU.byte_bounds(x); z=np.frombuffer(b,'u1',4,4); l2,h2=AU.byte_bounds(z); print(4,d,np.shares_memory(x,y),AU.byte_bounds(y)==(lo,hi),hi-lo,l2-lo,h2-lo)
calls=[]
def f(x): calls.append(x); return x,x+1
f2=F(f,1,2)
def oo(*o): return tuple(o)
for o in (lambda:(np.full(2,9,object),np.zeros(2,int)),lambda:(np.zeros(2,int),np.full(2,9,object)),lambda:(np.empty(3,object),None),lambda:(np.empty(3,object),np.empty(2,object)),lambda:(None,np.empty(2,object)),lambda:(np.empty((2,1),object),None)):
    for v in ([1,2],1,[[1],[2]]):
        q=o(); calls.clear(); print(5,said(lambda: f2(v,out=q)),[None if z is None else z.tolist() for z in q],calls)
        q=o(); print(5,said(lambda: f2(v,out=q,casting='unsafe')))
def it(*v):
    i=iter(v); return lambda *a: next(i)
print(7,said(lambda: F(it(1,2,3),1,1)(0,out=np.zeros(3,int),casting='unsafe')),said(lambda: F(it(1,2,3),0,1)(out=np.zeros(3,object))),said(lambda: F(it(1,2,3),0,1)()),said(lambda: F(it(1,2,3),0,1)(out=np.zeros(3,int))),said(lambda: F(it(1,2,3),1,1)([0],out=np.zeros((3,1),object))),said(lambda: F(it(1,2,3,4),1,1)([0],out=np.zeros((2,2),object))))
for wh in ([True,False],True,False,np.array([[True],[False]]),np.array(True)):
    seen=[]
    print(8,said(lambda: F(it(1,2,3),0,1)(where=wh)),said(lambda: F(seen.append,1,0)([1,2],where=wh)),seen,said(lambda: F(it(1,2,3),0,1)(where=wh,out=np.zeros(2,object))),said(lambda: F(it(1,2,3),1,1)([1,2],where=wh)),said(lambda: F(it((1,2),(3,4)),1,2)([1,2],where=wh)),said(lambda: F(it((1,2),(3,4)),0,2)(where=wh)))
seen=[]; print(8,said(lambda: F(seen.append,1,0)([1,2])),seen,said(lambda: F(lambda x:x,1,0)([1,2])),said(lambda: F(lambda x:(),1,0)([1,2])))
i4=lambda: F(it(*range(1,40)),2,1)
print(9,said(lambda: i4().reduceat(np.arange(6),[0,3])),said(lambda: i4().reduceat(np.arange(6),[0,3,1,4])),said(lambda: i4().reduceat(np.arange(12).reshape(3,4),[0,2],axis=0)),said(lambda: i4().reduceat(np.arange(12).reshape(3,4),[0,2],axis=1)),said(lambda: i4().reduceat(np.arange(24).reshape(2,3,4),[0,2],axis=1)))
print(9,said(lambda: i4().reduce(np.arange(12).reshape(3,4))),said(lambda: i4().reduce(np.arange(12).reshape(3,4),axis=1)),said(lambda: i4().accumulate(np.arange(12).reshape(3,4))),said(lambda: i4().accumulate(np.arange(12).reshape(3,4),axis=1)))
for o in (np.zeros(2,object),np.zeros(2,int),np.zeros(2)):
    print(10,said(lambda: F(max,2,1).reduceat([1,2,3],[0,2],out=o)),o.tolist(),said(lambda: F(max,2,1).reduceat([1,2,3],[0,2],0,None,o)),said(lambda: F(max,2,1).reduceat(np.array([1,2,3],object),[0,2],out=(o,))))
print(10,said(lambda: F(max,2,1).reduceat([1,2,3],[0,2],out=...)),said(lambda: F(max,2,1).reduceat([1,2,3],[0,5])))
P=F(lambda x,y:(x,y),2,1)
print(11,said(lambda: P.reduce([1,2],out=...)),said(lambda: F(max,2,1).reduce([1,2],out=...)),said(lambda: P.reduce([1,2])),said(lambda: P.reduce([[1,2]],out=...)),said(lambda: P.reduce([[1,2]],axis=1,out=...)),said(lambda: np.add.reduce(np.array([1,2],object),out=...)),said(lambda: P.reduce([1,2],keepdims=True)),said(lambda: P(1,2,out=...)),said(lambda: P(1,2)),said(lambda: P.accumulate([1,2],out=...)))
a=np.array([1,2],object); print(12,said(lambda: F(lambda x,y:y,2,1).at(a,[0],None)),a,said(lambda: F(lambda x,y:y,2,1).at(a,[0])),said(lambda: F(abs,1,1).at(a,[1],None)),said(lambda: np.negative.at(np.arange(3),[0],None)),said(lambda: np.add.at(np.arange(3),[0],None)),said(lambda: F(lambda x:5,1,1).at(a,[1])),a)
b=np.broadcast([2,3],0); next(b); print(13,b.iters[0].index,int(next(b.iters[0])),b.iters is b.iters,b.iters[0] is b.iters[0],b.index,b.iters[0].index); b.reset(); print(13,b.iters[0].index,b.iters[1].index,said(lambda: next(b)),said(lambda: next(b)),said(lambda: next(b)),type(b.iters[0]).__name__)
b=np.broadcast([[1],[2]],[3,4,5]); print(13,[len(i) for i in b.iters],[i.base.shape for i in b.iters],[int(z) for z in b.iters[0]])
for n in (np.uint8(3),3.0,'3',True,np.array(3)):
    print(14,said(lambda: AU.normalize_axis_index(-1,n)),said(lambda: AU.normalize_axis_index(np.int8(-1),n)),said(lambda: AU.normalize_axis_tuple(-1,n)))
print(14,said(lambda: AU.normalize_axis_index(1.0,3)),said(lambda: AU.normalize_axis_index(True,3)),said(lambda: AU.normalize_axis_tuple((0,1.0),3)))
A1=F(abs,1,1); A2=F(max,2,1)
for k in ({'dtype':'bad'},{'dtype':int},{'dtype':object},{'dtype':'O'},{'dtype':None},{'signature':'OO->O'},{'signature':'O->O'},{'signature':'i->O'},{'signature':'O'},{'signature':(None,None)},{'signature':(object,object)},{'signature':(None,int)},{'signature':(None,)},{'signature':5},{'sig':'O->O'}):
    print(15,k,said(lambda: A1([-1],**k)),said(lambda: F(f,1,2)([1],**k)))
for k in ({'dtype':'bad'},{'dtype':int},{'dtype':object},{'dtype':None}):
    print(15,k,said(lambda: A2.reduce([1,2],**k)),said(lambda: A2.accumulate([1,2],**k)),said(lambda: A2.reduceat([1,2],[0],**k)))
z=np.arange(3)
for sh,st in (((2,0),None),((0,2),None),((1,),(1,)),((1,),(9,)),((0,),(1,)),((2**62,),(0,)),((1,),(2**63,)),((2**62,2),(0,0)),((2**60,),(0,)),((2**59,),(0,)),((2**31,2**31),(0,0)),((0,2**62),(0,0)),((2**64,),(0,)),((1,),(2**62,)),((2,3,0,4),None),((1.5,),None),(3,None),(3,8),((-1,),None)):
    print(16,sh,st,*[said(lambda: (lambda r:(r.shape,r.strides))(S(z,sh,st,check_bounds=c))) for c in ((True,) if sh!=(2,) and sh!=(3,) and sh!=3 else (True,None))])
print(19,said(lambda: np.bmat('A',gdict={'A':np.eye(1)})),said(lambda: np.asarray(np.bmat('A',{'A':np.eye(1)},{}))))
print(20,F(divmod,2,2).__doc__.split('\n')[0],F(f,1,2).__doc__.split('\n')[0],F(f,0,2).__doc__.split('\n')[0],F(f,1,1).__doc__.split('\n')[0],F(f,3,0).__doc__.split('\n')[0],F(f,1,3).__doc__.split('\n')[0])
print(21,said(lambda: np.broadcast(np.ones((1,2,3)),np.ones((2,4)),np.ones((3,2)))),said(lambda: F(lambda x,y,z:0,3,1).at(np.arange(2),[0],1)),said(lambda: W(np.arange(3),True)))
b=np.arange(10); m=np.arange(12).reshape(3,4)
for n,x in dict(sl=b[2:5],W=W(b,3),W1=W(b,3)[1],W11=W(b,3)[1:][1:],S1=S(b,(5,))[1:3],bt=np.broadcast_to(b,(2,10)),bt1=np.broadcast_to(b,(2,10))[1],bt2=np.broadcast_to(b[2:4],(2,2))[0],T=m.T,m1=m[1:2,1:3],m1t=m.T[1:2],r=m[1].reshape(2,2),ob=np.array([1,2,3],object)[1:],st=np.array(["a","b","c"])[1:],fb=np.frombuffer(bytes(32),"i8")[1:3],nd=np.ndarray((2,),"i8",b,8)).items():
    for k in (1,4,9):
        for d in (1,-1):
            try: r=S(x,(k,),(d*x.itemsize,),check_bounds=True).shape
            except Exception as e: r=str(e)[60:]
            print(n,k,d,r)
def log(nin=2):
    calls=[]
    def f(*a): calls.append(a); return "".join(map(str,a))
    return F(f,nin,1),calls
A=np.array([[f"{r}{c}." for c in range(3)] for r in range(6)],object)
for ax,ind in ((0,[0,3]),(0,[3,0,2]),(1,[0,1]),(1,[0]),(1,[1,0])):
    for nm,x in (("C",A),("F",np.asfortranarray(A)),("T",A.T.copy().T),("rev",A[::-1,::-1])):
        for m in ("reduceat",):
            u,c=log(); print(1,ax,ind,nm,said(lambda: u.reduceat(x,ind,axis=ax)),c)
B=np.arange(24).reshape(2,3,4)
for ax in range(3): u,c=log(); u.reduceat(B,[0,1],axis=ax); print(1,ax,c)
for ax in range(3): u,c=log(); u.reduce(B[:,:2],axis=ax); print(2,ax,c); u,c=log(); u.accumulate(B[:,:2],axis=ax); print(2,ax,c)
u,c=log(); print(3,said(lambda: u.reduceat(A[:,0],[0,2,1,5])),c)
for f in (F(max,2,1),np.add,np.logical_or,np.maximum):
    for x in ([1,2,3],np.array([1,2,3],object)):
        for o in (np.zeros(2,object),np.zeros(2,int),np.zeros(2,bool)): print(4,f.__name__,o.dtype,said(lambda: f.reduceat(x,[0,1],out=o)))
        print(4,f.__name__,said(lambda: f.reduceat(x,[0,1],out=...)),said(lambda: f.reduce(x,out=...)),said(lambda: f.accumulate(x,out=...)),said(lambda: f.reduceat(np.array(x)[:0],[])))
o=np.array([np.int64(3),np.float32(2)],object); print(5,said(lambda: np.add.reduce(o,out=...)),said(lambda: F(max,2,1).reduce(o,out=...)),said(lambda: np.logical_or.reduce(o,out=...)),said(lambda: np.add.reduce([1,2],dtype=object,out=...)),said(lambda: np.add.reduce(o,dtype=float,out=...)),said(lambda: np.max(o)),said(lambda: np.add.reduce([1,2],out=...)))
g=F(lambda *a:len(a),1,1); h=F(lambda *a:len(a),2,1); z=F(lambda:7,0,1); two=F(lambda x:(x,x),1,2)
for k in ({'signature':'d->O'},{'signature':'O->d'},{'signature':'x->O'},{'signature':'$->O'},{'signature':'->'},{'signature':'O'},{'signature':'OO'},{'signature':''},{'signature':(int,None)},{'signature':(None,int)},{'signature':(None,'bad')},{'signature':('i8',None)},{'signature':(np.dtype('i8'),None)},{'signature':(np.dtypes.Float32DType,None)},{'signature':(object,int)},{'signature':(int,)},{'signature':()},{'signature':(None,)*3},{'signature':(int,float,None)},{'signature':(None,int,None)},{'signature':(None,None,int)},{'signature':['O','O']},{'signature':None},{'dtype':5},{'dtype':'i8'},{'dtype':np.dtype('>i4')},{'casting':'no'},{'casting':'no','dtype':object}):
    print(6,k,"|",said(lambda: g([1],**k)),"|",said(lambda: h([1],2,**k)),"|",said(lambda: z(**k)),"|",said(lambda: two(3,**k)))
    if 'casting' not in k and 'dtype' in k: print(6,k,said(lambda: h.reduce([1,2],**k)),said(lambda: h.accumulate([1,2],**k)),said(lambda: h.reduceat([1,2],[0],**k)))
print(7,said(lambda: two([1,2],where=[[True,False]]*2)),said(lambda: two(np.zeros((0,2)))),said(lambda: z(where=np.zeros((0,),bool))),said(lambda: z(out=...)),said(lambda: two(1,out=...)),said(lambda: z(out=np.zeros((),object))),said(lambda: z(order='F',where=np.ones((2,2),bool))))
u,c=log(1); u(np.asfortranarray(np.arange(4).reshape(2,2))); print(8,c); u,c=log(1); u(np.arange(4).reshape(2,2),out=np.asfortranarray(np.zeros((2,2),object))); print(8,c)
c=[]; f=F(lambda x:(c.append(x),x),1,2); f(np.asfortranarray(np.arange(4).reshape(2,2))); print(8,c,[q.strides for q in f(np.asfortranarray(np.arange(4).reshape(2,2)))]); c.clear(); f(np.arange(4).reshape(2,2),out=(None,np.asfortranarray(np.zeros((2,2),object)))); print(8,c); c.clear(); f(np.arange(4).reshape(2,2),order='F'); print(8,c)
a=np.array([1,2,3,4],object); r=two(a[:3],out=(a[1:],None)); print(9,a,r); a=np.array([1,2,3,4],object); r=F(lambda x:(x,x*10),1,2)(a[::-1],out=(a,None)); print(9,a,r)
a=np.array([1,2,3,4],object); w=W(a,2,writeable=True); F(lambda x:(x+1,x),1,2)(w,out=(w,None)); print(9,a)
a=np.array([1,2,3,4],object); 
def bad(x):
    if x==3: raise KeyError(x)
    return x*10,x
o=np.zeros(4,object); print(9,said(lambda: F(bad,1,2)(a,out=(o,None))),o); o=np.zeros(4,int); print(9,said(lambda: F(bad,1,2)(a,out=(o,None),casting='unsafe')),o)
v=S(np.arange(6),(3,)); print(10,type(v.base).__name__,type(v.base.base).__name__,v[1:].base is v,v.flags.owndata,W(np.arange(4),2).base is None,type(W(np.arange(4),2).base).__name__)
v=S(np.arange(6),(3,),writeable=False); q=v[1:]; print(10,said(lambda: q.setflags(write=True))); v=S(np.arange(6),(3,)); q=v[1:]; q.setflags(write=False); print(10,said(lambda: q.setflags(write=True)),q.flags.writeable)
f=lambda *a:1
for i,o in ((0,1),(0,0),(0,2),(1,0),(1,1),(2,1),(1,2),(2,3)): print(i,o,F(f,i,o).__doc__)
x=np.arange(3)
for v in (True,2.0,(True,),(2,True),[1]): print(v,said(lambda: ST.sliding_window_view(x,v)),said(lambda: ST.as_strided(x,v)),said(lambda: ST.as_strided(x,(1,),v)),said(lambda: ST.as_strided(x,(1,),(v,))))
for a in (True,None,1.5,'1',[0,True],np.array([0,1]),np.array(1)): print(a,said(lambda: AU.normalize_axis_tuple(a,2)))
for s in (((1,2,3),(2,4),(3,2)),((2,),(3,)),((1,),(2,),(3,)),((2,3),(3,),(2,2)),((4,1),(3,),(5,1))): print(s,said(lambda: np.broadcast(*map(np.ones,s))))
o=np.array([1],object)
for c in ('no','equiv','safe'):
    print(c,said(lambda: F(abs,1,1)(3,casting=c)),said(lambda: F(max,2,1)(3,o,casting=c)),said(lambda: F(max,2,1)(3,4.5,casting=c)),said(lambda: F(divmod,2,2)(o,3,casting=c)),said(lambda: np.add(o,3,casting=c)),said(lambda: np.add(o,np.int64(3),casting=c)),said(lambda: F(abs,1,1)('a',casting=c)),said(lambda: F(max,2,1)(True,o,casting=c)))
