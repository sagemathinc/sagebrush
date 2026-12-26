# Quotients of polynomials, and polynomials whose variables are also in the coefficients, converted to series rings.
a = var('a'); t = SR['t'].gen(); w = SR['x'].gen(); K = Frac(QQ['y']); u = K['y'].gen(); Z = Frac(ZZ['y']); v = Z['y'].gen()
S = PowerSeriesRing(SR, 't', default_prec=5); L = LaurentSeriesRing(SR, 't', default_prec=5)
A = PowerSeriesRing(K, 'y', default_prec=5); B = LaurentSeriesRing(K, 'y', default_prec=5); C = PowerSeriesRing(Z, 'y', default_prec=5)
F = Frac(QQ['x']['y']); D = PowerSeriesRing(F, 'y', default_prec=5); E = PowerSeriesRing(F, 't', default_prec=5); G = PowerSeriesRing(QQ['x']['y'], 'x', default_prec=5)
H = PowerSeriesRing(K, 'x', default_prec=5); Q = PowerSeriesRing(QQ, 't', default_prec=5); O = PowerSeriesRing(SR, 'x', default_prec=5)
m, n = QQ['x,y'].gens(); y = QQ['y'].gen(); z = ZZ['y'].gen(); g = GF(5)['t'].gen()
rows = []
for R in ('S', 'L'):
    for p in ('(a+t)/(1-t)', '1/(1-a*t)', '(1+t)/SR["t"](2)', 't**2/t', 'a*t/t', '1/t', 't/t'):
        rows += ['%s(%s)' % (R, p), '%s(%s, 4)' % (R, p), '%s.gen() + %s' % (R, p), '%s(%s) == %s' % (R, p, p)]
    rows += ['%s(%s)' % (R, p) for p in ('w', 'w**2/w', '1/(2+w)', 'm/n', '1/(1+m+n)', 'g*0/g')]
for R, q in (('A', 'u'), ('B', 'u'), ('C', 'v')):
    for p in ('%s**2/%s', '1/(2+%s)', '%s'):
        p = p.replace('%s', q); rows += ['%s(%s)' % (R, p), '%s(%s, 4)' % (R, p), '%s.gen() + %s' % (R, p), '%s(%s) == %s' % (R, p, p)]
rows += ['%s(%s)' % (R, p) for R in 'DEG' for p in ('y', 'z**2/z', '1/(2+z)', '(z+z**2)/(2*z)', '1/(2+n)', 'm*n + 1')]
rows += ['%s(%s)' % (R, p) for R in 'HO' for p in ('m/n', '1/(1+m+n)', 'm', 'w')] + ['Q(w)', 'Q(1/(2+w))', 'Q(1/w)', 'O(1/(2+w))', 'O(w) == w']
T = {'P1': PowerSeriesRing(PowerSeriesRing(QQ['z'], 'y'), 'x'), 'P2': LaurentSeriesRing(PowerSeriesRing(PowerSeriesRing(QQ, 'z'), 'y'), 'x'), 'P3': PowerSeriesRing(LaurentSeriesRing(QQ['z'], 'y'), 'x'), 'P4': PowerSeriesRing(QQ['z']['y'], 'x'), 'P5': PowerSeriesRing(PowerSeriesRing(QQ, 'y'), 'x'), 'P6': PowerSeriesRing(PowerSeriesRing(QQ, 'z')['y'], 'x')}
P1, P2, P3, P4, P5, P6 = [T[k] for k in sorted(T)]; zy = QQ['z']['y'].gen(); sy = PowerSeriesRing(QQ['z'], 'y').gen(); s1 = PowerSeriesRing(QQ, 'y').gen(); xy = QQ['x']['y'].gen()
rows += ['%s(%s)' % (R, p) for R in ('P1', 'P2', 'P3', 'P4', 'P5', 'P6') for p in ('zy', 'zy**2 + 1', 'sy', 's1', 'xy')]
for e in rows:
    try:
        r = eval(e); print(e, '|', r, '|', parent(r))
    except Exception as x: print(e, '|', type(x).__name__)
