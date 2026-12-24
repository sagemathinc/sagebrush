# Products and conversions of vectors over different rings.
var('x'); L=[('z',vector([1,2])),('q',vector(QQ,[1/2,2])),('s',vector([x,2])),('g',vector(GF(5),[1,2])),('r',vector(RR,[1,2])),('k',vector(QuadraticField(2),[1,2])),('t',vector([1,2,3])),('b',vector(QQbar,[1,2])),('e',vector(ZZ,[]))]
def s(f):
    try: r=f(); return str(r).replace(chr(10),';')+' '+(str(r.base_ring()) if hasattr(r,'base_ring') else '')
    except Exception as e: return type(e).__name__
for n,v in L:
    for m,w in L+[('3',3),('l',[1,2]),('N',None)]:
        print(n,m,*[s(lambda: getattr(v,k)(w)) for k in ('pairwise_product','inner_product','outer_product','dot_product')],sep=' | ')
    print(n,*[s(lambda: getattr(v,k)()) for k in ('row','column','is_zero')],s(lambda:v.apply_map(lambda a:a+1)),s(lambda:v.apply_map(lambda a:a+1,CC)),s(lambda:v.change_ring(QQ)),s(lambda:v.change_ring(GF(7))),s(lambda:v.change_ring(SR)),s(lambda:v.change_ring(RR)),s(lambda:v.n()),s(lambda:v.n(100)),s(lambda:v.n(digits=5)),sep=' | ')
