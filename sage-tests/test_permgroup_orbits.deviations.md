# test_permgroup_orbits: differences from Sage 10.10

Every line of test_permgroup_orbits.out is Sage 10.10's output of this file. Not in it, because the answers differ in the order of the points or in the generators, never in the sets:

- `orbit` and `orbits` give the order that Sage has for a group nothing else has been asked of. In Sage the order can change after a call: for `G = PermutationGroup([(1,2,3,4,5),(1,2)])`, `G.orbit(3)` is (3, 4, 5, 1, 2), but (1, 2, 5, 4, 3) once `G.order()` has been called. Here it is (3, 4, 5, 1, 2) both times.
- Groups for which other generators are listed than in Sage have other orders, and another `an_element()`: `TransitiveGroup(n, k)`, `commutator()`, stabilizers in groups other than the symmetric ones, automorphism groups of graphs. For `TransitiveGroup(6,5)`, `an_element()` is (1,2,5,4,3,6) here and (1,4,3,6,5,2) in Sage.
