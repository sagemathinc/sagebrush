# change_ring of a matrix typed in, of A.stack(B) and of A.augment(B), to and from power series, Laurent series,
# quotient rings, intervals and p-adic numbers: every entry is converted by the new ring, or the change is refused;
# the .out file has the answers of Sage 10.10
def answer(f):
    try: return str(f()).replace('\n', ' ')
    except Exception: return 'refused'
def ask(name, f): print(name, '|', answer(f), flush=True)
def three(a, b, c, d):
    return [('typed', lambda: matrix([[a, b], [c, d]])), ('stack', lambda: matrix([[a, b]]).stack(matrix([[c, d]]))), ('augment', lambda: matrix([[a], [c]]).augment(matrix([[b], [d]])))]
def shown(M, T):
    L = M.list()
    return '%s over it: %s, entries in it: %s' % (L, M.base_ring() == T, all(c.parent() == T for c in L))

# --- the three findings of the review
q = ZZ[['q']].gen(); P = GF(5)[['q']]
for how, M in three(5*q + 1, 7, 2, 1): ask(how + ' ZZ[[q]] to GF(5)[[q]]', lambda: shown(M().change_ring(P), P))
q = P.gen()
def put(M):
    N = M.change_ring(P); N[0, 0] = 7
    return N[0, 0], N[0, 0].parent() == P, N.list()
for how, M in three(q, 1, 0*q, q): ask(how + ' an entry set afterwards', lambda: put(M()))
q = QQ[['q']].gen()
for n, T in (('Laurent', LaurentSeriesRing(QQ, 'q')), ('RR', RR[['q']]), ('Laurent RR', LaurentSeriesRing(RR, 'q')), ('RealField(100)', RealField(100)[['q']])):
    for how, M in three(3 + q, 1, 1 + q/2, 2): ask(how + ' QQ[[q]] to ' + n, lambda: shown(M().change_ring(T), T))

# --- what is done with the changed matrix, and scalars beside it
q = P.gen()
for how, M in three(q, 1, 0*q, q):
    C = M().change_ring(P); M = M()
    ask(how + ' det, trace, product, sum', lambda: (C.det(), C.trace(), (C*C).list(), (C + C).list(), (C + C).base_ring() == P))
    ask(how + ' inverse', lambda: (C*C.inverse()).list())
    ask(how + ' equal', lambda: (C == M, M == C, (M - M) == P(0), (M - M) == 0, (C - C) == P(0), M == P(1), M - M == q, M - matrix([[0*q, 1], [0, 0]]) == q, M - matrix([[0*q, 1], [0, 0]]) == P(1)))
    ask(how + ' over a number', lambda: ((M/2).list(), (C/2).list(), (M/int(3)).list(), (M/2).change_ring(P).base_ring() == P))
    ask(how + ' over 5', lambda: M/5)
    ask(how + ' over 1/3', lambda: M/(1/3))
W = GF(7)['x'].quotient(GF(7)['x'].gen()^2 + 1, 'w'); w = W.gen()
for how, M in three(w, 1, 3, 5): ask(how + ' over GF(7)[w]', lambda: ((M()/2).list(), (M() - M()) == W(0), M() == w))
t = QQ['x'].quotient(QQ['x'].gen()^2 + 1, 'w').gen(); s = QQ[['q']].gen()
ask('scalar matrices', lambda: (matrix([[w, 0], [0, w]]) == w, matrix([[t, 0], [0, t]]) == t, matrix([[t, 0], [0, t]]) == 0*t, matrix([[s, 0], [0, s]]) == s, matrix([[s, 0], [0, s]]) == s + 1, matrix([[s, 0], [0, s]]) != s, matrix([[q, 0]]).stack(matrix([[0, q]])) == q))
N = matrix([[q, 1]]).augment(matrix([[2]]), subdivide=True).change_ring(P); ask('the lines stay', lambda: (N, N.subdivisions()))
ask('from ZZ, GF(5), without rows', lambda: (shown(matrix(ZZ, [[6, 7]]).change_ring(P), P), shown(matrix(GF(5), [[6, 7]]).change_ring(P), P), matrix(ZZ, 0, 3).change_ring(P).dimensions(), matrix(ZZ, 0, 3).change_ring(P).base_ring() == P))

# --- to ZZ and QQ: refused for a series, also for a constant one, and for an interval
s = QQ[['q']].gen()
for how, M in three(1/2 + 0*s, s - s, 3 + 0*s, 1): ask(how + ' constants to QQ', lambda: M().change_ring(QQ).list())
for how, M in three(3 + 0*s, s - s, 4 + 0*s, 1): ask(how + ' constants to ZZ', lambda: M().change_ring(ZZ).list())
for how, M in three(s, 1, 2, 3): ask(how + ' q to QQ', lambda: M().change_ring(QQ)); ask(how + ' q to ZZ', lambda: M().change_ring(ZZ))
ask('an interval to QQ', lambda: matrix([[RIF(1, 2)]]).change_ring(QQ))
ask('1/q to QQ[[q]]', lambda: matrix([[1/QQ['q'].gen()]]).change_ring(QQ[['q']]))
ask('1/q to Laurent series', lambda: matrix([[1/s, s]]).change_ring(LaurentSeriesRing(GF(5), 'q')))

# --- every pair of these rings, with entries that aren't reduced in the new one
def quotient(B): R = B['x']; return R.quotient(R.gen()^2 + 1, 'w')
RINGS = [(k + ' ' + n, f(B)) for n, B in (('ZZ', ZZ), ('QQ', QQ), ('GF5', GF(5)), ('GF25', GF(25, 'c')), ('GF4', GF(4, 'a')), ('Z25', Zmod(25)), ('AA', AA), ('RR', RR)) for k, f in (('series', lambda B: B[['q']]), ('Laurent', lambda B: LaurentSeriesRing(B, 'q')), ('quotient', quotient)) if k != 'quotient' or n not in ('RR', 'Z25')]
RINGS += [('RIF', RIF), ('RIF100', RealIntervalField(100)), ('Qp5', Qp(5, 6)), ('Zp5', Zp(5, 6)), ('GF5[q]', GF(5)['q']), ('QQ[q]', QQ['q'])]
# (not asked: to series over RR, where Sage prints a zero term first; and these, where one of the two refuses what the other
# answers: Sage takes no Laurent series for a power series and no constant of a quotient ring for a number, and Sagebrush
# doesn't lift from GF(p) to QQ in a series, nor an interval to a whole number, nor converts a matrix of p-adic numbers)
LEFT_OUT = {'Laurent ZZ': 'series QQ, series GF5, series GF25, series GF4, series Z25, series AA',
            'quotient ZZ, quotient QQ, series GF4, quotient GF4, quotient AA': 'Laurent RR',
            'Laurent QQ': 'series ZZ, series GF5, series GF25, series GF4, series Z25, series AA',
            'series GF5': 'series QQ, Laurent QQ, RIF, RIF100',
            'Laurent GF5': 'series ZZ, Laurent QQ, series GF25, series Z25, RIF, RIF100',
            'quotient GF5, quotient GF25': 'series GF5, Laurent GF5, series Z25, Laurent Z25, Laurent RR, RIF, RIF100, GF5[q]',
            'series GF25': 'Laurent RR, RIF, RIF100',
            'Laurent GF25': 'series ZZ, series GF5, series Z25, Laurent RR, RIF, RIF100',
            'Laurent GF4': 'series ZZ, series GF5, series Z25, Laurent RR',
            'series Z25': 'series QQ, Laurent QQ',
            'Laurent Z25': 'series ZZ, Laurent QQ, series GF5, series GF25',
            'Laurent AA, Laurent RR': 'series ZZ, series QQ, series GF5, series Z25',
            'RIF, RIF100': 'series ZZ, Laurent ZZ, quotient ZZ, series GF5, Laurent GF5, quotient GF5, series Z25, Laurent Z25, GF5[q]',
            'Qp5, Zp5': 'series ZZ, Laurent ZZ, quotient ZZ, series QQ, Laurent QQ, quotient QQ, series GF5, Laurent GF5, quotient GF5, quotient GF25, quotient GF4, series Z25, Laurent Z25, quotient AA, Qp5, Zp5, GF5[q], QQ[q]',
            'GF5[q]': 'RIF, RIF100, Qp5, Zp5'}
LEFT_OUT = {s: v.split(', ') for k, v in LEFT_OUT.items() for s in k.split(', ')}
def entries(S):
    g = S(3) if S in (RIF, RealIntervalField(100)) or hasattr(S, 'prime') else S.gen()
    return [('unreduced', [5*g + 1, S(7), S(2), S(1)]), ('squares', [6*g^2 + 5*g, 7*g, g + 12, S(0)])]
for sn, S in RINGS:
    for en, L in entries(S):
        for tn, T in RINGS:
            if tn == 'series RR' or tn in LEFT_OUT.get(sn, ()): continue
            # (one line where the three ways to make the matrix have one answer; matrices of p-adic numbers are typed in)
            A = [(how, answer(lambda: shown(M().change_ring(T), T))) for how, M in three(*L) if how == 'typed' or not hasattr(S, 'prime')]
            if len(set(r for _, r in A)) == 1: A = [('each way', A[0][1])]
            for how, r in A: print('%s, %s, %s to %s | %s' % (how, en, sn, tn, r), flush=True)
# what Sage has no answer for or another one: GF(5)['q'] to series over GF(4) isn't a lift to ZZ
g = GF(5)['q'].gen()
for K in (GF(4, 'a'), GF(9, 'a'), AA, QQbar): ask('GF(5)[q] to series over %s' % K, lambda: matrix([[3*g + 1, g]]).change_ring(K[['q']]))
ask('sqrt(2) to AA[w]', lambda: shown(matrix([[QuadraticField(2, 's').gen(), 1]]).change_ring(quotient(AA)), quotient(AA)))

# --- M/c for c of a finite field or Zmod(n): the entries' O(q^n) stay, or it is refused
def quotient_is_right(M, c):
    N = M*c^-1
    try: D = M/c
    except TypeError: return True
    return str(D) == str(N) and D.base_ring() == N.base_ring()
for n, c in (('GF(5)', GF(5)(2)), ('GF(7)', GF(7)(2)), ('GF(9)', GF(9, 'a')(2)), ('a in GF(9)', GF(9, 'a').gen()), ('Zmod(3)', Zmod(3)(2))):
    for how, M in three(s + O(s^3), 1, 1 - s, s^2 + O(s^4)): ask(how + ' over ' + n, lambda: (quotient_is_right(M(), c), M()*c^-1))

# --- a matrix given by numbers beside elements of the ring: the numbers go there first (5 beside q of GF(5)[[q]] is 0),
# then to the new ring; after each change and each quotient the ring, trace and determinant, and an entry that is set
def after(M):
    N = M(); r = (N.list(), N.base_ring(), N.trace(), N.det())
    N[0, 0] = 7
    return r + (N[0, 0], N[0, 0].parent() == r[1])
def every_way(name, L, f):
    A = [(how, answer(lambda: after(lambda: f(M())))) for how, M in three(*L)]
    if len(set(r for _, r in A)) == 1: A = [('each way', A[0][1])]
    for how, r in A: print('%s, %s | %s' % (how, name, r), flush=True)
def numbers(g): return [('g beside 5', (g, 0, 0, 5)), ('26 and 7', (26, 7, g, 12)), ('g first', (g, 10, -3, 6)), ('5*g + 1', (5*g + 1, 7, 2, 1 + g))]
RESIDUES = [(k + ' ' + n, f(B)) for n, B in (('GF5', GF(5)), ('GF7', GF(7)), ('GF4', GF(4, 'a')), ('Z6', Zmod(6)), ('Z25', Zmod(25))) for k, f in (('series', lambda B: B[['q']]), ('Laurent', lambda B: LaurentSeriesRing(B, 'q')), ('quotient', quotient))]
TO = [('ZZ[[q]]', ZZ[['q']]), ('GF(5)[[q]]', GF(5)[['q']]), ('GF(7) Laurent', LaurentSeriesRing(GF(7), 'q')), ('Zmod(6)[[q]]', Zmod(6)[['q']]), ('Zmod(25)[[q]]', Zmod(25)[['q']]), ('RR Laurent', LaurentSeriesRing(RR, 'q')), ('AA Laurent', LaurentSeriesRing(AA, 'q')),
      ('GF(5)[w]', quotient(GF(5))), ('ZZ[w]', quotient(ZZ)), ('ZZ[q]', ZZ['q']), ('QQ[q]', QQ['q']), ('GF(5)[q]', GF(5)['q']), ('GF(5)', GF(5)), ('Zmod(25)', Zmod(25))]
def asked(sn, tn):
    # (not where only one of the two answers: Sage takes no Laurent series for a power series, no matrix over a quotient ring
    # of Zmod(25)['x'] for one of GF(5)['x'], and doesn't divide by a unit of Zmod(n); Sagebrush lifts no
    # series from GF(4) to RR; and from a quotient ring to the others, where nearly all is refused)
    if sn.startswith('quotient'): return tn.endswith('[w]') and (sn, tn) != ('quotient Z25', 'GF(5)[w]')
    return not (sn.startswith('Laurent') and tn.endswith('[[q]]') or tn == 'RR Laurent' and sn.endswith('GF4'))
for sn, S in RESIDUES:
    for en, L in numbers(S.gen()):
        for tn, T in TO:
            if asked(sn, tn): every_way('%s, %s to %s' % (en, sn, tn), L, lambda M: M.change_ring(T))
        every_way('%s, %s to itself' % (en, sn), L, lambda M: M.change_ring(S))
        if sn.endswith(('Z6', 'Z25')): continue
        for n, f in (('M/2', lambda M: M/2), ('M/int(3)', lambda M: M/int(3)), ('M/7', lambda M: M/7), ('M/11/13', lambda M: M/11/13), ('M/11*2', lambda M: M/11*2), ('-M/11', lambda M: -M/11), ('M/11 + M', lambda M: M/11 + M), ('M*M/11', lambda M: M*M/11), ('(M/11)^2', lambda M: (M/11)^2), ('transpose of M/11', lambda M: (M/11).transpose()), ('M/11 changed to it', lambda M: (M/11).change_ring(S))): every_way('%s, %s: %s' % (en, sn, n), L, f)
a = GF(5)['t'].gen(); a = GF(5)['t'].quotient(a^2 + a + 1, 'a').gen()
every_way('over GF(5)[t]/(t^2 + t + 1): M/2', (a, 0, 0, a), lambda M: M/2)
q = GF(5)[['q']].gen(); r = GF(7)[['q']].gen()
ask('typed in, [5, 0; 0, q] to ZZ[[q]]', lambda: after(lambda: matrix([[5, 0], [0, q]]).change_ring(ZZ[['q']])))
ask('typed in, [q, 1; 0, q]/2', lambda: after(lambda: matrix([[q, 1], [0, q]])/2))
for T in (Zmod(6)[['q']], ZZ[['q']], ZZ['q'], QQ['x'], QQ['x'].fraction_field()): ask('typed in, the 7 beside 5*q + 1 and beside a series over GF(7), to %s' % T, lambda: (matrix([[5*q + 1, 7], [2, 1 + q]]).change_ring(T)[0, 1], matrix([[5*r + 1, 7], [2, 1 + r]]).change_ring(T)[0, 1]))
x = ZZ['x'].gen(); u = GF(5)['x'].gen(); u = GF(5)['x'].quotient(u^3 + u, 'u').gen()
for n, g in (('3*q + 1', 3*q + 1), ('3*u + 1', 3*u + 1)):
    for T in (ZZ[['q']], ZZ['x'].quotient(x^2 - 2, 'v'), QQ['x'].quotient(x^2 + 1, 'w'), ZZ['x'], QQ['x']): ask('typed in, [%s, 7; 5, %s] to %s' % (n, n, T), lambda: after(lambda: matrix([[g, 7], [5, g]]).change_ring(T)))
    for m in (2, 3, -1, 1): ask('typed in, [%s, 7; 5, %s]/%s' % (n, n, m), lambda: after(lambda: matrix([[g, 7], [5, g]])/m))
