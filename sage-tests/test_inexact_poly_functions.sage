# Characteristic polynomials over real and complex fields: the functions gcd, lcm, xgcd, power_mod, ..., their quotients, and small methods
def out(f):
    try: return str(f())
    except Exception as e: return type(e).__name__
F = [('RR', RR), ('RDF', RDF), ('CC', CC), ('CDF', CDF), ('R100', RealField(100)), ('C80', ComplexField(80))]
for n, K in F:
    M = lambda *r: matrix(K, r).charpoly()
    p, q, x, c = M([2,1],[0,3]), M([2,0],[0,5]), M([0]), M([1,2,0],[0,1/4,3],[1,0,-2])
    z, one, s = 0*x, x^0, polygen(QQ)
    show = lambda name, *fs: print(n, name, *map(out, fs), sep=' | ')
    show('gcd', lambda: gcd(p,q), lambda: gcd(p,p.derivative()), lambda: gcd([p,q]), lambda: gcd([p]), lambda: gcd(p,2), lambda: gcd(2,p), lambda: gcd(0,p), lambda: gcd(1/2,p), lambda: gcd([p,q,x-2]), lambda: gcd(p,s-2), lambda: gcd(s-2,p), lambda: gcd(p,K(2)), lambda: gcd(K(2),p), lambda: gcd(z,z), lambda: gcd(p,'a'), lambda: gcd(p,polygen(GF(7))))
    show('lcm', lambda: lcm(p,q), lambda: lcm([p,q]), lambda: lcm([p]), lambda: lcm(2,p), lambda: lcm(p,1/2), lambda: lcm(polygen(ZZ)-2,p), lambda: lcm(z,p))
    show('xgcd', lambda: xgcd(p,q), lambda: xgcd([p,q]), lambda: xgcd(p,2), lambda: xgcd(2,p), lambda: xgcd(p,p), lambda: xgcd(polygen(ZZ)-2,p), lambda: xgcd(s^2-1,x-1))
    for name, *a in (('is_one',), ('is_term',), ('is_monomial',), ('is_irreducible',), ('items',), ('padded_list',), ('padded_list',2), ('padded_list',5), ('padded_list',-1), ('trailing_coefficient',), ('monomial_coefficient',x), ('monomial_coefficient',one), ('monomial_coefficient',x^2-1), ('multiplication_trunc',c,3), ('multiplication_trunc',c,-1), ('multiplication_trunc',c,0), ('pseudo_quo_rem',3*q), ('pseudo_quo_rem',2*x-1), ('pseudo_quo_rem',4*x^3), ('pseudo_quo_rem',z), ('subresultants',q), ('subresultants',c), ('subresultants',one), ('subresultants',z), ('sylvester_matrix',q), ('sylvester_matrix',2*x), ('sylvester_matrix',z), ('inverse_mod',x^2+2), ('inverse_mod',x-1), ('inverse_mod',z)):
        show(name, *map(str, a), *(lambda f=f: getattr(f,name)(*a) for f in (p,q,x,x^2,x^2+1,c,one,3*one,4*x^3)))
    show('valuation', lambda: p.valuation(z), lambda: p.valuation(one), lambda: p.valuation(x-2))
    show('power_mod', *(lambda f=f, m=m, k=k: power_mod(f,k,m) for f in (p,x,x+1,2) for m in (q,x^2+2,z) for k in (0,1,3,10)))
    show('inverse_mod', lambda: inverse_mod(x,x^2+2), lambda: inverse_mod(s,x^2+2), lambda: inverse_mod(x,s^2+2), lambda: power_mod(x,-1,x^2+2))
    show('/', *(lambda a=a, b=b: a/b for a in (p,q,x,3*one,z) for b in (q,x-2,2*x,4,3*one,z)), lambda: 1/p, lambda: K(2)/p, lambda: s/p, lambda: p/s, lambda: (p/q).parent())
    w = (3*x+1)/(2*x-4)
    show('w', lambda: w, lambda: w.numerator(), lambda: w.denominator(), lambda: -w, lambda: 1/w, lambda: w^2, lambda: w^-2, lambda: w(1), lambda: w(x+1), lambda: w.derivative(), lambda: diff(w,x), lambda: 2*w, lambda: w/4, lambda: w*x, lambda: w+1/2, lambda: x-w, lambda: w+s, lambda: w==w, lambda: w==1, lambda: w!=w, lambda: bool(w), lambda: bool(w-w), lambda: w+w, lambda: w-w, lambda: w*w, lambda: w/w, lambda: w+1/x, lambda: hash(w)==hash(w), lambda: latex(w))
