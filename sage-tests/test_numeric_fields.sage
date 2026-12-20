def row(label, f):
    try:
        print(label, f())
    except Exception as e:
        print(label, type(e).__name__, str(e))

def root_data():
    r, info = (x^2 == 3).find_root(0, 3, full_output=True)
    return r, info.root == r, info.iterations, info.function_calls, info.converged, info.flag

row('solver', root_data)
row('double', lambda: RDF(7/3).prec())
row('complex', lambda: ComplexDoubleElement(4.5, -0.25))
row('member', lambda: (sqrt(7) in CC, x in CC, I in ComplexField(80)))
row('literal', lambda: (1.5).zeta())
row('zeta', lambda: zeta(RealField(180)(5)))
row('pole', lambda: RealField(90)(1).zeta())
row('norm', lambda: matrix(RDF, [[1,-4],[-3,-8]]).norm(Infinity))

def last_column():
    A = matrix(RDF, 3)
    A[2,1] = 5
    A.set_column(2, -vector(RDF, [9,2,1]))
    return A.list()

row('column', last_column)

import mpmath as mp
with mp.workprec(150):
    row('mpf', lambda: mp.mpf(RealField(140)(-5/13)))
    row('round trip', lambda: RealField(120)(mp.mpf(1)/17))
    row('exact', lambda: mp.mpf(RealField(130)(1+2^(-98))) - 1 == mp.mpf(2)^(-98))
with mp.workprec(75):
    h(x) = max_symbolic(1-x, x)
    row('piecewise', lambda: mp.quadts(lambda t: h(N(t, 85)), [0, 0.5, 1]))

row('wide exponent', lambda: mp.mpf(RR(2)^1500) == mp.mpf(2)^1500)
row('small exponent', lambda: mp.mpf(RR(2)^(-1500)) == mp.mpf(2)^(-1500))
row('root', lambda: find_root(x^2-5, 0, 4, full_output=True)[1].iterations)
row('zeta digits', lambda: str(zeta(N(5, digits=1100)))[-35:])
row('tangent', lambda: find_root((x-1)^2+1e-17, 0, 2, full_output=True))
