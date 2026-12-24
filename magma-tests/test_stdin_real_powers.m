// x^y for real y: rounded once, in the field of the lower precision
(1/2)^1.5, 1.5^-2.5, 100^0.5, 2^0.1, 7^2.5, 1000^0.3333;
1e-100^0.5, 1.0e-300^1.7, 10.0^-20.5;
1.05^10.5 * 1000, 1000*(1+0.05/12)^(12*2.5);
1.5^(RealField(10)!0.25), (RealField(50)!3)^0.5, (RealField(50)!3)^(RealField(50)!0.3);
(RealField(10)!1.5)^2.0;
x := 2.0; y := 0.5; (x^y)^2, x^-y;
// a negative base, and zero, with an integral real exponent
(-3)^-2.0, (-2.0)^(4/2), (-2.0)^-2.0, (-8)^3.0, (-1)^1e20;
0^1.5, 0.0^0.5, 0^0.0, 0^(RealField(10)!2);
// huge and tiny
10.0^300000.5, 10.0^-300000.5;
0.5^1e10, 1.0^1e30, 1.00000000000000000001^1e20;
// a number and a real meet in the real's field
Max(1, 0.5), Min(1, 0.5), Max(1/2, 0.3), Min(2, 2.5), Max(Max(1, 2.5), 3);
Maximum(2, 1.0), Minimum(3, 7/2), Max(1/2, 1/3), Max(3, RealField(10)!2.5);
Parent(Max(1, 0.5));
Max(RealField(10)!1.5, 2.5);
Norm(-1.5), Norm(2), Norm(-2/3), Norm(RealField(10)!-0.25);
// exact and half-way results, precisions near the largest, and the ends of the range
R := RealField(2); Round((R!9)^(R!(5/2)));
R := RealField(980); (R!4)^(R!(1/2)) eq 2;
0.0009765625^1e9;
0.5^1200000000.0;
2^999800.5 gt 0;
2^999999.75 gt 0;
(1/2)^1.5; 10^-20.5; 0^1.5; (-3)^-2.0; (-2.0)^3.0; (-2.0)^(4/2); 2.0^0.0; 0.0^0.0; 1.5^2.0; 2^0.5; 2.5^(1/3); 1.0^1e50; 1.0000001^1e6; (-1.0)^1e12; (-1.5)^-3.0; 0.0^2;
Max(2, 1.5); Norm(-1.5); 100.0^(1/2); 4^(-1/2); RealField(10)!2^1.5; 2.0^(RealField(10)!0.5); 3^2.0; Type(3^2.0); (2/3)^2.5; 7.0^-1.0;
R := RealField(3); [Round((R!(2*k+1)^2)^(R!1.5)) : k in [4..20]];
R := RealField(2); [Round((R!k^2)^(R!2.5)) : k in [3..11]];
