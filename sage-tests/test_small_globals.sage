# Sage 10.10. Keep errors on their own rows so that later probes still run.
def error(f):
    try:
        print(f())
    except Exception as exc:
        print(type(exc).__name__, str(exc))

items = [(4, [5, 6]), [7], 8]
print(flatten(items, max_level=1), flatten(items))
print(flatten([[4], (5, 6)], ltypes=tuple), flatten([[1]], max_level=0))
print(add(i^2 for i in range(5)), mul([2, 3, 4], 5), reduce(lambda a, b: a-b, [2, 3], 10))
print(add([]), mul([]), compose(lambda a: a+1, lambda a: 3*a)(4))
it = iter([4, 7, 9])
print(exists(it, is_odd), next(it), exists([], is_odd))
print(is_odd(-5), is_odd(2/3), is_odd(Mod(3, 8)), odd_part(0), odd_part(-48), prime_to_m_part(-756, 6))
print(ZZ(120).odd_part(), ZZ(36).prime_to_m_part(2), prime_to_m_part(-8, 0))
error(lambda: is_odd(Mod(3, 7)))
error(lambda: prime_to_m_part(0, 3))
error(lambda: odd_part(3/4))
print(rational_reconstruction(26, 101), Mod(26, 101).rational_reconstruction(), Mod(7, 13).rational_reconstruction())
error(lambda: rational_reconstruction(5, -12))
error(lambda: Mod(5, 12).rational_reconstruction())
print(charpoly(matrix(ZZ, [[1, 3], [2, 4]]), 'z'))
error(lambda: charpoly(2))
print(objgen(QQ['w']), gen(QQ['w'])^2)
print(log2, float(log2), RR(log2), RealField(120)(log2))
q = (1-log2)/(1+log2)
print(q, RealField(120)(q), log(2))

v = Sequence([3, 5/7])
print(v, type(v), type(v[0]), v.universe(), v.is_immutable(), isinstance(v, list))
v[1] = ZZ(4)
v.append(5)
print(list(v), parent(v[1]), parent(v[2]))
v.set_immutable()
print(v.is_immutable(), v[:].is_immutable(), v[:].universe())
error(lambda: v.__setitem__(0, 3))
error(lambda: v.append(2))
print(Sequence([3, 4]).universe(), Sequence([]).universe(), Sequence([3, 'x']).universe())
print(Sequence([1, 3.5]).universe(), Sequence([2], QQ, immutable=True).is_immutable())
print(Sequence([2/3, pi]).universe(), Sequence([1, 2/3], check=False)[0].parent())
B = basis(QQ^2)
print(type(B), B.universe(), B.is_immutable(), list(B))
print(basis(QQ^0).universe(), basis(GF(5)^2).universe())
print(latex(Sequence([1, 2/3])), latex(basis(QQ^2)))

# Mutable slices still coerce through the kernel or eigenspace.
K = matrix(QQ, [[1, 0]]).right_kernel()
F = matrix(GF(5), [[1, 0]]).right_kernel()
A = matrix(QQ, 2, [1, 0, 0, 2])
E = A.eigenspaces_right()[0][1]
for space in (K, E):
    C = space.basis()[:]
    C[0] = C[0]
    print(list(C), parent(C[0]) == space)
    C[:] = [[0, 2]]
    print(list(C), C[0].base_ring())
    error(lambda: C.__setitem__(0, [1, 0]))
import pickle
for B in (K.basis(), K.gens(), Sequence([1, 2])):
    print(pickle.loads(pickle.dumps(B)) == B)
def repeat_basis(B):
    B *= (2)
    return len(B)
for B in (basis(QQ^2), basis(GF(5)^2)):
    error(lambda: repeat_basis(B))
    print(len(B), B.is_immutable())
for B in (K.basis(), F.basis(), A.eigenvectors_right()[0][1]):
    print(parent(B[0]) == B.universe(), B.universe().dimension(), B[0].base_ring())
C = F.basis()[:]
C[0] = [0, 2]
error(lambda: C.__setitem__(0, vector(GF(5), [1, 0])))
print(list(C), parent(C[0]) == F)

# log2 is a constant, distinct from both log(2) and a symbol of the same name.
print(N((log2 + log(2)).subs({log(2): 5})), log2.subs({2: 3}), log2.subs({log2: 3}))
print(log2.operands(), log2.operator(), log2.variables(), log2.is_symbol(), latex(log2))
print((x*log2).diff(x), log2 - SR.var('log2'), log2 - log(2))

a = Sequence([[[1]]])
b = deepcopy(a)
b[0][0][0] = (9)
print(a, b)
V = Sequence([vector(QQ, [1, 2]), vector(QQ, [3, 4])])
V.append([5, 6])
print(V.universe(), V, parent(V[-1]) == V.universe())
M = Sequence([matrix(QQ, [[1, 2]]), matrix(QQ, [[3, 4]])])
M.append([[5, 6]])
print(M.universe(), M, parent(M[-1]) == M.universe())
for pair in ([RR(1), RDF(1)], [GF(5)(1), Mod(3, 5)], [RR(1), I], [ZZ['t'].gen(), 1/2], [CC(1), x], [QQ, ZZ]):
    for values in (pair, pair[::-1]):
        S = Sequence(values)
        print(S.universe(), S)
print(Sequence([1, 2/3, 'a'], check=False)[0].parent())
print(Sequence([True], use_sage_types=True).universe(), Sequence(range(3)).universe())

print(flatten(basis(QQ^2)), flatten([factor(12)]))
print(flatten([factor(12)], ltypes=type(factor(12))))
print(add(basis(QQ^2)), add(basis(GF(5)^2)))
for space in (QQ^2, GF(5)^2, RR^2):
    print(gen(space), objgen(space))
error(lambda: gen(QQ^0))
error(lambda: charpoly((1, 2)))
for space in (K, F):
    error(lambda: space.basis()[:].__setitem__(0, [1, 2, 3]))
print(Sequence([x, I, RR(1)]), Sequence([RR(1), I, x]), Sequence([RR(1), -I]).universe())
print(N(log2 - log(2)), N(log(2) - log2, 120))

# log2 is a distinct constant whose value is exactly log(2): relations prove it.
print(bool(log2 == log(2)), bool(log(2) == log2), bool(log2 != log(2)), bool(log2 < log(3)), bool(log2 > 0))
print(bool(2*log2 == log(4)), bool(log2 + x == x + log(2)), bool(log2 == pi), bool(log2^2 == log(2)^2))
# digits: a rational as a digit or as the base, and a Sequence, which is a list
def digits(x, b):
    try: return ZZ(x, b)
    except TypeError as e: return type(e).__name__
print([digits(*v) for v in [([1, 2], 20/2), ([2/1, 1], 3), ([1, 2], 5/2), ([1/2], 3), (Sequence([1, 2]), 3), (Sequence([2/1, 1]), 3), (Sequence([]), 3), (vector([1, 2]), 3), ((QQ^2).basis(), 3)]])
