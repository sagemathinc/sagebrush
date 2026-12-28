# objects assigned into a string array, as NumPy 2.5.1's: what each becomes, and when each is asked for its text
import numpy as np
def P(t,f):
    try: r=f()
    except Exception as e: r=(type(e).__name__,str(e))
    print(t,r)
class Label:
    def __init__(s,it): s.it=it
    def __str__(s): return next(s.it)
class Q:
    def __getitem__(s,i): raise IndexError
    def __len__(s): return 0
    def __str__(s): return 'q'
def mk(v,sh=(1,)):
    o=np.empty(sh,object); o[(0,)*len(sh)]=v; return o
vals=[np.array(b'ab',object),np.array('xy'),np.array(1.5),np.array(7),np.array(True),np.array(None,object),mk([1],()),mk((),()),mk(mk('deep',()),()),mk(mk([2],()),()),np.array([1]),[1],(),{},{1},range(2),b'\xff',b'ab',bytearray(b'ab'),memoryview(b'ab'),np.str_('z'),np.float32(.1),1.5,None,Q(),1+2j,np.arange(0),3,'long text here!']
for i,v in enumerate(vals):
    o=np.empty(1,object); o[0]=v
    for k,key in (('[0]',[0]),('::',slice(0,1)),('m',np.array([True,False])),('...',Ellipsis),('0',0)):
        def f():
            a=np.array(['-','='],dtype='U12'); a[key]=o; return a.tolist()
        P((i,k),f)
    def g():
        a=np.array(['-','='],dtype='U12'); a[0]=v; return a.tolist()
    P((i,'item'),g)
    P((i,'astype'),lambda:o.astype('U5').tolist()); P((i,'astypeU'),lambda:(o.astype('U').tolist(),o.astype('U').dtype.str))
keys=[(slice(None),[0,1]),([0,1],),(slice(None),),(slice(None,None,-1),),(slice(None),slice(None,None,-1)),(Ellipsis,[0]),([[0],[1]],[0,1]),(np.array([[True,False],[True,True]]),),(np.array([True,True]),),(0,),(slice(None),0),([1,0],slice(None,None,-1)),(None,[0,1])]
for i,key in enumerate(keys):
    for sh in ((1,),(),(2,),(1,1),(2,1)):
        for od in 'CF':
            def f():
                it=iter('abcdefghijkl'); a=np.empty((2,2),'U1',order=od); o=np.empty(sh,object); o.fill(Label(it)); a[key]=o; return a.tolist()
            P((i,sh,od),f)
def ax():
    it=iter('abcdefghijklmnopqrstuvwxyzABCDEF'); a=np.empty((2,3,4),'U1'); a.transpose(2,0,1)[:, [1,0]]=mk(Label(it)); return a.tolist()
P('ax',ax)
def ax():
    it=iter('abcdefghijklmnopqrstuvwxyzABCDEF'); a=np.empty((2,3,4),'U1'); a.transpose(2,0,1)[::-1]=mk(Label(it)); return a.tolist()
P('ax2',ax)
bad=np.array([b'\xff'],object); bad0=np.array(b'\xff',object)
for k,key in ((':0',slice(0,0)),('[]',[]),('m',np.array([False])),('0',0),('[0]',[0]),('...',Ellipsis),('Fa',False)):
    for n,b in (('1',bad),('0',bad0),('2',np.array([b'\xff']*2,object)),('e',np.empty(0,object))):
        def f():
            a=np.array(['x']); a[key]=b; return a.tolist()
        P((k,n),f)
def part():
    a=np.array(list('xyz'),'U3')
    try: a[:]=np.array(['p',b'\xff','r'],object)
    except Exception as e: print(type(e).__name__)
    return a.tolist()
P('part',part)
def part():
    a=np.array(list('xyz'),'U3')
    try: a[[0,1,2]]=np.array(['p',b'\xff','r'],object)
    except Exception as e: print(type(e).__name__)
    return a.tolist()
P('part2',part)
def fl():
    a=np.array(list('xyz'),'U3'); a[:]=np.array(['p',2,None],object).flat; return a.tolist()
P('fl',fl)
for sh in ((1,),(),(3,)):
    for k,key in (('i',[0,1,2]),('m',np.array([True,True,True])),('two',([0,1,2],)),('N',(None,[0,1,2])),('e',(Ellipsis,[2,1,0]))):
        def f():
            it=iter('abcdefghijkl'); a=np.empty(3,'U1'); o=np.empty(sh,object); o.fill(Label(it)); a[key]=o; return a.tolist()
        P(('1d',k,sh),f)
        def f():
            a=np.zeros(3,'U5'); o=np.empty(sh,object); o.fill(Label(iter('ab'))); 
            try: a[key]=o
            except StopIteration: print('stop')
            return a.tolist()
        P(('1dstop',k,sh),f)
rng=np.random.RandomState(1)
for t in range(300):
    nd=rng.randint(1,4); shp=tuple(int(x) for x in rng.randint(1,4,nd)); key=[]; 
    for n in shp:
        c=rng.randint(0,5)
        key.append(slice(None) if c==0 else slice(None,None,-1) if c==1 else [int(x) for x in rng.randint(0,n,rng.choice([1,2,2]))] if c==2 else slice(0,n,2) if c==3 else int(rng.randint(0,n)))
    perm=tuple(int(x) for x in rng.permutation(nd)); key=tuple(key)
    lists=[len(k) for k in key if isinstance(k,list)]
    if len(set(lists))>1: continue
    def f(sh):
        it=map(str,range(1000)); a=np.zeros([shp[p] for p in perm],'U3')
        b=a.transpose(np.argsort(perm)); o=np.empty(sh(b[key].shape),object); o.fill(Label(it)); b[key]=o; return b.tolist()
    P(('r',t,shp,perm,key),lambda:f(lambda s:(1,)*len(s) if len(s) else ()))
    P(('rf',t),lambda:f(lambda s:s)); P(('r0',t),lambda:f(lambda s:())); P(('rl',t),lambda:f(lambda s:s[-1:]))
