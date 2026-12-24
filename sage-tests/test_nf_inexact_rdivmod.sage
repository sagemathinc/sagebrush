# divmod(a, u) with a number a on the left of a polynomial u beside RR[t]
def r(n, f):
    try:
        q, z = f(); print(n, "|", q, "|", z, "|", parent(q), "|", parent(z))
    except Exception as e:
        print(n, "|", type(e).__name__)

K.<w> = QuadraticField(2)
A = {'RR': RR(2), 'R40': RealField(40)(2.5), 'zero': RR(0), 'inf': RR(infinity), 'ZZ': 2, 'RDF': RDF(2), 'CC': CC(2), 'CDF': CDF(2)}
for pn, P in {'K': K['t'], 'RR': RR['t'], 'R40': RealField(40)['t']}.items():
    t = P.gen()
    for an, a in A.items():
        for un, u in {'t': t, 't+1': t + 1, '2t^2+1': 2*t^2 + 1, '3': P(3), '0': P(0)}.items():
            if un in '30' and an in ('RDF', 'CC', 'CDF') or an == 'ZZ' and un == '3' and pn == 'K':
                continue
            r("%s %s %s" % (an, pn, un), lambda: divmod(a, u))
u = K['t'].gen()
print(divmod(RR(2), u)[1] == 0, divmod(RR(2), RR['t'].gen())[1] == 0, divmod(2, u)[1] == 0, divmod(1.5, u))
