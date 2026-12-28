# a + b*I with rational a and b is a number of Q(I) beside a series, no symbolic constant; pi is one, and stays refused
def t(n, f):
    try: r = f(); print(n, '|', r, '|', parent(r))
    except Exception as e: print(n, '|', type(e).__name__)
bases = [('ZZ', ZZ), ('QQ', QQ), ('K', QuadraticField(-1, 'i')), ('RR', RR), ('CC', CC), ('CDF', CDF), ('AA', AA), ('QQbar', QQbar), ('QQ[x]', QQ['x']), ('GF5', GF(5)), ('SR', SR)]
numbers = [('I', I), ('2*I', 2*I), ('1+I', 1 + I), ('1/2-I/4', 1/2 - I/4), ('1/(1+I)', 1/(1 + I)), ('pi', pi), ('SR(2)*I', SR(2)*I)]
for bn, B in bases:
    for kn, mk in (('P', PowerSeriesRing), ('L', LaurentSeriesRing)):
        q = mk(B, 'q').gen()
        for on, o in numbers:
            n = '%s %s %s ' % (bn, kn, on)
            t(n + 'q+c', lambda: q + o); t(n + 'c+q', lambda: o + q); t(n + 'q-c', lambda: q - o); t(n + 'c-q', lambda: o - q)
            if kn == 'L' or bn not in ('RR', 'CC', 'CDF'):
                t(n + 'q*c', lambda: q*o); t(n + 'c*q', lambda: o*q)
                if bn != 'QQ[x]': t(n + 'c/(1+q)', lambda: (o/(1 + q))[1])
                if bn != 'CDF': t(n + 'q/c', lambda: q/o)
                if bn not in ('CDF', 'QQ[x]'): t(n + 'c/q', lambda: o/q); t(n + 'v/c', lambda: vector([q, 1])/o)
                if bn != 'QQ[x]': t(n + 'v*c', lambda: vector([q, 1])*o); t(n + 'c*v', lambda: o*vector([q, 1]))
            t(n + 'q==c', lambda: q == o); t(n + 'c!=q', lambda: o != q); t(n + '1*c==c', lambda: q^0*o == o)
