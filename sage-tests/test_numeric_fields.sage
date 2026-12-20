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

row('root options', lambda: find_root(x^2-2, 0, 2, 1e-5))
row('root var', lambda: find_root(x-1, 0, 3, var=x))
row('reverse', lambda: find_root(lambda t: t^2-2, 2, 0, full_output=True)[1].iterations)
row('xtol', lambda: find_root(x, 0, 2, xtol=0))
row('rtol', lambda: find_root(x^2-2, 0, 2, rtol=0))
row('iterations', lambda: find_root(x, 0, 2, maxiter=-1))
row('coincident', lambda: find_root(x, 0, 0))
row('nan bounds', lambda: find_root(lambda t: float('nan'), 0, 1))
row('nan inside', lambda: find_root(lambda t: float('nan') if t == 1 else t-1, 0, 2))
row('tiny signs', lambda: find_root(lambda t: (t-2)*1e-200, 0, 1, full_output=True))
row('constant root', lambda: find_root(SR(0), 3, 5, full_output=True))
row('constant miss', lambda: find_root(SR(1), 0, 1))
row('relation', lambda: find_root(x < 1, 0, 2))
row('dimension', lambda: find_root(x + var('y'), 0, 2))
row('imaginary', lambda: (x + 1e-12*I).find_root(-1, 1))
row('complex miss', lambda: find_root(x + I, 0, 2))

def arity():
    try:
        return ComplexDoubleElement(2)
    except TypeError:
        return 'TypeError'

row('arity', arity)
row('membership', lambda: [[t in C for t in (GF(5)(2), Zmod(6)(3), '1', RIF(1), QQ['u'](2), RR(2)^1500)]
                           for C in (CC, ComplexField(80))])
row('zeta rounding', lambda: [(RealField(20, rnd=k)(1000).zeta() > 1, RealField(20, rnd=k)(2^(-90)).zeta())
                             for k in ('RNDD', 'RNDU', 'RNDZ', 'RNDN')])
row('zeta dispatch', lambda: (zeta(RR(1/2)) == RR(1/2).zeta(), zeta(RR(2)^1500), zeta(RR(-261.5))))
with mp.workprec(130):
    row('constants', lambda: (mp.mpf(pi), mp.mpf(sqrt(2))))

row('empty max', lambda: max_symbolic())
row('singleton', lambda: max_symbolic([x]))
row('reduce', lambda: max_symbolic(1, x, 3, var('y'), -1))
row('nested max', lambda: (max_symbolic(x, 1) + 2).subs(x=0))
row('complex max', lambda: max_symbolic(x, 1).subs(x=I))
row('symbolic max', lambda: (max_symbolic(pi, 3), max_symbolic(pi, 3).n(), max_symbolic(SR(1), 2).parent()))
row('operator', lambda: max_symbolic(x, 1).operator() == max_symbolic)

def column_data(K):
    M = matrix(K, 2)
    M.set_column(0, [1, 2])
    return M.list()

row('negative', lambda: matrix(RDF, 2).set_column(-1, [1, 2]))
row('empty column', lambda: matrix(RDF, 0).set_column(0, []))
row('exact columns', lambda: [column_data(K) for K in (ZZ, QQ, GF(5))])
row('incompatible', lambda: matrix(ZZ, 2).set_column(0, [1, 1/3]))

def diagnostics(f, a, b):
    r, info = find_root(f, a, b, full_output=True)
    return r, info.iterations, info.function_calls, info.converged

row('pole bracket', lambda: diagnostics(1/(x^2-2), 0, 3))
row('jump', lambda: find_root(lambda t: -1 if t < 0.35 else 1, 0, 1))
row('boundary', lambda: find_root(x+I*10^(-8), -1, 1))
row('custom boundary', lambda: (x+I/100).find_root(-1, 1, imaginary_tolerance=0.01))
row('text tolerance', lambda: find_root(x^2-2, 0, 2, xtol='1e-8'))
row('iteration overflow', lambda: find_root(x^2-2, 0, 2, maxiter=2^31))
row('log endpoint', lambda: diagnostics(log(x), 0, 3))
row('tiny scale', lambda: diagnostics(lambda t: (t-1.2)*1e-200, 0, 2))
row('iterable', lambda: (max_symbolic([1, 2]).parent(), max_symbolic([1, 2]).diff(x)))
row('column keyword', lambda: [matrix(K, 2).set_column(0, v=[1, 2]) for K in (ZZ, QQ, GF(5), RDF)])
