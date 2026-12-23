// IsSquare and Sqrt: rational functions over GF(p) (which of the two roots), polynomials of a high degree over GF(p), Q and Z,
// and x ^:= -n of a constant polynomial.
F<t> := FunctionField(GF(2)); IsSquare(t^2); Sqrt(t^2) eq t; IsSquare(t); IsSquare((t+1)^2/(t^2+t+1)^4); Sqrt(t^2/(t+1)^2); IsSquare(F!0); IsSquare(F!1);
G<u> := FunctionField(GF(7)); IsSquare(u^2); IsSquare(4*u^2); IsSquare(2*u^2); IsSquare(3*u^2); IsSquare(u^2/(3*u+1)^2); IsSquare((3*u+2)^2/(u^2+2)^2); IsSquare(G!2); IsSquare(G!4); IsSquare(G!0);
IsSquare(1/(u+1)^2); IsSquare(1/(2*u+1)^2); IsSquare(1/(3*u+1)^2); IsSquare(1/(6*u+1)^2); IsSquare((2*u+1)^2/(3*u+1)^2); IsSquare(u); Sqrt(u^2);
J<j> := FunctionField(GF(11)); IsSquare(j^2); IsSquare(3*j^2); IsSquare(4*j^2); IsSquare(5*j^2); IsSquare(9*j^2); IsSquare(1/(j+3)^2); IsSquare(1/(2*j+3)^2);
P<x> := PolynomialRing(GF(7)); d := 50000; f := x^(2*d)+2*x^d+1; b,r := IsSquare(f); b; r eq x^d+1; r eq -x^d-1;
IsSquare(x^6+2*x^3+1); IsSquare(x^6+2*x^3+2); IsSquare(x^8+x^6); IsSquare(x^8*(x^4+3)^2); IsSquare(x^3+1); IsSquare(x^200+x^3+1);
g := (x^7+3*x+2)^30; b,r := IsSquare(g); b; r eq (x^7+3*x+2)^15; b := IsSquare(g+1); b; b := IsSquare(g*(x+1)); b; b := IsSquare(g+x^3); b;
Q<y> := PolynomialRing(Rationals()); d := 80000; f := y^(2*d)+2*y^d+1; b,r := IsSquare(f); b; r eq y^d+1;
g := (y^3/2 - 5*y + 1/3)^60; b,r := IsSquare(g); b; r eq (y^3/2 - 5*y + 1/3)^30; b := IsSquare(g+1); b; b := IsSquare(g+y); b; b := IsSquare(-g); b; b := IsSquare(2*g); b;
Z<w> := PolynomialRing(Integers()); g := (w^3 - 5*w - 3)^90*w^4; b,r := IsSquare(g); b; r eq w^2*(w^3 - 5*w - 3)^45; b := IsSquare(g + w^100); b; b := IsSquare(4*g); b; b := IsSquare(3*g); b;
g := (-w^65 - 5*w - 3)^2; b,r := IsSquare(g); b; r;
b,r := IsSquare(Z![1 : i in [0..200]]); b; b, r := IsSquare((Z![(-1)^i*i^3 : i in [0..200]])^2); b; r eq Z![(-1)^i*i^3 : i in [0..200]]; 
p := Q!(1/2); p ^:= -(2^10); LeadingCoefficient(p) eq 2^(2^10); p := Q!(-3/2); p ^:= -3; p; p := Q!(2/3); p ^:= -1; p; q := Z!-1; q ^:= -3; q;
IsSquare((x^3-x)^2); IsSquare(4*(3*x^70+x+1)^2); IsSquare(2*(3*x^70+x+1)^2);
