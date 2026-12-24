# A scalar times a vector over a series ring, where the two meet in characteristic p: a vector over QQ[[t]] has its
# entries converted, though the scalar times one of the entries is a TypeError (values from Sage 10.10)
def show(n,f):
    try: r=str(f())
    except Exception as e: r=type(e).__name__
    print(n,'|',r)
R=QQ[['t']]; t=R.gen(); Z=ZZ[['t']]; u=Z.gen(); G=GF(5)[['t']]; g=G.gen()
V={'v':vector(R,[1+t+O(t^3),t/2]),'v5':vector(R,[t/5,t]),'z':vector(Z,[1+u+O(u^3),7*u]),'g':vector(G,[g,1])}
S={'G0':GF(5)(0),'G2':GF(5)(2),'G7':GF(7)(3),'Z6':Zmod(6)(2),'F4':GF(4,'a').gen(),'g':g,'gt':GF(5)['t'].gen(),'q':QQ(1/2),'t':t,'u':u,'qt':QQ['t'].gen()/2}
for m,v in V.items():
    for n,s in S.items():
        show('%s*%s'%(n,m),lambda:s*v); show('%s*%s'%(m,n),lambda:v*s); show('par %s*%s'%(n,m),lambda:(s*v).base_ring()); show('ent %s*%s'%(n,m),lambda:s*v[1])
