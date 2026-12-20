# Sage 10.10. Explicit conversion and arithmetic use different maps.
x = polygen(QQ, 'x')
K = NumberField(x^2-2, 'a')
a = K.gen()
v = vector(a)
f = x+a
def probe(op):
    try: return op()
    except Exception as e: return type(e).__name__
for b in [v, vector([1,2]), vector(K,[a,1]), [1,2], (0,1)]:
    print([probe(op) for op in [lambda: b+f, lambda: f+b, lambda: b-f, lambda: f-b,
                                lambda: (a*x)*b, lambda: b*(a*x), lambda: f/b]])
print(((a*x)*v).base_ring() == f.parent(), (v*(a*x)).base_ring() == f.parent())
print(K.ideal(v).norm(), K.ideal(vector([1,2])).norm(), K.ideal([0,1]).norm(), K.ideal((0,1)).norm())
for u,b in [(K(1),identity_matrix(QQ,2)), (a,K['t'](a)), (a,K['t'](a)+1)]:
    print(u==b, b==u, u!=b, b!=u)
for R in [QQ, K, GF(7)]:
    M = matrix(R,[[1,2],[0,3]])
    print(probe(lambda: f==M), probe(lambda: M==f), probe(lambda: f!=M), probe(lambda: M!=f))
print(probe(lambda: a^M), probe(lambda: M^a))
for R in [QQ, ZZ]:
    print(probe(lambda: vector(R,[1,0])/CyclotomicField(5,'u')(0)))
for j in range(2):
    print(probe(lambda: a/((x+1)/(x-1))))
g = (x+1)/(x-1)
print(probe(lambda: v+x), probe(lambda: v-x), probe(lambda: g+v), probe(lambda: g/v), g*v)
w = vector(K,[a,1])
print(w/f, w/x, x*w)
for b in [vector(K,[1,2]),vector(GF(7),[5,6]),vector(ZZ,[1]),vector(QQ,[1,2,3])]:
    print(probe(lambda: K(b)), probe(lambda: K.ideal(b).norm()))
print(probe(lambda: M^K(2)), probe(lambda: M^K(1/2)))
E = identity_matrix(QQ,2)
for c in [x, x.parent()(1), g, x/x, K['t'](1)]:
    print(probe(lambda: E==c), probe(lambda: c==E))
