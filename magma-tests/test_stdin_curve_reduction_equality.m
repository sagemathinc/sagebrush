// curves ChangeRing makes: two singular reductions are two curves (each in a plane of its own); smooth ones of one field and model are equal; curves of two fields or kinds are never equal (false, not an error); Order of an elliptic curve over GF(q) is #E
E := EllipticCurve([0,1]); C := ChangeRing(E, GF(2)); D := ChangeRing(E, GF(2));
print C eq D, #{C,D};
print C;
print Type(C);
E2 := EllipticCurve([1,1]); C2 := ChangeRing(E2, GF(5)); D2 := ChangeRing(E2, GF(5)); print C2 eq D2, #{C2, D2};
F := ChangeRing(E2, GF(5)); print Order(F);
print E2 eq F;
E := EllipticCurve([0,1]); C := ChangeRing(E, GF(2));
E2 := EllipticCurve([1,1]); F := ChangeRing(E2, GF(5)); G := ChangeRing(E2, GF(7)); F25 := ChangeRing(E2, GF(25));
print E2 eq F, F eq E2, F eq G, F eq F25, C eq C, E eq C;
print C eq F;
print E eq E2, E2 eq EllipticCurve([1,1]);
print Order(G), #G, Order(F25), #F25;
S := {ChangeRing(EllipticCurve([0,1]), GF(2)) : i in [1..3]}; print #S;
C := ChangeRing(EllipticCurve([0,1]), GF(2)); print #{C, C}, C in {C}, C ne C;
