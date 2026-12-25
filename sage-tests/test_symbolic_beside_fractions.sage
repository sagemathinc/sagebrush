# A symbolic expression beside a fraction of polynomials is symbolic; in positive characteristic they don't meet
var('y t'); f = function('f')
def show(n, g):
    try: v = g(); print(n, v, '|', str(parent(v))[:14])
    except Exception as e: print(n, type(e).__name__)
es = [('y', y), ('t', t), ('3', SR(3)), ('0', SR(0)), ('1/2', SR(1/2)), ('0.5', SR(0.5)), ('I', SR(I)), ('y + t', y + t), ('sin(y)', sin(y)), ('f(y)', f(y))]
for B in (ZZ, QQ, QuadraticField(5), CyclotomicField(4), NumberField(polygen(QQ)^3 - 2, 'c'), QQbar, GF(5), GF(9, 'a'), QQ['u']):
    T = B['t'].gen(); q = 1/(T - 1); print(B)
    for n, e in es:
        for m, g in (('e*q', lambda: e*q), ('q*e', lambda: q*e), ('e + q', lambda: e + q), ('q - e', lambda: q - e), ('e/q', lambda: e/q), ('q/e', lambda: q/e), ('e == q', lambda: bool(e == q)), ('q == e', lambda: bool(q == e)), ('e^q', lambda: e^q),
                     ('v*q', lambda: vector([e, 1])*q), ('v/q', lambda: vector([e, 1])/q), ('M*q', lambda: matrix([[e, 1]])*q)):
            show(n + ' ' + m, g)
s = QuadraticField(5).gen(); T = QuadraticField(5)['t'].gen(); q = 1/(T - s); u = QQ['u'].gen(); W = QQ['u']['t'].gen()
for g in (lambda: y*q, lambda: (1 + q)*y, lambda: y^2*(1/T), lambda: bool(q == SR(q)), lambda: bool(SR(q) == q), lambda: bool(q != SR(q)), lambda: SR(q), lambda: sum([q, y, q]),
          lambda: y*(1/(W - u)), lambda: SR(1/(W - u)), lambda: (y*q).subs(t=3), lambda: vector([q, 1])*vector([y, 1])): show('', g)
# a power is an integer one
for q in (1/(QQ['t'].gen() - 1), 1/(ZZ['t'].gen() - 1), 1/(GF(5)['t'].gen() - 1)):
    for n in (2, -2, 0, 4/2, SR(2), SR(-2), SR(1/2), 0.5, pi, y, None): show('q^%s' % n, lambda: q^n)
# membership asks for a symbolic expression itself, not for any class of that name
class Expression:
    def is_relational(self): return False
class Constant(int, Expression): pass
R = GF(5)['x']; print(R(Constant(2)), Constant(2) in R)
class Expression(int): pass
class Constant(Expression): pass
print([Constant(2) in R for R in (QQ['x'], ZZ['x'], GF(5)['x'], QQ['x,y'], GF(5)['x,y'])])
# equations and expressions in a ring of several variables
var('x z')
for B in (ZZ, QQ, GF(7), GF(9, 'a'), Zmod(6), QuadraticField(5), QQbar, RR):
    R = B['x,y']; print(R)
    for e in (x, x + y, x^2 - 2*x*y, x == 2, 2 == x, x*y == y^2, (x + y)^2 == 1, x == x, x < 2, x != 2, z, z == 2, SR(3), sin(x), 1/x, solve(x == 2, x)[0]):
        show('R(%s)' % e, lambda: R(e)); show('%s in R' % e, lambda: e in R)
