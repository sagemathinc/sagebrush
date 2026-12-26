# Sage 10.10. Group algebras of permutation groups on other points than 1..n.
P = PermutationGroup([[('a','c')]], domain=['a','b','c'])
A = P.algebra(QQ)
print(A); print(list(A.basis())); print(A(P.gen())); print(A.gens()); print(A.center().dimension())
print(A("('a','c')"), A([('a','c')]), 2*A.one() - 3*A(P.gen())*A(P.gen()))
G = PermutationGroup([[(0,1,2)], [(0,1)]], domain=[0,1,2]); B = G.algebra(QQ)
print(B)
print(sorted(map(str, B.gens())), sorted(map(str, B.basis())), len(B.center_basis()))
print(PermutationGroup([[(4,5,6)]], domain=[4,5,6]).algebra(ZZ).an_element())
