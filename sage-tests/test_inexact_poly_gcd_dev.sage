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
    for m in ('discriminant','is_squarefree','radical','squarefree_decomposition'): print(n,m,*[(a,out(lambda: getattr(L[a],m)())) for a in rounded.get((n,m),[])])
    for m in ('gcd','lcm','xgcd','resultant'): print(n,m,*[(a,b,out(lambda: getattr(L[a],m)(L[b]))) for a,b in rounded.get((n,m),[])])
x=RDF['x'].gen(); f=0.1*x^2-0.2*x+0.1; print(f.is_squarefree(),f.gcd(f.derivative()),f.discriminant(),(x^2-2).gcd(x-sqrt(2.0)))
for c in (RR(infinity),RR('nan')): print(*[out(lambda: getattr(RR['x']([c,1]),m)(RR['x'].gen())) for m in ('gcd','lcm','xgcd','resultant')],*[out(lambda: getattr(RR['x']([c,1,1]),m)()) for m in ('discriminant','is_squarefree','radical','squarefree_decomposition')])
