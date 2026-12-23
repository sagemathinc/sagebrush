# Matrices, vectors and scalars over two different rings of polynomials or of
# their fractions: + - * / and joins in the ring where the two meet.
Zx = ZZ['x']; x = Zx.gen(); X = QQ['x'].gen()
w = GF(5)['x'].gen(); s7 = GF(7)['x'].gen()
u, v = GF(5)['x,y'].gens(); k = GF(25, 'a')['x'].gen()
p, q = QQ['x,y'].gens(); r = QQ['y,z'].gen(0); m, n = ZZ['x,y'].gens()
h = QQ(1/2)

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
A = matrix(QQ, [[h, 1]]); B = matrix([[1/w, w]])
both(A, B)
print((A*B.transpose()).list(), (B.transpose()*A).list())
print((h*B).list(), (B*h).list(), (B/QQ(2)).list())
print(vector(QQ, [h, 1]) + vector([1/w, w]), vector([1/w, w])*vector(QQ, [h, 1]))
print(A.augment(B).list(), B.augment(A).list(), A.stack(B).list(), B.stack(A).list())
print(matrix(QQ, 0, 2).stack(B).list(), A.augment(B).base_ring() == B.base_ring())
C = matrix([[1/u, v]])
print(matrix(QQ, 0, 2).stack(C).list(), A.stack(C).list(), (C/QQ(2)).list())

print("GF(5)[x] with GF(5)[x, y] and GF(25)")
M = matrix([[w, 1], [1, w]])
print((M*v).list(), (v*M).list(), (M*vector([u, v])).list(), (vector([u, v])*M).list())
print((M*GF(25, 'a').gen()).list(), (k*M).list())
print(k*vector(GF(5), [3, 1]), vector(GF(5), [3, 1])*k)
both(M, matrix([[u, v], [v, u]]))
both(M, matrix([[k, 1], [1, k]]))
print(M.augment(matrix([[u], [v]])).list(), M.stack(matrix([[k, 1]])).list())

print("equal matrices, subtracted")
for a, b in [(w, u), (1/x, None), (1/X, None), (1/x, 1/s7), (1/m, 1/p), (p, q)]:
    if b is None:
        both(matrix([[x*a, 1]]), matrix([[p^0, 1]]))
    else:
        both(matrix([[a, 1]]), matrix([[b, 1]]))
print((matrix([[q, 1]]) - matrix([[r, 1]])).list(), (vector([w, 1]) - vector([u, 1])))

print("GF(p) and Zmod(6) with polynomials over QQ")
print(matrix(GF(5), [[2, 1]]).augment(matrix([[x + 7]])).list(), matrix([[x + 7]]).augment(matrix(GF(5), [[2, 1]])).list())
print(matrix(Zmod(6), [[2, 1]]).augment(matrix([[x + 7]])).list(), matrix([[x + 7]]).augment(vector(Zmod(6), [8])).list())
print(matrix([[m*n + 7, 8]]).stack(vector(Zmod(6), [2, 3])).list())
def joins(A, B):
    for f in (lambda: A.augment(B), lambda: B.augment(A), lambda: A.stack(B), lambda: B.stack(A)):
        try:
            print(f().list(), end='  ')
        except Exception as e:
            print(type(e).__name__, end='  ')
    print()
var('t')
for F in (GF(5), GF(7), Zmod(6)):
    for e in (X, X/2, 1/X, 1/(X + 1), t):
        joins(matrix(F, [[2]]), matrix([[e]]))

print("a fraction or a polynomial times a vector")
print((1/x)*vector([3, 1]), vector([3, 1])*(1/x), (1/w)*vector([3, 1]), (1/w)*vector([w, 1]))
print((1/w)*vector(GF(5), [1, 2]), (1/X)*vector(QQ, [h, 1]), (1/p)*vector([1, 2]))
for f in (lambda: (1/w)*[3, 1], lambda: x*[1, 2], lambda: k*[1, 2], lambda: k + [1, 2], lambda: (1/x) + vector([3, 1])):
    try:
        print(f())
    except TypeError as e:
        print("TypeError")

print("over a scalar")
print((matrix([[x]])/x).list(), (matrix([[X]])/x).list(), (matrix([[p]])/x).list(), (matrix([[p]])/q).list(), p/x, (p*q)/x)
print((matrix([[x]])/QQ(2)).list(), (matrix([[1/x]])/QQ(2)).list(), (matrix([[u]])/u).list(), (matrix([[w]])/GF(25, 'a').gen()).list())
for f in (lambda: matrix([[x]])/Zx(0), lambda: "a"/(1/u), lambda: (1/p)/(1/u)):
    try:
        print(f())
    except (TypeError, ZeroDivisionError) as e:
        print(type(e).__name__)

print("equal in the common ring")
N = matrix([[4*s7/s7, 1]])
print(matrix(QQ, [[h, 1]]) == N, N == matrix(QQ, [[h, 1]]), matrix(QQ, [[h, 1]]) == matrix([[3*s7/s7, 1]]))
print(matrix(SR, [[t/(t + 1)]]) == matrix(SR, [[SR(t)/(t + 1)]]), matrix(AA, [[1, 2]]) == matrix([[X^0, 2]]))
f = x/(x + 1); print(matrix(SR, [[SR(f)]]) == matrix([[f]]), matrix([[f]]) == matrix(SR, [[SR(f)]]))
print(SR(f), SR((m + 1)/n), (f + SR(1)).parent() is SR)

print("divided by a polynomial of an extension field, of a number field, or in another variable")
k4 = GF(4, 'a')['x'].gen(); y = QuadraticField(2, 's')['x'].gen(); z = ZZ['z'].gen(); z6 = Zmod(6)['x'].gen()
print((matrix([[k4, 1], [0, k4]])/k4).list(), (matrix([[k4]])/(k4^0)).list(), (matrix([[k, 1]])/w).list())
print((matrix([[k]])/k.parent()(2)).list(), (matrix([[k, 1]])/(k + 1)).list(), (matrix([[k]])/x).list())
N = matrix([[y, 1], [0, y]])
print((N*x).list(), (x*N).list(), (matrix([[x, 0], [0, x]]) + N).list(), (N*matrix([[x, 1], [1, x]])).list(), matrix([[x]])*vector([y]))
print(vector([x])/m, vector([x, 1])/x, vector([w])/k, vector([1/w])/w, vector([m])/x, vector([w, 1])/w.parent()(2), vector([k])/(2*k))
for f in (lambda: matrix([[x]])/z6, lambda: matrix([[m, 1], [0, m^2]])/z6, lambda: vector([1/x])/z, lambda: vector([x])*z,
          lambda: 1/x + z, lambda: z - 1/x, lambda: (1/x)*z, lambda: z/(1/x), lambda: (1/x) + (1/z), lambda: 1/x == z):
    try:
        print(f())
    except TypeError as e:
        print("TypeError")
