# A decimal, or an element of RDF or CDF, stays one in a vector or a matrix over SR.
def p(s, f):
    try:
        r = f()
        print(s, '->', r, '|', r.parent())
    except Exception as e:
        print(s, '->', type(e).__name__)

s = var('s')
v = vector(SR, [1, 2]); w = vector(SR, [s, 1/3]); z = vector(SR, [0, 0])
A = matrix(SR, [[1, 2], [3, 4]]); B = matrix(SR, [[s, 1/3], [0, 1]])
for c in (0.3, RDF(0.3), RR(0.3), float(0.3), CC(1, 0.5), CDF(1, 0.5), 1.25, RealField(100)(1/3), 3, 1/3, SR(2), pi):
    for name, u in (('v', v), ('w', w), ('z', z), ('A', A), ('B', B)):
        p('%s*%s' % (name, c), lambda: u*c)
        p('%s*%s' % (c, name), lambda: c*u)
        p('%s/%s' % (name, c), lambda: u/c)
for c in (0.3, RDF(0.3), 2):
    p('A+%s' % c, lambda: A + c)
    p('%s-B' % c, lambda: c - B)
p('vector', lambda: vector(SR, [0.3, 1, RDF(0.1), CC(0, 1)]))
p('matrix', lambda: matrix(SR, [[0.3, 1], [RDF(0.1), CC(0, 1)]]))
p('matrix list', lambda: matrix(SR, 2, 2, [0.5, 0, 0, 1.5]))
p('row', lambda: matrix(SR, [[0.5, 0], [0, 1.5]])[0])
p('det', lambda: matrix(SR, [[0.5, s], [0, 1.5]]).det())
p('trace', lambda: matrix(SR, [[0.5, s], [0, 1.5]]).trace())
p('product', lambda: matrix(SR, [[0.5, s], [0, 1.5]])*matrix(SR, [[2, 0], [0, 2]]))
p('transpose', lambda: matrix(SR, [[0.5, s], [0, 1.5]]).transpose())
p('subs', lambda: matrix(SR, [[0.5*s, s], [0, 1.5]]).subs(s=2))
p('dot', lambda: vector(SR, [0.5, s])*vector(SR, [2, 1]))
p('sum', lambda: vector(SR, [0.5, s]) + vector(SR, [2, 1]))
p('inverse', lambda: matrix(SR, [[0.5, 0], [0, 2]]).inverse())
p('change', lambda: matrix(SR, [[0.5, 0], [0, 2]]).change_ring(QQ))
p('change RR', lambda: matrix(SR, [[0.5, 0], [0, 2]]).change_ring(RR))
p('from RR', lambda: matrix(RR, [[0.5, 0], [0, 2]]).change_ring(SR))
p('from RDF', lambda: vector(RDF, [0.5, 2]).change_ring(SR))
p('set', lambda: [m.set_immutable() or m for m in [matrix(SR, [[0.5]])]][0])
p('v/0', lambda: v/0)
p('A/0', lambda: A/0)
print(vector(SR, [0.5, 1]) == vector(SR, [1/2, 1]), matrix(SR, [[0.5]]) == matrix(SR, [[1/2]]))
M = matrix(SR, 1, 2); M[0, 0] = 0.3; M[0, 1] = RDF(0.1); print(M)
u = vector(SR, 2); u[0] = 0.3; print(u)
