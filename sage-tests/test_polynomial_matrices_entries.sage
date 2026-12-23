# Matrices and vectors whose entries lie in different polynomial rings, units over Z/n[x], characteristic
# polynomials over QQ[x, y], item assignment and solutions in the ring itself.
def r(f):
    try:
        print(f())
    except (TypeError, ValueError, NotImplementedError) as e:
        print(type(e).__name__)
x = QQ['x'].gen(); z = ZZ['x'].gen(); g = GF(5)['x'].gen(); h = GF(25, 'a')['x'].gen()
X, Y = QQ['x,y'].gens(); G, H = GF(5)['x,y'].gens(); s = QuadraticField(2, 's').gen(); t = var('t')
w4 = Zmod(4)['x'].gen(); w9 = Zmod(9)['x'].gen(); b = AA(2).sqrt(); f = z/(z + 1)

print("different rings")
for m in ([[g, 1], [G, H]], [[g, 1], [h, 2]], [[X, s], [1, 2]], [[z, g]], [[z, X]], [[z, G], [5, 1]], [[z, G], [7, 1]]):
    r(lambda: matrix(m).list())
r(lambda: (vector([g, H]), vector([g, h]), vector([z, G, 7])))
r(lambda: matrix([[g, 1], [G, H]]).det())

print("comparison with a polynomial")
A = matrix([[x, 0], [0, x]])
print(A == x, x == A, A != x, A == x + 1, matrix([[x, 1], [0, x]]) == x, A == z, A == X, matrix(QQ, [[2]]) == x)

print("units")
for m in ([[2*w4 + 1]], [[1 + 3*w9]], [[1, w4], [0, 1 + 2*w4]], [[w4]], [[1 + 3*w9 + w9^2]], [[1 + 2*Zmod(6)['x'].gen()]]):
    print(matrix(m).is_invertible())

print("characteristic polynomials")
print(matrix([[X, Y, 1], [Y, 1, X], [1, X, Y]]).charpoly('T'))
print(matrix([[1, 2, 3], [X, Y, 1], [Y, X, 2]]).charpoly('T'))

print("item assignment converts to the ring")
def assigned(M, c):
    M[0, 0] = c
    return M.list()
for M, c in ((matrix([[x, 1]]), 1/x), (matrix([[x, 1]]), x^2/x), (matrix([[x, 1]]), z), (matrix([[z, 1]]), 2*x), (matrix([[X, 1]]), 1/Y), (matrix([[g, 1]]), 7),
             (matrix([[z, 1/2]]), 1/3), (matrix([[x, t]]), RR(1/3)), (matrix([[x, 1]]), AA(2))):
    r(lambda: assigned(M, c))

print("the ring of the result")
print((vector(ZZ, [1, 2])*x).base_ring())
print(f + SR(1), (f + SR(1)).parent(), (f*SR(2)).parent())
print(matrix([[1/x]]).augment(matrix([[b]])), matrix([[b]]).stack(matrix([[z]])).list())
r(lambda: matrix([[z]])/Zmod(6)['x'].gen())

print("number field matrices beside symbolic ones")
N = matrix([[s, 1], [2, s]])
print((N*t).list(), (N + t).list(), (N*vector([t, 1])), (N*matrix(SR, [[t], [1]])).list())

print("solutions in ZZ[x]")
r(lambda: matrix([[2*z]]).solve_right(vector([1]), extend=False))
r(lambda: matrix([[2*z, 2]]).solve_right(vector([1]), extend=False))  # sagebrush only
r(lambda: matrix([[z, 2], [3, z + 1]]).solve_right(vector([2*z + 6, 3*z + 9]), extend=False))  # sagebrush only
r(lambda: matrix([[z, 1], [1, z]]).solve_right(vector([1, z]), extend=False))  # sagebrush only

print("a vector over a polynomial of another ring")
K = QuadraticField(2, 'a'); a = K.gen(); k = K['x'].gen()
print(vector([z, 1])/x + vector([1, 1]), vector([z, 2])/x*vector([1, 1]), (vector([z, 1])/(x + 1)).dot_product(vector([1, 1])))
print(matrix([[z, 1]])*(vector([z, 1])/x), 2*(vector([z, 2])/x), vector([a, 1])/x + vector([1, 1]), vector([x, 1])/k + vector([1, 1]))
print((vector([z, 2])/x).base_ring())
r(lambda: vector([Zmod(6)['x'].gen(), 1])/ZZ['x'](5))

print("positive characteristic beside symbolic values")
for u in (g, 1/g, G, 1/G, 1/h, Zmod(6)['x'].gen()):
    print(bool(u == t), bool(t == u), bool(u != t), bool(u == SR(2)), bool(SR(2) != u), bool(u == pi))
print(1/g in [t], [t, 1/g].index(1/g), [1/g, t].count(t))

print("eigenvalues over QQ[x, y]")
print(matrix([[X, 1], [2, X]]).eigenvalues(), matrix([[X, 1], [0, Y]]).eigenvalues())  # sagebrush only
print(matrix([[X, 1], [0, Y]]).eigenvectors_right())  # sagebrush only
r(lambda: matrix([[z]]).solve_right(vector([t]), extend=False))
