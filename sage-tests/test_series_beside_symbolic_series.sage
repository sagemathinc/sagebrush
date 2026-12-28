def t(n, f):
    try: print(n, '|', f())
    except Exception as e: print(n, '|', type(e).__name__)
for K in (QQ, ZZ, QuadraticField(2,"s"), QuadraticField(5,"s"), NumberField(x^2-7,"b"), AA, QQbar, CyclotomicField(3)):
    for an, A in (('P', PowerSeriesRing), ('L', LaurentSeriesRing)):
        P=A(K,"x"); Q=A(SR,"x"); n = '%s %s ' % (str(K)[:44], an)
        for m, f in (('1==1', lambda: P(1)==Q(1)), ('1==1 swapped', lambda: Q(1)==P(1)), ('1!=1', lambda: P(1)!=Q(1)), ('1==2', lambda: P(1)==Q(2)), ('0==0', lambda: P(0)==Q(0)), ('x==x', lambda: P.gen()==Q.gen()), ('x==x swapped', lambda: Q.gen()==P.gen()), ('1-1', lambda: P(1)-Q(1)), ('1-1 swapped', lambda: Q(1)-P(1)), ('1*x', lambda: P(1)*Q.gen()), ('1+x', lambda: parent(P(1)+Q.gen()))): t(n + m, f)
