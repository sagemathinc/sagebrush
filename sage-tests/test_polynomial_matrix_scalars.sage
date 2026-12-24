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
