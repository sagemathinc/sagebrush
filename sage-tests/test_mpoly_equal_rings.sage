# a == b is whether a - b is 0, for polynomials and fractions over rings with variables of their own
def both(a, b):
    print(a == b, b == a, a != b, b != a, a in [b], b in [a])
def show(f):
    try: print(f())
    except TypeError: print('TypeError')

print('# a sum that leaves an element of another ring')
for R, S in ((QQ['x,z']['y'], Frac(QQ['z,w'])['y']), (QQ['x,z']['y'], QQ['x']['y']), (QQ['x']['y'], QQ['x,z,w']['y'])):
    y = R.gen(); Y = S.gen(); a = 1/y + Y - Y; b = 1/y
    show(lambda: (a, a - b)); both(a, b); both(a, 1/Y); both(a, 2/y)
z = QQ['x']['y,z'].gen(1); Y = QQ['x,z,w']['y'].gen()
a = z + 1/Y - 1/Y; show(lambda: a - z); both(a, z); both(a, z + 1)
a = (z + 3)*(1/Y)/(z + 3); show(lambda: a - 1/Y); both(a, 1/Y); both(a, 1/z)

print('# no common ring')
w = QQ['x,y,z']['w'].gen()
for S in (QQ['x']['z'], QQ['s,x']['z'], QQ['s,x']['y'], Frac(QQ['s,x'])['y']):
    both(w, 1/S.gen()); both(1/w, 1/S.gen()); both(w, S.gen())
y = QQ['x,z']['y'].gen(); both(1/y, 1/QQ['s']['y'].gen()); both(1/y, QQ['s']['t'].gen())
t = GF(7)['t']['y'](GF(7)['t'].gen()); Y = GF(7)['y,z']['x'](GF(7)['y,z'].gen()); both(1/t, Y); both(t, 1/Y); both(1/t, 1/Y)

print('# the same variables, grouped otherwise')
for K in (AA, QQbar, QQ):
    R = K['y,x']['z']; z = R.gen(); y = R(R.base_ring().gen()); Y, Z = QQ['x']['y,z'].gens()
    both(1/y, 1/Y); both(1/z, 1/Z); both(1/y, 1/Z)

print('# a number of the other ring')
w = QQ['y,w']['z'](QQ['y,w'].gen(1)); P = QQ['y']['z,w']
both(1/w, P(5)); both(5*w/w, P(5)); both(w/w, P(1))
for f in (lambda: 1/w + P(5), lambda: P(5) - 1/w, lambda: P(5) + 1/w, lambda: 1/w - P(5), lambda: P(5)*(1/w), lambda: P(0) + 1/w):
    show(lambda: (f(), f().parent()))

def ask(*fs):
    r = []
    for f in fs:
        try: r.append(f())
        except (TypeError, NotImplementedError) as e: r.append('refused')
    print(*r)
def rows(a, b):
    ask(lambda: a == b, lambda: b == a, lambda: a != b, lambda: b in [a])

print('# where the difference is refused, == is, not False')
a = QQ['x,z']['y'].gen(); b = 1/QQ['z,x']['y'].gen()
rows((a + 3)*b/(a + 3), b); rows((a + b) - a, b)
t = QuadraticField(2, 'r')['z']['t']
for K in (RR, RDF, CC):
    T = K['z,w']['t']; rows(t.gen()/t(t.base_ring().gen()), T.gen()/T(T.base_ring().gen(0)))

print('# rounded coefficients')
Y, X = ZZ['w']['y,x'].gens(); W = Y.parent()(ZZ['w'].gen())
for K in (RR, RDF, CC, QQ):
    R = K['t,w']['y']; y = R.gen(); w = R(K['t,w'].gen(1))
    rows(y/w, Y/(3*X + 5*Y)); rows(y/w, (5 + 2*Y)/(3*X + 5*Y)); rows(y/w, Y/W)
    c = K['a,b']['y']; d = K['a,b']['x,y'].gens(); rows(c.gen()/c(K['a,b'].gen(1)), d[1]/(3*d[0] + 5*d[1]))
R = AA['z,x']['y']; y = R.gen(); x = R(AA['z,x'].gen(1)); S = RDF['x']['y,z']; Y = S.gen(); X = S(RDF['x'].gen())
rows(y/(5 + 3*x*x), Y/(5 + 3*X*X)); rows(y/(5 + 3*x), Y/(1 + X))
for K in (RR, CC): rows(1/K['x']['y,z'](K['x'].gen()), 1/K['x,y'].gen(0))

print('# intervals, p-adic numbers, coefficients in QQ(t)')
y = RIF['x,z']['y'].gen(); Y = QQ['x']['y'].gen(); rows(y, 1/Y); rows(1/y, Y)
rows(Qp(5)['x']['y,z'].gen(0), 1/QQ['x']['y'].gen())
K = Frac(QQ['t']); t = K.gen(); y = K['x,z']['y'].gen(); rows(y, K['x,y'](1/t)); ask(lambda: y - 1/t, lambda: y*(1/t), lambda: y/y.parent()(t))

print('# a fraction and a polynomial, in both orders')
R = QQ['x,y,z']['w']; w = R.gen(); y = R(R.base_ring().gen(1)); S = QQ['w']['y,x']; Y = S.gen(); W = S(QQ['w'].gen())
rows(2*y/w, 2*Y/W); rows(2*y/(5*w), 2*Y/(5*W)); rows(2*y/w, Y/W)
t = QQ['z']['t'].gen(); T = QQ['t,w']['y'](QQ['t,w'].gen()); d = 1/t + 1/T
ask(lambda: d, lambda: d == 2/t, lambda: d == 3, lambda: d + 1, lambda: 2/t^2 - 2/T^2 == 0, lambda: d - 1/t)
a = 1/QQ['s,t']['x'].gen(); b = 1/Frac(QQ['x'])['y'].gen(); s = a + b
ask(lambda: s == b + a, lambda: s + a - b == 2*a, lambda: a + s == s + a, lambda: s*a == a^2 + a*b, lambda: s - a == b, lambda: s == 0, lambda: s + a == s)

print('# a variable that is there twice, in the sum or in what is taken away')
for K in (QQ, GF(5), AA, QuadraticField(2, 'r')):
    A = K['x']['y,z']; B = K['s,x']['z']; x = A(K['x'].gen()); s = B(B.base_ring().gen(0)); a = 1/x; b = 1/s
    ask(lambda: a + b - b == a, lambda: a*b/a == b, lambda: a*b/b == a, lambda: a + b - b - a == 0, lambda: (a + b)/b*b - b == a)
y = QQ['x']['y'].gen(); S = QQ['z,x']['y']; z = S(S.base_ring().gen(0)); ask(lambda: y/1 + 1/z - 1/z == y)
x = QQ['x,z']['y'](QQ['x,z'].gen(0)); X = QQ['y']['x,t'].gen(0); ask(lambda: 1/x == 1/X, lambda: 1/X == 1/x)
y = RIF['x,z']['y'].gen()
for K in (QQ, RR, ZZ): Y = K['x,z']['y'].gen(); rows(1/y, Y); rows(y, 1/Y)

print('# the gcd of polynomials with real coefficients')
for K in (RR, RDF, CC):
    x, y = K['x,y'].gens(); p = x*y*(5*x + 3)
    ask(lambda: p.gcd(y^2) == y, lambda: (y^2).gcd(p) == y, lambda: gcd([p, y^2, y^3]) == y, lambda: p.gcd(x + y) == 1, lambda: (p/y^2)*y == p/y)
for K in (RR, RDF, CC):
    x, y = K['x,y'].gens(); c = 11*x + 15; p = c*(y + 1); q = c*(y - 1)
    print(p.gcd(q), '|', q.gcd(p)); ask(lambda: p/q*q == p, lambda: p/q == (y + 1)/(y - 1), lambda: p//p.gcd(q) == y + 1, lambda: q//q.gcd(p) == y - 1, lambda: ((49*x + 3)*(y + 1))//(49*x + 3) == y + 1)
    ask(lambda: lcm(p, q)*c == p*q)
print('# 200 products with a common factor c: how often the gcd divides both and c divides it; how often the cofactors give both back')
state = [7]
def coefficient():
    state[0] = (state[0]*1664525 + 1013904223) % 2^32
    return (state[0]//2^16) % 41 - 20 or 21
P = [[[coefficient() for j in range(4)] for i in range(3)] for k in range(200)]
print(len(set(str(t) for t in P)))
S = QQ['x,y']; X, Y = S.gens(); value = lambda t, M: sum(a*m for a, m in zip(t, M))
for K in (RR, RDF, CC):
    x, y = K['x,y'].gens(); good = 0; back = 0
    for t in P:
        c, u, v = [value(w, [x, y, x*y, 1]) for w in t]; p = c*u; q = c*v; h = p.gcd(q)
        C, U, V = [value(w, [X, Y, X*Y, 1]) for w in t]; H = sum(QQ(a.real())*X^e[0]*Y^e[1] for e, a in h.dict().items())
        good += H != 0 and C*U % H == 0 and C*V % H == 0 and H % C == 0
        back += h*(p//h) == p and h*(q//h) == q
    print(good, back)
