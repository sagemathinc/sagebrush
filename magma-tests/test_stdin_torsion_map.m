// TorsionSubgroup: printed, its first value used and assigned on its own (its map, the second value, is not modelled)
E := EllipticCurve([0, 0, 0, -9217, 300985]);
TorsionSubgroup(E);
T := TorsionSubgroup(E);
T;
print #TorsionSubgroup(EllipticCurve([0, 0, 0, -1, 0]));
T, _ := TorsionSubgroup(EllipticCurve([0, 0, 0, -1, 0])); print #T;
print "END";
