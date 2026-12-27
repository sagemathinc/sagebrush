# Sage 10.10. Each group is the left operand for a row of == and !=.
import sys
sys.tracebacklimit = int(0)

S4 = SymmetricGroup(4)
A4 = AlternatingGroup(4)
S3 = SymmetricGroup(3)
C = PermutationGroup(['(1,2,3)'])
A = PermutationGroup([(1, 3)])
q = S3('(1,3)')
groups = [
    S4.subgroup([S4('(1,2,3)')]),
    A4.subgroup([A4('(1,2,3)')]),
    C,
    PermutationGroup(['(1,2,3)'], domain=[1, 2, 3, 4]),
    S3.commutator(),
    S3.subgroup([S3('(1,2,3)')]),
    S4.stabilizer(4),
    S3,
    S4.stabilizer(2),
    A4,
    S4.derived_series()[1],
    A,
    S3.subgroup([q]),
    S3.stabilizer(2),
]
for G in groups:
    print(''.join('1' if G == H else '.' for H in groups),
          ''.join('1' if G != H else '.' for H in groups))

H, K = groups[:2]
print(H == K, K == H, H.order(), K.order())

# Equal ambients, a full subgroup, and nested ambients in both orders.
S = SymmetricGroup(3)
H = S3.subgroup([q])
print(H == S.subgroup([S('(1,3)')]), H == S3.subgroup([q]))
K = PermutationGroup(S3.gens()).subgroup([q])
print(H == K, K == H)
F = S3.subgroup(S3.gens())
print(F == S3, S3 == F, F != S3, S3 != F)
t = S4('(1,2)')
X = S4.stabilizer(4).subgroup([t])
Y = S4.subgroup([t])
Z = S3.subgroup([S3('(1,2)')])
print(X == Y, Y == X, X == Z, Z == X)

# All terms use the original ambient, even after the first commutator.
for G in (A, S3, S4, AlternatingGroup(5)):
    print(G.commutator().order(), G.is_perfect())
L = S4.derived_series()
for G, H in zip(L, L[1:]):
    print(G.commutator() == H, H == G.commutator(), H == S4.subgroup(H.gens()))
print(S3.derived_series()[1] == C, C == S3.derived_series()[1])

# Specialized stabilizers use the same ambient as explicit subgroups.
P = PSL(2, 3)
for i in (1, 2):
    H = P.stabilizer(i)
    K = PermutationGroup(H.gens())
    print(H == K, K == H, H == P.subgroup(H.gens()))

p = A.gen()
r = S4('(1,3)')
print(p == q == r, hash(p) == hash(q) == hash(r), len({p, q, r}), {p: 1}.get(r))
