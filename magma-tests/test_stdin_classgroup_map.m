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
// Started late on a line: the map's words flow on; a polynomial broken inside continues four deeper,
// an order of index > 1's polynomial is written where it falls.
for e in [30, 40, 60, 66, 76] do print 10^e, m; print 10^e, u; print 10^e, u2; print 10^e, m4; end for;
k2 := NumberField(Polynomial([-54,0,0,1])); g2, m5 := ClassGroup(k2); U5, u5 := UnitGroup(k2);
m5; u5;
for e in [20, 40, 60, 70, 76] do print 10^e, m5; print 10^e, u5; end for;
