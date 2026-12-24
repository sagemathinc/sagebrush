# f(...) and f.subs(...) for f over a ring of polynomials: keywords and further arguments reach the inner variables.
def go(n, f):
    try: r = f(); print(n, r, "|", r.parent())
    except Exception as e: print(n, type(e).__name__)
for n in (7,3):
    A=GF(n)['z']; z=A.gen(); B=A['t']; t=B.gen(); f=4*z*t^3+5; C=GF(n)['z,x']; Z,X=C.gens(); D=C['y']; y=D.gen(); h=X*y^2+Z*y+1
    go((n,1),lambda:f.subs(z=2)); go((n,2),lambda:f(z=2)); go((n,3),lambda:h.subs(x=2)); go((n,4),lambda:h(x=2)); go((n,5),lambda:f.subs(t=2)); go((n,6),lambda:f(t=2)); go((n,7),lambda:f(t=2,z=1)); go((n,8),lambda:f.subs(t=2,z=1)); go((n,9),lambda:h.subs(y=2)); go((n,10),lambda:h(x=1,z=2)); go((n,11),lambda:f.subs(w=2)); go((n,12),lambda:f(w=2)); go((n,13),lambda:f.subs({t:2})); go((n,14),lambda:f.subs({z:2})); go((n,15),lambda:f(1,z=2)); go((n,16),lambda:f(1)); go((n,17),lambda:f(1,2)); go((n,18),lambda:h(1,2)); go((n,20),lambda:h.subs({Z:1})); go((n,21),lambda:h.subs(2)); go((n,22),lambda:h.subs(z=z)); go((n,23),lambda:f.subs(z=t)); go((n,24),lambda:h(y=1,x=2,z=3)); go((n,25),lambda:f(z=t))
for n in (0,7):
    A=GF(7)['z'] if n else QQ['z']; z=A.gen(); B=A['t']; t=B.gen(); f=4*z*t^3+5*z+1; C=A.fraction_field() if not n else A
    go((n,30),lambda:f(1,t=2)); go((n,31),lambda:f.subs(1,t=2)); go((n,32),lambda:f.subs({t:2},z=1)); go((n,33),lambda:B(0)(z=2)); go((n,34),lambda:B(z)(z=2)); go((n,35),lambda:B(z)(5,z=2)); go((n,36),lambda:f(None)); go((n,37),lambda:f(t)); go((n,38),lambda:f(z=0)); go((n,39),lambda:f(z=0,t=0)); go((n,40),lambda:f.subs()); go((n,41),lambda:f()); go((n,42),lambda:f.substitute(z=3)); go((n,43),lambda:f(t+1,z=z+1)); go((n,44),lambda:f.subs(z=z+1)); go((n,45),lambda:B(0)(2)); go((n,46),lambda:B(3)(z=1))
R.<x>=Zmod(6)[]; go(50,lambda:(x^2+1)(y=2)); go(51,lambda:(x^2+1)(x=2,y=3)); go(52,lambda:(x^2+1).subs(y=2)); go(53,lambda:(x+1)(2,y=3)); go(56,lambda:(QQ['x'].gen()+1).subs(y=2)); go(57,lambda:(QQ['x'].gen()+1).subs(3,y=2))

# over a field of fractions too the keywords go to the variables of the coefficients; a name of no variable is ignored
def show(label, f):
    try:
        r = f(); print(label, "|", r, "|", parent(r))
    except Exception as e:
        print(label, "| ERR", type(e).__name__)
for name, A in (("QQ", QQ['t']), ("ZZ", ZZ['t']), ("GF(5)", GF(5)['t']), ("two", QQ['s,t'])):
    K = Frac(A); t = K('t'); z = K['z'].gen(); g = z^2 + t; h = 2*z^2 + t*z + z/(1 + t)
    show(name, lambda: g.subs(t=3)); show(name, lambda: g.subs(z=2, t=3)); show(name, lambda: h.subs(t=2)); show(name, lambda: h.subs(z=t)); show(name, lambda: h.subs(t=-1))
    show(name, lambda: g.subs({z: 3})); show(name, lambda: g.subs({z: 3}, t=2)); show(name, lambda: g.subs(5, t=2)); show(name, lambda: g.subs(z=z + 1)); show(name, lambda: g.subs())
    show(name, lambda: K['z'](0).subs(t=2)); show(name, lambda: K['z'](t).subs(t=2)); show(name, lambda: g(t=3)); show(name, lambda: g(z=2, t=3)); show(name, lambda: g.subs(2, z=3))
    if name != "two":
        show(name, lambda: g.subs(t=z)); show(name, lambda: g.subs(q=2)); show(name, lambda: g.subs(z=2, q=2)); show(name, lambda: g(2, 3))
M = Frac(QQ['a,b']); a, b = M.gens(); y = M['y'].gen()
show("a, b", lambda: (a*y + b).subs(a=2, b=3)); show("a, b", lambda: (a*y + b).subs(a=2)); show("a, b", lambda: (a*y + b)(y=1, a=2)); show("a, b", lambda: (y/a).subs(a=0))
for f in (QQ['t']['z'].gen(), QQ['t'].gen()):
    show("no variable q", lambda: f.subs(q=1))

# the symbols of SR's coefficients
s, u, w = var('s u w'); X = PolynomialRing(SR, 'X').gen(); R = X.parent(); f = s*X^2 + u*X + sin(s)
for g in [lambda: f.subs(s=1, u=2), lambda: f.subs(s=1, X=2), lambda: f(s=1, u=2), lambda: f.subs(u=s), lambda: f.subs({X: 3}, u=1), lambda: f.subs(s=pi), lambda: f.subs(s=0), lambda: f.subs(q=1), lambda: f(q=1), lambda: f.subs(3, s=1), lambda: f(3, X=1), lambda: f.subs(X=X + 1, s=2), lambda: f.subs(s=u, u=s), lambda: f.subs(s=1/2), lambda: R(0).subs(s=1), lambda: R(s).subs(s=1), lambda: R(s).subs(X=5, s=2), lambda: f(1, 2), lambda: (X^2 + s).subs(s=3)]:
    show("SR", g)
F = Frac(SR['t']); Z = PolynomialRing(F, 'Z').gen(); h = Z^2 + F(s) + Z*F.gen()
for g in [lambda: h.subs(s=3), lambda: h.subs(Z=2, s=3), lambda: h.subs(t=5), lambda: h(t=5, s=1), lambda: h.subs(s=u), lambda: h.subs(q=1)]:
    show("Frac(SR['t'])", g)

# matrices beside polynomials of several rings: all in the one ring where they meet, those in the matrices too
x, y, z = QQ['x,y,z'].gens(); u, v = QQ['u,v'].gens(); v2, w = QQ['v,w'].gens(); t = QQ['t'].gen(); g = GF(5)['v,w'].gen(1)
M = matrix(ZZ, 2, [1, 2, 3, 4]); N = matrix([[u, v], [1, 0]]); L = matrix([[w, 1], [0, v2]]); H = matrix(QQ, 2, [1/2, 1, 0, 3])
def ring(f):
    try: r = f(); print(str(r.list()), "|", (r[0,0]*r[0,1]).parent())
    except Exception as e: print("ERR", type(e).__name__)
for f in [x*y*z, x*y + z, z*x - y]:
    for a in [(u, M, w), (u, w, M), (w, u, M), (M, u, w), (u, N, w), (N, M, w), (u, 1/2, L), (N, u, L), (w, H, v), (u, M, t), (g, M, w), (M, N, 2*u)]:
        ring(lambda: f(*a)); ring(lambda: f.subs(x=a[0], y=a[1], z=a[2]))

# a fraction, a symbolic value or a polynomial over polynomials beside a matrix and polynomials
f = x*y*z; I2 = matrix(SR, 2, [sqrt(2), 1, 0, 1]); W = matrix([[1/v, v], [v, 1]]); qq = SR.var('q'); X, Y, Z = ZZ['x,y,z'].gens(); y1 = GF(7)['y'].gen(); y2 = GF(7)['y']['z'](y1)
def rows(f):
    try: r = f(); print(str(r.list()), "|", parent(r[0,0]))
    except Exception as e: print("ERR", type(e).__name__)
rows(lambda: f.subs(z=1/x, y=M)); rows(lambda: f(u/v, M, v)); print(f(u/v, M, v)[0,0] == u, f(u/v, M, v)[0,0].subs(v=2)); rows(lambda: f(1/t, M, t))
for c in (sqrt(2), pi, qq):
    rows(lambda: f.subs(x=c, y=M)); rows(lambda: f(u, M, c)); rows(lambda: f(c, u, M))
print(bool(f.subs(x=I, y=M)[1,1] == 4*I*z), bool(f(u, M, I)[0,0] == I*u), bool(f(I, u, M)[0,0] == I*u))
rows(lambda: f(u, I2, 2)); rows(lambda: f(I2, u, v)); rows(lambda: f(W, v, 1)); rows(lambda: f(1, u, W))
T = GF(7)['z,t,x'].gen(1); rows(lambda: (X*Y*Z)(T, M, y1)); rows(lambda: (X*Y*Z)(T, M, y2)); rows(lambda: (X*Y*Z).subs(z=y2, y=M)); rows(lambda: (X*Y*Z).subs(z=H, y=matrix(GF(5), 2, [1, 2, 3, 4])))

# a real number beside a matrix and a polynomial over polynomials stays a real number, and the matrix over doubles beside RR
t = QQ['s']['t'].gen(); tz = ZZ['s']['t'].gen(); g = x*y + z; p = (10*x - 1)*y*z; I2 = identity_matrix(2); D = matrix(RDF, 2, [1, 2, 3, 4]); a = RR['a,b'].gen(); d = RDF['a,b'].gen()
for c in (RR(0.1), RR(pi), RDF(0.1), RealField(100)(0.1), 1/3, 2, True):
    for h in (f, g):
        rows(lambda: h(c, M, t)); rows(lambda: h(M, c, t)); rows(lambda: h(t, M, c)); rows(lambda: h.subs(x=c, y=M, z=t)); rows(lambda: h(c, M, tz)); rows(lambda: h.subs(x=c, y=M))
print(p(0.1, I2, t) == 0, p.subs(x=0.1, y=I2, z=t) == 0, p(1/10, I2, t) == 0)
for F in (f, RR['x,y,z'](f), RDF['x,y,z'](f)):
    for b in (a, d):
        rows(lambda: F(D, b, 1)); rows(lambda: F(b, D, 1)); rows(lambda: F(M, b, 1)); rows(lambda: F(b, D, M.change_ring(RR)))

# Python's and numpy's numbers beside a matrix and polynomials; a string or None is no number
import numpy
p = (10*x - 1)*y*z; N = matrix(ZZ, 2, [1, 2, 0, 1])
for c in (float(0.25), complex(1, 2), int(3), 'a', None):
    for h in (f, p, RR['x,y,z'](g), GF(7)['x,y,z'](g)):
        rows(lambda: h(c, N, x)); rows(lambda: h(x, N, c)); rows(lambda: h.subs(x=N, y=c))
for c in (numpy.float64(0.5), numpy.int64(3)):
    for h in (f, p, RR['x,y,z'](g)):
        rows(lambda: h(x, N, c)); rows(lambda: h.subs(x=N, y=c))
import math
H = matrix(QQ, [[1, 1/2], [0, 3]])
rows(lambda: g.subs(x=math.pi, y=H)); rows(lambda: f(float(0.1), H, z)); rows(lambda: f.subs(x=complex(1, 2), y=H)); rows(lambda: f.subs({x: H, z: float(0.5)}))
for c in (float('inf'), RDF(oo), float('nan')):
    rows(lambda: g(c, H, z)); rows(lambda: f(H, c, z))
