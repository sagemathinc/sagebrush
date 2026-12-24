# Two rings with the same, fewer, more, overlapping and disjoint variables, one of them over Frac(SR['x']): both orders,
# + - * / ==, with the parent.  Expected output from Sage 10.10.  (Where Sage has z - z == 0 and z == z False, for two
# rings, == is True here and has no row.)
K = SR['x'].fraction_field(); L = SR['t'].fraction_field()


def show(a, b):
    out = []
    for f in (lambda: a + b, lambda: b - a, lambda: a*b, lambda: bool((a/b)*b == a), lambda: bool(a - b == 0) or bool(a == b) or bool(b == a)):
        try:
            c = f()
            out.append(str(c))
        except TypeError:
            out.append("TypeError")
    try:
        P = str((a + b).parent())
    except TypeError:
        P = ""
    print("; ".join(out), "|", P)


def pairs(R, S, first=False):
    print("==", R, "/", S)
    u, v = R.gens(), S.gens()
    show(u[0], v[-1]); show(v[-1], u[0]); show(u[0]*u[-1] + 1, v[0]); show(u[-1], v[0]); show(R(1), v[-1])


# over one field
for m, n in (('y,z', 'w'), ('y,z', 't'), ('y,z', 'z,w'), ('y,z', 'y,z,t'), ('y,z', 't,w'), ('y,z,t', 't,w'), ('y,z', 'y'), ('y,z', 'z'),
             ('y,w,z', 'y,z'), ('y', 'w'), ('y', 'z,w'), ('y,z', 'y,z')):
    pairs(K[m], K[n])
# beside SR
for m, n in (('y,z', 'z,w'), ('y,z', 'x'), ('y,z', 'y'), ('y,z', 'y,z'), ('y,z', 'y,z,t'), ('y,z', 'w'), ('y', 'y,z'), ('y', 'x,y'), ('y', 'z'),
             ('y', 'x'), ('y', 'y'), ('y', 'z,w'), ('y,w,z', 'z,w'), ('x,y', 'x,y'), ('x,y', 'x'), ('x,y', 'y,z')):
    pairs(K[m], SR[n])
# beside rings over no symbols, whose variables are symbols there; and over another field
for m, S in (('y,z', QQ['y,z']), ('y,z', QQ['w']), ('y', QQ['y']), ('y', QQ['z']), ('y', QQ['x,y']), ('y,z', GF(5)['y,z']), ('y,z', L['y']),
             ('y', L['y']), ('y', L['w']), ('y', L['y,z'])):
    pairs(K[m], S)

# the reviews' cases
y, z = K['y,z'].gens(); w = K['w'].gen(); u, v = K['z,w'].gens(); Y, Z, T = K['y,z,t'].gens(); t = K['t'].gen()
print(y + v, z + u, z - u, bool(y == v), y + T, T + y, bool(y/z == Y/Z), bool(K['y,z'](1) == t))
for f in (lambda: y + w, lambda: y*w, lambda: y + (w - 1), lambda: y + t, lambda: y*t, lambda: 1/w + K['y'].gen(), lambda: L.gen() + w):
    try:
        print(f())
    except TypeError:
        print("TypeError")

# both orders, for a polynomial over polynomials beside SR
x, y = SR['x,y'].gens(); w = QQ['x'].fraction_field()['y'].gen(); Y = K['y'].gen()
print((w + x) - x == w, w + x == x + w, w*x == x*w, (w + 1/Y) - (1/Y + w) == 0)
print(sorted((w + x).dict().items()), sorted((x + w).dict().items()))
laws = (lambda a, b: a + b == b + a, lambda a, b: a*b == b*a, lambda a, b: (a + b) - b == a, lambda a, b: (a*b)/b == a, lambda a, b: bool(a == b) == bool(b == a))
R = K['y,z']
for A in (QQ['x']['y'], QQ['x'].fraction_field()['y'], ZZ['x'].fraction_field()['y'], QQbar['x'].fraction_field()['y'], QQ['x,y'], QQ['y']):
    for B in (SR['x'], SR['y'], SR['x,y'], SR['y,x'], SR['y,z'], SR['x,y,z'], K['y'], K['z'], R):
        a, b = A.gens()[-1], B.gens()[-1]
        print(A, "/", B, all(bool(f(c, d)) and bool(f(d, c)) for f in laws for c in (a, a + 1, 1/a) for d in (b, b + 1, 1/b)))
