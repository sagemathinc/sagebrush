// Magma's Bad argument types where its signatures don't fit: a category, a label with three arguments, a base that isn't a ring, RSpace of a field or modular symbols, CyclicGroup of a category it has none for
CyclicGroup(GrpPermElt, 4);
CyclicGroup(SeqEnum, 4);
ModularSymbols(GrpPerm);
Newforms(GrpPerm);
ModularSymbols("37B", 1, 1);
PolynomialRing(42, 1, "grevlex");
PolynomialRing(Rationals(), 1, GrpPerm);
RSpace(GF(4), GF(2));
RSpace(ModularSymbols(11));
PolynomialRing([1,2], 2, "grevlex");
PolynomialRing(CyclicGroup(3), 2, "grevlex");
PolynomialRing(GF(5)!2, 2, "grevlex");
K := QuadraticField(5); PolynomialRing(K, 5/2, "grevlex");
