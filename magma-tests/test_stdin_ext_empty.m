// ext< F | >: the polynomial ring over F, as Magma makes it
A := ext<Rationals()|>; A;
B := PolynomialRing(Rationals()); print A eq B;
x := ext<Rationals()|>.1; x;
kt := ext<GF(5)|>; kt;
C := ext<Integers()|>; C;
P<t> := ext<GF(7)|>; t^2 + 1;
