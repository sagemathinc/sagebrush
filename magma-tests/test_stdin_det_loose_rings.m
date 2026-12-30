// Determinants of matrices whose ring the Sage layer doesn't record (residue rings, rational function fields)
Determinant(Matrix(2,2,[Integers(6)|2,1,3,5]));
Determinant(Matrix(3,3,[Integers(10)|1,2,3,4,5,6,7,8,1]));
Determinant(Matrix(2,2,[Integers(7)|2,1,3,5]));
Determinant(Matrix(2,2,[Integers(2^70)|3,1,1,3]));
R<t> := RationalFunctionField(Rationals()); Determinant(Matrix(2,2,[R|1/t,1,1,t^2]));
S<s> := FunctionField(Rationals()); Determinant(Matrix(2,2,[S|1/s,1,1,s]));
Determinant(Matrix(2,2,[RealField(20)|1.5,1,1,2]));
P<m,n> := PolynomialRing(Rationals(), 2); Determinant(Matrix(1,1,[P|m])); Determinant(Matrix(1,1,[P|m*n + 1]));
