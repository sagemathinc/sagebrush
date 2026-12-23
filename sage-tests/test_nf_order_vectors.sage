# (vectors whose entries are elements of an order of a number field: products, multiples and matrices)
def T(n, f):
    try: r = f()
    except Exception as e: r = type(e).__name__
    print(n, '|', r)
x = polygen(QQ, 'x')
for nm, K in [('q2', QuadraticField(2,'a')), ('cub', NumberField(x^3-2,'a')), ('cyc', CyclotomicField(5,'a')), ('m3', QuadraticField(-3,'a'))]:
    a = K.gen(); O = K.maximal_order(); o = O(a); M = matrix([[1,2],[3,4]])
    for vn, v in [('[o,1]', vector([o,1])), ('[1,o]', vector([1,o])), ('[o,o]', vector([o,o+1])), ('[o,1/2]', vector([o,1/2])), ('[o,a]', vector([o,a/2])), ('O', vector(O,[o,1]))]:
        n = nm+' '+vn+' '
        T(n+'v*v', lambda: (v, v*v, v.dot_product(v), v.list()))
        T(n+'M*v', lambda: (M*v, v*M))
        T(n+'v*[a,1]', lambda: (v*vector([a,1]), vector([a,1])*v))
        T(n+'2v', lambda: (2*v, v*2, o*v, v*o))
        if vn in ('[o,1/2]', '[o,a]') and nm != 'cyc':
            T(n+'v+', lambda: (v+v, v-v, -v, v+vector([a,1]), v+vector([1/2,1]), v+vector([1,2])))
            T(n+'v/a', lambda: (v/a, v/o, v/2, a*v))
            T(n+'v*f', lambda: (v*x, x*v, v*(x^2-2), v*vector([x,1]), v+vector([x,1])))
    m = matrix([[o,1],[2,3]])
    T(nm+' m', lambda: (m, m*m, m*M, M*m))
    T(nm+' m*v', lambda: (m*vector([o,1]), vector([o,1])*m, m*vector([a,1/2])))
K = QuadraticField(2,'a'); a = K.gen()
T('outside', lambda: vector(K.order(3*a), [a, 1]))
T('outside 2', lambda: vector(K.maximal_order(), [1/2, 1]))
