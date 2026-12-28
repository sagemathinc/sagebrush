R<t>:=PolynomialRing(GF(2)); K<b>:=ext<GF(2)|t^2+t+1>;
C:=EllipticCurve([K|1,0,0,0,1]); Points(C,1); Points(C);
C:=EllipticCurve([K|0,0,1,0,0]); Points(C);
C:=EllipticCurve([K|1,0,0,0,b]); Points(C);
C:=EllipticCurve([K|1,b,0,0,b+1]); Points(C);
C:=EllipticCurve([K|b,0,1,b+1,b]); Points(C);
[x : x in K];
PrimitiveElement(K);
