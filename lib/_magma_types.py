"""The types each intrinsic of Magma mode takes, as Magma 2.18-5 answers.

Each was called in Magma with one and with two arguments, two or more values
of each type of TYPES; a combination is missing here when every call was "Bad
argument types" and no signature that Magma prints for the intrinsic fits it.
What Sagebrush answers beyond Magma on purpose is taken too: IdentityMatrix(n),
ZeroMatrix(n) and (m, n), Coefficients(a), Coefficient(a, i), Log(n, a),
Index(F, a) and Position(F, a) for a finite field F and its element a.
lib/_magma.py (_takes) reads this at the first call that has another argument
than an integer.
"""

# (the letters A to Z and a to z, in this order)
TYPES = """
RngIntElt FldRatElt FldReElt FldComElt FldFinElt RngIntResElt RngUPolElt RngMPolElt FldFunRatUElt FldQuadElt
FldNumElt BoolElt MonStgElt SeqEnum SetEnum SetIndx SetMulti Tup List AlgMatElt ModMatRngElt ModMatFldElt
ModTupRngElt ModTupFldElt GrpPermElt GrpPerm RngInt FldRat FldRe FldFin RngIntRes RngUPol RngMPol FldFunRat FldQuad
FldNum FldCyc CrvEll Map
"""

# names | types of one argument | types of the first:types of the second, for two arguments (left out: not checked);
# * is every type of TYPES, . is none
TAKES = """
AbelianGroup|NZl
Abs|ABCDGH
Adjoint Determinant ElementaryDivisors HermiteForm KernelMatrix NullspaceMatrix NumberOfColumns NumberOfRows Saturation SmithForm|TUVWX
Append|.|NRS:*
AssignNames BlockMatrix|N|.
BaseField|bdhijkl
BaseRing CoefficientRing|GTUVWXbfghijkl
Basis|Nabdghijk
Binomial DimensionCuspFormsGamma0 DimensionNewCuspFormsGamma0 DivisorSigma PrimesInInterval|.|A:A
CRT ChineseRemainderTheorem|.|N:N
Ceiling Floor|ABCDGHIJK
Characteristic FieldOfFractions|abcdefghijk
CharacteristicPolynomial|EJKNTUV|E:d JK:abcdefghijk
ClassGroup|abhijkl
ClassNumber|Aabhijkl
Codomain Domain|UVm
Coefficients|EGHl
Coefficient|.|EG:A
Conductor|bikl
CremonaReference TorsionSubgroup|l
CuspidalSubspace Format NewSubspace NewformDecomposition|.
CyclotomicField Factorial Fibonacci Gamma0 IsPrimePower IsProbablePrime Isqrt MoebiusMu NextPrime NthPrime NumberOfDivisors PreviousPrime PrimeDivisors PrimesUpTo QuadraticField RealField SumOfDivisors|A
Decomposition|.|abijkm:A
DefiningPolynomial|bdijkl|d:d
Degree|GHIWXYZabdghijkl|H:AH bcdhijk:bcdhijk
Denominator|ABGHIJKTUVWX
Derivative|GI|AB:H E:T GI:A H:ABH
DiagonalMatrix|N|abcdefghijk:N
DihedralGroup Divisors|A|.
Dimension|gl
DirectSum|NRS|TUVWX:TUVWX m:m
Discriminant|Gabijkl
EchelonForm NullSpace Nullspace Transpose|TUV
EllipticCurve|GMNl|G:G
Eltseq|ABEGJKMNTUVWXYl
Embed|.|d:d
EulerPhi|AN
Evaluate|.|GI:ABCDEFGHIJKT H:NR N:NZ TUVWX:*
Exclude|.|NOQ:*
Explode|NRS
Exp|ABCDGHIJKT
ExtendedGreatestCommonDivisor XGCD Xgcd|N|A:AG BCD:G E:GT G:ABCDEG
Factorisation Factorization|AGHa|G:abcdefghijk
FiniteField GF GaloisField IntegerToString Intseq|A|A:A
FourDescent|GN
FunctionField|GHNabcdefghijkl|abcdefghijk:A
GCD Gcd GreatestCommonDivisor LCM Lcm LeastCommonMultiple|NOPQ|A:AFGH B:GH CD:G E:GT F:AF G:ABCDEG H:ABH
Generators|AZabcdefghijkl
Generator|adef|d:d
GroebnerBasis|NOPQgl
HeckeOperator HeckePolynomial ISA Insert InsertBlock KMatrixSpace Modexp|.|.
HorizontalJoin VerticalJoin|NR|TUVWX:TUVWX
HyperellipticCurve|GNl|ABCDEFHIJKT:G G:ABCDEFGHIJKT
IdentityMatrix|A|abcdefghijk:A
Image Kernel|TUVm
Include|.|NOPQ:* g:H
Index|E|M:M NPS:* Z:Z d:E
IntegerRing Integers RingOfIntegers|Aabhijk
IntegralBasis|bijk
Integral|G
InverseMod Modinv|.|A:AG BCD:G E:GT G:ABCDEG
Inverse|Ym
IsConsistent|.|TUV:NTUVWX WX:TUVWX
IsEmpty|NOPQSl
IsEven IsOdd|AYZ
IsIrreducible|ABCDEFGHIJKTlm
IsIsomorphic|.|G:G NOPQ:NOPQ TUVWX:TUVWX Z:Z h:h ijk:ijk l:l
IsMinusOne IsOne|ABCDEFGHIJKTUVWX
IsPrime|ABCDEFGHIJKTafg
IsPrimitive|EFGJKZ
IsSquare Sqrt|ABCDEFGHIJKT
IsSubfield|.|bijk:ijk d:d
IsSymmetric|HTUVWXZ
IsUnit|ABCDEFGHIJKTUV
IsZero|ABCDEFGHIJKNTUVWXgm
KSpace VectorSpace|g|acefgh:A bijk:Abcdhijk d:Ad
LLL|NTUV
LeadingCoefficient LeadingTerm Monomials Terms|GH
Log|ABCDEGHIJKT|ABCDGHIJK:ABCDGHIJK AE:E
MatrixAlgebra MatrixRing|.|abcefghijk:A d:Ad
Matrix|NTUVWX|A:N abcdefghijk:NTUVWX
Max Maximum|NOPQ|ABC:ABC E:T
MaximalOrder|Gbijk
Min Minimum|ANOPQa|ABC:ABC E:T
MinimalPolynomial|ABEJKTUV|E:d JK:abcdefghijk
Minors|.|TUVWX:A
ModularForms|AN|A:AB N:A
ModularSymbols|AMl|AMNl:A
Multiplicity|.|Q:*
Names Set Zero|NOPQZabcdefghijklm
Newforms|M
Normalise Normalize|FGHITUVWX
Norm|ABCDEGJKWXa|AB:a E:d JK:abcdefghijk
NumberField|GNabijk
Numerator|ABGIJK
Order|AEFNTUVYZl
PartialFractionDecomposition SquarefreePartialFractionDecomposition|I
Pi|c
PolynomialRing|abcdefghijk|abcdefghijk:AN
Position|.|M:M NPS:* d:E
PrimeField|bcdhijk
PrimitiveElement|bdeijk
Quotrem|.|A:AFGH B:GH CD:G E:GT F:AF G:ABCDEG H:ABH
RSpace|.|abcdefghijk:AN
RamificationIndex|a
Random|ANOPQZdel|Aabhijk:A
Rank|TUVWXfghl
RationalFunctionField|abcdefghijk|abcdefghijk:A
Regulator|Nijkl
Remove|.|NS:A
Resultant|.|ABCD:G E:GT G:ABCDEG
Reverse|MNS
RootsInSplittingField|G|.
Roots|G|G:Aabcdefghijk
Root|.|ABCDEFGHIJKT:A
Round|ABCDG
ScalarMatrix|.|A:ABCDEFGHIJKT
Seqint|N|N:A
Seqset SequenceToSet|N
SetToSequence Setseq|OP
Signature|JKabijk
Sign|ABCGHY
Sort|NP|.
SquarefreeFactorization|AGH
StringToInteger|M|M:A
TotalDegree|H
TraceOfFrobenius|l|l:Aad
Truncate|ABC
UnitGroup|Nabdeijk
UnitRank|ijk
Universe|NOPQ
Valuation|G|AB:Aa G:G I:Gf
ZeroMatrix|A|A:A
"""
