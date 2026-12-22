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

# A conversion error keeps earlier writes, but a bad selector writes nothing.
def entry_result(R, key, value, check_object=False):
    A = matrix(R, 1, 2, [6, 6])
    try:
        A[key] = value
    except Exception as e:
        return type(e).__name__, A.list()
    if check_object:
        z = A[0, 0]
        return A.list(), parent(z), z.pyobject() is value, z*2
    return A.list()

all_entries = (slice(None), slice(None))
print(entry_result(GF(7), (slice(None), vector([1, 0])), 3))
print(entry_result(SR, (0, 0), matrix([[8]]), True))
print(entry_result(SR, all_entries, [['', 3]]))
print(entry_result(SR, (0, 0), complex(1, 0), True))
print(entry_result(ZZ, all_entries, [[3, '2/2']]), entry_result(ZZ, all_entries, [[3, '123_456']]))
print(entry_result(QQ, all_entries, matrix(SR, [[3, SR(0.1)]])),
      entry_result(ZZ, all_entries, matrix(SR, [[3, SR(1.0)]])),
      entry_result(QQ, all_entries, matrix(SR, [[3, SR(1e-20)]])))
print(entry_result(GF(7), all_entries, [[3, None]]))
print(entry_result(QQ, 0, [[2], [3]]))
print(entry_result(SR, all_entries, [['2*x', '2x']]))

# A printed coefficient alone does not distinguish a constant from a variable.
for value in ['2i', '1+2i', '3 - 4i', '2I', '2 i', '2*i', '2e3i', '(1+i)i',
              '2pi', '2j', '2 x', '2ix', '2i2',
              '2e', '2(x+1)', '2i(x)', '2I (x)', '2pi(x)', 'e(2)']:
    A = matrix(SR, 1, 1)
    try:
        A[:, :] = [[value]]
    except TypeError as e:
        print(type(e).__name__, A.list())
    else:
        print(A.list(), A[0, 0]^2, A[0, 0].variables())
print([SR(s) for s in ['i', 'I', 'i^2', '2i^2', '(2i)^2', '3/2i', '2.5i', 'i*pi', '2 e', 'x2i']])
# Only names actually declared count: var('i', n=3) declares i0, i1, i2, not i
currents = var('i', n=3); print(currents, SR.var('k', n=2), var('p,q'), var('r s'), var(['u', 'w']))
for s in ['1+2i', 'i0 + 2i', '2k', 'p*i']:
    A = matrix(SR, 1, 1)
    A[:, :] = [[s]]
    print(A.list(), A[0, 0]^2, A[0, 0].variables())
# A declared symbolic variable named i wins over the imaginary unit
i, j = var('i j')
for s in ['i^2 + j', '2i', '1+2i', 'i', 'I^2']:
    A = matrix(SR, 1, 1)
    A[:, :] = [[s]]
    print(A.list(), A[0, 0].variables())
# var(..., n=) returns a tuple even for n=1, and refuses several names or a nonpositive count before binding anything
print(repr(var('a', n=1)), repr(SR.var('c', n=1)))
for f in [lambda: var('d', n=0), lambda: var('pp qq', n=2), lambda: SR.var('tt uu', n=2), lambda: var('w', n=-1)]:
    try:
        print(f())
    except ValueError as e:
        print('ValueError', e)
print('pp' in globals(), 'd0' in globals())
