# The order of the basis of the group algebra of an abelian permutation group.
# (this group first: an equal one below, with other generators, may share its algebra)
A = PermutationGroup(['(1,2,3,4)','(5,6)']).algebra(QQ); b = A.basis().list()[2]
print(b, b^2, b^2 == A.one(), A.an_element())
for g in [['(1,2,3,4)','(5,6)'], ['(1,2)','(3,4)'], ['(1,2)','(3,4,5)'], ['(1,2)(3,4)','(1,3)(2,4)'], ['(1,2,3)','(4,5,6)'], ['(1,2,3,4)','(5,6,7,8)'], ['(1,2)','(3,4,5,6)'], ['(1,2,3,4)(5,6)','(5,6)'], ['(1,2,3,4,5,6)','(7,8)'], ['(1,2)(3,4,5)','(6,7)'], ['(1,4,2,3)','(5,6)'], ['(1,2,3,4)','(1,3)(2,4)']]:
    A = PermutationGroup(g).algebra(QQ)
    print(list(A.basis())[:9], len(A.basis()))
