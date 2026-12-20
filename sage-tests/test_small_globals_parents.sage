# Sage 10.10. Keep the named constant through structural operations.
d = log2 - log(2)
print(1 if log2 != log(2) else 0, bool(log(2) != log2), bool(d), d.is_zero(), d.is_trivial_zero())
print(d.simplify(), d.simplify_full(), log2.simplify(), (x*log2).simplify())
print(bool(d >= 0), bool(d <= 0), bool(d < 0), bool(d > 0))
print((log2 != log(2)).is_zero(), (log2 == log(2)).is_zero(), (log2 != log(2)).simplify())
print(bool(2*log2 <= log(4)), bool(log(4) >= 2*log2))
print((log2^2 - log(2)^2).is_zero(), (2*log2 - log(4)).is_zero(), (d + 1).is_zero())
print((x*log2).diff(x), (x + log2).subs({x: 0}), log2.subs({log(2): 3}))

# The same printed I has different coercions in SR and the Gaussian field.
for z in (sqrt(-1)/5, SR(I)/5, -sqrt(-1)/5):
    S = Sequence([1.0, z])
    print(S.universe(), S[1]^2 + 1/25)
    T = Sequence([z, 1.0])
    print(T.universe(), T[0]^2 + 1/25)
for z in (I/5, -I, 1 + I, I^2):
    print(Sequence([1.0, z]).universe(), Sequence([z, 1.0]).universe())

import pickle
for z in (I/5, sqrt(-1)/5):
    print(Sequence([1.0, pickle.loads(pickle.dumps(z))]).universe())

# Sums and linear combinations in a kernel, and a sum in the ambient space.
for R in (QQ, GF(5)):
    K = matrix(R, [[1, 0, 0]]).right_kernel()
    B = K.basis()
    print(add(B), parent(add(B)).dimension(), parent(add(B)) == K)
    print([parent(v).dimension() for v in (B[0]-B[1], -B[1], 2*B[0], B[0]*2 + B[1])])
    print(parent(B[0] + vector(R, [1, 0, 0])).dimension())
    L = matrix(R, [[1, 2, 3, 4]]).right_kernel()
    print(add(L.basis()), parent(add(list(L.basis()))) == L)

def error(f):
    try:
        print(f())
    except Exception as exc:
        print(type(exc).__name__, str(exc))

for M in (matrix(GF(5), [[1, 2]]), matrix(RR, [[1, 2], [3, 4]])):
    S = Sequence([M, M])
    S.append(M)
    print(S.universe(), S[0] is M, parent(S[-1]) == S.universe())
    error(lambda: S.append(matrix(M.base_ring(), [[1]])))

S = Sequence([vector([1, 2]), vector([3, 4])])
error(lambda: S.append([3]))
error(lambda: S.append([1/2, 3]))
error(lambda: S.__setitem__(0, [1, 2, 3]))
S.append([5, 6])
print(S, parent(S[-1]) == S.universe())

def repeat(S):
    S *= (2)
    return S

S = Sequence([1, 2])
error(lambda: repeat(S))
print(S)

# The conjugate of a Gaussian value stays Gaussian: the sequence lives in
# Sage's 53-bit complex field and the squares cancel exactly.
z = I/5
S = Sequence([1.0, z, z.conjugate()])
print(S.universe(), S[1]^2 - S[2]^2)
