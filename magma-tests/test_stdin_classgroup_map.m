// ClassGroup's and UnitGroup's maps: a structure a variable holds is named
// ("GrpAb: g", "Set of ideals of O", "RngOrd: O"), the rest written out and
// wrapped where it falls. Read on stdin (a session).
k := NumberField(Polynomial([ -6, 3, 1, 1 ]));
g, m := ClassGroup(k); m;
Type(g), Type(m);
O := MaximalOrder(k); m;
G3, m3 := ClassGroup(QuadraticField(-23)); m3;
_, m4 := ClassGroup(QuadraticField(-23)); m4;
U, u := UnitGroup(k); u;
K := QuadraticField(5); U2, u2 := UnitGroup(K); u2;
O2 := MaximalOrder(K); u2;
_, u3 := UnitGroup(NumberField(Polynomial([ -6, 3, 1, 1 ]))); u3;
