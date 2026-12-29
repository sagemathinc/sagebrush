# The field of a result between nested rings over real and complex fields, and quotients of constants in their rings
R20, R100, R200, C100 = RealField(20), RealField(100), RealField(200), ComplexField(100)
def numbers(f):  # (the field itself: the base ring of CC is RR)
    B = f.parent()
    while B not in (QQ, AA, QQbar, RR, CC, RDF, CDF, R20, R100, R200, C100): B = B.base_ring()
    return B
def show(f):
    try: r = f()
    except (TypeError, ValueError, ArithmeticError, NotImplementedError) as e: r = type(e).__name__
    print(r, end=' | ')
# no more bits than the less precise operand has, and complex where one of the two is
third = lambda K: K(1)/3 if K is not ZZ else K(3)
for K, others in (R100, (RR, CC, RDF, CDF, C100, RealField(200), QQ, ZZ, AA, QQbar)), (C100, (RR, CC, AA)), (RR, (CC, RealField(20), R100, QQbar)), (QQ, (RR, CC, R100)), (AA, (RR, CC)):
    for inner in 'x', 'x,z':
        y = K[inner]['y'].gen(); x = y.parent()('x'); a = x/y
        for L in others:
            for names in ('t', 'x'), ('t,s', 'x'), ('t', 'x,y'):
                b = L[names[0]][names[1]](third(L))
                print(K, inner, L, names, sep=' : ')
                for g in ((lambda: a + b), (lambda: a - b), (lambda: a*b), (lambda: a/b)) + (((lambda: b + a), (lambda: b - a), (lambda: b*a), (lambda: b/a)) if names[1] == 'x,y' else ()):
                    show(lambda: numbers(g()) if names[1] == 'x,y' else (g(), numbers(g())))  # (the order of x and y in a sum is another)
                show(lambda: a == b); show(lambda: b == a); show(lambda: a*b/a == b); print('.')
# a number with an imaginary part, and 1/3 of 100 bits beside 1/3 of 53
y = R100['x']['y'].gen(); x = y.parent()('x'); i = CC['t']['x'](CC(1/3, 1)); u = R100(1)/3
print((x/y)*i, x/y + i, x/y/i, numbers((x/y)*i), sep=' | ')
for L in RR, CC, RDF, R100, QQ: b = L['t']['x'](1/3); print(u*y/y == b, b == u*y/y, u*y/y != b, x*u/x == b)
# a quotient of constants is in every ring that has its value
for K in RR, CC, RDF, CDF, R100:
    for A in 'z,w', 'z':
        R = K[A]['y']; B = R.base_ring(); z = R(B.gen(0))
        for f in (lambda: R(2)/R(4)), (lambda: R(4)/R(2)), (lambda: z/R(2)), (lambda: (2*z + 2)/(z + 1)), (lambda: R(0)/R(2)), (lambda: R(2)/z):
            f = f(); print(f, end=' : ')
            for S in B, R, K, CC, RR, QQ, ZZ, K['z,w,t'], K['w,z'], K['z'], K['t'], K['z']['w'], QQ['z,w'], R.fraction_field(): show(lambda: f in S)
            show(lambda: B(f)); show(lambda: K(f)); print('.')
# numbers beside fractions in several variables, on both sides, and two and three deep
def field(f):  # R53 for RR and RDF, C53 for CC and CDF
    B = numbers(f)
    return ('C' if B in (CC, CDF, C100) else 'R') + str(B.precision())
y = QQ['x']['y'].gen(); z = R100['y,z'].gen(1); f = 1/y + z
print(3*(f*RR(1/3)) == f, 3*(f*CC(1/3)) == f, f*RR(1/3))
w = RDF['x','w']['y'].gen(); v = R100['x','y']['z'].gen(); print(0/w == 0*v, 0*v == 0/w, 1/w == v, C100(0) == 0/w, C100(0) == 1/w)
sums = [('1/y + z', f), ('1/z*(1/y)', 1/R100['x','y']['z'].gen()*(1/y)), ('1/y over fractions', 1/Frac(R100['x'])['y'].gen()), ('1/y + v', 1/y + R100['x','y']['v'].gen())]
for name, f in sums:
    for L in RR, CC, RDF, CDF, R20, R200, C100:
        c = L(1/3); print(name, L, sep=' : ', end=' : ')
        for g in (lambda: f + c), (lambda: c + f), (lambda: f - c), (lambda: c - f), (lambda: f*c), (lambda: c*f), (lambda: f/c), (lambda: c/f): show(lambda: field(g()))
        show(lambda: f == c); show(lambda: c == f); show(lambda: f*c/c - f == 0); show(lambda: c*(1/f)*f == c); print('.')
    for a, b, c in (RR, R20, R200), (R200, CC, R20), (CDF, R200, RR), (RDF, R200, QQ):
        a, b, c = a(1/3), b(1/3), c(1/3)
        for g in (lambda: f*a + b), (lambda: b/(f - a)), (lambda: (f*a + b)/c), (lambda: c - b*(a + f)), (lambda: (f + a)*(b*f - c)): show(lambda: field(g()))
        print('.')
# a zero, and a zero fraction, is over the common field too
K = [('RR', RR), ('CC', CC), ('RDF', RDF), ('CDF', CDF), ('R100', R100), ('C100', C100)]
def fractions(v): return v/(v + 1), v/(v + 1) - v/(v + 1), 0/v
for one, two in (('x,y', 'z'), ('x', 'y')), (('z', 'x'), ('x,z', 'y')), (('x', 'y'), ('x', 'y')), (('x', 'y'), ('y,z',)), (('x,y',), ('x', 'y')), (('x,y',), ('x,y',)):
    for k, A in K:
        for l, B in K:
            if k == l: continue
            for n in one: A = A[n]
            for n in two: B = B[n]
            print(one, k, two, l, end=' : ')
            u, v = fractions(A.gen()), fractions(B.gen())
            for a, b in (u[0], v[1]), (u[0], v[2]), (u[1], v[0]), (u[1], v[2]):
                for g in (lambda: a + b), (lambda: b - a), (lambda: a*b), (lambda: b*a), (lambda: a/b), (lambda: b/a): show(lambda: field(g()))
            print('.'); A = dict(K)[k]
    for k, A in K:
        for n in one: A = A[n]
        a = fractions(A.gen()); print(one, k, end=' : ')
        for l, B in K:
            for g in (lambda: a[0]*B(0)), (lambda: B(0)/a[0]), (lambda: a[1] + B(0)), (lambda: B(2) - a[2]), (lambda: a[1]*B(2)), (lambda: a[2]/B(2)), (lambda: a[1] == B(0)), (lambda: B(0) == a[2]): show(lambda: field(g()) if type(g()) is not type(True) else g())
        print('.')
# over fractions, beside a fraction in x alone; and no common ring for a zero either
for k, A in K + [('QQ', QQ)]:
    y = Frac(A['x'])['y'].gen(); print('Frac', k, end=' : ')
    for l, B in K + [('QQ', QQ)]:
        x = B['x'].gen()
        if 'QQ' not in (k, l):
            for g in (lambda: 1/y*(0/x)), (lambda: 0/x + 1/y), (lambda: 0/y - 1/x), (lambda: (0/x)/y), (lambda: y*(0/x)), (lambda: 0/x - y), (lambda: (0/y)*x): show(lambda: field(g()))
        elif k != l: show(lambda: field(0/y + 1/x if l == 'QQ' else 1/y + 0/x))
    print('.')
a, b = 1/RR['x','y']['z'].gen(), 0/CC['x','z']['y'].gen()
for g in (lambda: a + b), (lambda: b - a), (lambda: a*b), (lambda: b/a), (lambda: 0*a + b): show(g)
print('.')
# zero fractions are compared as others: equal where the rings have a common one; and a ring that only the names give is the zero's too
for k, A in K:
    t, v, x = A['w']['y'].gen(), A['x','y']['z'].gen(), A['z']['x'].gen(); print('zeros', k, end=' : ')
    for l, B in K:
        y, w = B['x']['y'].gen(), B['x','z']['y'].gen()
        for g in (lambda: 0/y == 0/t), (lambda: 0/t != 0/y), (lambda: 0/w == 0/v), (lambda: 0/v == 0/w), (lambda: 0/y == 0/v), (lambda: 0/y == t - t): show(g)
        for g in (lambda: 0/x + 1/y), (lambda: 1/y - 0/x), (lambda: 1/x*(0/y)), (lambda: (0/y)/(1/x)), (lambda: 0/y - 1/x): show(lambda: field(g()))
    print('.')
# a value written in the field of two rings is equal to the one in its own ring: ==, !=, in, lists and differences; and the rings meet for all values
def equal(f, h): return [h == f, f == h, not h != f, not f != h, f in [h], [f] == [h], h - f == 0, f - h == 0, h != f + 1, f != 2*h]
K = K[:5] + [('C100', C100), ('QQ', QQ)]
rings = {'z.x': lambda A: A['z']['x'].gen(), 'x,z.y': lambda A: A['x,z']['y'].gen(), 'z,x.y': lambda A: A['z,x']['y'].gen(), 'F(x,z).y': lambda A: Frac(A['x,z'])['y'].gen(), 'x': lambda A: A['x'].gen()}
for one, two in ('z.x', 'x,z.y'), ('z.x', 'F(x,z).y'), ('x,z.y', 'z,x.y'), ('x', 'x,z.y'):
    for a, b in (one, two), (two, one):
        for k, A in K:
            x = rings[a](A); f, e = 1/x, A(1)/3*x/(x + 2); print(a, k, b, end=' : ')
            for l, B in K:
                if k == l == 'QQ': continue
                y = rings[b](B)
                try: s = f + 1/y
                except TypeError: print(l, 'TypeError', end=' | '); continue
                r = equal(f, f + 0/y) + equal(e, (1/y - 1/y) + e)
                print(l, all(r + [f*(y/y) == f, e - 0/y == e, s - 1/y == f, (f*(1/y))/(1/y) == f, s != f, field(f + 0/y) == field(s)]), field(s), end=' | ')
            print('.')
# (a rounded number beside a 0 over QQ stays rounded; Sage has no common ring for these two)
for A in RR, CC, R100:
    x, y = A['z']['x'].gen(), QQ['x,z']['y'].gen()
    for g in (lambda: 1/x + 0/y), (lambda: 0/y - 1/x), (lambda: 1/x - 0/y): show(lambda: field(g()))
print('.')
# an interval is no real number: a fraction or polynomial over RIF and one over a real or complex field have no common ring, and neither has an interval beside the latter
def refused(g):
    try: return str(g())
    except TypeError: return '-'
for l, J in ('RIF', RIF), ('RI20', RealIntervalField(20)):
    v = J['x','y']['z'].gen(); c = v.parent()(J(1, 2))*v
    for k, A in ('R20', R20), *K:
        if k == 'QQ' or l == 'RI20' and k not in ('R20', 'CC'): continue
        for two in 'x,y', 'x', 'y,x':
            a = A[two]['z'].gen(); print(l, k, two, end=' : ')
            for i in 1/c, 0/v, c, J(1, 2):
                for r in 1/a, 0/a, a, A(1/3)*a/(a + 1):
                    if i is c and r is a or i.parent() is J and r is a: continue
                    print(*[refused(g) for g in (lambda: i + r, lambda: r + i, lambda: i - r, lambda: r - i, lambda: i*r, lambda: r*i, lambda: i/(r + 1), lambda: r/i, lambda: i == r, lambda: r == i)], end=' | ')
            print('.')
