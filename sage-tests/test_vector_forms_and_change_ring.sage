# vector(R, n), vector(R, n, entries), dictionaries, vector(entries, R); change_ring; symbolic entries over QQ and ZZ.
def p(s, f):
    try:
        r = f()
        print(s, '->', r, '|', parent(r))
    except Exception as e:
        print(s, '->', type(e).__name__)

K.<a> = QuadraticField(2)
for R in (ZZ, QQ, SR, GF(7), RR, RDF, CDF, K, Zmod(6), QQbar, GF(4, 'b')):
    p('%s, 2' % R, lambda: vector(R, 2))
    p('%s, 2, [1, 0]' % R, lambda: vector(R, 2, [1, 0]))
    p('%s, 0' % R, lambda: vector(R, 0))
p('too many', lambda: vector(QQ, 2, [1, 2, 3]))
p('too few', lambda: vector(QQ, 3, [1, 2]))
p('negative', lambda: vector(QQ, -1))
p('no ring', lambda: vector(3))
p('no ring, entries', lambda: vector(3, [1, 2, 3]))
p('ring last', lambda: vector([1, 2], QQ))
p('ring last, not in it', lambda: vector([1/2, 2], ZZ))
p('degree, ring', lambda: vector(2, QQ))
p('degree, ring, entries', lambda: vector(2, QQ, [1, 2]))
p('a number for the entries', lambda: vector(QQ, 2, 0))
p('None', lambda: vector(QQ, 2, None))
p('a decimal degree', lambda: vector(QQ, 2.0))
print(vector(QQ, {1: 3, 4: 5}), vector(QQ, 3, {1: 3}), vector({0: 1, 2: 1/2}), vector(ZZ, {}))
p('dictionary past the degree', lambda: vector(QQ, 2, {2: 3}).list())
for q in (SR(0.5), SR(0.3), SR(RDF(0.3)), SR(CC(0.5, 0)), SR(CC(1, 1)), SR(2.0), SR(1/2), SR(pi), x):
    for R in (QQ, ZZ):
        p('%s in %s' % (q, R), lambda: R(q))
        p('matrix of %s over %s' % (q, R), lambda: matrix(R, [[q]]))
        p('vector of %s over %s' % (q, R), lambda: vector(R, [q]))
for R in (ZZ, QQ, SR, RR, RDF, CDF, GF(7)):
    for v in (vector(ZZ, [1, 2]), vector(QQ, [1/2, 3]), vector(RDF, [0.5, 2]), vector(SR, [0.5, x])):
        p('%s to %s' % (v, R), lambda: v.change_ring(R))
for R in (ZZ, QQ, GF(7), RDF):
    p('GF(7) to %s' % R, lambda: vector(GF(7), [1, 9]).change_ring(R))
