# Polynomials over polynomials beside those in other variables: one order of the variables gives the common parent
T=QQ['s']['t']; M=QQ['s,u']['t']; t=T.gen(); s,w=QQ['s,t'].gens(); u=QQ['u,s'].gen(0); p=QQ['s']['u'].gen(); F=Frac(QQ['s'])['t']
try: print((p == M(p), M(p) == p, p + M.gen(), M.gen()*p, parent(p + M.gen())))
except Exception as err: print(type(err).__name__)
try: print((s == M(s), M.gen() == w, w == M.gen(), s*M.gen() + 1, w - M.gen(), parent(w + M.gen())))
except Exception as err: print(type(err).__name__)
try: print((t + u, u*t + 1, parent(t + u) , T(3) == QQ['u,s'](3)))
except Exception as err: print(type(err).__name__)
try: print((QQ['t']['u'](QQ['t'].gen()) == t, t == QQ['t']['u'](QQ['t'].gen()), QQ['t']['u'].gen() == t, T(2) == QQ['u']['s'](2)))
except Exception as err: print(type(err).__name__)
try: print((ZZ['s,u']['t'].gen() == t, t*ZZ['s,u']['t'].gen(), parent(t + ZZ['s,u']['t'].gen())))
except Exception as err: print(type(err).__name__)
try: print((QQ['w,s,t'].gen(0)*M.gen() + 1, QQ['u,s']['t'].gen() - QQ['s,w']['t'].gen(), QQ['u,s']['t'].gen() == QQ['s,w']['t'].gen()))
except Exception as err: print(type(err).__name__)
try: print((F.gen() + u/2, F.gen()*ZZ['u,s']['t'].gen()))
except Exception as err: print(type(err).__name__)
try: print((t + QQ['s,w']['u'].gen()))
except Exception as err: print(type(err).__name__)
try: print((t + GF(5)['u,s'].gen()))
except Exception as err: print(type(err).__name__)
try: print((T(1) == GF(5)['u,s'](1)))
except Exception as err: print(type(err).__name__)
try: print((M.gen() + QQ['s,w,t'].gen(0)))
except Exception as err: print(type(err).__name__)
try: print((AA['u']['s'](1) == T(1), AA['u']['s'](2) == T(1)))
except Exception as err: print(type(err).__name__)

# a constant equals a number in the ring where their sum is
c = QQ['s']['x'](2); f = Frac(ZZ['x'])['y'](2)
print([(c == a, c != a) for a in (CC(2), CDF(2), complex(2), ComplexField(100)(2), RR(2), CC(2, 1), GF(5)(2))], CC(2) == c, complex(2) == c, RR(2) == c)
print([(f == a, a == f, f != a) for a in (GF(5)(2), GF(7)(2), GF(9, 'a')(2), GF(5)(3))], QQ['s']['x'].gen() == CC(2))

# a constant has the parents of its ring's variables: 2 of QQ['t'] is no element beside x of QQ['s']['x']
def show(f):
    try:
        v = f()
    except Exception as err:
        return type(err).__name__
    return v if isinstance(v, bool) else '%s in %s' % (v, parent(v))
F = Frac(QQ['s']['x']); x = F.gen(); n = Frac(QQ['s']['y,z'])(2)
print([(F(2) == a, a == F(2), F(2) != a) for a in (QQ['t'](2), QQbar['y'](2), RDF['y'](2), n, QQ['s'](2), QQ['x,y'](2))])
print([(n == a, a == n, n != a) for a in (QQ['x'](2), CC['x'](2), Frac(ZZ['x'])(2), AA['x'](2), GF(5)['y'](2), RDF['y'](2), QQ['s'](2), Qp(5, 6)(2), Qp(5, 6)(3))])
for a in (QQ['t'](2), RDF['y'](2), QQ['s']['y,z'](2)):
    print(show(lambda: x + a), show(lambda: a*x), show(lambda: x/a), show(lambda: x//a))
print(show(lambda: 1/QQ['x,z']['y'].gen()*QQ['y,z'](2)), show(lambda: 1/QQ['x,z']['y'].gen()*QQ['z,w'](2)))

# x of QQ['s']['x'] is not the generator of a quotient of QQ['y']; the symbolic ring has every variable
w = QQ['y'].quotient(QQ['y'].gen()^2 + 1).gen(); X = QQ['s']['x'].gen(); i = SR['s'].quotient(SR['s'].gen()^2 + 1, 'i').gen()
print(w == X, X == w, w == QQ['s']['y'].gen(), w.parent()(2) == QQ['s']['x'](2), show(lambda: w + X), show(lambda: w*QQ['s']['x'](2)))
print(show(lambda: x + i), '|', show(lambda: F(2)*i), '|', show(lambda: x/i))

# // of a polynomial over RDF, CDF or CC stays in its ring, so by a constant only
for K in (RDF, CC, CDF):
    y = K['x'].gen(); f = Frac(QQ['x'])
    print(show(lambda: y//f(2)), '|', show(lambda: y//(1/f.gen())), '|', show(lambda: K['x'](2)//F(2)), '|', show(lambda: y//x))

# a constant of a ring whose variables have one order with the fraction's
n = Frac(QQ['s']['y,z'])(2)
print([(n == a, a == n, n != a) for a in (RR['z,w'](2), RDF['y'](2), CC['z'](2), RR['z,y'](2), QQ['x'](2), GF(5)['y'](2), RR['z,w'](3))])

# over the symbolic ring a constant is equal whatever the variables are; over a number field in the fraction's own ones
for F in (Frac(QQ['t']['x,y']), Frac(Frac(QQ['s'])['y,z']), Frac(QQ['z']['y']), Frac(Frac(QQ['x,z'])['y'])):
    for S in (SR['x,z'], SR['w'], Frac(SR['z,w']), QuadraticField(2, 'b')['z,y'], QuadraticField(2, 'b')['x'], QuadraticField(2, 'b')['w']):
        print([[bool(b) for b in (n == a, a == n, n != a, a != n)] for n, a in ((F(c), S(d)) for c, d in ((2, 2), (1, 1), (-1, -1), (1/2, 1/2), (2, 3)))])
print(Frac(RR['x,y'])(2) == Frac(QQ['t']['x,y'])(2), Frac(QQ['t']['x,y'])(2) == Frac(RR['x,y'])(2))
