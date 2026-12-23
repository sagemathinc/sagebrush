# Sage 10.10. Explicit coordinates and evaluation are not coercions.
x = polygen(QQ,'x')
K = NumberField(x^2-2,'a')
a = K.gen()
v = vector(a)
def probe(f):
    try: return f()
    except Exception as e: return type(e).__name__
print(probe(lambda: a+v), a*v, v*a, K(v), K([0,1]), K((0,1)))
for b in [v,vector(K,[a,1]),[0,1],(0,1),matrix(QQ,[[1,2],[0,3]]),matrix(K,[[a,1],[0,3]])]:
    for u,w in [(a,b),(b,a)]:
        print(probe(lambda: u+w),probe(lambda: u-w),probe(lambda: u*w),probe(lambda: u/w),u==w)
for b in [vector([1,0]), v, matrix(ZZ,[[1,2],[0,3]]), matrix(QQ,[[1,2],[0,3]])]:
    print([probe(op) for op in [lambda: (a*b).base_ring()==K,lambda: (b*a).base_ring()==K,lambda: (b/a).base_ring()==K]])
print(a+x,a*x,x+a,x*a,a-x,x-a,a/x,x/a,K(x))
for y in [x^2-2,polygen(ZZ,'t'),x/2+1,x.parent()(3)]:
    print(a+y,y*a,(a+y).parent(),K(y))
K = NumberField(x^2+5,'a')
a = K.gen()
I = K.ideal(1)
print(I.factor().value(),I.factor().value()==I,K.ideal(2)==2,K.ideal(a)==a)
for u in [0,1,2,-2,1/2,a,a+1]:
    J = K.ideal(u)
    print(J==u,u==J,J==-u,J==u+1,J==[u],J==str(u))
K = NumberField(x^2-2,'a')
a = K.gen()
print(probe(lambda: a//x),probe(lambda: a%x),probe(lambda: x%a))
for b in [vector(a),vector(K,[a,1]),[0,1],(0,1),matrix(QQ,[[1,2],[0,3]]),matrix(K,[[a,1],[0,3]])]:
    print(probe(lambda: a^b),probe(lambda: b^a),probe(lambda: a//b),probe(lambda: b//a),probe(lambda: b%a),probe(lambda: divmod(a,b)))
# (Under another generator name Sage refuses the vector and returns the
# rest over the field with the default name: test_nf_cyclo_better, D1-D6, D20.)
for K in [CyclotomicField(5)]:
    a = K.gen()
    M = matrix(QQ,[[1,2],[0,3]])
    print(probe(lambda: a*vector(a)),(a*M).base_ring()==K,a*M,a+x,a*x)
# Sage 10.10 raises RecursionError on a % M for a square matrix M.
# Sagebrush declines this direction with TypeError without recursing.
K = NumberField(x^2-2,'a')
for b in [vector(QQ,[3/2,-2/3]),matrix(QQ,[[3/2,-2/3],[1,5]]),vector(ZZ,[1,2])]:
    for u in [K(0),K(2),K(5),K(1/2),K.gen()]:
        print(probe(lambda: b%u),probe(lambda: (b%u).base_ring()))
