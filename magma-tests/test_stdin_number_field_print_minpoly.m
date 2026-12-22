// A number field printed after other values stays on their line, and a minimal polynomial is in the session's ring
// over the rationals, as Magma 2.18-5 has them.
K := QuadraticField(5);
L := QuadraticField(5);
print L eq K, K;
print 1, K;
print K, 1;
print "123456789012345678901234567890", K, 2;
// A first term that doesn't fit continues four spaces in, unless the line is already full.
print "123456789012345678901234567890123456", K;
print "1234567890123456789012345678901234567", K;
print "12345678901234567890123456789012345678", K;
// The comma moves with the last word of the field description.
print [* QuadraticField(101), 1 *];
1, K;
K;
P<x> := PolynomialRing(Rationals());
M := NumberField(x^3 - 2);
print 1, M;
print M, 2;
print 1, 2, M;
print "123456789012345678901234567890123456", M, 3;
print "123456789012345678901234567890123456789", M;
print "1234567890123456789012345678901234567890", M;
print "123456789012345678901234567890123456789", M, 2;
print "1234567890123456789012345678901234567890", M, 2;
print "12345678901234567890123456789012345678901", M;
print "1234567890123456789012345678", MaximalOrder(M);
print "12345678901234567890123456789", MaximalOrder(M);
print "123456789012345678901234567890", MaximalOrder(M);
print "1234567890123456789012345678901", MaximalOrder(M);
printf "12345678901234567890123456789 %o\n", MaximalOrder(M);
Q<q> := QuadraticField(5);
MinimalPolynomial(Q.1);
Parent(MinimalPolynomial(Q.1));
MinimalPolynomial(q + 1);
MinimalPolynomial(Q!2);
W<w> := QuadraticField(-3);
MinimalPolynomial(w);
R<y> := PolynomialRing(Rationals());
MinimalPolynomial(w);
MinimalPolynomial(M.1);
MinimalPolynomial(M.1^2 + 1);
print "end";
