# Numerator, denominator and print of fractions of polynomials in two variables: which constants and signs stay as written.
def s(n,f):
    try: q=f(); print(n,'|',q.numerator(),'|',q.denominator(),'|',q)
    except Exception as e: print(n,'|',type(e).__name__)
for K in (QQ, GF(7), ZZ, GF(9,'c'), QuadraticField(2,'w')):
    R=PolynomialRing(K,'u,v'); u,v=R.gens(); F=R.fraction_field(); print('==',K)
    L=[(u,2*v),(2*u,4*v),(3*u,6*v),(4*u,2*v),(u,-v),(-u,-2*v),(u*v,2*v^2),(2*u*v,4*v^2),(6*u*(u+v),4*v*(u+v)),((u+v)*(3*u-v),(2*u+2*v)*5*v),(u,R(2)),(u+1,R(3)),(R(1),2*u),(R(2),R(4)),(R(0),3*u),(u^2-v^2,2*u-2*v),(u^2-v^2,-2*u-2*v),(2*u*v+2*v^2,3*u^2-3*v^2),(5*u+5,10*v+10*u*v),(2*u,2*v),(4*u+2*v,6*u+2),(u*v+v,2*u*v-4*v),(-u*v,3*v)]
    if K is QQ: L+=[(u/2,v/3),(u,v/2),(u/2+v/3,u/5+v/7),(u*v/2,v^2/3),(u/2*(u+v),(u+v)/3)]
    for i,(a,b) in enumerate(L):
        s((i,'/'),lambda:a/b); s((i,'F'),lambda:F(a,b))
    if K.characteristic() == 3: continue
    x,y=F(u)/F(2*v),F(v)/F(3*u)
    s('sum',lambda:x+y); s('dif',lambda:x-x/3); s('prod',lambda:x*y); s('quo',lambda:x/y); s('pow',lambda:x^2); s('inv',lambda:1/x); s('neg',lambda:-x); s('scal',lambda:x*6); s('scal2',lambda:x/5); s('self',lambda:x-x); s('one',lambda:x/x); s('add1',lambda:x+1)
