# Vectors of other rings in modules over ZZ and QQ, sums of vectors of two modules
def out(f):
    try: return ''.join(str(f()).split())
    except Exception as e: return type(e).__name__
print(vector(RR,[0.1,0.3]) in (QQ^2).subspace([[1,3]]), vector(RR,[0.1,0.3]) in (QQ^2).span_of_basis([[1,3]]), vector(RR,[1/3,1]) in (QQ^2).subspace([[1,3]]), vector([1,3]) in (QQ^2).span([[0.1,0.3]]))
R=GF(7)['t']; F=GF(4,'a')
print(vector(R,[R.gen()]) in ZZ^1, vector(R,[3]) in ZZ^1, vector(ZZ['t'],[1]) in (ZZ^1).span([[1]]), vector(F,[F.gen()]) in ZZ^1, vector(F,[1]) in ZZ^1)
Q=(QQ^2).subspace([[1,3]])
for M in (Q, QQ^2, ZZ^2, (QQ^2).subspace([]), (QQ^2).span_of_basis([[2,6]]), (ZZ^2).span([[1,3]])):
    print([out(lambda: M.coordinates(v)) for v in (vector(GF(5),[1]), vector(RR,[1]), vector(QQ,[1,2,3]), vector(ZZ['x'],[1]), vector(GF(5),[1,3]), vector(GF(4,'a'),[1,3]))])
n=10000; u=vector(ZZ,[1]*n); v=(QQ^n).span_of_basis([[2]+[0]*(n-1)]).gen(0); print(len(u+v), len(v+u), u in ZZ^n)
c=lambda t: t.parent().coordinates(t)
u=matrix(ZZ,[[0,1]]).right_kernel().basis()[0]; v=(QQ^2).span_of_basis([[2,0]]).gen(0); print(c(u+v), c(v+u))
p=(ZZ^2).span([[2,0]]).gen(0); z=(QQ^2).span_of_basis([]).zero(); print(c(p+z), c(z+p), (p+z).parent())
E=CombinatorialFreeModule(QQ,[1,2]); f=E.module_morphism(diagonal=lambda i:2*i,codomain=E); print(f.on_basis()==f.on_basis(), f.on_basis()(2))

# Membership, by ring and module
P7.<t>=GF(7)[]; PZ.<z>=ZZ[]; PQ.<w>=QQ[]; F4.<a>=GF(4); F9.<b>=GF(9); K.<i>=QuadraticField(-1)
rings=[('RR',RR),('RDF',RDF),('RR100',RealField(100)),('CC',CC),('CDF',CDF),('GF7',GF(7)),('GF2',GF(2)),('GF4',F4),('GF9',F9),('Z4',Zmod(4)),('Z6',Zmod(6)),('P7',P7),('PZ',PZ),('PQ',PQ),('AA',AA),('QQbar',QQbar),('K',K),('SR',SR),('ZZ',ZZ),('QQ',QQ)]
mods=[('ZZ2',ZZ^2),('QQ2',QQ^2),('Zspan13',(ZZ^2).span([[1,3]])),('Zspan26',(ZZ^2).span([[2,6]])),('Zfull',(ZZ^2).span([[1,0],[0,1]])),('Z2full',(ZZ^2).span([[2,0],[0,2]])),('Zub',(ZZ^2).span_of_basis([[1,3]])),('Zubfull',(ZZ^2).span_of_basis([[1,1],[0,1]])),('Z0',(ZZ^2).span([])),('Qs13',(QQ^2).subspace([[1,3]])),('Qub13',(QQ^2).span_of_basis([[2,6]])),('Qubfull',(QQ^2).span_of_basis([[1,1],[0,1]])),('Qsfull',(QQ^2).subspace([[1,0],[0,1]])),('Q0',(QQ^2).subspace([]))]
ent=[[0,0],[1,3],[2,6],[1,2],['g',0],['1/2','3/2'],['1/10','3/10'],[1/3,1]]
def make(n,R,e):
    r=[]
    for x in e:
        if x=='g': r.append(R.gen() if n in ('GF4','GF9','P7','PZ','PQ','K') else (sqrt(2) if n=='SR' else R(2).sqrt() if n in('AA','QQbar') else R(5)))
        else: r.append(R(QQ(x)))
    return vector(R,r)
for n,R in rings:
    V=[]
    for e in ent:
        try: V.append((e,make(n,R,e)))
        except Exception: pass
    for m,M in mods:
        if (n,m) not in (('RR','Qubfull'),('RDF','Qubfull'),('SR','Q0'),('SR','ZZ2')): print(n,m,[e for e,v in V if v in M])

# All pairs
sp=[('ZZ2',ZZ^2),('QQ2',QQ^2),('Zk01',matrix(ZZ,[[0,1]]).right_kernel()),('Zs20',(ZZ^2).span([[2,0]])),('Zs13',(ZZ^2).span([[1,3]])),('Zs26',(ZZ^2).span([[2,6]])),('Zu20',(ZZ^2).span_of_basis([[2,0]])),('Zu26',(ZZ^2).span_of_basis([[2,6]])),('Zf',(ZZ^2).span([[2,0],[0,3]])),('Zuf',(ZZ^2).span_of_basis([[1,1],[0,2]])),('Z0',(ZZ^2).span([])),('Zfull',(ZZ^2).span([[1,0],[0,1]])),
('Qs10',(QQ^2).subspace([[2,0]])),('Qs13',(QQ^2).subspace([[2,6]])),('Qu20',(QQ^2).span_of_basis([[2,0]])),('Qu30',(QQ^2).span_of_basis([[3,0]])),('Qu26',(QQ^2).span_of_basis([[2,6]])),('Qu01',(QQ^2).span_of_basis([[0,2]])),('Quf',(QQ^2).span_of_basis([[1,1],[0,2]])),('Qsf',(QQ^2).subspace([[1,1],[0,2]])),('Q0',(QQ^2).subspace([])),('Qu0',(QQ^2).span_of_basis([]))]
for m,M in sp:
    r=[]
    for n,N in sp:
        for op in '+-':
            def f():
                x=M.gens()[0] if M.rank() else M.zero(); y=N.gens()[0] if N.rank() else N.zero()
                s=x+y if op=='+' else x-y; P=s.parent(); return (s,P.base_ring(),P.basis(),P.coordinates(s),P.dimension() if P.base_ring() is QQ else 0)
            r.append(out(f))
    print(m,*r)

# Three vectors of random spaces
import random; random.seed(int(11))
def vec(n,m=3): return [random.choice([0,0,1,1,-1,2,3,-2,4]) for _ in range(n)]
def space(n):
    k=random.choice('ZzKkQqAa')
    r=random.choice([0,1,1,1,2,2,n])
    if k=='A': return 'QQ%d'%n,QQ^n
    if k=='a': return 'ZZ%d'%n,ZZ^n
    B=[]
    while len(B)<r:
        v=vec(n)
        if matrix(QQ,B+[v]).rank()==len(B)+1: B.append(v)
    s='%s%s'%(k,B)
    if k=='Z': return s,(ZZ^n).span(B)
    if k=='z': return s,(ZZ^n).span_of_basis(B)
    if k=='Q': return s,(QQ^n).subspace(B)
    if k=='q': return s,(QQ^n).span_of_basis(B)
    m=matrix(ZZ if k=='K' else QQ,[vec(n)]); return k+str(m),m.right_kernel()
def el(M,j):
    G=M.gens()
    if not len(G): return M.zero()
    if j==0: return G[0]
    s=G[0]
    for g in G[1:]: s=s+g
    return s+s if j==1 else s
for t in range(150):
    n=random.choice([2,3,3,4]); S=[space(n) for _ in range(3)]; e=[random.choice([0,0,1,2]) for _ in range(3)]; o=random.choice(['+','-'])
    V=[el(M,j) for (_,M),j in zip(S,e)]
    try:
        w=V[0]+V[1] if o=='+' else V[0]-V[1]; x=w+V[2]; y=V[2]+w
        r=[' '.join(str(q.parent()).split())+' '+str(q)+(str(q.parent().coordinates(q)) if q.parent().dimension() else '') for q in (w,x,y)]
    except Exception as ex: r=[type(ex).__name__]
    print(t,[a for a,_ in S],e,o,'>>','|'.join(r).replace(' ','_'))
