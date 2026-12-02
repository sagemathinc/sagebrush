// B207. Values recorded with Magma 2.18-5 on both sides of each old cap.
P<x> := PolynomialRing(GF(7));
for d in [999, 1000, 1001] do
    F, u := Factorization(3*x^d);
    print #F, F[1][1] eq x, F[1][2], u;
end for;
print #Factorization(x^1001 + x + 1);
Q<y> := PolynomialRing(GF(9));
for d in [62, 63, 64] do
    F := Factorization(y^d);
    print #F, F[1][1] eq y, F[1][2];
end for;
print #Factorization(y^63 + y + 1);
for k in [19, 20, 21] do
    K<a> := GF(2^k);
    R<z> := PolynomialRing(K);
    F := Factorization(z*(z + 1));
    print k, #F, F[1][1] eq z, F[2][1] eq z + 1;
    if k le 20 then
        // (above 2^20 elements Magma's order isn't by generator powers:
        // Sagebrush refuses an order it would decide)
        f := (z + a^9000)*(z + a)*(z + 1);
        F := Factorization(f);
        print #F, F[1][1] eq z + 1, F[2][1] eq z + a, F[3][1] eq z + a^9000;
        S := Roots(f);
        print #S, S[1][1] eq 1, S[2][1] eq a, S[3][1] eq a^9000;
        T := RootsInSplittingField(f);
        print T eq S;
    end if;
end for;
for d in [999, 1000, 1001] do
    print d, Degree(GCD(x^d, x^1000));
end for;
print Degree(GCD(x^1001, x^500 + x^499 + 1));
f := x^500 + x + 1;
print Degree(GCD([f : i in [1..60]]));
for d in [65535, 65536, 65537] do
    f := x^d;
    print d, Degree(f), Degree(GCD(f, x)), Degree(Evaluate(f, x));
end for;
print Degree(Evaluate(x^129, x^509));
