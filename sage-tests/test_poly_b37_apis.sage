# Univariate polynomial APIs of the B37 audit's P3 findings, against Sage:
# is_irreducible and discriminant of constants (F3, F4), xgcd over ZZ and
# QQ (F5: over ZZ the resultant when coprime, else the QQ answer cleared of
# denominators), reverse/truncate/shift (F7), resultant and discriminant
# over finite and number fields (F10) and integral over finite rings (F11),
# over ZZ, QQ, GF(5), GF(9), Z/6, Q(sqrt 2) and Q(2^(1/3)).
# Each row: label | value | parent (a refusal: label | error type | message).
#
# Left out: shift(10^12) and reverse(10^12) over ZZ, QQ, GF(p) and Z/6
# (Sage's FLINT aborts the process; over a number field Sage's MemoryError
# leaves a process that later segfaults; Sagebrush refuses them by its memory
# guard: the doctests of shift and reverse), the parents of ints (B22), and
# arguments that are not integers (shift(1/2): Sage's answers differ by
# coefficient ring for implementation reasons).
t = polygen(QQ, 't')

def show(label, fn, R=None):
    try:
        v = fn()
    except Exception as e:
        print(label, '|', type(e).__name__, '|', e)
        return
    if isinstance(v, bool):
        p = 'bool'
    elif isinstance(v, tuple):
        p = 'tuple, all in R: %s' % all(parent(c) == R for c in v)
    else:
        p = parent(v)
    print(label, '|', v, '|', p)

rings = [('ZZ', ZZ), ('QQ', QQ), ('GF(5)', GF(5)), ('GF(9)', GF(9, 'c')), ('Z/6', Zmod(6)),
         ('Q(sqrt2)', NumberField(t^2 - 2, 'a')), ('Q(cbrt2)', NumberField(t^3 - 2, 'b'))]
for name, B in rings:
    R = PolynomialRing(B, 'x'); x = R.gen()
    print('--', name)
    f = 2 + 4*x + 6*x^2
    g = 3 + 5*x + 7*x^2 + x^3
    field = B.is_field()
    # F3: constants' irreducibility (left out over Z/6: Sage answers False
    # for 0 and units and refuses the rest, wording it otherwise than ours)
    if name != 'Z/6':
        for k in [-3, -1, 0, 1, 2, 3, 4]:
            show('R(%d).is_irreducible()' % k, lambda: R(k).is_irreducible())
        show('f.is_irreducible()', lambda: f.is_irreducible())
    # F7: reverse
    show('f.reverse()', lambda: f.reverse())
    for d in [0, 1, 2, 3, 4]:
        show('f.reverse(%d)' % d, lambda: f.reverse(d))
    show('f.reverse(degree=3)', lambda: f.reverse(degree=3))
    show('f.reverse(Integer(4))', lambda: f.reverse(Integer(4)))
    show('g.reverse(1)', lambda: g.reverse(1))
    show('g.reverse(2)', lambda: g.reverse(2))
    show('R(0).reverse()', lambda: R(0).reverse())
    show('R(0).reverse(3)', lambda: R(0).reverse(3))
    show('R(5).reverse()', lambda: R(5).reverse())
    show('(x^3).reverse()', lambda: (x^3).reverse())
    show('(x^3+x).reverse()', lambda: (x^3 + x).reverse())
    show('(x^3+x).reverse(5)', lambda: (x^3 + x).reverse(5))
    for d in [-1, -2, -5]:
        show('g.reverse(%d)' % d, lambda: g.reverse(d))
    show('f.reverse(1/2)', lambda: f.reverse(1/2))
    show('f.reverse(10^6).degree()', lambda: f.reverse(10^6).degree())
    # F7: truncate
    for n in [-5, -4, -3, -2, -1, 0, 1, 2, 3, 9, 10^12, -10^12]:
        show('g.truncate(%d)' % n, lambda: g.truncate(n))
    show('f.truncate(Integer(2))', lambda: f.truncate(Integer(2)))
    show('f.truncate(2^63)', lambda: f.truncate(2^63))
    show('f.truncate(-2^63-1)', lambda: f.truncate(-2^63 - 1))
    show('R(0).truncate(3)', lambda: R(0).truncate(3))
    # F7: shift
    for n in [-5, -3, -2, -1, 0, 1, 2, 5]:
        show('f.shift(%d)' % n, lambda: f.shift(n))
    show('f.shift(Integer(2))', lambda: f.shift(Integer(2)))
    show('R(0).shift(3)', lambda: R(0).shift(3))
    show('R(0).shift(-3)', lambda: R(0).shift(-3))
    show('f.shift(10^6).degree()', lambda: f.shift(10^6).degree())
    show('f.shift(10^6).shift(-10^6) == f', lambda: f.shift(10^6).shift(-10^6) == f)
    if name in ('ZZ', 'QQ') or name.startswith('Q('):
        show('f.shift(-10^12)', lambda: f.shift(-10^12))
    else:
        # (a C int: past it, Sage's OverflowError, either sign)
        show('f.shift(10^12)', lambda: f.shift(10^12))
        show('f.shift(-10^12)', lambda: f.shift(-10^12))
        show('f.shift(2^31)', lambda: f.shift(2^31))
    if name.startswith('Q('):
        # (shift(10^12), reverse(10^12): Sage's MemoryError, after which
        # its process later segfaults)
        show('f.shift(2^64)', lambda: f.shift(2^64))
        show('f.shift(-2^64)', lambda: f.shift(-2^64))
        show('f.reverse(2^64)', lambda: f.reverse(2^64))
    # F4, F10: resultant and discriminant
    show('f.resultant(x+1)', lambda: f.resultant(x + 1))
    show('(x+1).resultant(f)', lambda: (x + 1).resultant(f))
    show('f.resultant(g)', lambda: f.resultant(g))
    show('g.resultant(f)', lambda: g.resultant(f))
    show('(x^2+1).resultant(x^3+x+1)', lambda: (x^2 + 1).resultant(x^3 + x + 1))
    show('(x^3+2*x+3).resultant(3*x^2+x+1)', lambda: (x^3 + 2*x + 3).resultant(3*x^2 + x + 1))
    show('(x^2-1).resultant(x+1)', lambda: (x^2 - 1).resultant(x + 1))
    show('(x^4+x+2).resultant(x^2+3)', lambda: (x^4 + x + 2).resultant(x^2 + 3))
    show('R(2).resultant(R(3))', lambda: R(2).resultant(R(3)))
    show('R(2).resultant(f)', lambda: R(2).resultant(f))
    show('f.resultant(R(2))', lambda: f.resultant(R(2)))
    show('f.resultant(2)', lambda: f.resultant(2))
    show('R(0).resultant(f)', lambda: R(0).resultant(f))
    show('f.resultant(R(0))', lambda: f.resultant(R(0)))
    show('R(0).resultant(R(0))', lambda: R(0).resultant(R(0)))
    for s, h in [('f', f), ('g', g), ('x+1', x + 1), ('2*x+1', 2*x + 1), ('2*x^2+1', 2*x^2 + 1),
                 ('x^2+x+1', x^2 + x + 1), ('(x+1)^2', (x + 1)^2), ('x^3+x+1', x^3 + x + 1),
                 ('3*x^3+x+1', 3*x^3 + x + 1), ('x^5+x+1', x^5 + x + 1), ('x^6+x^5+2', x^6 + x^5 + 2),
                 ('x^4+2*x^3+3', x^4 + 2*x^3 + 3)]:
        show('(%s).discriminant()' % s, lambda: h.discriminant())
    for k in [0, 1, 2, 3, -1]:
        show('R(%d).discriminant()' % k, lambda: R(k).discriminant())
    if name.startswith('Q('):
        a = B.gen()
        show('(x^2-a).discriminant()', lambda: (x^2 - a).discriminant())
        show('(x^3+a*x+1).discriminant()', lambda: (x^3 + a*x + 1).discriminant())
        show('(a*x^2+x-a).resultant(x-a)', lambda: (a*x^2 + x - a).resultant(x - a))
        show('(x^2-a).resultant(x^2+a*x+1)', lambda: (x^2 - a).resultant(x^2 + a*x + 1))
    if name == 'GF(9)':
        c = B.gen()
        show('(x^2-c).discriminant()', lambda: (x^2 - c).discriminant())
        show('(c*x^2+x-c).resultant(x-c)', lambda: (c*x^2 + x - c).resultant(x - c))
        show('(x^3+c*x+1).discriminant()', lambda: (x^3 + c*x + 1).discriminant())
    # F11 (and the characteristic-0 controls): integral
    for s, h in [('x', x), ('x^2', x^2), ('x^4', x^4), ('x^5', x^5), ('x^6', x^6), ('x^6+x^5', x^6 + x^5),
                 ('x^9+x', x^9 + x), ('5*x^4', 5*x^4), ('f', f), ('g', g), ('R(3)', R(3)), ('R(0)', R(0))]:
        show('(%s).integral()' % s, lambda: h.integral())
    # F5: xgcd
    if field or name == 'ZZ':
        show('f.xgcd(x+1)', lambda: f.xgcd(x + 1), R)
        show('(x+1).xgcd(f)', lambda: (x + 1).xgcd(f), R)
        show('f.xgcd(g)', lambda: f.xgcd(g), R)
        show('(x^2-1).xgcd(x^2+2*x+1)', lambda: (x^2 - 1).xgcd(x^2 + 2*x + 1), R)
        show('(x^2-1).xgcd(2*x^2+4*x+2)', lambda: (x^2 - 1).xgcd(2*x^2 + 4*x + 2), R)
        show('(2*x+1).xgcd(4*x+2)', lambda: (2*x + 1).xgcd(4*x + 2), R)
        show('f.xgcd(2)', lambda: f.xgcd(2), R)
    show('R(0).xgcd(R(0))', lambda: R(0).xgcd(R(0)), R)
    show('R(0).xgcd(f)', lambda: R(0).xgcd(f), R)
    show('f.xgcd(R(0))', lambda: f.xgcd(R(0)), R)
    show('(2*x+1).xgcd(R(0))', lambda: (2*x + 1).xgcd(R(0)), R)
    show('R(0).xgcd(2*x+1)', lambda: R(0).xgcd(2*x + 1), R)
    show('R(2).xgcd(R(0))', lambda: R(2).xgcd(R(0)), R)
    show('R(0).xgcd(R(2))', lambda: R(0).xgcd(R(2)), R)
    if field or name == 'ZZ':
        show('R(2).xgcd(R(3))', lambda: R(2).xgcd(R(3)), R)

# F5 over ZZ: Sage's normalization, on pairs with content, negative leading
# coefficients, coprime and not, zero and constant operands; the same pairs
# over QQ
R.<x> = ZZ[]
pairs = [(2+4*x+6*x^2, x+1), (x+1, 2+4*x+6*x^2), (x^2-1, x^2+2*x+1), (x, x+1), (2*x, x+1), (2*x+2, 4*x),
         (x^2+1, x^2-1), (-x+1, x+1), (-2*x, R(3)), (x, R(2)), (R(0), x), (R(0), 2*x+2), (R(0), -2*x-2),
         (-2*x-2, R(0)), (R(0), R(3)), (R(-3), R(0)), (R(0), R(-3)), (6*x^2+4*x+2, 4*x+2), (2*x+1, 3*x+1),
         (x^2+x+1, x^3+1), (3*x^2+2, 5*x+7), (x^3-2, x^2+1), (2*x^2+2, 2*x+2), (4*x^2-4, 6*x-6), (x^2-4, x-2),
         (-x^2+4, x-2), (x-2, -x^2+4), (6*x^3+3, 9*x+3), (x^2, x), (x^2, 2*x), (2*x^2, x), (x^4+1, x^2+1),
         (5*x+3, 3*x+5), (12*x^2+6, 8*x+4), (x^5-x-1, 3*x^2-1), (-6*x^2-4*x-2, -x-1), (R(2), R(2)), (R(-2), R(4)),
         (R(6), R(-4)), (R(-6), R(-4)), (R(5), R(0)), (R(-5), R(0)), (R(1), R(1)), (2*x+2, -2*x-2),
         (-2*x-2, 2*x+2), (3*x+3, 3*x+3), (-x, -x), (R(0), -x), (-x, R(0)), ((2*x+1)*(x+3), (2*x+1)*(x-1)),
         (-3*(2*x+1), (2*x+1)*x), ((2*x+1)^2, 4*x^2-1), (6*(x+1)*(x+2), 10*(x+1)*(x+3)),
         (-6*(x+1)*(x+2), 10*(x+1)*(x+3)), ((3*x+2)*(5*x+1), (3*x+2)*(7*x-4)), ((3*x+2)*(5*x+1), -(3*x+2)),
         (-(3*x+2), (3*x+2)*(5*x+1)), (4*x+2, 6*x+3), (x^3-x, x^2-x), ((x^2+1)*(2*x+3), (x^2+1)*(4*x-5)),
         ((x-1)^3*(x+2), 6*(x-1)^2), (7*x^3 - 3*x + 1, -4*x^2 + 9)]
S = QQ['x']
for a, b in pairs:
    show('ZZ (%s).xgcd(%s)' % (a, b), lambda: a.xgcd(b), R)
    show('QQ (%s).xgcd(%s)' % (a, b), lambda: S(a).xgcd(S(b)), S)
show('ZZ (x+1).xgcd(QQ x)', lambda: (x + 1).xgcd(S.gen()), S)
