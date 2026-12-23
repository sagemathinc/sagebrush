# Adapted from Computational Mathematics with SageMath (CC BY-SA 4.0).
# Sage 10.10. The name C no longer denotes a matrix space.
C = MatrixSpace(GF(2),2)
C = DisjointUnionEnumeratedSets([Compositions(4),Permutations(3)])
print(C, C.cardinality())
print(C.list())
print(DisjointUnionEnumeratedSets([Compositions(2),Permutations(2)],keepkey=True).list())
