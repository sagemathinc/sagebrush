# the layout and ownership of what an index with arrays gives, as NumPy 2.5.1's: length-1 axes, huge steps, no elements, index arrays in other orders
import numpy as np
def P(t,f):
    try: r=f()
    except Exception as e: r=(type(e).__name__,str(e))
    print(t,r)
def info(y): return (y.shape,y.strides if y.size else None,y.flags.owndata,y.base is None)
# 1
for dt in ('i8','i4','u1','f8','>i4','?','i2','c16'):
    n=np.dtype(dt).itemsize
    for sh in ((2,1,3),(1,2,3),(2,3,1),(1,1,6),(3,1,2),(2,1,1,3)):
        a=np.frombuffer(bytearray(6*n),dtype=dt).reshape(sh)
        P(('buf',dt,sh),lambda:info(a[np.array([0,0])]))
        P(('bufT',dt,sh),lambda:info(a.T[np.array([0,0])]))
        P(('buf:',dt,sh),lambda:info(a[:,np.array([0,0])]))
        P(('buf-1',dt,sh),lambda:info(a[...,np.array([0,0])]))
# 2
a=np.arange(24).reshape(2,3,4)
for s in (2**62,2**61,2**60,2**59,2**62+1,-2**62,2**63-1,2**63,-2**63,2**70,2**61-1,3*2**60,5):
    P(('step',s),lambda:info(a[[0,1],:,::s])); P(('step2',s),lambda:info(a[[0,1],::s])); P(('step3',s),lambda:info(a[:,[0,1],::s]))
    P(('step4',s),lambda:info(a[::s,[0,1]])); P(('v',s),lambda:a[[0,1],::s,::s].tolist())
    P(('stepi4',s),lambda:info(a.astype('i4')[[0,1],:,::s])); P(('stepU',s),lambda:info(a.astype('U3')[[0,1],:,::s])); P(('stepO',s),lambda:info(a.astype(object)[[0,1],:,::s]))
# 3
for nm,b in (('i',np.arange(6).reshape(2,3)),('U',np.array(list('abcdef')).reshape(2,3)),('O',np.arange(6).astype(object).reshape(2,3)),('F',np.asfortranarray(np.arange(6.).reshape(2,3))),('E',np.zeros((0,3))),('3',np.arange(24).reshape(2,3,4)),('E3',np.zeros((2,0,4)))):
    m3=np.zeros(b.shape[1],bool); m2=np.zeros(b.shape,bool); m0=np.zeros(b.shape[0],bool)
    for k,key in (('[]',[]),(':[]',(slice(None),[])),('[]:',([],slice(None))),('m',m2),(':m',(slice(None),m3)),('m:',(m0,)),('...[]',(Ellipsis,[])),('0,[]',(0,[])),('[],0',([],0)),('N[]',(None,[])),('[]N',([],None)),('False',False),('True',True),(':0,[0]',(slice(0,0),[0])),(':0,[0,1]',(slice(0,0),np.array([[0,1]]))),(':,e2',(slice(None),np.zeros((2,0),int))),('e2',np.zeros((2,0),int)),('[],[]',([],[])),(':,False',(slice(None),False)),('m,...',(m0,Ellipsis))):
        P((nm,k),lambda:info(b[key]))
v=np.arange(6.)
for k,key in (('[]',[]),('m',np.zeros(6,bool)),('N[]',(None,[])),('[]N',([],None)),('e2',np.zeros((2,0),int)),('...[]',(Ellipsis,[])),('[]...',([],Ellipsis)),('m...',(np.zeros(6,bool),Ellipsis))): P(('v',k),lambda:info(v[key]))
# 4
for dt in ('i8','i4','>i8','u8','u1','i2'):
    i0=np.arange(6).astype(dt).reshape(2,3)
    for nm,i in (('T..N',i0.T[...,None]),('NT',i0.T[None]),('TNT',i0.T[:,None]),('C..N',i0[...,None]),('F',i0.T),('C',i0),('-',i0[::-1]),('-T',i0.T[:,::-1]),('s',i0[:,::2]),('sT',i0[:,::2].T),('b',np.broadcast_to(i0[0],(2,3))),('b1',np.broadcast_to(i0[:,:1],(2,3)))):
        for bn,x in (('1',np.arange(6)),('2',np.arange(6).reshape(6,1)),('3',np.arange(12).reshape(6,2)),('U',np.array(list('abcdef'))),('O',np.arange(6).astype(object)),('f4',np.arange(6,dtype='f4'))):
            P((dt,nm,bn),lambda:info(x[i])+(x[i].tolist(),))
        P((dt,nm,'two'),lambda:info(np.arange(36).reshape(6,6)[i,i])); P((dt,nm,'two0'),lambda:info(np.arange(36).reshape(6,6)[i,0])); P((dt,nm,'twoC'),lambda:info(np.arange(36).reshape(6,6)[i,i.copy('C')]))
# small selections with an index array that is itself a strided view
k=np.array([3,1,0,2,-1,1]); K=np.array([[1,9],[0,9],[-1,9]]); w=np.arange(12.).reshape(3,4); q=np.arange(8)
for nm,i in (('k[1:]',k[1:]),('k[::2]',k[::2]),('k[::-1]',k[::-1]),('K[:,0]',K[:,0]),('u1',k[1:4].astype('u1')),('ro',np.broadcast_to(np.array(1),(3,)))):
    for bn,b in (('w',w),('wT',w.T),('q',q),('qr',q[::-2])):
        P((nm,bn),lambda:(b[i%b.shape[0]].tolist(),info(b[i%b.shape[0]])))
        if b.ndim==2: P((nm,bn,':'),lambda:(b[:,i%b.shape[1]].tolist(),info(b[:,i%b.shape[1]])))
        def f(): c=b.copy(); c[i%b.shape[0]]=7; return c.tolist()
        P((nm,bn,'='),f)
        def f(): c=b.copy(); c[...,i%b.shape[-1]]=-np.arange(len(i)); return c.tolist()
        P((nm,bn,'=:'),f)
P('neg',lambda:(q[K[:,0]].tolist(),w[:,K[:,0]].tolist(),w[K[:,0]].tolist()))
