# Polynomials over inexact fields: gcd, xgcd, lcm, resultant, discriminant, squarefree parts, valuation
def out(f):
    try: return ''.join(str(f()).split())
    except Exception as e: return type(e).__name__
def polys(K):
    x=K['x'].gen(); a=[0*x,x^0,3*x^0,x,2*x,x-1,2*x-3,(x-1)^2,(x-1)^2*(x-2),3*(x-1)^2*(x+2)^3,x^2+1,x^3-x,4*x^4,(x-1)*(x-3)]
    if K is CC: i=K.gen(); a+=[x-i,(x-i)^2*(x+i),i*x^2+1,(2+i)*(x-1)*(x-i)]
    return a
# the rows where rounding shows in Sage's answer
rounded={('RR','discriminant'):[7,8],('RR','resultant'):[(7,9),(7,11),(7,13),(8,5),(8,9),(8,13),(9,5),(9,8),(9,11),(9,13),(13,7),(13,8),(13,9),(13,11)],('RR','gcd'):[(8,11),(11,8)],('RR','lcm'):[(8,11),(11,8)],('RR','xgcd'):[(8,11),(8,12),(9,12),(11,8),(12,8),(12,9),(12,13),(13,12)],('RR','is_squarefree'):[9],('RR','radical'):[9],('RR','squarefree_decomposition'):[9],('CC','gcd'):[(6,15),(7,17),(8,15),(8,16),(8,17),(9,11),(9,16),(9,17),(10,17),(11,9),(11,17),(13,15),(13,17),(15,6),(15,13),(15,17),(16,8),(16,9),(17,7),(17,8),(17,9),(17,10),(17,11),(17,13),(17,15)],('CC','xgcd'):[(6,15),(6,17),(7,15),(7,17),(8,15),(8,16),(8,17),(9,11),(9,12),(9,15),(9,16),(9,17),(10,17),(11,9),(11,17),(12,8),(12,9),(12,13),(12,17),(13,12),(13,15),(13,17),(15,6),(15,8),(15,9),(15,13),(15,17),(16,8),(16,9),(16,17),(17,6),(17,7),(17,8),(17,9),(17,10),(17,11),(17,12),(17,13),(17,15),(17,16)],('CC','resultant'):[(7,9),(7,11),(7,13),(7,16),(7,17),(8,5),(8,9),(8,13),(8,17),(9,5),(9,8),(9,11),(9,13),(9,17),(13,7),(13,8),(13,9),(13,11),(13,17),(15,7),(17,5),(17,7),(17,8),(17,10),(17,14),(17,15)],('CC','lcm'):[(7,17),(8,17),(9,11),(9,17),(10,17),(11,9),(11,17),(13,17),(15,17),(17,7),(17,8),(17,9),(17,10),(17,11),(17,13),(17,15)],('CC','discriminant'):[8],('CC','is_squarefree'):[8,9],('CC','radical'):[8,9],('CC','squarefree_decomposition'):[8,9]}
for n,K in (('RR',RR),('CC',CC)):
    L=polys(K)
    for a,f in enumerate(L):
        for m in ('discriminant','is_squarefree','radical','squarefree_decomposition','valuation','number_of_terms'):
            if a not in rounded.get((n,m),[]): print(n,a,m,out(lambda: getattr(f,m)()))
        if a and a not in rounded.get((n,'squarefree_decomposition'),[]): F=f.squarefree_decomposition(); print(n,a,F.value()==f,F.unit(),F.unit().parent() is f.parent(),[(g,e) for g,e in F])
        print(n,a,*[out(lambda: f.valuation(q)) for q in (None,infinity,L[3],L[5],L[2],1,'x')],out(lambda: f.power_trunc(3,2)))
        for m in ('gcd','lcm','xgcd','resultant'): print(n,a,m,*[out(lambda: getattr(f,m)(g)) for b,g in enumerate(L) if (a,b) not in rounded.get((n,m),[])])
f=matrix(RR,[[2,0],[0,3]]).charpoly(); x=RR['x'].gen()
for g in (QQ['x'].gen()-2,ZZ['x'].gen()-2,2,1/2,2.5,RR['y'].gen()-2,QQ['y'].gen()-2,CC['x'].gen()-CC.gen(),RDF['x'].gen()-2,RealField(100)['x'].gen()-2,GF(7)['x'].gen(),AA['x'].gen()-2,'x',None):
    print(out(lambda: f.gcd(g)),out(lambda: f.lcm(g)),out(lambda: f.xgcd(g)),out(lambda: f.resultant(g)),out(lambda: f.resultant(g).parent()))
for K in (RR,CC,RDF,CDF):
    for f in (matrix(K,[[2,0],[0,3]]).charpoly(),matrix(K,[[2,0],[0,3]]).minpoly()): F=f.squarefree_decomposition(); print(F.value()==f,F.unit().parent() is f.parent(),f.is_squarefree())
# The names of algorithms
names=('default','flint','linbox','padic','pari','ntl','generic','hessenberg','df','x','charpoly',None)
for R in (ZZ,QQ,SR,RR,CC,RDF,CDF,GF(7),GF(2),GF(4,'a'),GF(9,'a'),Zmod(4),Zmod(6),AA,QQbar): print(R,*[out(lambda: matrix(R,[[1,1],[0,2]]).det(algorithm=a)) for a in names])
for m in (2,4,6,7,8,9,12,16,25,27): print(m,*[out(lambda: matrix(Zmod(m),[[1,1],[0,2]]).charpoly(algorithm=a)) for a in ('hessenberg','df','flint','linbox','crt','x')])
