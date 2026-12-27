# Generated from ../test_permgroup_labelled_algebra.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_0 = Integer(0); _sage_const_1 = Integer(1); _sage_const_4 = Integer(4); _sage_const_5 = Integer(5); _sage_const_6 = Integer(6)# Sage 10.10. Group algebras of permutation groups on other points than 1..n.
P = PermutationGroup([[('a','c')]], domain=['a','b','c'])
A = P.algebra(QQ)
print(A); print(list(A.basis())); print(A(P.gen())); print(A.gens()); print(A.center().dimension())
print(A("('a','c')"), A([('a','c')]), _sage_const_2 *A.one() - _sage_const_3 *A(P.gen())*A(P.gen()))
G = PermutationGroup([[(_sage_const_0 ,_sage_const_1 ,_sage_const_2 )], [(_sage_const_0 ,_sage_const_1 )]], domain=[_sage_const_0 ,_sage_const_1 ,_sage_const_2 ]); B = G.algebra(QQ)
print(B)
print(sorted(map(str, B.gens())), sorted(map(str, B.basis())), len(B.center_basis()))
print(PermutationGroup([[(_sage_const_4 ,_sage_const_5 ,_sage_const_6 )]], domain=[_sage_const_4 ,_sage_const_5 ,_sage_const_6 ]).algebra(ZZ).an_element())