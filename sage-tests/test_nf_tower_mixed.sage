# Towers of three or more fields: elements of two levels, in either order, and membership in the lower fields.
def _r(t, f):
    try: v = f()
    except Exception as e: v = type(e).__name__
    print(t, ' => ', v)
x = polygen(QQ)
L.<a,b,c> = NumberField([x^2+1, x^2-2, x^2-3]); B = L.base_field(); C = B.base_field(); bb = B.gen(); cc = C.gen()
K.<k> = NumberField(x^2+5); Q.<q> = K.extension(x^2-2); R.<r> = Q.extension(x^2-3); S.<s> = R.extension(x^2-7)
import operator
ops = [('+', operator.add), ('-', operator.sub), ('*', operator.mul), ('/', operator.truediv), ('//', operator.floordiv), ('==', operator.eq), ('!=', operator.ne)]
def both(u, v, U, V, T):
    for n, f in ops:
        for (p, P), (w, W) in (((u, U), (v, V)), ((v, V), (u, U))):
            _r('%s %s %s' % (p, n, w), lambda: f(P, W))
            if T is L: _r('  in the upper field, and equal to the lifted one', lambda: (n[-1] == '=' or f(P, W).parent() is T, f(P, W) == f(T(P), T(W))))
both('a', 'bb', a, bb, L); both('a', 'cc', a, cc, L); both('a+1', 'bb+cc', a+1, bb+cc, L); both('L(bb)', 'bb', L(bb), bb, L)
both('r', 'q', r, q, R); both('r', 'k', r, k, R); both('s', 'q', s, q, S); both('s+r', 'q+k', s+r, q+k, S)
_r('divmod(a, bb)', lambda: divmod(a, bb))
_r('a / B(0)', lambda: a / B(0))
_r('sum([a, bb, cc])', lambda: sum([a, bb, cc])); _r('prod([a, bb, cc])', lambda: prod([a, bb, cc]))
_r('sum([cc, bb, a])', lambda: sum([cc, bb, a])); _r('prod([cc, bb, a])', lambda: prod([cc, bb, a]))
_r('(a+1)^2*(bb+1)', lambda: (a+1)^2*(bb+1))
_r('matrix(L,1,2,[a,1])*bb', lambda: matrix(L, 1, 2, [a, 1])*bb); _r('bb*matrix(L,1,2,[a,1])', lambda: bb*matrix(L, 1, 2, [a, 1]))
_r('vector(L,[a,1])*bb', lambda: vector(L, [a, 1])*bb); _r('bb*vector(L,[a,1])', lambda: bb*vector(L, [a, 1]))
_r('vector(L,[a,1])/bb', lambda: vector(L, [a, 1])/bb); _r('vector(L,[a,1])*cc', lambda: vector(L, [a, 1])*cc)
els = [('L(2)', L(2)), ('L(1/2)', L(1/2)), ('L(0)', L(0)), ('a', a), ('L(bb)', L(bb)), ('L(cc)', L(cc)), ('L(bb+cc)', L(bb+cc)), ('a+bb', L(bb)+a), ('bb', bb), ('cc', cc), ('B(2)', B(2)), ('B(1/2)', B(1/2)), ('C(2)', C(2)), ('2', 2), ('1/2', 1/2)]
def members(els, fields):
    for n, e in els:
        for m, F in fields:
            try: v = e in F
            except NotImplementedError: v = False  # (Sage, for an irrational element two levels up)
            print(n, 'in', m, ' => ', v)
members(els, [('L', L), ('B', B), ('C', C), ('QQ', QQ), ('ZZ', ZZ)])
_r('B(L(2)), B(L(1/2)), C(L(2))', lambda: (B(L(2)), B(L(1/2)), C(L(2)), B(L(2)).parent() is B, C(L(2)).parent() is C)); _r('R(S(3))', lambda: (R(S(3)), Q(S(3)), K(S(3)))); _r('B(a)', lambda: B(a))
members([('B(cc)', B(cc))], [('L', L), ('B', B), ('QQ', QQ)])
P.<u,v> = NumberField([x^2-2, x^2-3]); D = P.base_field()
members([('P(2)', P(2)), ('u', u), ('D.gen()', D.gen()), ('u*v', u*v)], [('P', P), ('D', D), ('QQ', QQ)])
members([('v', v)], [('P', P), ('QQ', QQ)])
members([('S(2)', S(2)), ('S(q)', S(q)), ('S(k)', S(k)), ('R(q)', R(q)), ('S(r)', S(r)), ('s', s), ('r', r), ('k', k)], [('S', S), ('R', R), ('Q', Q), ('K', K)])
_r('u in L', lambda: u in L); _r('q in L', lambda: q in L); _r('a + q', lambda: a + q); _r('P(2) in L', lambda: P(2) in L); _r('P(2) == L(2)', lambda: P(2) == L(2))
