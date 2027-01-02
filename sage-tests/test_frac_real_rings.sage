# The field of numbers of a + b, a - b, a*b, a/b and of the same with a and b exchanged, for a fraction a of a nested ring
# and b of another ring: Q, R, C, S (symbolic), or - where there is no answer
def field(f):
    try: B = f().parent()
    except (TypeError, ValueError, NotImplementedError): return '-'
    while 'Symbolic' not in str(B)[:8] and B.base_ring() is not B: B = B.base_ring()
    return 'S' if 'Symbolic' in str(B) else 'Q' if B.is_exact() else 'C' if 'Complex' in str(B) else 'R'
def row(a, b):
    return ''.join(field(f) for f in (lambda: a + b, lambda: a - b, lambda: a*b, lambda: a/b, lambda: b + a, lambda: b - a, lambda: b*a, lambda: b/a))
def elements(K, names, order):
    A = K[names] if ',' not in names else PolynomialRing(K, names, order=order)
    R = A['y']; y = R.gen(); g = [R(v) for v in A.gens()]
    return [('1', R(1)), ('first', g[0]), ('all', y + sum(g)), ('1/y', y)]
for left in ('x', 'lex'), ('x,z', 'degrevlex'), ('x,z', 'lex'), ('z,x', 'degrevlex'):
    a = [(n, 1/f) for n, f in elements(QQ, *left) if n in ('all', '1/y')]
    for K in RR, CC, RealField(100), RDF, SR:
        for right in (('x', 'lex'), ('w', 'lex'))[:0 if K is SR else 2] + (('x,z', 'degrevlex'), ('x,z', 'lex'), ('x,z', 'deglex'), ('z,w', 'degrevlex'), ('x,w', 'lex'), ('x,z,w', 'degrevlex')):
            b = elements(K, *right)
            print(*left, '|', K, *right, '|', *[row(f, g) for n, f in a for m, g in b])
