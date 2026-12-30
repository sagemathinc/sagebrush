// The conjugacy classes of cyclic permutation groups: rewritten from public sources: Magma 2.18's
// printed answers; D. S. Dummit and R. M. Foote, Abstract Algebra, 3rd ed., sections 2.3 and 4.3; D. F. Holt,
// Handbook of Computational Group Theory, section 4.4.2. The .out is Magma's own output.
G := PermutationGroup< 6 | (1,2,3), (4,5) >; ConjugacyClasses(G); G;
H := PermutationGroup< 3 | >; ConjugacyClasses(H);
K := sub< Sym(4) | (1,2), (1,2,3,4) >; ConjugacyClasses(K);
reps := function(G) return [ c[3] : c in ConjugacyClasses(G) ]; end function;
print "trivial", reps(PermutationGroup< 1 | >), reps(PermutationGroup< 5 | Sym(5)!1 >);
print "order 2", reps(PermutationGroup< 5 | (2,4)(3,5) >), reps(CyclicGroup(2));
print "order 3 on 3 points", reps(PermutationGroup< 3 | (1,3,2) >), reps(Alt(3));
print "order 3 on 4 points", reps(PermutationGroup< 4 | (1,3,2) >), reps(PermutationGroup< 4 | (2,3,4) >);
print "one cycle", reps(CyclicGroup(12));
print "another generator", reps(PermutationGroup< 8 | (1,4,7,2,5,8,3,6) >);
print "moved points", reps(PermutationGroup< 9 | (9,4,2)(7,3) >);
print "coprime", reps(PermutationGroup< 9 | (1,2,3,4), (5,6,7) >), reps(PermutationGroup< 9 | (5,6,7), (1,2,3,4) >);
c := CyclicGroup(12).1;
print "powers 9, 4", reps(sub< Sym(12) | c^9, c^4 >);
print "powers 10, 3", reps(sub< Sym(12) | c^10, c^3 >);
print "powers 6, 9, 4", reps(sub< Sym(12) | c^6, c^9, c^4 >);
print "powers 9, 1", reps(sub< Sym(12) | c^9, c >);
print "powers 8, 5, 3", reps(sub< Sym(12) | c^8, c^5, c^3 >);
a := Sym(10)!(1,2)(3,4,5)(6,7,8,9,10);
print "three orbits, 24, 23", reps(sub< Sym(10) | a^24, a^23 >);
print "three orbits, 6, 20, 25", reps(sub< Sym(10) | a^6, a^20, a^25 >);
print "three orbits, 21, 10, 28", reps(sub< Sym(10) | a^21, a^10, a^28 >);
b := Sym(12)!(1,2,3,4)(5,6,7)(8,9,10,11,12);
print "sizes 4, 3, 5: 9, 35", [ [1^x, 5^x, 8^x] : x in reps(sub< Sym(12) | b^9, b^35 >) ];
print "sizes 4, 3, 5: 26, 41, 44, 8", [ [1^x, 5^x, 8^x] : x in reps(sub< Sym(12) | b^26, b^41, b^44, b^8 >) ];
print "sizes 4, 3, 5: 45, 16, 4", [ [1^x, 5^x, 8^x] : x in reps(sub< Sym(12) | b^45, b^16, b^4 >) ];
print "sizes 4, 3, 5: 38, 47, 18", [ [1^x, 5^x, 8^x] : x in reps(sub< Sym(12) | b^38, b^47, b^18 >) ];
d := Sym(10)!(1,2,3,4)(5,6,7,8,9,10);
print "overlap, 9, 11", reps(sub< Sym(10) | d^9, d^11 >);
print "overlap, 9, 1", reps(sub< Sym(10) | d^9, d >);
print "overlap, 9, 3, 7", reps(sub< Sym(10) | d^9, d^3, d^7 >);
print "product", reps(DirectProduct(CyclicGroup(4), CyclicGroup(3)));
print "each cyclic subgroup of C36", [ [ 1^x : x in reps(sub< Sym(36) | CyclicGroup(36).1^k >) ] : k in [1..36] ];
print "degree above 100", [ 5^x : x in reps(PermutationGroup< 120 | (5,17,101,3,44,9) >) ];
print "orders", [ c[1] : c in ConjugacyClasses(CyclicGroup(30)) ], &+[ c[2] : c in ConjugacyClasses(CyclicGroup(30)) ];
