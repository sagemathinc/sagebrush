# An embedded quadratic field in the cyclotomic fields that hold it: membership, coercion, sums, equality, keys
def go(n,f):
    try: r=f(); print(n, r)
    except Exception as e: print(n, type(e).__name__)
x=polygen(QQ)
Q=[QuadraticField(-1,'i'),QuadraticField(5,'s'),QuadraticField(-3,'w'),QuadraticField(8,'e'),QuadraticField(-7,'v'),QuadraticField(-20,'u'),QQ[1-sqrt(5)],QQ[(1+sqrt(-3))/2],NumberField(x^2+1,'c'),NumberField(x^2-5,'n',embedding=-2.2),QuadraticField(12,'z')]
C=[3,4,5,6,7,8,9,12,15,20,24,10]
for K in Q:
    a=K.gen();
    for n in C:
        L=CyclotomicField(n); z=L.gen()
        go((str(K.polynomial()),n), lambda: [a in L, L.has_coerce_map_from(K), K.has_coerce_map_from(L)])
        go((str(K.polynomial()),n,"co"), lambda: L.coerce(2*a+1))
        go((str(K.polynomial()),n,"cv"), lambda: L(a/3-1) if a in L else None)
        go((str(K.polynomial()),n,"+"), lambda: [a+z, z*a, parent(a+z)==L])
i=Q[0].gen(); b=CyclotomicField(4).gen(); c=CyclotomicField(8).gen()^2; s=Q[1].gen(); z=CyclotomicField(5).gen(); t=1+2*z+2*z^4; w=CyclotomicField(15).gen()^3
go("t", lambda: [i==b,b==c,i==c,c==i,c!=i,s==t,t==s,s==-t,1+2*w+2*w^4==s, s/2==t/2, s==z, Q[9].gen()==-t, QuadraticField(20,'q').gen()==2*t])
def ses():
    q={i,c}; q.remove(b); d={i:1,c:2}; d.pop(b); return (b in q, b in d)
go("s", ses)
go("I", lambda: [i==I, b==I, c==I, I==c])
