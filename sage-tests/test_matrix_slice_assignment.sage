# Column elimination on copies, Computational Mathematics with SageMath, ch. 8
# (CC BY-SA 4.0). Check each intermediate product in the same session.
a = matrix(GF(7), 4, 3, [6,2,2,5,4,4,6,4,5,5,1,3])
u = copy(identity_matrix(GF(7), 4))
u[1:, 0] = -a[1:, 0]/a[0, 0]
print(u)
print(u*a)
v = copy(identity_matrix(GF(7), 4))
v.swap_rows(1, 2)
b = v*u*a
print(v)
print(b)
w = copy(identity_matrix(GF(7), 4))
w[2:, 1] = -b[2:, 1]/b[1, 1]
print(w)
print(w*b)

# Each assignment starts from a fresh copy. Include the matrix after a
# refusal to distinguish bad dimensions from a failed entry conversion.
def assign(key, value):
    A = copy(I)
    try:
        A[key] = value
        print(A.list())
    except Exception as e:
        print(type(e).__name__, A.list())

for R in [GF(7), ZZ, QQ]:
    print(R)
    I = identity_matrix(R, 3)
    I.set_immutable()
    row = (0, slice(1, None))
    col = (slice(1, None), 0)
    block = (slice(None, None, -2), slice(1, None))
    t = vector(R, [8, 9])
    for value in [matrix(R, [[8, 9]]), t, [[8, 9]], [8, 9], matrix(R, [[8], [9]])]:
        assign(row, value)
    for value in [matrix(R, [[8], [9]]), t, [[8], [9]], [8, 9], vector([8])]:
        assign(col, value)
    for value in [matrix(R, [[8, 9], [3, 4]]), [[8, 9], [3, 4]], t, [8, 9, 3, 4], [[8, 9], [3]], 8]:
        assign(block, value)
    assign((slice(0, 1), slice(1, None)), t)
    assign((slice(1, None), slice(0, 1)), t)
    assign(0, [8, 9, 10])
    assign(row, matrix(QQ, [[8, 1/2]]))
    assign(col, vector(GF(7), [4, 5]))
    assign(block, matrix(ZZ, [[8, 9], [3, 4]]))
    print(I.list())
    A = matrix(R, 2, 2, [1, 2, 3, 4])
    A[::-1, ::-1] = A
    print(A.list())

# Symbolic assignments must convert each entry in the destination ring.
for value in ['x', GF(5)(4), 0.1, 2, 1/3]:
    A = matrix(SR, 1, 1)
    try:
        A[:, :] = [[value]]
    except TypeError as e:
        print(type(e).__name__, A.list())
    else:
        print(A.list(), A[0, 0]*2, parent(A[0, 0]))

A = matrix(SR, 1, 3)
try:
    A[:, :] = [['x', GF(5)(4), 'y']]
except TypeError as e:
    print(type(e).__name__, A.list())
else:
    print(A.list())
