// CyclicGroup of the category GrpPerm, as CyclicGroup(n)
G := CyclicGroup(GrpPerm, 5); G;
H := CyclicGroup(5); print G eq H, #G;
CyclicGroup(GrpPerm, 0);
CyclicGroup(GrpPerm, 3);
CyclicGroup(SeqEnum, 4);
// DihedralGroup of the category GrpPerm, as DihedralGroup(n)
D := DihedralGroup(GrpPerm, 12); print D eq DihedralGroup(12), #D;
DihedralGroup(GrpPerm, 0);
DihedralGroup(GrpPermElt, 4);
DihedralGroup(GrpPerm, 5/2);
DihedralGroup(GrpPC, 5/2);
DihedralGroup(GrpFP, [4]);
