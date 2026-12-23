# Elements and matrices of embedded number fields: close embeddings, solves on both sides, powers, the order of complex
# numbers of several precisions, fields of higher degree, subdivisions and block matrices, derivatives.
# SKIP has the rows that differ from Sage 10.10: see the deviations file.
SKIP = {'close 20', 'pow M 2.0', 'pow M SR(1/2)', 'pow M SR(2)', 'pow M t', 'pow M None', 'pow M RDF(2)', 'pow M AA(2)', 'pow M0 2.0', 'pow M0 SR(1/2)', 'pow M0 SR(2)', 'pow M0 t', 'pow M0 None', 'pow M0 RDF(2)', 'pow M0 AA(2)', 'ord complex', 'v36', 'M.diff(t)', 'matrix([[a,b]])*1.0', 'matrix(AA,[[sqrt(2)]])*1.0', '1.0*matrix(AA,[[sqrt(2)]])', 'M.eigenspaces_right()[0][0]'}
def r(n,f):
    if n in SKIP: return
    try: s=str(f())
    except Exception as e: s='Err '+type(e).__name__
    print(n,'@',s.replace('\n',' / ')[:330])
R.<x>=QQ[]; S.<y>=QQ[]; t=SR.var('t')
K.<a>=QuadraticField(2); M=matrix([[a,1],[1,2]]); N0.<k>=NumberField(x^2-2); M0=matrix([[k,1],[1,2]]); b=QuadraticField(3).gen()
def close(N):
    f=(x-N)^3-4*(x-N)+1
    F=NumberField(f,'g1',embedding=N-211/100); G=NumberField(f,'g2',embedding=N+1/4); H=NumberField(f,'g3',embedding=N+186/100)
    u,v,w=F.gen(),G.gen(),H.gen()
    return u==v,v==w,u==w,u!=v
for e in (4,5,6,12,20): r(f'close {e}',lambda:close(10^e))
for n,A in (('M',M),('M0',M0)):
    for s,v in (('x',x),('y',y),('sqrt3',sqrt(3)),('t',t),('Kx',A.base_ring()['x'].gen()),('half',1/2),('pi',pi)):
        r(f'sl {n} {s}',lambda:(lambda z:all(bool(p==q) for p,q in zip(z*A,vector([v,1]))))(A.solve_left(vector([v,1]))))
        r(f'slm {n} {s}',lambda:(lambda z:all(bool(p==q) for p,q in zip((z*A).list(),[v,1])))(A.solve_left(matrix([[v,1]]))))
        r(f'sr {n} {s}',lambda:(lambda z:all(bool(p==q) for p,q in zip(A*z,vector([v,1]))))(A.solve_right(vector([v,1]))))
    r(f'sl {n} px',lambda:A.solve_left(vector([x,1]))); r(f'slm {n} px',lambda:A.solve_left(matrix([[x,1]])))
    for e in ('1/2','3/2','2.5','2.0','QQ(4/2)','SR(1/2)','SR(2)','t','-1','None','"2"','GF(5)(2)','-2','-1/2','True','I','RDF(2)','AA(2)','0'):
        r(f'pow {n} {e}',lambda:A^eval(e.replace('1/2','QQ((1,2))').replace('3/2','QQ((3,2))').replace('4/2','2')))
G5=matrix(GF(5),[[2,1],[0,1]])
for e in ('QQ((1,2))','2.5','2.0','SR(2)','SR(QQ((1,2)))','t','GF(5)(2)','-1','QQ(2)','RDF(2)'): r(f'pow G5 {e}',lambda:G5^eval(e))
X=ComplexField(100)(1/3); Y=RealField(100)(1/3)
for s,v in (('CC',CC(1/3)),('RR',RR(1/3)),('float',float(1/3)),('RDF',RDF(1/3)),('CDF',CDF(1/3)),('complex',complex(1/3)),('Q',1/3),('int',1),('big',10^400),('C200',ComplexField(200)(1/3)),('AA',AA(1/3)),('R20',RealField(20)(1/3))):
    r(f'ord {s}',lambda:(X<=v,X>v,X<v,X>=v,v<=X,v>X)); r(f'ordCDF {s}',lambda:(CDF(1/3)<=v,CDF(1/3)>v,v<=CDF(1/3),v>CDF(1/3)))
    r(f'ordCC {s}',lambda:(CC(1/3)<=v,CC(1/3)>v,v<=CC(1/3)))
r('G5 esp',lambda:G5.eigenspaces_right(algebraic_multiplicity=True)); r('G5 espl',lambda:G5.eigenspaces_left(algebraic_multiplicity=True)); r('G5 evF',lambda:matrix(GF(5),[[0,1],[2,0]]).eigenvalues(extend=False))
k11=NumberField(x^11-2,'k11',embedding=1.06).gen(); z23=CyclotomicField(23).gen()
r('k11',lambda:(k11==z23,k11!=z23,k11 in [z23],k11 in CyclotomicField(23)))
b3=NumberField(x^3-2,'b',embedding=1.25).gen(); b6=NumberField(x^6-2,'c',embedding=1.1).gen()
r('v36',lambda:(vector([b3])==vector([b6^2]),vector([b3])==vector([b6]),b3==b6^2,matrix([[b3]])==matrix([[b6^2]]),hash(b3)==hash(b6^2)))
e2=NumberField(2*x^2-4*x+1,'e',embedding=1.7).gen(); r('hash',lambda:(2*e2-2==a,len({2*e2-2,a}),len({a,-a,2*a,a+1})))
for s in ('M.augment(M,subdivide=True)','M.augment(M,subdivide=False)','M.augment(M,True)','M.stack(M,subdivide=True)','M.stack(M,True)','M.augment(vector([1,2]),subdivide=True)','G5.augment(G5,subdivide=True)','G5.stack(G5,subdivide=True)','block_diagonal_matrix(M,M)','block_diagonal_matrix(M,M,subdivide=False)','block_diagonal_matrix(M,matrix(QQ,[[1]]))','block_diagonal_matrix([M])','block_diagonal_matrix(G5,G5)','block_matrix([[M,M]])','block_matrix([[M,1],[0,M]])','block_matrix([[G5,1],[0,G5]])','block_matrix([[M,M]],subdivide=False)','block_matrix(2,2,[M,0,1,M])','M*(1/x)','(1/x)*M','M0*(1/x)','(1/x)*M0','M.derivative(t)','M.diff(t)','M0.derivative(t)','M.derivative(x)','G5.derivative(t)','matrix([[a,b]])*1.0','matrix(AA,[[sqrt(2)]])*1.0','1.0*matrix(AA,[[sqrt(2)]])','matrix(QQbar,[[I]])*1.5','matrix(AA,[[sqrt(2)]])+matrix(RR,[[1]])','matrix(K,0,2).n().base_ring()','matrix(K,0,2).n(100).base_ring()','M.eigenspaces_right()[0][0]'):
    r(s,lambda:eval(s.replace('^','**')))
b8=NumberField(x^4+1,'b',embedding=CC(1,1)).gen(); z8=CyclotomicField(8).gen(); f5=NumberField(x^4+x^3+x^2+x+1,'f',embedding=CC(0.3,0.9)).gen(); z5=CyclotomicField(5).gen(); r3=QuadraticField(-3,'r').gen()
r('hash cyclo',lambda:(b8==z8,{b8:42}.get(z8),len({b8,z8}),{f5:1}.get(z5),{(r3-1)/2:1}.get(CyclotomicField(3).gen()),len({z8^i for i in range(8)}|{b8^i for i in range(8)})))
def same(e,f,cs): return all(hash(sum(c*e^i for i,c in enumerate(l)))==hash(sum(c*f^i for i,c in enumerate(l))) for l in cs)
C4=[[1/7,-3/5,2,1],[10^40,1,0,-10^40],[1/10^40,1/10^30,0,1],[0,10^400,0,0],[0,1/2,0,0],[0,64,0,64],[-5/3,0,0,1/10^20],[0,0,1,0],[1/64,1,0,-1]]
r('hash values',lambda:(same(b8,z8,C4),same(f5,z5,C4)))
for s in ("M.derivative(t,0)","M.derivative(t,2)","M.derivative(t,-1)","M.derivative()","M.derivative(0)","M.derivative(t,t)","M.derivative(t,0,t)","M.derivative(t,2,t,0)","M.derivative(None)","M.derivative('t')","matrix(QQbar,[[2]]).derivative(t,0)","matrix([[a,0],[0,1]]).eigenspaces_right(format='galois')","matrix([[a,1],[0,a]]).eigenspaces_left(format='galois',algebraic_multiplicity=True)","M.eigenspaces_right(format='x')","M.eigenspaces_left(format=None)[0][0]"):
    r(s,lambda:eval(s))
