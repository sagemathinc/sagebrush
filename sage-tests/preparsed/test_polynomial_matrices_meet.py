# Generated from ../test_polynomial_matrices_meet.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_5 = Integer(5); _sage_const_7 = Integer(7); _sage_const_25 = Integer(25); _sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_6 = Integer(6); _sage_const_8 = Integer(8); _sage_const_4 = Integer(4)# Matrices, vectors and scalars over two different rings of polynomials or of
# their fractions: + - * / and joins in the ring where the two meet.
Zx = ZZ['x']; x = Zx.gen(); X = QQ['x'].gen()
w = GF(_sage_const_5 )['x'].gen(); s7 = GF(_sage_const_7 )['x'].gen()
u, v = GF(_sage_const_5 )['x,y'].gens(); k = GF(_sage_const_25 , 'a')['x'].gen()
p, q = QQ['x,y'].gens(); r = QQ['y,z'].gen(_sage_const_0 ); m, n = ZZ['x,y'].gens()
h = QQ(_sage_const_1 /_sage_const_2 )

def both(A, B):
    """The values in Sage's order, each as text; the type of an error."""
    out = []
    for f in (lambda: A + B, lambda: B + A, lambda: A - B, lambda: B - A):
        try:
            out.append(str(f().list()))
        except Exception as e:
            out.append(type(e).__name__)
    print(*out, sep='  ')

print("QQ and fractions over GF(5)")
A = matrix(QQ, [[h, _sage_const_1 ]]); B = matrix([[_sage_const_1 /w, w]])
both(A, B)
print((A*B.transpose()).list(), (B.transpose()*A).list())
print((h*B).list(), (B*h).list(), (B/QQ(_sage_const_2 )).list())
print(vector(QQ, [h, _sage_const_1 ]) + vector([_sage_const_1 /w, w]), vector([_sage_const_1 /w, w])*vector(QQ, [h, _sage_const_1 ]))
print(A.augment(B).list(), B.augment(A).list(), A.stack(B).list(), B.stack(A).list())
print(matrix(QQ, _sage_const_0 , _sage_const_2 ).stack(B).list(), A.augment(B).base_ring() == B.base_ring())
C = matrix([[_sage_const_1 /u, v]])
print(matrix(QQ, _sage_const_0 , _sage_const_2 ).stack(C).list(), A.stack(C).list(), (C/QQ(_sage_const_2 )).list())

print("GF(5)[x] with GF(5)[x, y] and GF(25)")
M = matrix([[w, _sage_const_1 ], [_sage_const_1 , w]])
print((M*v).list(), (v*M).list(), (M*vector([u, v])).list(), (vector([u, v])*M).list())
print((M*GF(_sage_const_25 , 'a').gen()).list(), (k*M).list())
print(k*vector(GF(_sage_const_5 ), [_sage_const_3 , _sage_const_1 ]), vector(GF(_sage_const_5 ), [_sage_const_3 , _sage_const_1 ])*k)
both(M, matrix([[u, v], [v, u]]))
both(M, matrix([[k, _sage_const_1 ], [_sage_const_1 , k]]))
print(M.augment(matrix([[u], [v]])).list(), M.stack(matrix([[k, _sage_const_1 ]])).list())

print("equal matrices, subtracted")
for a, b in [(w, u), (_sage_const_1 /x, None), (_sage_const_1 /X, None), (_sage_const_1 /x, _sage_const_1 /s7), (_sage_const_1 /m, _sage_const_1 /p), (p, q)]:
    if b is None:
        both(matrix([[x*a, _sage_const_1 ]]), matrix([[p**_sage_const_0 , _sage_const_1 ]]))
    else:
        both(matrix([[a, _sage_const_1 ]]), matrix([[b, _sage_const_1 ]]))
print((matrix([[q, _sage_const_1 ]]) - matrix([[r, _sage_const_1 ]])).list(), (vector([w, _sage_const_1 ]) - vector([u, _sage_const_1 ])))

print("GF(p) and Zmod(6) with polynomials over QQ")
print(matrix(GF(_sage_const_5 ), [[_sage_const_2 , _sage_const_1 ]]).augment(matrix([[x + _sage_const_7 ]])).list(), matrix([[x + _sage_const_7 ]]).augment(matrix(GF(_sage_const_5 ), [[_sage_const_2 , _sage_const_1 ]])).list())
print(matrix(Zmod(_sage_const_6 ), [[_sage_const_2 , _sage_const_1 ]]).augment(matrix([[x + _sage_const_7 ]])).list(), matrix([[x + _sage_const_7 ]]).augment(vector(Zmod(_sage_const_6 ), [_sage_const_8 ])).list())
print(matrix([[m*n + _sage_const_7 , _sage_const_8 ]]).stack(vector(Zmod(_sage_const_6 ), [_sage_const_2 , _sage_const_3 ])).list())
def joins(A, B):
    for f in (lambda: A.augment(B), lambda: B.augment(A), lambda: A.stack(B), lambda: B.stack(A)):
        try:
            print(f().list(), end='  ')
        except Exception as e:
            print(type(e).__name__, end='  ')
    print()
var('t')
for F in (GF(_sage_const_5 ), GF(_sage_const_7 ), Zmod(_sage_const_6 )):
    for e in (X, X/_sage_const_2 , _sage_const_1 /X, _sage_const_1 /(X + _sage_const_1 ), t):
        joins(matrix(F, [[_sage_const_2 ]]), matrix([[e]]))

print("a fraction or a polynomial times a vector")
print((_sage_const_1 /x)*vector([_sage_const_3 , _sage_const_1 ]), vector([_sage_const_3 , _sage_const_1 ])*(_sage_const_1 /x), (_sage_const_1 /w)*vector([_sage_const_3 , _sage_const_1 ]), (_sage_const_1 /w)*vector([w, _sage_const_1 ]))
print((_sage_const_1 /w)*vector(GF(_sage_const_5 ), [_sage_const_1 , _sage_const_2 ]), (_sage_const_1 /X)*vector(QQ, [h, _sage_const_1 ]), (_sage_const_1 /p)*vector([_sage_const_1 , _sage_const_2 ]))
for f in (lambda: (_sage_const_1 /w)*[_sage_const_3 , _sage_const_1 ], lambda: x*[_sage_const_1 , _sage_const_2 ], lambda: k*[_sage_const_1 , _sage_const_2 ], lambda: k + [_sage_const_1 , _sage_const_2 ], lambda: (_sage_const_1 /x) + vector([_sage_const_3 , _sage_const_1 ])):
    try:
        print(f())
    except TypeError as e:
        print("TypeError")

print("over a scalar")
print((matrix([[x]])/x).list(), (matrix([[X]])/x).list(), (matrix([[p]])/x).list(), (matrix([[p]])/q).list(), p/x, (p*q)/x)
print((matrix([[x]])/QQ(_sage_const_2 )).list(), (matrix([[_sage_const_1 /x]])/QQ(_sage_const_2 )).list(), (matrix([[u]])/u).list(), (matrix([[w]])/GF(_sage_const_25 , 'a').gen()).list())
for f in (lambda: matrix([[x]])/Zx(_sage_const_0 ), lambda: "a"/(_sage_const_1 /u), lambda: (_sage_const_1 /p)/(_sage_const_1 /u)):
    try:
        print(f())
    except (TypeError, ZeroDivisionError) as e:
        print(type(e).__name__)

print("equal in the common ring")
N = matrix([[_sage_const_4 *s7/s7, _sage_const_1 ]])
print(matrix(QQ, [[h, _sage_const_1 ]]) == N, N == matrix(QQ, [[h, _sage_const_1 ]]), matrix(QQ, [[h, _sage_const_1 ]]) == matrix([[_sage_const_3 *s7/s7, _sage_const_1 ]]))
print(matrix(SR, [[t/(t + _sage_const_1 )]]) == matrix(SR, [[SR(t)/(t + _sage_const_1 )]]), matrix(AA, [[_sage_const_1 , _sage_const_2 ]]) == matrix([[X**_sage_const_0 , _sage_const_2 ]]))
f = x/(x + _sage_const_1 ); print(matrix(SR, [[SR(f)]]) == matrix([[f]]), matrix([[f]]) == matrix(SR, [[SR(f)]]))
print(SR(f), SR((m + _sage_const_1 )/n), (f + SR(_sage_const_1 )).parent() is SR)

print("divided by a polynomial of an extension field, of a number field, or in another variable")
k4 = GF(_sage_const_4 , 'a')['x'].gen(); y = QuadraticField(_sage_const_2 , 's')['x'].gen(); z = ZZ['z'].gen(); z6 = Zmod(_sage_const_6 )['x'].gen()
print((matrix([[k4, _sage_const_1 ], [_sage_const_0 , k4]])/k4).list(), (matrix([[k4]])/(k4**_sage_const_0 )).list(), (matrix([[k, _sage_const_1 ]])/w).list())
print((matrix([[k]])/k.parent()(_sage_const_2 )).list(), (matrix([[k, _sage_const_1 ]])/(k + _sage_const_1 )).list(), (matrix([[k]])/x).list())
N = matrix([[y, _sage_const_1 ], [_sage_const_0 , y]])
print((N*x).list(), (x*N).list(), (matrix([[x, _sage_const_0 ], [_sage_const_0 , x]]) + N).list(), (N*matrix([[x, _sage_const_1 ], [_sage_const_1 , x]])).list(), matrix([[x]])*vector([y]))
print(vector([x])/m, vector([x, _sage_const_1 ])/x, vector([w])/k, vector([_sage_const_1 /w])/w, vector([m])/x, vector([w, _sage_const_1 ])/w.parent()(_sage_const_2 ), vector([k])/(_sage_const_2 *k))
for f in (lambda: matrix([[x]])/z6, lambda: matrix([[m, _sage_const_1 ], [_sage_const_0 , m**_sage_const_2 ]])/z6, lambda: vector([_sage_const_1 /x])/z, lambda: vector([x])*z,
          lambda: _sage_const_1 /x + z, lambda: z - _sage_const_1 /x, lambda: (_sage_const_1 /x)*z, lambda: z/(_sage_const_1 /x), lambda: (_sage_const_1 /x) + (_sage_const_1 /z), lambda: _sage_const_1 /x == z):
    try:
        print(f())
    except TypeError as e:
        print("TypeError")