# a Laurent series that is cut off is a power series over the same coefficients in the same variable, and no element of any ring of power series
def t(n, f):
    try: r = f(); print(n, '|', r, '|', parent(r))
    except Exception as e: print(n, '|', type(e).__name__)
bases = [('ZZ', ZZ), ('QQ', QQ), ('GF(5)', GF(5)), ('RR', RR), ('Zp', Zp(5, 4)), ('Qp', Qp(5, 4)), ('Zq', Zq(9, 4, names='t')), ('Qq', Qq(9, 4, names='t')), ('QQ[x]', QQ['x']), ('QQ(x)', Frac(QQ['x']))]
for bn, B in bases:
    z, R = LaurentSeriesRing(B, 'z').gen(), PowerSeriesRing(B, 'z')
    for fn, f in (('1+z+O(z^3)', 1 + z + O(z^3)), ('1+O(z)', 1 + O(z)), ('O(z^3)', O(z^3)), ('1/z+O(z^3)', 1/z + O(z^3))):
        t('%s R(%s)' % (bn, fn), lambda: R(f)); t('%s R(%s, prec=2)' % (bn, fn), lambda: R(f, prec=2)); t('%s %s in R' % (bn, fn), lambda: f in R)
z = LaurentSeriesRing(QQ, 'z').gen(); f = 1 + z + O(z^3)
for n, R in (('ZZ[[z]]', ZZ[['z']]), ('GF(5)[[z]]', GF(5)[['z']]), ('QQ[[w]]', QQ[['w']]), ('K[[z]]', QuadraticField(2, 'a')[['z']])):
    t(n + ' R(f)', lambda: R(f)); t(n + ' f in R', lambda: f in R)

# a fraction beside a series over an extension of Zp or Qp
for bn, B in (('Zq', Zq(9, 4, names='t')), ('Qq', Qq(9, 4, names='t')), ('Eisenstein', Qp(5, 4).extension(polygen(QQ)^2 - 5, names='e'))):
    for kn, mk in (('P', PowerSeriesRing), ('L', LaurentSeriesRing)):
        S = mk(B, 'z', default_prec=4); z = S.gen(); x = QQ['z'].gen()
        for hn, h in (('1/(1+x)', 1/(1 + x)), ('(1+2*x)/(1-x)', (1 + 2*x)/(1 - x))):
            for on, r in (('z+h', lambda: z + h), ('h+z', lambda: h + z), ('z-h', lambda: z - h), ('h-z', lambda: h - z), ('z*h', lambda: z*h), ('h*z', lambda: h*z), ('z/h', lambda: z/h), ('h/(1+z)', lambda: h/(1 + z))):
                if (bn, on) != ('Eisenstein', 'z/h'): t('%s %s %s %s' % (bn, kn, hn, on), lambda: (lambda s: (s[1], s[2], s[3], s.prec()))(r()))
