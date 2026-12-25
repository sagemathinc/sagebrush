# Generated from ../test_permgroup_equality_ambients.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_4 = Integer(4); _sage_const_3 = Integer(3); _sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_5 = Integer(5)# Sage 10.10. Each group is the left operand for a row of == and !=.
import sys
sys.tracebacklimit = int(_sage_const_0 )

S4 = SymmetricGroup(_sage_const_4 )
A4 = AlternatingGroup(_sage_const_4 )
S3 = SymmetricGroup(_sage_const_3 )
C = PermutationGroup(['(1,2,3)'])
A = PermutationGroup([(_sage_const_1 , _sage_const_3 )])
q = S3('(1,3)')
groups = [
    S4.subgroup([S4('(1,2,3)')]),
    A4.subgroup([A4('(1,2,3)')]),
    C,
    PermutationGroup(['(1,2,3)'], domain=[_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_4 ]),
    S3.commutator(),
    S3.subgroup([S3('(1,2,3)')]),
    S4.stabilizer(_sage_const_4 ),
    S3,
    S4.stabilizer(_sage_const_2 ),
    A4,
    S4.derived_series()[_sage_const_1 ],
    A,
    S3.subgroup([q]),
    S3.stabilizer(_sage_const_2 ),
]
for G in groups:
    print(''.join('1' if G == H else '.' for H in groups),
          ''.join('1' if G != H else '.' for H in groups))

H, K = groups[:_sage_const_2 ]
print(H == K, K == H, H.order(), K.order())

# Equal ambients, a full subgroup, and nested ambients in both orders.
S = SymmetricGroup(_sage_const_3 )
H = S3.subgroup([q])
print(H == S.subgroup([S('(1,3)')]), H == S3.subgroup([q]))
K = PermutationGroup(S3.gens()).subgroup([q])
print(H == K, K == H)
F = S3.subgroup(S3.gens())
print(F == S3, S3 == F, F != S3, S3 != F)
t = S4('(1,2)')
X = S4.stabilizer(_sage_const_4 ).subgroup([t])
Y = S4.subgroup([t])
Z = S3.subgroup([S3('(1,2)')])
print(X == Y, Y == X, X == Z, Z == X)

# All terms use the original ambient, even after the first commutator.
for G in (A, S3, S4, AlternatingGroup(_sage_const_5 )):
    print(G.commutator().order(), G.is_perfect())
L = S4.derived_series()
for G, H in zip(L, L[_sage_const_1 :]):
    print(G.commutator() == H, H == G.commutator(), H == S4.subgroup(H.gens()))
print(S3.derived_series()[_sage_const_1 ] == C, C == S3.derived_series()[_sage_const_1 ])

# Specialized stabilizers use the same ambient as explicit subgroups.
P = PSL(_sage_const_2 , _sage_const_3 )
for i in (_sage_const_1 , _sage_const_2 ):
    H = P.stabilizer(i)
    K = PermutationGroup(H.gens())
    print(H == K, K == H, H == P.subgroup(H.gens()))

p = A.gen()
r = S4('(1,3)')
print(p == q == r, hash(p) == hash(q) == hash(r), len({p, q, r}), {p: _sage_const_1 }.get(r))