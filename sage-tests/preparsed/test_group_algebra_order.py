# Generated from ../test_group_algebra_order.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_9 = Integer(9); _sage_const_2 = Integer(2)# The order of the basis of the group algebra of an abelian permutation group.
for g in [['(1,2,3,4)','(5,6)'], ['(1,2)','(3,4)'], ['(1,2)','(3,4,5)'], ['(1,2)(3,4)','(1,3)(2,4)'], ['(1,2,3)','(4,5,6)'], ['(1,2,3,4)','(5,6,7,8)'], ['(1,2)','(3,4,5,6)'], ['(1,2,3,4)(5,6)','(5,6)'], ['(1,2,3,4,5,6)','(7,8)'], ['(1,2)(3,4,5)','(6,7)'], ['(1,4,2,3)','(5,6)'], ['(1,2,3,4)','(1,3)(2,4)']]:
    A = PermutationGroup(g).algebra(QQ)
    print(list(A.basis())[:_sage_const_9 ], len(A.basis()))
A = PermutationGroup(['(1,2,3,4)','(5,6)']).algebra(QQ); b = A.basis().list()[_sage_const_2 ]
print(b, b**_sage_const_2 , b**_sage_const_2  == A.one(), A.an_element())