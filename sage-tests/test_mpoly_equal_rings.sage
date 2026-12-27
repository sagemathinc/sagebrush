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
