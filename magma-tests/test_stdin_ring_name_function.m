// inside a function Magma names the ring by no global: $.1
K<a> := QuadraticField(2);
P := PolynomialRing(Rationals());
f := MinimalPolynomial(a);
function F(g)
    P := 1;
    print g;
    return P;
end function;
print F(f);
print f;
