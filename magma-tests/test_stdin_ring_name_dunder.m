// a global beginning with __ names the ring too; not inside a function that shadows it
__ring := PolynomialRing(Rationals()); print __ring.1;
function G(g) __ring := 1; print g; return 0; end function;
z := G(__ring.1);
print __ring.1 + 1;
delete __ring;
__ring_ := PolynomialRing(Rationals()); print __ring_.1; Q := PolynomialRing(Rationals()); print Q.1;
