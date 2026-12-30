// ConjugacyClasses of permutation groups other than Sym(n): trivial and cyclic groups
print #ConjugacyClasses(Alt(1)), #ConjugacyClasses(Alt(2));
ConjugacyClasses(Alt(2));
A := Alt(2); ConjugacyClasses(A);
for n in [1..12] do print n, #ConjugacyClasses(CyclicGroup(n)); end for;
ConjugacyClasses(CyclicGroup(6));
G := CyclicGroup(4); ConjugacyClasses(G);
H := PermutationGroup<5|(1,2,3,4,5)>; C := ConjugacyClasses(H); C;
print C[3][3] in H;
for n in [1..6] do print n, #ConjugacyClasses(Sym(n)); end for;
print #ConjugacyClasses(DihedralGroup(3));
// Append keeps a tuple a tuple
print Type(Append(<1>, 2)), Append(<1>, 2);
t := <1>; Append(~t, 2); print Type(t), t;
u := Append(<1, "a">, [3]); print u, Type(u);
print Append(<>, 5);
v := <1/2>; Append(~v, GF(5)!3); print v;
w := <1>; w2 := w; Append(~w, 7); print w, w2;
print #Append(<1, 2>, <3>);
s := [1]; Append(~s, 2); print s;
// meet, diff and sdiff of indexed sets: in an enumerated set's order; join keeps the operands' order
A := {@ 5, 2, 9, 1, 7 @}; B := {@ 9, 3, 1, 8 @};
print A diff B; print A diff {@ @}; print {@ 2, 1 @} diff {@ @};
print A sdiff B; print B sdiff A; print A sdiff {@ @};
print A meet B; print B meet A; print A meet A;
print A join B; print B join A;
print {@ 3, 1, 2 @} diff {@ 2 @};
print {@ 3/2, 1, -4 @} meet {@ -4, 1 @};
print {@ x : x in [10..1 by -1] @} diff {@ 3 @};
U := {@ 2, 1 @} diff {@ @}; print Index(U, 1), U[1];
U := {@ 2, 1 @} sdiff {@ @}; print Index(U, 1);
U := {@ 2, 1 @} meet {@ 1, 2 @}; print Index(U, 1);
// an indexed set first and an enumerated set second: an indexed set
I := {@ 3, 1, 2 @}; E := { 2, 5 };
print I join E, E join I;
print I meet E, E meet I;
print I diff E, E diff I;
print I sdiff E, E sdiff I;
print Type(I diff E), Type(E diff I);
S := {@ 4, 2, 3 @}; S diff:= {@ 3 @}; print S;
// a group equal to Sym(n), or cyclic, whatever its generators
G := PermutationGroup<4 | (1,2,3,4),(1,2)>; print #ConjugacyClasses(G); ConjugacyClasses(G);
H := PermutationGroup<3 | (1,2),(1,2,3)>; ConjugacyClasses(H);
K := PermutationGroup<5 | (1,5,4,3,2)>; ConjugacyClasses(K);
L := PermutationGroup<5 | (1,2,3,4,5), (1,3,5,2,4)>; ConjugacyClasses(L);
N := PermutationGroup<6 | (1,2,3,4,5,6)^5>; ConjugacyClasses(N);
P := PermutationGroup<7 | (1,2,3)(4,5,6,7)>; print #ConjugacyClasses(P), [c[3] : c in ConjugacyClasses(P)];
// indexed sets of vectors or of groups: their sizes (Magma's order of them is its own)
V := VectorSpace(Rationals(),2); I := {@ V![1,0], V![0,1] @};
print #(I diff {@ @}), #(I meet I), #(I sdiff {@ @});
S := {@ Sym(4), Sym(3) @}; print #(S diff {@ @}), #(S meet S), #(S sdiff {@ @});
