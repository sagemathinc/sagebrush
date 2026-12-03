// Rational points of an elliptic curve in a sequence, a set and a tuple: on lines of 80, as Magma prints them
E := EllipticCurve([0, 0, 1, -7, 6]);
P := E![-3,0]; Q := E![-1,-4];
[ P, Q ];
[ P, Q, P+Q, 2*P, 3*Q, 5*P, 7*Q ];
< P, 1 >;
[ E!0, P ];
[ [ P ], [ Q, P ] ];
