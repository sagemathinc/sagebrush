// Long polynomials over finite fields: products, division, powers, Gcd, Lcm, resultants, composition and derivatives
// whose work was once refused; and what a polynomial is equal to and what goes into its ring. The .out is Magma's own output.
R<x> := PolynomialRing(GF(9)); K := GF(9); a := K.1;
f := x^749+1; g := x^250; print f div g, f mod g, (f div (x^250 + a)), (f mod (x^250 + a));
p := R![1 : i in [1..354]]; Degree(p*p); Coefficient(p*p, 353), Coefficient(p*p, 352), Evaluate(p*p, a);
show := function(h, c) if h eq 0 then return <-1>; end if; return <Degree(h), Evaluate(h, c), LeadingCoefficient(h), [ Coefficient(h, i) : i in [0, 1, Degree(h) div 2, Max(Degree(h) - 1, 0)] ]>; end function;
F := [* <GF(9), GF(9).1>, <GF(16), GF(16).1>, <GF(3^7), GF(3^7).1>, <GF(101^2), GF(101^2).1>, <GF(100000000000000000039), 3>, <GF(7), 3> *];
for t in F do
  K := t[1]; c := K!t[2];
  S<y> := PolynomialRing(K);
  print "over", K;
  u := S![ c^((3*i^2 + i) mod 17) : i in [0..700] ]; v := S![ i mod 5 eq 0 select c^(i mod 11) else 0 : i in [0..200] ] + y^201;
  w := u*v; print "product", show(w, c), show(u*u, c), show(v*u, c) eq show(w, c);
  print "division", show(u div v, c), show(u mod v, c), (u div v)*v + (u mod v) eq u, (w + y^3) div v eq u, (w + y^3) mod v eq y^3;
  print "sparse", (y^200 + c) div (y^3 + 1) eq &+[ (-1)^((197 - i) div 3)*y^i : i in [2..197 by 3] ], (y^2000 + c) mod (y^3 + 1);
  print "power", show(v^5, c), v^5 eq v*v*(v*v*v);
  r := S![ c^(i mod 13) : i in [0..60] ]; s := S![ c^(i^2 mod 7) : i in [0..45] ];
  print "Gcd", Degree(GCD(u, v)), GCD(r*s, r*(s + 1)) eq r/LeadingCoefficient(r), Degree(LCM(r, s)), LCM(r, s) mod s;
  print "resultant", Resultant(r, s), Resultant(s, r*s + 1);
  print "composition", show(Evaluate(r, s), c), Evaluate(r, y^50) eq S![ i mod 50 eq 0 select Coefficient(r, i div 50) else 0 : i in [0..3000] ];
  print "derivatives", show(Derivative(u, 1), c), show(Derivative(u, 2), c), Derivative(v, 3) eq Derivative(Derivative(Derivative(v))), Derivative(u, 1500), Derivative(v, 0) eq v;
end for;
// over GF(7) with more terms than one call of the engine takes
S<y> := PolynomialRing(GF(7)); u := S![ i : i in [1..40000] ]; w := u*u;
print Degree(w), Coefficient(w, 100), Coefficient(w, 39999), Coefficient(w, 60000), Evaluate(w, 3), (w + 5) mod u, (w + 5) div u eq u;
