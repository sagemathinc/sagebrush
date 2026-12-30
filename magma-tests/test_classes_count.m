// The number of conjugacy classes, also where the order Magma lists them in isn't followed, and how a group prints
// once Magma has its classes. The .out is Magma's own output.
count := procedure(G) print #ConjugacyClasses(G), NumberOfClasses(G), Nclasses(G), #G; end procedure;
count(PermutationGroup<101 | (1,2,3,4,5), (1,3,5,2,4)>);
count(Stabilizer(PermutationGroup<6 | (1,2,3), (4,5)>, 4));
count(DerivedSubgroup(DihedralGroup(6)));
count(PermutationGroup<36 | (1,2,3,4,5)(6,7,8,9,10,11,12)(13,14,15,16,17,18,19,20,21,22,23)(24,25,26,27,28,29,30,31,32,33,34,35,36)>);
count(CyclicGroup(6000)); count(Center(DihedralGroup(6)));
count(PermutationGroup<4 | (1,2)(3,4), (1,3)(2,4)>); count(PermutationGroup<9 | (1,2,3), (4,5,6), (7,8)>);
count(PermutationGroup<120 | (1,2,3), (4,5,6), (7,8)>); count(PermutationGroup<5 | >); count(CyclicGroup(12));
print [ NumberOfClasses(Sym(n)) : n in [1..12] ], NumberOfClasses(Sym(60)), #ConjugacyClasses(Sym(12));
C := ConjugacyClasses(Stabilizer(CyclicGroup(4), 1)); print #C, IsEmpty(C), Type(C);
G := PermutationGroup<2 | (1,2)>; print G; m := #G; print G; C := ConjugacyClasses(G); print G; print C;
G := PermutationGroup<2 | (1,2)>; m := NumberOfClasses(G); print G;
G := PermutationGroup<2 | (1,2)>; m := Stabilizer(G, 1); print G;
G := PermutationGroup<2 | (1,2)>; m := DerivedSubgroup(G); print G;
G := PermutationGroup<1 | >; print G; m := #G; print G; C := ConjugacyClasses(G); print G; print C;
G := PermutationGroup<2 | >; C := ConjugacyClasses(G); print G;
G := PermutationGroup<3 | (1,2,3), (1,2)>; print G; C := ConjugacyClasses(G); print G;
G := PermutationGroup<3 | (1,3), (1,2)>; m := #G; print G;
G := PermutationGroup<3 | (1,3)>; C := ConjugacyClasses(G); print G;
G := PermutationGroup<4 | (1,2,3,4)>; m := Nclasses(G); print G;
G := PermutationGroup<4 | (1,2), (3,4)>; print G; m := Nclasses(G); print G;
G := PermutationGroup<4 | (1,2,3,4), (1,2)>; m := NumberOfClasses(G); print m, G;
G := CyclicGroup(2); C := ConjugacyClasses(G); print G;
G := sub<Sym(2) | (1,2)>; C := ConjugacyClasses(G); print G;
