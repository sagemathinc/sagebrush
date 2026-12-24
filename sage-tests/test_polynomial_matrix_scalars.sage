# Matrices and vectors of polynomials beside a scalar, a vector or a matrix of
# another ring: the value and the ring are Sage's, == never raises, and a ring
# that Sage refuses is refused.
import operator
def ring_of(r):
    try:
        return r.base_ring()
    except AttributeError:
        return parent(r)
def show(name, f):
    try:
        r = f()
        print(name, '|', r, '|', r if r is True or r is False else ring_of(r))
    except (TypeError, ZeroDivisionError) as e:
        print(name, '|', type(e).__name__)
def truth(name, f):
    print(name, '|', bool(f()))

# A vector is no polynomial.
t = SR['t'].gen(); v = vector([t, t + 1])
for n, c in [('t', t), ('t^2', t^2), ('1', t^0), ('0', 0*t)]:
    show('SR[t] v + ' + n, lambda: v + c)
    show('SR[t] v - ' + n, lambda: v - c)
    show('SR[t] %s + v' % n, lambda: c + v)
    show('SR[t] %s - v' % n, lambda: c - v)
print(t*vector([1, 2]), vector([1, 2])*t, t*matrix([[1, 2]]), v*v == t^2 + (t + 1)^2)

# Fractions in several variables beside a finite field, their own too.
F.<a> = GF(9); X, Y = F['X,Y'].gens(); x, y = GF(5)['x,y'].gens(); g, h = ZZ['g,h'].gens()
for n, p in [('F9', X), ('F5', x), ('ZZ', g)]:
    for m, A in [('m', matrix([[1/p, 1]])), ('v', vector([1/p, 1])), ('s', matrix([[1/p, 1], [0, p]]))]:
        for k, c in [('a', a), ('GF(5)(2)', GF(5)(2)), ('GF(3)(2)', GF(3)(2)), ('2', 2), ('Zmod(6)(5)', Zmod(6)(5))]:
            show('%s %s*%s' % (n, m, k), lambda: A*c)
            show('%s %s*%s' % (n, k, m), lambda: c*A)

# Number fields with an embedding beside inexact numbers.
V.<v0, v1> = QuadraticField(2)[]; T.<u> = QuadraticField(2)[]; W.<w0, w1> = CyclotomicField(5)[]; L.<l> = NumberField(polygen(QQ)^2 - 2, "c")[]
inexact = [('0.5', 0.5), ('float', float(0.5)), ('RDF(2)', RDF(2)), ('RR(2)', RR(2)), ('CC(1, 1)', CC(1, 1)), ('CDF(1, 1)', CDF(1, 1)), ('RealField(100)(2)', RealField(100)(2)), ('ComplexField(30)(2)', ComplexField(30)(2))]
for n, p, q in [('K[v0,v1]', v0, v1), ('K[u]', u, u), ('C5[w0,w1]', w0, w1), ('no embedding', l, l)]:
    for k, c in inexact:
        show('%s v*%s' % (n, k), lambda: vector([p, q])*c)
        show('%s %s*m' % (n, k), lambda: c*matrix([[p, 1]]))
        if n != 'no embedding':
            show('%s v/%s' % (n, k), lambda: vector([p, 1/3])/c)
            show('%s s + %s' % (n, k), lambda: matrix([[p, 1], [0, q]]) + c)
        truth('%s s == %s' % (n, k), lambda: matrix([[p, 1], [q, q]]) == c)
        truth('%s c == %s' % (n, k), lambda: matrix([[2*p^0, 0], [0, 2*p^0]]) == c)
        truth('%s %s in [s]' % (n, k), lambda: c in [matrix([[p, 1], [q, q]])])
    show(n + ' mixed', lambda: vector([p, 0.5]))
    show(n + ' vector', lambda: vector([p, 1])*vector(RDF, [1, 2]))
s = QuadraticField(2).gen(); z = CyclotomicField(5).gen()
for n, B in [('RR', RR), ('CC', CC), ('RDF', RDF), ('CDF', CDF), ('RealField(30)', RealField(30))]:
    for p, q in [(B['u'].gen(), B['u'].gen()), B['X,Y'].gens()]:
        for k, c in [('sqrt(2)', s), ('zeta5', z), ('1/3 in K', s*0 + 1/3)]:
            A = matrix([[p, 1], [q, q]])
            truth('%s s == %s' % (n, k), lambda: A == c)
            truth('%s %s != s' % (n, k), lambda: c != A)
            truth('%s 1 == %s' % (n, k), lambda: matrix([[p^0, 0], [0, p^0]]) == c)
        show(n + ' v*(1/3 in K)', lambda: vector([p, 1])*c)
        for k, c in [('0', 0), ('QQ(0)', QQ(0))] + ([('0.0', 0.0), ('float 0', float(0))] if n == 'RR' else []):
            show('%s v/%s' % (n, k), lambda: vector([p, 1])/c)
            show('%s A/%s' % (n, k), lambda: A/c)

for B in (RR, CC, RDF, CDF):
    X, Y = B['X,Y'].gens(); w = vector([X, 1])*s
    print(B, w.base_ring(), abs(w[1].constant_coefficient() - B(2).sqrt()) < 1e-14, w[0].degree(), (vector([X, 0*Y])*SR(3))[1], (matrix([[X, 0*Y]]) * SR(3))[0, 1])
for n, p in [('K[v0,v1]', v0), ('K[u]', u), ('SR[X,Y]', SR['X,Y'].gen(0)), ('RR[X,Y]', RR['X,Y'].gen(0))]:
    for k, c in [('2.0', 2.0), ('0.0', 0.0), ('AA(2)', AA(2)), ('K(2)', s*0 + 2)]:
        truth('%s [2, 1; 0, 2] == %s' % (n, k), lambda: matrix([[2*p^0, p^0], [0*p, 2*p^0]]) == c)
        truth('%s [p, 0; 0, p] == %s' % (n, k), lambda: matrix([[p, 0*p], [0*p, p]]) == c)
        truth('%s [2, 0; 0, 2] == %s' % (n, k), lambda: matrix([[2*p^0, 0*p], [0*p, 2*p^0]]) == c)

# Only the constants in RDF or CDF: the field stays RR or CC.
for n, B in [('RR', RR), ('RealField(100)', RealField(100)), ('ComplexField(100)', ComplexField(100)), ('RDF', RDF)]:
    for k, c in [('RDF', RDF(2)), ('CDF', CDF(1, 1)), ('CC', CC(1, 1)), ('RR', RR(2))]:
        p = B['u'].gen()
        print(n, k, ring_of(vector([p])*c), '|', ring_of(matrix([[p]]) + c), '|', ring_of(vector([p]) + vector([c])), '|', ring_of(vector([p, c])), '|', ring_of(vector([p])*vector([c.parent()['u'].gen()])))
for n, p in [('RR[u]', RR['u'].gen()), ('CC[X,Y]', CC['X,Y'].gen(0))]:
    show(n + ' v*I', lambda: vector([p, 1])*I)

# Polynomials over SR in several variables: anything of SR is a constant.
X, Y = SR['X,Y'].gens(); A = matrix([[X, 1], [X, X]]); one = matrix([[X^0, 0], [0, X^0]]); x, y = QQ['X,Y'].gens(); t = QQ['t'].gen()
for k, c in [('sqrt(2) in QQbar', QQbar(2).sqrt()), ('sqrt(2) in AA', AA(2).sqrt()), ('1', 1), ('1.0', 1.0), ('QQbar(1)', QQbar(1)), ('sqrt(2) in K', s), ('SR(1)', SR(1)), ('GF(5)(1)', GF(5)(1)), ('None', None)]:
    truth('SR[X,Y] s == ' + k, lambda: A == c)
    truth('SR[X,Y] in ' + k, lambda: c in [A])
    truth('SR[X,Y] 1 == ' + k, lambda: one == c)
show('SR[X,Y] X + X', lambda: vector([X]) + vector([x]))
show('SR[X,Y] X + t', lambda: matrix([[X, 1]]) + matrix([[t, 1]]))
show('SR[X,Y] dot', lambda: vector([x, 1])*vector([X, 1]))
show('SR[X,Y] entries', lambda: vector([t, X, 1/t, x]))
show('SR[X,Y] times X', lambda: A*SR.var('X'))
show('SR[X,Y] over X', lambda: vector([X])/SR.var('X'))
truth('SR[X,Y] == QQ[X,Y]', lambda: vector([X]) == vector([x]))
truth('SR[X,Y] == QQ[X,Y] constants', lambda: vector([2*X^0]) == vector([2*x^0]))
t = SR['t'].gen(); A = matrix([[1/t, 1], [0, t]]); r = QQ['t'].gen()
for k, c in [('x', SR.var('x')), ('pi', pi)]:
    show('SR(t) A*' + k, lambda: A*c)
    show('SR(t) A + ' + k, lambda: A + c)
show('SR[t] v*(1/t)', lambda: vector([t, t + 1])*(1/t))
for n, w in [('QQ[t]', vector([r, 1])), ('ZZ[t]', vector([ZZ['t'].gen(), 1])), ('QQ[X,Y]', vector([x, 1]))]:
    print('SR[t] . ' + n, '|', vector([t, 1])*w, '|', w*vector([t, 1]))
truth('SR[t] == QQ[t]', lambda: vector([t]) == vector([r]))
truth('SR[t] == AA', lambda: matrix([[t, 0], [0, t]]) == AA(1))
truth('SR[t] 1 == AA', lambda: matrix([[t^0, 0*t], [0*t, t^0]]) == AA(1))

# Residues beside rationals; integral zeros beside matrices that aren't square.
p = QQ['t'].gen(); q = QQ['X,Y'].gen(0)
for k, c in [('Zmod(5)', Zmod(5)(2)), ('GF(9)', a), ('Zmod(6)', Zmod(6)(5)), ('Zmod(9)', Zmod(9)(2)), ('Zmod(1)', Zmod(1)(0))]:
    for n, B in [('v', vector([p, 1])), ('m', matrix([[p, 1]])), ('V', vector([q, 1]))]:
        show('%s*%s' % (n, k), lambda: B*c)
for k, c in [('QQ(0)', QQ(0)), ('0', 0), ('int(0)', int(0)), ('RR(0)', RR(0)), ('K(0)', s*0), ('0 in QQ[t]', 0*p)]:
    for n, B in [('m', matrix([[p, 1]])), ('s', matrix([[p, 1], [1, p]])), ('M', matrix([[1/p, 1]]))]:
        show('%s + %s' % (n, k), lambda: B + c)
        show('%s - %s' % (k, n), lambda: c - B)
truth('ZZ(t) == Zmod(6)', lambda: matrix([[1/ZZ['t'].gen(), 1], [0, 1]]) == Zmod(6)(5))

# Polynomials beside symbols: the symbol x is the x of QQ['x'], but no variable of SR['x'].
x = QQ['x'].gen(); sx = SR.var('x')
for n, u in [('QQ[x]', x), ('ZZ[x]', ZZ['x'].gen()), ('K[x]', QuadraticField(2)['x'].gen()), ('RR[x]', RR['x'].gen()), ('QQ[x,y]', QQ['x,y'].gen(0)), ('SR[x]', SR['x'].gen()), ('SR[x,y]', SR['x,y'].gen(0)), ('GF(5)[x]', GF(5)['x'].gen())]:
    truth(n + ' [[x]] == x', lambda: matrix([[u]]) == sx)
    truth(n + ' x == [[x]]', lambda: sx == matrix([[u]]))
    truth(n + ' diagonal == x + 1', lambda: matrix([[u + 1, 0*u], [0*u, u + 1]]) == sx + 1)
    truth(n + ' x beside 1 == x', lambda: matrix([[u, u^0], [0*u, u]]) == sx)
    truth(n + ' [[x]] == pi', lambda: matrix([[u]]) == pi)
    truth(n + ' [[1/x]] == 1/x', lambda: matrix([[1/u]]) == 1/sx)

# SR['t'], alone and beside SR['t, u'], SR['X, Y'], SR['u'] and rings of constants; then sums and products of what comes out.
def ring(w): return w.base_ring() if hasattr(w, 'base_ring') else parent(w)
def then(name, f):
    try: w = f()
    except TypeError as e: print(name, '|', type(e).__name__); return
    print(name, '|', w, '@', ring(w))
    for n, g in [('w-w', lambda: w - w), ('w+w', lambda: w + w), ('w*2', lambda: w*2), ('w*w', lambda: w*w), ('w==w', lambda: w == w)]:
        try: print(name, n, '|', g())
        except TypeError as e: print(name, n, '|', type(e).__name__)
t = SR['t'].gen(); T, U = SR['t, u'].gens(); X = SR['X, Y'].gen(0); u = SR['u'].gen(); m = matrix([[t, 1], [0, t + 1]])
for n, c in [('x', x), ('QQ(x,y)', QQ['x, y'].gen(1)), ('symbol', SR.var('a')), ('QQ[t]', QQ['t'].gen()), ('sqrt(2)', QuadraticField(2).gen()), ('T', T), ('X', X), ('u', u), ('2', 2)]:
    then('SR[t] m*(%s, 2)' % n, lambda: m*vector([c, 2]))
    then('SR[t] (%s, 2)*m' % n, lambda: vector([c, 2])*m)
    then('SR[t] v + (%s, 2)' % n, lambda: vector([t, 1]) + vector([c, 2]))
    then('SR[t] v*' + n, lambda: vector([t, 1])*c)
    then('SR[t] m + ' + n, lambda: m + c)
    then('SR[t] entries ' + n, lambda: vector([t, c]))
for n, c in [('t', t), ('1/t', 1/t), ('u', u), ('1/T', 1/T), ('X', X), ('x', x), ('symbol t', SR.var('t'))]:
    truth('SR[t,u] == ' + n, lambda: matrix([[c]]) == T)
    truth('SR[t,u] [[T]] == ' + n, lambda: matrix([[T]]) == c)
    truth('SR[t,u] (T, 1) == ' + n, lambda: vector([T, 1]) == vector([c, 1]))
    truth('SR[t,u] constants == ' + n, lambda: vector([2*T^0]) == vector([2*c^0]))
v = vector([t, 1]); v[1] = SR.var('a'); print(v, v.base_ring()); v = vector([X, 1]); v[1] = SR.var('a'); print(v, v.base_ring())
print(m.subs(t=2), matrix([[X, 1]]).subs(t=2))
then('QQ m * GF(5)[X,Y]', lambda: matrix(QQ, [[1, 2], [0, 1]])*GF(5)['X, Y'].gen(0))
truth('SR[t,u] (1/T, 1) == (1/t, 1)', lambda: vector([1/T, 1]) == vector([1/t, 1]))
truth('SR[t,u] (T/U, 1) == (T/(U+1), 1)', lambda: vector([T/U, 1]) == vector([T/(U + 1), 1]))
truth('SR[t,u] (1/T, 1) == (2/t, 1)', lambda: vector([1/T, 1]) == vector([2/t, 1]))
truth('SR[t,u] (1/T, 1) == (1/t^2, 1)', lambda: vector([1/T, 1]) == vector([1/t^2, 1]))
S = matrix(SR, [[SR.var('a'), 1], [1, 1]])
for n, c in [('t', t), ('X', X), ('1/t', 1/t)]:
    then('SR matrix * ' + n, lambda: S*c)
    then(n + ' * SR vector', lambda: c*vector([SR.var('a'), 1]))
    then('SR matrix + ' + n, lambda: S + c)

# Polynomials over polynomials: QQ['x']['y'] beside QQ['x'], its fractions, QQ['y'], QQ['x, y'], numbers and symbols.
x = QQ['x'].gen(); y = QQ['x']['y'].gen(); m = matrix([[y, 1], [0, y]])
for n, c in [('x', x), ('y', y), ('2', 2), ('1/2', QQ(1)/2), ('1/x', 1/x), ('QQ[y]', QQ['y'].gen()), ('QQ[x,y]', QQ['x, y'].gen(1)), ('ZZ[x]', ZZ['x'].gen())]:
    then('QQ[x][y] v*' + n, lambda: vector([y, 1])*c)
    then('QQ[x][y] %s*v' % n, lambda: c*vector([y, 1]))
    then('QQ[x][y] m*' + n, lambda: m*c)
    then('QQ[x][y] m*(%s, 2)' % n, lambda: m*vector([c, 2]))
    then('QQ[x][y] (y, 1) + (%s, 2)' % n, lambda: vector([y, 1]) + vector([c, 2]))
    then('QQ[x][y] entries ' + n, lambda: vector([y, c]))
    truth('QQ[x][y] m == ' + n, lambda: m == c)
    truth('QQ[x][y] (y, 1) == ' + n, lambda: vector([y, 1]) == vector([c, 1]))
for n, c in [('x', SR.var('x')), ('y', SR.var('y')), ('SR[X,Y]', X)]:
    truth('QQ[x][y] [[y]] == symbol ' + n, lambda: matrix([[y]]) == c)
    truth('QQ[x][y] (y, 1) == symbol ' + n, lambda: vector([y, 1]) == vector([c, 1]))
print(m.det(), m.trace(), m.base_ring(), m.transpose()[1, 0], vector([y, 1])(2), m.subs(y=2), m^2)

# A fraction of polynomials beside a vector or a list: no list of coefficients; a zero fraction prints 0.
for n, q in [('1/t', 1/t), ('1/y', 1/y)]:
    print(n, '|', q*vector([1, 2]), q - q, 0*q, q == [0, 1], (1/q) == [0, 1])
    for k, f in [('+ v', lambda: q + vector([1, 2])), ('- v', lambda: q - vector([1, 2])), ('v -', lambda: vector([1, 2]) - q), ('/ v', lambda: q/vector([1, 2])), ('* list', lambda: q*[1, 2])]:
        try: print(n, k, '|', f())
        except TypeError as e: print(n, k, '|', type(e).__name__)
then('SR[t] entries RR[t]', lambda: vector([t, RR['t'].gen()]))
then('SR[t] v*RR[t]', lambda: vector([t, 1])*RR['t'].gen())
print(t == [0, 1], y == [0, 1], t == vector([0, 1]), y != [0, 1])
for n, B in [('ZZ', ZZ), ('QQ', QQ), ('RR', RR), ('K', QuadraticField(2)), ('GF(5)', GF(5)), ('SR', SR)]:
    truth('QQ[x][y] constants == ' + n, lambda: vector([y^0, 2*y^0]) == vector(B, [1, 2]))
    truth(n + ' == QQ[x][y] matrix', lambda: matrix(B, [[1, 2]]) == matrix([[y, 2]]))
for n, r in [('QQ', QQ), ('ZZ', ZZ), ('GF(5)', GF(5)), ('K', QuadraticField(2))]:
    u = r['x']['y'].gen()
    truth('QQ[x][y] (y, 1) == over ' + n, lambda: vector([y, 1]) == vector([u, 1]))
    truth('QQ[x][y] (y, 2) == over ' + n, lambda: vector([y, 2]) == vector([u, 1]))
    truth('ZZ[x][y] (1, 1) == over ' + n, lambda: vector([ZZ['x']['y'].gen()^0, 1]) == vector([u^0, 1]))

# Values for the variables of the coefficients too, by name, in a dict or in turn.
t = SR['t'].gen(); a = SR.var('a'); T, U = SR['t, u'].gens(); x = QQ['x'].gen(); y = QQ['x']['y'].gen(); X, Y = QQ['X, Y'].gens()
Ta = (vector([T, 1])*a)[0]
for n, o in [('m a*t', matrix([[a*t + 1]])), ('v t, a', vector([t, a])), ('v a/t', vector([a/t, 1])), ('m x*y', matrix([[x*y + 1]])), ('v x*y', vector([x*y + 1, x])), ('v x/y', vector([x/y, 1])), ('m T', matrix([[Ta, U]]))]:
    for k in [dict(t=2, a=3), dict(a=3), dict(t=2), dict(t=a), dict(q=5), dict(x=2, y=3), dict(x=2), dict(y=3), dict(u=1, a=3)]:
        show('%s subs %s' % (n, sorted((i, str(j)) for i, j in k.items())), lambda: o.subs(**k))
        show('%s call %s' % (n, sorted((i, str(j)) for i, j in k.items())), lambda: o(**k))
show('m x*y (2)', lambda: matrix([[x*y + 1, x]])(2)); show('m x*y (2, 3)', lambda: matrix([[x*y + 1]])(2, 3)); show('v x*y (2, 3)', lambda: vector([x*y + 1, x])(2, 3))
show('m a*t (2)', lambda: matrix([[a*t + 1, a]])(2)); show('v T (a, 3)', lambda: vector([Ta + U, 1])(a, 3)); show('v T t=a', lambda: vector([Ta + U, 1]).subs(t=a))
for n, f in [('subs', lambda: vector([t, a]).subs(2, 3)), ('call', lambda: vector([t, a])(2, 3))]:
    try: print(n, f())
    except TypeError as e: print(n, type(e).__name__)

# The ring of the values comes from the substitution, not from the entries.
w = vector([t, a]).subs(a=SR.var('b')); print(w, w.base_ring(), w[0] == t, w.subs(t=2), w.subs(t=2).base_ring())
m = matrix([[y, 0], [x, 1]])(y=2, x=3); print(m.base_ring(), m.echelon_form() == identity_matrix(2), matrix([[y, 0], [x, 1]])(y=2).base_ring())
K = QuadraticField(2); b = SR.var('b'); z = ZZ['x']['y'].gen(); ZX, ZY = ZZ['X, Y'].gens(); GX, GY = GF(5)['X, Y'].gens()
ROWS = [('t', [t, a]), ('t, 0', [t, 0]), ('0', [0*t, 0]), ('at', [a*t + 1, a^2]), ('a/t', [a/t, 1]), ('1/t', [1/t, 0]), ('T', [T, U]), ('Ta', [Ta, 1]), ('T, 0', [T, 0]), ('T/U', [T/U, a]), ('x', [x, 1]), ('x, 0', [x, 0]), ('0x', [0*x, 0]), ('x^0', [x^0, 3]), ('1/x', [1/x, 0]), ('y', [y, x]), ('y, 0', [y, 0]), ('xy', [x*y + 1, x]), ('y^0', [y^0, 0]), ('x/y', [x/y, 1]), ('1/y', [1/y, 0]), ('X', [X, Y]), ('X, 0', [X, 0]), ('X, 1', [X, 1]), ('XY', [X + Y, X*Y]), ('X^0', [X^0, 0]), ('X/Y', [X/Y, 0]), ('1/X', [1/X, X]), ('z', [z, ZZ['x'].gen()]), ('z, 0', [z, 0]), ('ZX', [ZX, ZY]), ('ZX, 0', [ZX, 0]), ('ZX/ZY', [ZX/ZY, 0]), ('GX', [GX + GY, 0])]
IN = {'t': [dict(t=2), dict(a=3), dict(a=b), dict(t=2, a=3), dict(t=a), dict(t=t^2), dict(q=1), dict(x=2)], 'T': [dict(t=2), dict(t=a), dict(t=2, u=3), dict(u=1), dict(q=1), dict(a=3)],
      'x': [dict(x=2), dict(x=1/2), dict(x=1.5), dict(x=SR.var('a')), dict(x=y), dict(x=x + 1), dict(x=K.gen()), dict(y=2), dict(x=1/x)],
      'y': [dict(x=2), dict(y=2), dict(y=2, x=3), dict(x=1/2), dict(y=1/2), dict(y=1.5), dict(x=SR.var('a')), dict(y=SR.var('a'), x=2), dict(x=y), dict(y=x), dict(x=K.gen()), dict(x=K.gen(), y=1), dict(q=1)],
      'X': [dict(X=2), dict(X=2, Y=3), dict(X=1/2, Y=3), dict(X=1.5), dict(X=1.5, Y=2), dict(X=a, Y=2), dict(X=Y), dict(X=X*Y, Y=3), dict(X=K.gen(), Y=1)], 'G': [dict(X=2), dict(X=2, Y=3)]}
kind = lambda p: str(p.parent().gen()) if len(p.parent().gens()) == 1 else 'G' if p.parent().characteristic() == 5 else 'T' if 't' in map(str, p.parent().gens()) else 'X'
for n, r in ROWS:
    q = kind(vector(r)[0])
    for m, o in [('v', vector(r)), ('m', matrix([r])), ('q', matrix([r, [r[1], 1]]))]:
        for k in IN[q]:
            # (Sage reads the x of RR['x'] as y in QQ['x']['y'])
            if n in ('z', 'z, 0') and str(k.get('y')) == 'x' or n == 'ZX/ZY' and str(k.get('X'))[:3] == '1.5' or q == 'y' and str(k.get('y'))[:3] == '1.5' or n == '1/y' and k == dict(x=SR.var('a')): continue
            s = ', '.join('%s=%s' % (i, j) for i, j in sorted(k.items()))
            show('%s %s(%s)' % (m, n, s), lambda: o(**k)); show('%s %s.subs(%s)' % (m, n, s), lambda: o.subs(**k))
        for p in ([(2, 3), (1/2, 3), (1.5, 2), (a, 2), (Y, X)] if q == 'X' else [(2, 3)] if q in 'TG' else [(2,), (1/2,), (1.5,), (a,)] if n not in ('x/y', '1/y') else [(2,), (1/2,), (a,)]):
            show('%s %s%s' % (m, n, p), lambda: o(*p))
for n, f in [('t, 1 (x=y)', lambda: vector([t, 1])(x=y)), ('a*t (x=y)', lambda: matrix([[a*t]]).subs(x=y)), ('X, 1 (Y=1.5)', lambda: vector([X, 1])(Y=1.5)), ('X, 1 (Y=a)', lambda: matrix([[X, 1]])(Y=a)), ('X, 0 (Y=1.5)', lambda: vector([X, 0])(Y=1.5)), ('0*X (X=2)', lambda: vector([0*X, 0])(X=2)), ('0*X (X=2, Y=3)', lambda: matrix([[0*X]])(X=2, Y=3)), ('1, 2 (X=1.5)', lambda: vector([X^0, 2])(X=1.5)), ('T/U (t, 2)', lambda: vector([T/U, 1])(t=t, u=2)), ('X/Y (x, 1)', lambda: vector([X/Y, 1])(x, 1)), ('X/Y (X=x, Y=2)', lambda: vector([X/Y, 1])(X=x, Y=2)), ('(X + 1)/X (X=1.5)', lambda: vector([(X + 1)/X, Y]).subs(X=1.5)), ('RR X (2)', lambda: vector([RR['X, Y'].gen(0), 1])(X=2)), ('RR X, Y (2, 3)', lambda: vector(RR['X, Y'].gens())(X=2, Y=3))]:
    show(n, f)
for n, u, w in [('1/y, 1/x', vector([1/y, 1]), 1/x), ('y, 1/x', vector([y, 1]), 1/x), ('1/y, x', vector([1/y, 1]), x), ('1/x, 1/y', vector([1/x, 1]), 1/y)]:
    print(n, (u*w).base_ring(), (w*u).base_ring(), (vector([w, 1])*u).parent(), (matrix([[w]]) + matrix([u])[:, 0]).base_ring())
for n, u, w in [('1/y', 1/y, RR['x']['y'].gen()), ('1/y^2', 1/y^2, RR['x']['y'].gen()^0), ('1/y, 1/x', 1/y, 1/x), ('x/y', x/y, RR['x'].gen()), ('(x, y)', x/y, RR['x, y'].gen(0))]:
    truth(n + ' == another', lambda: vector([u, 1]) == vector([w, 1]))

# Fractions over SR aren't reduced: t/t equals 1.
for n, u, w in [('(t, 2*t)/t', vector([t, 2*t])/t, [1, 2]), ('1/t - 1/t', vector([1/t - 1/t, 0]), [0, 0]), ('(a*t, t)/t', vector([a*t, t])/t, [a, 1]), ('(1-t^2, 1+t)/(1+t)', vector([1 - t^2, 1 + t])/(1 + t), [1 - t, 1]), ('(T, 2*T)/T', vector([T, 2*T])/T, [1, 2]), ('(y, 2*y)/y', vector([y, 2*y])/y, [1, 2]), ('(x*y, 2*x)/x', vector([x*y, 2*x])/x, [y, 2])]:
    print(n, '|', u == vector(w), vector(w) == u, u != vector(w), u == vector([w[1], w[0] + 1]), matrix([u]) == matrix([w]), matrix([w]) == matrix([u]))
    for B in (ZZ, QQ, SR, RR, CC, GF(5)):
        for w2 in ([1, 2], [0, 0]): truth('%s == %s %s' % (n, B, w2), lambda: u == vector(B, w2))
for n, m in [('t', matrix([[1/t]])*matrix([[t]])), ('T', matrix([[1/T]])*matrix([[T]])), ('y', matrix([[1/y]])*matrix([[y]]))]:
    print(n, m == identity_matrix(1), identity_matrix(1) == m, m == 1, m == 2, m == identity_matrix(RR, 1), m != 1)

# A polynomial, also in several variables, is an entry and not a row.
for n, p, q in [('X', X, Y), ('X/Y', X/Y, Y), ('T', T, U), ('y', y, x), ('t', t, a), ('F', GF(5)['x']['y'].gen(), 1), ('G', GF(5)['X, Y'].gen(0), 1)]:
    v = vector([p, q])
    for k, f in [('m(v)', lambda: matrix(v)), ('m(2, 1, v)', lambda: matrix(2, 1, [p, q])), ('m(1, 2, v)', lambda: matrix(1, 2, v)), ('m(v, ncols=1)', lambda: matrix(v, ncols=1)), ('m(2, 2, 4)', lambda: matrix(2, 2, [p, q, q, p])), ('m(v)*v', lambda: matrix(v)*v)]:
        show('%s %s' % (n, k), f)
    print(matrix(v) == matrix([[p, q]]))
print(vector([1/(1 + t), 2]) == vector([1, 2]), vector([(2 + t)/(1 + t), 2]) == vector([1, 2]), vector([(2 + 2*t)/(1 + t), 2]) == vector([2, 2]), SR['t, u'].characteristic())
for B in (RR, CC, RDF, CDF): print(B, vector([1/y, 1]) == vector(B, [1, 1]), vector([x/y, x])/x == vector(B, [1, 1]), vector([x*y/x, 1]) == vector(B, [1, 1]), vector([y/(y + 1), 1]) == vector(B, [1, 1]), vector(B, [1, 1]) == vector([(y + 1)/(y + 1), 1]))
