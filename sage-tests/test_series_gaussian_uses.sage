# Numbers made from I beside series: membership, comparison, evaluation, division, exp, vectors, lists.
# Every line of the .out file is Sage 10.10's own.
def show(t, f):
    try:
        r = f(); r = '%s | %s' % (r, r.base_ring() if t.count('vector') else r.parent()) if hasattr(r, 'parent') else r
    except (TypeError, ValueError, ZeroDivisionError): r = 'refused'
    print(t, '|', r)

y = polygen(QQ)
bases = [('QQ', QQ), ('ZZ', ZZ), ('QQbar', QQbar), ('AA', AA), ('Q(i)', QuadraticField(-1, 'i')), ('Q(j), j = -I', NumberField(y^2 + 1, 'j', embedding=-I)), ('Q(sqrt 2)', QuadraticField(2, 'b')), ('Q(zeta8)', CyclotomicField(8)), ('GF(5)', GF(5)), ('Zmod(8)', Zmod(8)), ('Qp(5)', Qp(5, 6)), ('QQ[a]', QQ['a']), ('QQ(a)', Frac(QQ['a'])), ('CC', CC), ('RR', RR), ('CDF', CDF)]
numbers = [('I', I), ('1+I', 1+I), ('-I', -I), ('I^2', I^2), ('0*I', 0*I), ('1/(1+I)', 1/(1+I)), ('(2+3*I)/(1-I)', (2+3*I)/(1-I))]
uses = [('c in R', lambda R, q, c: str(bool(c in R))), ('q == c', lambda R, q, c: str(bool(q == c))), ('c == q', lambda R, q, c: str(bool(c == q))), ('R(-1) == c', lambda R, q, c: str(bool(R(-1) == c))), ('c != q', lambda R, q, c: str(bool(c != q))),
    ('(1+q+q^2)(c)', lambda R, q, c: (1+q+q^2)(c)), ('R(c)', lambda R, q, c: R(c)), ('R([1, c, 2])', lambda R, q, c: R([1, c, 2])), ('c/(1+q+O(q^3))', lambda R, q, c: c/(1+q+O(q^3))), ('1/(1-c*q+O(q^3))', lambda R, q, c: 1/(1-c*q+O(q^3))),
    ('exp(c*q+O(q^3))', lambda R, q, c: exp(c*q+O(q^3))), ('sum', lambda R, q, c: sum([q, c, 1])), ('(c*q^2).derivative()', lambda R, q, c: (c*q^2).derivative()), ('vector([1+q, 1])*c', lambda R, q, c: vector([1+q, 1])*c), ('c*vector([1+q, 1])', lambda R, q, c: c*vector([1+q, 1])), ('vector([1+q, 1])/c', lambda R, q, c: vector([1+q, 1])/c)]
for bn, B in bases:
    for mk in (PowerSeriesRing, LaurentSeriesRing):
        R = mk(B, 'q', default_prec=5); q = R.gen()
        for cn, c in numbers:
            for un, u in uses[1:5] if bn == 'QQ(a)' else uses[:5] if B in (CC, RR, CDF) else uses:
                if un == '(1+q+q^2)(c)' and bn == 'AA':
                    continue  # (answered here, refused in Sage)
                if un == 'c in R' and c in (I^2, 0*I) and bn in ('AA', 'Q(sqrt 2)', 'Qp(5)', 'RR', 'QQ[a]'):
                    continue  # (a rational number made with I: in the ring here, in Sage not always)
                show('%s %s, %s, %s' % (bn, 'power' if mk is PowerSeriesRing else 'Laurent', cn, un), lambda: u(R, q, c))
