"""The Magma front end's intrinsics for search: every intrinsic Magma code
can call in Sagebrush's Magma mode (lib/_magma.py), with a signature made
from Sagebrush's own function and a one-line summary written for
Sagebrush, as JSON entries in the form of lib/_pyjs_docsearch.py's index.

    sagebrush -m _magma_docsearch --index    (web/build.ts: docs-index-magma.json)
    sagebrush --search "class group" --mode magma

No text here comes from Magma's documentation: the names are the
intrinsics' names, and the summaries, areas and examples are Sagebrush's
own.  Every name lib/_magma.py binds is either in TABLE, with an example in
EXAMPLES, or in INTERNAL (test/docsearch checks it), so a new intrinsic
needs a summary and an example to be found.
"""

import json as _json
import sys as _sys

# name -> (areas, summary), written for Sagebrush
TABLE = {
    "WeightDistribution": (["codes"], "The weights occurring in a linear code paired with their multiplicities."),
    "HammingCode": (["codes"], "The Hamming code of order r over the finite field F."),
    "DerivedGroup": (["structures"], "The commutator subgroup of a permutation group, also called DerivedSubgroup."),
    "BadPrimes": (["elliptic curves"], "The primes dividing the minimal discriminant of an elliptic curve over the rationals."),
    "MinimalModel": (["elliptic curves"], "The reduced global minimal model of an elliptic curve over the rationals. Only the curve is available."),
    "PowerSeriesRing": (["power and Laurent series"], "Power series in a named variable, optionally truncated at absolute precision prec."),
    "LaurentSeriesRing": (["power and Laurent series"], "Laurent series in a named variable, allowing negative exponents."),
    "O": (["power and Laurent series"], "The series error term starting at the indicated power of the variable."),
    "Precision": (["power and Laurent series"], "A power series element is an invalid argument to Precision in Magma 2.18-5."),
    "ComplexField": (["rationals and reals"], "Complex numbers at a given decimal precision, initially 30 digits."),
    "Real": (["rationals and reals"], "The real component at the precision of the complex field."),
    "Imaginary": (["rationals and reals"], "The imaginary component at the precision of the complex field."),
    "SetDefaultRealField": (["rationals and reals"], "Set the field used by RealField() in the current session."),
    "Vector": (["matrices"], "A row vector over the integers, rationals or a specified finite field. Multiply by a matrix on the right."),
    "Solution": (["matrices", "integers"], "The vector v with v * A = w, for a matrix A and a vector w; or the least x >= 0 that solves a congruence a*x = b modulo m, or several at once."),
    "VectorSpace": (["matrices"], "The full vector space of degree n over a finite field or the rationals. V.i is its i-th unit vector."),
    "KMatrixSpace": (["matrices"], "The full space of m by n matrices over a finite field, of dimension m*n."),
    "KSpace": (["matrices"], "The full vector space of degree n over a finite field or the rationals (the same as VectorSpace)."),
    "RSpace": (["matrices"], "The full space of row vectors of degree n over the integers (or over the rationals)."),
    "Generators": (["matrices", "number fields"], "The unit vectors of a full vector space or the generators of a prime ideal in its order."),
    "Zero": (["structures"], "The zero of the integers, the rationals or a full vector space."),
    "IdentityMatrix": (["matrices"], "The identity matrix of degree n over R. Without R the entries are integers."),
    "ZeroMatrix": (["matrices"], "The m by n zero matrix over R. Without R the entries are integers."),
    "ScalarMatrix": (["matrices"], "The n by n matrix with c on the diagonal and zeros elsewhere. An optional first argument gives the ring."),
    "DiagonalMatrix": (["matrices"], "The square matrix with entries of Q down the diagonal, over R or the universe of Q if R is omitted."),
    "HorizontalJoin": (["matrices"], "Place B to the right of A. Both matrices must have the same number of rows."),
    "VerticalJoin": (["matrices"], "Place B below A. Both matrices must have the same number of columns."),
    "DirectSum": (["matrices"], "The matrix with A and B as diagonal blocks and zeros elsewhere."),
    "InsertBlock": (["matrices"], "A copy of A with B written into it starting at row i, column j."),
    "BlockMatrix": (["matrices"], "Assemble the matrices of Q into m rows and n columns of blocks, in row order."),
    "MatrixRing": (["matrices"], "The full algebra of n by n matrices over R. Coercing a scalar gives a scalar matrix."),
    "MatrixAlgebra": (["matrices"], "The full algebra of n by n matrices over R, also called MatrixRing."),
    "IsSymmetric": (["matrices"], "Whether A equals its transpose."),
    "Minors": (["matrices"], "The determinants of square submatrices of order k, the last columns first, and for the same columns the last rows first."),
    "Adjoint": (["matrices"], "The transpose of the cofactor matrix of a square matrix A."),
    "IsConsistent": (["matrices"], "Whether X * A = B has a solution. A unique solution and the left kernel of A are also returned."),
    "Submatrix": (["matrices"], "A block of a matrix, by its top left entry and its size."),
    "Subsets": (["sequences and sets"], "The set of the subsets of a set, or of those of a given size."),
    "Sym": (["structures"], "The symmetric group on 1 .. n, whose elements are permutations."),
    "DihedralGroup": (["structures"], "The dihedral group of order 2n as permutations of 1 .. n."),
    "AbelianGroup": (["structures"], "The direct sum of cyclic groups of the given orders, with generators in that order."),
    "Alt": (["structures"], "The alternating group on 1 .. n, with Magma's generators."),
    "CyclicGroup": (["structures"], "The cyclic group of order n as permutations of 1 .. n, generated by (1, 2, ..., n)."),
    "Orbits": (["structures"], "The orbits of a permutation group on its points, smallest first."),
    "Orbit": (["structures"], "The orbit of a point under a permutation group."),
    "Stabilizer": (["structures"], "The subgroup of a permutation group that fixes a point, each point of a sequence, or a set of points as a whole."),
    "Stabiliser": (["structures"], "Stabilizer's other spelling: the subgroup that fixes a point, each point of a sequence, or a set as a whole."),
    "IsTransitive": (["structures"], "Whether a permutation group is transitive on its points."),
    "IsAbelian": (["structures"], "Whether a permutation group or an abelian group is abelian."),
    "IsSolvable": (["structures"], "Whether a permutation group is solvable."),
    "AlternatingGroup": (["structures"], "The alternating group on 1, ..., n; the same as Alt."),
    "CycleStructure": (["structures"], "The lengths of a permutation's cycles, each with how many there are, the longest first."),
    "CycleDecomposition": (["structures"], "The cycles of a permutation, fixed points too, each from its least point."),
    "Cycle": (["structures"], "The cycle of a permutation that the point i is in, starting from i."),
    "Fix": (["structures"], "The points that a permutation, or every element of a permutation group, fixes."),
    "Exponent": (["structures"], "The least common multiple of the orders of the elements of a permutation group."),
    "FactoredOrder": (["structures"], "The order of a permutation group, factored."),
    "IsNilpotent": (["structures"], "Whether a permutation group is nilpotent."),
    "Rep": (["structures"], "An element of a permutation group: the identity."),
    "Representative": (["structures"], "An element of a permutation group, as Rep."),
    "GSet": (["structures"], "The points on which a permutation group acts."),
    "GeneratorsSequence": (["structures"], "The generators of a permutation group as a sequence."),
    "NumberOfGenerators": (["structures"], "The number of generators of a permutation group; the same as Ngens."),
    "IsCyclic": (["structures"], "Whether a permutation group is cyclic."),
    "IsSimple": (["structures"], "Whether a permutation group is simple: its only normal subgroups are itself and the trivial group."),
    "IsPerfect": (["structures"], "Whether a permutation group is its own derived subgroup."),
    "IsSoluble": (["structures"], "Whether a permutation group is soluble; the same as IsSolvable."),
    "IsTrivial": (["structures"], "Whether a permutation group has only one element."),
    "IsElementaryAbelian": (["structures"], "Whether a permutation group is a product of one or more cyclic groups of the same prime order."),
    "IsAlternating": (["structures"], "Whether a permutation group of degree n > 2 is the alternating group on its n points."),
    "IsAltsym": (["structures"], "Whether a permutation group contains the alternating group on its points."),
    "IsRegular": (["structures"], "Whether a permutation group is transitive and only the identity fixes a point."),
    "IsSemiregular": (["structures"], "Whether only the identity of a permutation group fixes a point."),
    "Transitivity": (["structures"], "The greatest k for which a permutation group is k-transitive; 0 if it isn't transitive."),
    "IsNormal": (["structures"], "Whether H, a subgroup of the permutation group G, is normal in G."),
    "NormalClosure": (["structures"], "The least normal subgroup of the permutation group G with H in it."),
    "Core": (["structures"], "The largest normal subgroup of the permutation group G that is in H."),
    "CommutatorSubgroup": (["structures"], "The subgroup generated by the commutators of elements of H and K, or of G and G for one group."),
    "DerivedSeries": (["structures"], "A permutation group, its derived subgroup, that one's derived subgroup, and so on until it no longer changes."),
    "DerivedLength": (["structures"], "The number of steps in the derived series of a permutation group."),
    "LowerCentralSeries": (["structures"], "The lower central series of a permutation group: G, [G, G], [[G, G], G], and so on."),
    "ChiefSeries": (["structures"], "A chief series of a permutation group: normal subgroups from G down to 1 with no normal subgroup of G between two neighbours."),
    "CompositionSeries": (["structures"], "A composition series of a permutation group, from G down to 1: each is normal in the one before, with a simple quotient."),
    "FittingSubgroup": (["structures"], "The largest nilpotent normal subgroup of a permutation group."),
    "FrattiniSubgroup": (["structures"], "The intersection of the maximal subgroups of a permutation group."),
    "MinimalNormalSubgroups": (["structures"], "The minimal normal subgroups of a permutation group."),
    "pCore": (["structures"], "The largest normal p-subgroup of a permutation group, p a prime."),
    "Radical": (["structures"], "The largest soluble normal subgroup of a permutation group; the same as SolubleRadical."),
    "Socle": (["structures"], "The subgroup generated by the minimal normal subgroups of a permutation group."),
    "SolubleRadical": (["structures"], "The largest soluble normal subgroup of a permutation group."),
    "SolvableRadical": (["structures"], "The largest soluble normal subgroup of a permutation group; the same as SolubleRadical."),
    "Sylow": (["structures"], "A Sylow p-subgroup of a permutation group; the same as SylowSubgroup."),
    "UpperCentralSeries": (["structures"], "The upper central series of a permutation group, from 1 up: each is the center modulo the one before."),
    "NilpotencyClass": (["structures"], "The nilpotency class of a permutation group; -1 if it isn't nilpotent."),
    "SolubleResidual": (["structures"], "The least normal subgroup of a permutation group with a soluble quotient: the last term of the derived series."),
    "Centre": (["structures"], "The center of a permutation group; the same as Center."),
    "Transversal": (["structures"], "One element of each right coset of H in G, and the map from G to them."),
    "RightTransversal": (["structures"], "One element of each right coset of H in G, and the map from G to them; the same as Transversal."),
    "CosetAction": (["structures"], "The map to the action of the permutation group G on the cosets of H, its image and its kernel."),
    "CosetImage": (["structures"], "The image of the action of the permutation group G on the cosets of H."),
    "CosetKernel": (["structures"], "The kernel of the action of the permutation group G on the cosets of H; the same as Core."),
    "WreathProduct": (["structures"], "The wreath product of two permutation groups: H permutes copies of G, one for each point of H."),
    "CharacterTable": (["permutation groups"], "The ordinary character table of a permutation group. The order is Sagebrush's own: rows by increasing degree, the trivial character first; columns as ConjugacyClasses lists the classes, and where it only counts them, by the order of their elements, then by length. x(g) is the value of the character x at g."),
    "InnerProduct": (["permutation groups"], "The inner product of two characters of the same group. Use a power or product for a tensor character."),
    "GL": (["structures"], "The general linear group: all invertible n by n matrices over GF(q), or over a finite field given."),
    "GeneralLinearGroup": (["structures"], "The general linear group of n by n matrices over GF(q), or over a finite field given; the same as GL."),
    "SL": (["structures"], "The special linear group: the n by n matrices of determinant 1 over GF(q), or over a finite field given."),
    "SpecialLinearGroup": (["structures"], "The special linear group of n by n matrices over GF(q), or over a finite field given; the same as SL."),
    "DerivedSubgroup": (["structures"], "The commutator subgroup of a permutation group."),
    "SymmetricGroup": (["structures"], "The symmetric group on 1 .. n, also written Sym(n)."),
    "SylowSubgroup": (["structures"], "A subgroup of order the largest power of the prime p dividing the group order."),
    "Normalizer": (["structures"], "The elements of G that conjugate its subgroup H to itself."),
    "Center": (["structures"], "The subgroup of elements commuting with every element of G."),
    "DirectProduct": (["structures"], "The direct product of two permutation groups acting on disjoint sets of points."),
    "NormalSubgroups": (["structures"], "The normal subgroups of G, as records with their orders."),
    "Subgroups": (["structures"], "The subgroups of G up to conjugacy, for counting with #."),
    "Ngens": (["structures"], "The number of generators of a permutation group or an abelian group."),
    "ConjugacyClasses": (["structures"], "The conjugacy classes of a permutation group: tuples <order, length, representative>, printed as a table."),
    "Classes": (["structures"], "The conjugacy classes of a permutation group: ConjugacyClasses."),
    "NumberOfClasses": (["structures"], "The number of conjugacy classes of a permutation group."),
    "Nclasses": (["structures"], "The number of conjugacy classes of a permutation group: NumberOfClasses."),
    "IsIsomorphic": (["structures"], "Whether two quadratic fields, or the symmetric and dihedral groups, are isomorphic (the isomorphism itself is not given)."),
    "Identity": (["structures"], "The identity element of a group."),
    # structures and types
    "Integers": (["structures"], "The ring of integers; Integers(m), the integers modulo m; Integers(K), a number field's maximal order."),
    "IntegerRing": (["structures"], "The ring of integers (the same as Integers())."),
    "Rationals": (["structures", "rationals and reals"], "The field of rational numbers."),
    "RationalField": (["structures", "rationals and reals"], "The field of rational numbers (the same as Rationals())."),
    "RealField": (["rationals and reals"], "The real numbers at the requested precision or the session default (initially 30 digits)."),
    "Parent": (["structures"], "The structure an object belongs to."),
    "Type": (["structures"], "The category of an object, such as RngIntElt or SeqEnum."),
    "ISA": (["structures"], "Whether one type is also another, as a square matrix (AlgMatElt) is a matrix (MtrxS)."),
    "AssignNames": (["structures"], "Gives names to the generators of a structure, for printing."),
    # integers
    "IsPrime": (["integers"], "Whether an integer is prime."),
    "IsProbablePrime": (["integers"], "Whether an integer passes probable-prime tests."),
    "NextPrime": (["integers"], "The least prime greater than n."),
    "PreviousPrime": (["integers"], "The greatest prime less than n."),
    "PrimesUpTo": (["integers"], "The primes up to n, as a sequence."),
    "PrimesInInterval": (["integers"], "The primes in an interval [a, b]."),
    "NthPrime": (["integers"], "The n-th prime number, counting 2 as the first."),
    "PrimeDivisors": (["integers"], "The distinct primes dividing n, in increasing order."),
    "Divisors": (["integers"], "The positive divisors of n, in increasing order."),
    "NumberOfDivisors": (["integers"], "The number of positive divisors of n."),
    "SumOfDivisors": (["integers"], "The sum of the positive divisors of n."),
    "DivisorSigma": (["integers"], "The sum of the k-th powers of the divisors of n."),
    "EulerPhi": (["integers"], "Euler's totient function: the number of units modulo n."),
    "MoebiusMu": (["integers"], "The Moebius function of n."),
    "IsPrimePower": (["integers"], "Whether n is a prime power (and the prime and exponent)."),
    "Factorization": (["integers", "polynomials"], "The factorization of an integer or a polynomial, as a sequence of <factor, exponent> pairs."),
    "Factorisation": (["integers", "polynomials"], "The same as Factorization."),
    "Gcd": (["integers", "polynomials"], "The greatest common divisor of integers or polynomials."),
    "GCD": (["integers", "polynomials"], "The greatest common divisor of two integers or polynomials, or of a sequence of them: the same as Gcd."),
    "GreatestCommonDivisor": (["integers", "polynomials"], "The greatest common divisor of two integers or polynomials, or of a sequence of them: the same as Gcd."),
    "Lcm": (["integers"], "The least common multiple of integers."),
    "LCM": (["integers"], "The least common multiple of two integers or of a sequence of them: the same as Lcm."),
    "LeastCommonMultiple": (["integers"], "The least common multiple of two integers or of a sequence of them: the same as Lcm."),
    "Xgcd": (["integers"], "The gcd g of a and b with x and y such that a*x + b*y = g."),
    "XGCD": (["integers"], "The gcd g of a and b with s and t such that s*a + t*b = g: the same as Xgcd."),
    "ExtendedGreatestCommonDivisor": (["integers"], "The gcd g of a and b with s and t such that s*a + t*b = g: the same as Xgcd."),
    "Quotrem": (["integers"], "The quotient and remainder of integer division."),
    "Modexp": (["integers"], "a^k reduced modulo m, computed without forming a^k itself."),
    "Modinv": (["integers"], "The inverse of a modulo m."),
    "InverseMod": (["integers"], "The same as Modinv."),
    "Binomial": (["integers"], "The binomial coefficient n choose k."),
    "Factorial": (["integers"], "The factorial n! = 1 * 2 * ... * n of a non-negative integer n."),
    "Fibonacci": (["integers"], "The n-th Fibonacci number."),
    "IsSquare": (["integers", "rationals and reals", "polynomials"], "Whether a number, a polynomial or a rational function is a square (and a square root)."),
    "Isqrt": (["integers"], "The integer part of the square root of n."),
    "IsEven": (["integers"], "Whether an integer is even."),
    "IsOdd": (["integers"], "Whether an integer is odd."),
    "Valuation": (["integers", "power and Laurent series"], "The exponent of the prime p in n, or the least exponent with a nonzero coefficient in a series."),
    "Intseq": (["integers"], "The digits of n in a base (10 by default), least significant first."),
    "Seqint": (["integers"], "The integer with given digits in a base (the inverse of Intseq)."),
    "ChineseRemainderTheorem": (["integers"], "The integer congruent to given residues modulo given moduli."),
    "CRT": (["integers"], "The same as ChineseRemainderTheorem."),
    # numbers in general
    "IsZero": (["integers", "rationals and reals"], "Whether x is zero."),
    "IsMinusOne": (["integers", "polynomials"], "Whether x is minus one."),
    "IsOne": (["integers", "rationals and reals"], "Whether x is one."),
    "IsUnit": (["integers", "rationals and reals"], "Whether x is a unit of its ring."),
    "Abs": (["integers", "rationals and reals"], "The absolute value."),
    "Sign": (["integers", "rationals and reals"], "The sign: -1, 0 or 1."),
    "Floor": (["rationals and reals"], "The greatest integer at most x."),
    "Ceiling": (["rationals and reals"], "The least integer at least x."),
    "Round": (["rationals and reals"], "The nearest integer to x."),
    "Truncate": (["rationals and reals"], "The integer part of x, rounded toward zero."),
    "Numerator": (["rationals and reals", "polynomials", "function fields"], "The numerator of a rational number or a rational function."),
    "Denominator": (["rationals and reals", "polynomials", "function fields"], "The denominator of a rational number or a rational function."),
    "Sqrt": (["rationals and reals"], "The square root of a real number."),
    "Exp": (["rationals and reals", "power and Laurent series"], "The exponential of a real number or of a truncated series with positive valuation."),
    "Log": (["rationals and reals"], "The natural logarithm, or the logarithm to a given base."),
    "Pi": (["rationals and reals"], "The number pi, to the precision of a real field."),
    "Max": (["integers", "rationals and reals", "sequences and sets"], "The largest of its arguments."),
    "Min": (["integers", "rationals and reals", "sequences and sets"], "The smallest of its arguments."),
    "Maximum": (["sequences and sets"], "The largest element of a sequence (and its position)."),
    "Minimum": (["sequences and sets"], "The smallest element of a sequence (and its position)."),
    # strings and printing
    "IntegerToString": (["strings and printing"], "An integer written as a string, in a base (10 by default)."),
    "StringToInteger": (["strings and printing"], "The integer a string of digits stands for."),
    "Sprint": (["strings and printing"], "The string Magma would print for a value."),
    "Sprintf": (["strings and printing"], "A string formatted from a format string and values."),
    # sequences and sets
    "Append": (["sequences and sets"], "A sequence with one more element at the end."),
    "Include": (["sequences and sets"], "A set or sequence with an element added (if not already there)."),
    "Multiplicity": (["sequences and sets"], "How many times an element occurs in a multiset."),
    "Explode": (["sequences and sets"], "A sequence's elements as separate values, one per assigned name."),
    "Exclude": (["sequences and sets"], "A set or sequence with an element removed."),
    "Remove": (["sequences and sets"], "A sequence without its i-th element."),
    "Insert": (["sequences and sets"], "A sequence with an element inserted at position i."),
    "Reverse": (["sequences and sets"], "A sequence in reverse order."),
    "Sort": (["sequences and sets"], "A sequence in increasing order, or in the order of a comparison function; the permutation too."),
    "ParallelSort": (["sequences and sets"], "Sort a sequence and move the entries of a second one the same way, by reference."),
    "Prune": (["sequences and sets"], "A sequence, list, tuple or string without its last element."),
    "Index": (["sequences and sets"], "The first position of an element in a sequence (0 if absent)."),
    "Position": (["sequences and sets"], "The same as Index."),
    "IsEmpty": (["sequences and sets"], "Whether a set or sequence is empty."),
    "Seqset": (["sequences and sets"], "The set of the elements of a sequence."),
    "SetToSequence": (["sequences and sets"], "The elements of a set as a sequence."),
    "Setseq": (["sequences and sets"], "The same as SetToSequence."),
    "SequenceToSet": (["sequences and sets"], "The same as Seqset."),
    "Set": (["sequences and sets"], "The set of the elements of a sequence or other collection."),
    "Eltseq": (["sequences and sets", "polynomials"], "The sequence of an object's coefficients or elements."),
    "Universe": (["sequences and sets"], "The structure containing the elements of a set or sequence."),
    "Random": (["sequences and sets"], "A random element of a set, sequence or structure; Random(n): an integer from 0 to n; Random(a, b): one from a to b."),
    # records
    "Names": (["records"], "The field names of a record format or a record."),
    "Format": (["records"], "The format of a record."),
    # polynomials
    "Polynomial": (["polynomials"], "A univariate polynomial from its coefficients, constant term first."),
    "PolynomialRing": (["polynomials"], "A polynomial ring in one variable or in n variables with lexicographic order (optionally named 'lex')."),
    "TotalDegree": (["polynomials"], "The largest total degree of a term in the multivariate polynomial f."),
    "Terms": (["polynomials"], "The nonzero terms of f: in several variables in descending lexicographic order, in one variable from the constant one up."),
    "Monomials": (["polynomials"], "The monomials of f in descending lexicographic order, each with coefficient one; in one variable all powers up to the degree."),
    "LeadingMonomial": (["polynomials"], "The first monomial of a nonzero polynomial in several variables, with coefficient one."),
    "Content": (["polynomials"], "The greatest common divisor of the coefficients over the integers; over a field 1, and 0 for the zero polynomial."),
    "PrimitivePart": (["polynomials"], "The polynomial divided by its content; over a field the polynomial itself."),
    "ContentAndPrimitivePart": (["polynomials"], "The content of a polynomial and the polynomial divided by it."),
    "Contpp": (["polynomials"], "The same as ContentAndPrimitivePart."),
    "HasRoot": (["polynomials"], "Whether f has a root in R (without R, in its coefficient ring), and one if so: 0 if it is a root, else over the integers and rationals the least."),
    "IsMonic": (["polynomials"], "Whether the leading coefficient of a polynomial in one variable is 1."),
    "Reductum": (["polynomials"], "The polynomial without its leading term."),
    "TrailingTerm": (["polynomials"], "The last term of a polynomial that isn't 0, the one of least degree in one variable."),
    "TrailingCoefficient": (["polynomials"], "The coefficient of the last term."),
    "Exponents": (["polynomials"], "In one variable the exponents from the lowest one with a nonzero coefficient to the degree; the exponents of a term in several variables."),
    "Support": (["polynomials", "structures"], "Of a polynomial in one variable the exponents with a nonzero coefficient; of a term in several variables the numbers of the variables in it; of a permutation, or a permutation group, the points moved."),
    "SquarefreePart": (["polynomials"], "The product of the different irreducible factors of f; f itself if it has no factor twice."),
    "IsDivisibleBy": (["polynomials"], "Whether b divides a in their ring, and the quotient if so."),
    "Interpolation": (["polynomials"], "The polynomial of degree less than #I with the value V[i] at I[i], over the rationals or a finite field."),
    "ChebyshevT": (["polynomials"], "The Chebyshev polynomial of the first kind of degree n, with the value cos(n*t) at cos(t)."),
    "ChebyshevFirst": (["polynomials"], "The same as ChebyshevT."),
    "ChebyshevU": (["polynomials"], "The Chebyshev polynomial of the second kind of degree n - 1, with the value sin(n*t)/sin(t) at cos(t)."),
    "ChebyshevSecond": (["polynomials"], "The same as ChebyshevU."),
    "HermitePolynomial": (["polynomials"], "The Hermite polynomial of degree n, orthogonal for exp(-x^2), with leading coefficient 2^n."),
    "LegendrePolynomial": (["polynomials"], "The Legendre polynomial of degree n, with the value 1 at 1."),
    "BernoulliPolynomial": (["polynomials"], "The Bernoulli polynomial of degree n."),
    "CyclotomicPolynomial": (["polynomials"], "The polynomial whose roots are the primitive n-th roots of unity."),
    "SwinnertonDyerPolynomial": (["polynomials"], "The minimal polynomial of the sum of the square roots of the first n primes."),
    "LaguerrePolynomial": (["polynomials"], "The Laguerre polynomial of degree n with parameter a, 0 if it is left out."),
    "GegenbauerPolynomial": (["polynomials"], "The Gegenbauer (ultraspherical) polynomial of degree n with parameter a."),
    "DicksonFirst": (["polynomials"], "The Dickson polynomial of the first kind of degree n, with the value u^n + (a/u)^n at u + a/u."),
    "DicksonSecond": (["polynomials"], "The Dickson polynomial of the second kind of degree n, with parameter a."),
    "LeadingTerm": (["polynomials"], "The first term of a nonzero multivariate polynomial in lexicographic order, including its coefficient."),
    "GroebnerBasis": (["polynomials"], "The reduced lexicographic Gröbner basis of the polynomial ideal I."),
    "Degree": (["polynomials", "finite fields", "permutation groups"], "The degree of a polynomial (total degree in several variables), field or character. Degree(E, k) gives the degree over the subfield k."),
    "Coefficients": (["polynomials"], "The coefficients in ascending degree for one variable, or nonzero coefficients in descending lexicographic order for several variables."),
    "Coefficient": (["polynomials", "power and Laurent series"], "The coefficient of x^i in a polynomial or series."),
    "LeadingCoefficient": (["polynomials"], "The coefficient of the highest power."),
    "Evaluate": (["polynomials", "function fields"], "The value of a polynomial or a rational function at a point; in several variables also Evaluate(f, v, x), with x put for the variable v."),
    "Derivative": (["polynomials"], "The derivative of a polynomial, or its partial derivative with respect to a generator."),
    "Integral": (["polynomials"], "The integral of a polynomial over the rationals, with constant term 0."),
    "Normalize": (["polynomials"], "A polynomial over the rationals divided by its leading coefficient (monic)."),
    "Normalise": (["polynomials"], "The same as Normalize."),
    "SquarefreeFactorization": (["polynomials"], "The squarefree factorization of a polynomial over the rationals, as a sequence of <factor, multiplicity> pairs."),
    "Discriminant": (["polynomials", "elliptic curves"], "The discriminant of a polynomial or an elliptic curve. Over the rationals a curve's is a rational number, for which Factorization, GCD and mod are errors and IsPrime is false: use Integers()!Discriminant(E) there."),
    "Resultant": (["polynomials"], "The resultant of two polynomials."),
    "IsIrreducible": (["polynomials"], "Whether a polynomial is irreducible."),
    "Roots": (["polynomials"], "The roots of a polynomial with their multiplicities."),
    # rational function fields
    "FunctionField": (["function fields"], "The univariate rational function field over a supported constant ring or field."),
    "RationalFunctionField": (["function fields"], "The univariate rational function field over a supported constant ring or field: the same as FunctionField."),
    "FieldOfFractions": (["function fields"], "The fraction field of a univariate polynomial ring over the integers, rationals or a prime field."),
    "FractionField": (["function fields"], "The same as FieldOfFractions (a Sagebrush compatibility alias)."),
    "BaseField": (["function fields"], "The constant field of a rational function field when its ground structure is a field."),
    "PartialFractionDecomposition": (["function fields"], "A rational function decomposed into partial fractions over its constant field."),
    "SquarefreePartialFractionDecomposition": (["function fields"], "A rational function decomposed by squarefree denominator factors."),
    # modular forms and modular symbols
    "Gamma0": (["modular forms"], "The congruence subgroup Gamma_0(N)."),
    "ModularSymbols": (["modular forms"], "A space of modular symbols of level N, weight k and sign."),
    "Dimension": (["matrices", "modular forms"], "The dimension of a vector space, a matrix space or a space of modular symbols or forms."),
    "CuspidalSubspace": (["modular forms"], "The cuspidal part of a space of modular symbols."),
    "NewSubspace": (["modular forms"], "The new part of a space of modular symbols."),
    "HeckePolynomial": (["modular forms"], "The characteristic polynomial of the Hecke operator T_p on a space."),
    "HeckeOperator": (["modular forms"], "The Hecke operator T_p on a space of modular symbols."),
    "CharacteristicPolynomial": (["modular forms", "matrices", "finite fields"], "The characteristic polynomial of an operator, a matrix, or a finite field element (optionally over a subfield)."),
    "NewformDecomposition": (["modular forms"], "A space of modular symbols split into Galois orbits of newforms."),
    "DimensionCuspFormsGamma0": (["modular forms"], "The dimension of the cusp forms of level N and weight k."),
    "DimensionNewCuspFormsGamma0": (["modular forms"], "The dimension of the new cusp forms of level N and weight k."),
    "CuspForms": (["modular forms"], "The space of cusp forms of level N and weight k."),
    "ModularForms": (["modular forms"], "The space of modular forms of level N and weight k."),
    "Newforms": (["modular forms"], "The newforms of a space of cusp forms, by Galois orbit."),
    "qExpansion": (["modular forms"], "The q-expansion of a modular form to a precision."),
    # elliptic curves
    "EllipticCurve": (["elliptic curves"], "An elliptic curve from coefficients over the rationals, a quadratic field or a finite field, or from a Cremona label."),
    "Points": (["elliptic curves"], "The points of an elliptic curve or an odd-degree hyperelliptic model over a finite field, infinity first; of an elliptic curve over the rationals, those up to a given Bound. Of a hyperelliptic curve, the order of the points after infinity is Sagebrush's own."),
    "RationalPoints": (["elliptic curves"], "The same as Points for supported elliptic and hyperelliptic curves over finite fields."),
    "IsPoint": (["elliptic curves"], "Whether an elliptic curve has a point with first coordinate x, and such a point."),
    "IsSupersingular": (["elliptic curves"], "Whether an elliptic curve over a finite field is supersingular: its trace is divisible by the characteristic."),
    "IsOrdinary": (["elliptic curves"], "Whether an elliptic curve over a finite field is ordinary, that is, not supersingular."),
    "IsOrder": (["elliptic curves"], "Whether the point P on an elliptic curve has order exactly m."),
    "QuadraticTwist": (["elliptic curves"], "The quadratic twist of an elliptic curve over a finite field by d, or by a non-square if d is not given."),
    "IsIsogenous": (["elliptic curves"], "Whether two elliptic curves over a finite field are isogenous: they have as many points."),
    "IsEllipticCurve": (["elliptic curves"], "Whether the coefficients in S are those of an elliptic curve, and the curve if so."),
    "EllipticCurveFromjInvariant": (["elliptic curves"], "An elliptic curve whose j-invariant is j."),
    "EllipticCurveWithjInvariant": (["elliptic curves"], "An elliptic curve whose j-invariant is j; the same as EllipticCurveFromjInvariant."),
    "bInvariants": (["elliptic curves"], "The invariants [b2, b4, b6, b8] of an elliptic curve."),
    "cInvariants": (["elliptic curves"], "The invariants [c4, c6] of an elliptic curve."),
    "Curve": (["elliptic curves"], "The elliptic curve over a finite field on which the point P lies."),
    "Scheme": (["elliptic curves"], "The elliptic curve over a finite field on which the point P lies; the same as Curve."),
    "BaseChange": (["elliptic curves"], "An elliptic curve over a finite field taken to a larger field, or to the extension of degree n."),
    "BaseExtend": (["elliptic curves"], "An elliptic curve over a finite field taken to a larger field; the same as BaseChange."),
    "IsIdentity": (["elliptic curves"], "Whether the point P is the identity of its elliptic curve."),
    "Id": (["structures"], "The identity of a group, an elliptic curve's group of points among them."),
    "Invariants": (["structures"], "The orders, each a divisor of the next, of cyclic groups whose product is the abelian group G."),
    "AbelianInvariants": (["structures"], "The invariants of an abelian group, as Invariants."),
    "IsId": (["elliptic curves"], "Whether the point P is the identity of its elliptic curve; the same as IsIdentity."),
    "WeilPairing": (["elliptic curves"], "The Weil pairing of two points whose orders divide n, an n-th root of unity."),
    "TraceOfFrobenius": (["elliptic curves"], "a_p: p + 1 minus the number of points modulo p."),
    "Conductor": (["elliptic curves"], "The conductor of an elliptic curve over Q."),
    "aInvariants": (["elliptic curves"], "The a-invariants [a1, a2, a3, a4, a6] of an elliptic curve."),
    "jInvariant": (["elliptic curves"], "The j-invariant of an elliptic curve. Over the rationals it is a rational number, also when it is whole: use Integers()!jInvariant(E) for Factorization, GCD, IsPrime and mod."),
    "CremonaReference": (["elliptic curves"], "The Cremona label of an elliptic curve over Q."),
    "Genus": (["hyperelliptic curves"], "The genus of a smooth hyperelliptic curve of odd degree over a finite field of odd characteristic."),
    "HyperellipticCurve": (["elliptic curves"], "The curve y^2 = f(x) over Q or, for squarefree f of odd degree at least three, a finite field of odd characteristic."),
    "FourDescent": (["elliptic curves"], "The everywhere locally soluble 4-coverings above a 2-covering y^2 = quartic."),
    "TwoTorsionSubgroup": (["elliptic curves"], "The abstract group of rational points killed by 2, found from the roots of the two-division polynomial."),
    "IsMinimalModel": (["elliptic curves"], "Whether an integral Weierstrass equation over the rationals has minimal discriminant at every prime."),
    "TorsionSubgroup": (["elliptic curves"], "The torsion subgroup of the rational points of an elliptic curve."),
    "Rank": (["elliptic curves", "matrices", "polynomials"], "The rank of an elliptic curve or a matrix, or the number of variables in a multivariate polynomial ring."),
    # finite fields
    "GF": (["finite fields"], "The finite field with q = p^n elements, GF(q) or GF(p, n), defined by the Conway polynomial."),
    "FiniteField": (["finite fields"], "The finite field with q elements: the same as GF(q) or GF(p, n)."),
    "GaloisField": (["finite fields"], "The finite field with q elements: the same as GF(q) or GF(p, n)."),
    "Characteristic": (["finite fields"], "The characteristic of a finite field."),
    "PrimitiveElement": (["finite fields"], "A generator of a finite field's multiplicative group."),
    "PrimeField": (["finite fields"], "The prime field GF(p) of a finite field."),
    "Generator": (["finite fields"], "The generator F.1 of a finite field over its prime field (1 for GF(p) itself)."),
    "ChangeRing": (["polynomials", "finite fields"], "A univariate polynomial ring, or one of its polynomials, over another ring: the integers, the rationals or a finite field."),
    "RootsInSplittingField": (["finite fields", "polynomials"], "The roots of a polynomial over a finite field in its splitting field, with multiplicities, and that field."),
    "DefiningPolynomial": (["finite fields"], "The defining polynomial of a finite field, or the minimal polynomial of F.1 over a subfield."),
    "IsSubfield": (["finite fields"], "Whether one finite field is a subfield of another."),
    "Embed": (["finite fields"], "Checks that one finite field embeds in another (Sagebrush's finite fields are already embedded)."),
    "Root": (["finite fields"], "A k-th root of a finite field element, where it is determined."),
    "IsPrimitive": (["finite fields"], "Whether an element generates its finite field's multiplicative group."),
    "Order": (["finite fields"], "The multiplicative order of an element of a finite field."),
    # number fields
    "NumberField": (["number fields"], "The number field defined by an irreducible polynomial."),
    "QuadraticField": (["number fields"], "The quadratic field Q(sqrt(d))."),
    "MaximalOrder": (["number fields"], "The ring of integers of a number field."),
    "RingOfIntegers": (["number fields"], "The same as MaximalOrder."),
    "Signature": (["number fields"], "The numbers of real and complex places of a number field."),
    "IntegralBasis": (["number fields"], "A basis of the ring of integers over Z."),
    "ClassNumber": (["number fields"], "The class number of a number field."),
    "ClassGroup": (["number fields"], "The class group of a number field, with its map to ideals."),
    "CyclotomicField": (["number fields"], "The cyclotomic field Q(zeta_n), its generator printed zeta_n until named."),
    "Basis": (["number fields", "modular forms"], "A number field power basis or the integral basis of a new cusp space of dimension at most one."),
    "BaseRing": (["polynomials", "matrices", "number fields"], "The ring a polynomial ring, matrix or number field is over."),
    "CoefficientRing": (["polynomials", "matrices", "number fields"], "The same as BaseRing, for a polynomial ring, matrix or number field."),
    "UnitGroup": (["number fields"], "The unit group of a number field, with its map to units."),
    "Regulator": (["number fields"], "The regulator of a number field."),
    "UnitRank": (["number fields"], "The rank of the unit group of a number field."),
    "Decomposition": (["number fields"], "How a prime splits in a ring of integers: the primes above it."),
    "RamificationIndex": (["number fields"], "How many times a prime ideal divides the rational prime below it."),
    "Norm": (["number fields", "finite fields"], "The norm of an element of a number field, or of a finite field (optionally over a subfield)."),
    "Trace": (["number fields", "matrices"], "The trace of an element or of a square matrix, by the type of its argument."),
    "MinimalPolynomial": (["number fields", "finite fields", "matrices"], "The minimal polynomial of an algebraic number, of a finite field element (optionally over a subfield), or of a square matrix."),
    # matrices
    "Matrix": (["matrices"], "A matrix from rows, from a size and entries, or from a matrix, over another ring too."),
    "SwapRows": (["matrices"], "A matrix with two rows exchanged."),
    "SwapColumns": (["matrices"], "A matrix with two columns exchanged."),
    "AddRow": (["matrices"], "A matrix with a multiple of one row added to another."),
    "AddColumn": (["matrices"], "A matrix with a multiple of one column added to another."),
    "MultiplyRow": (["matrices"], "A matrix with one row multiplied by a scalar."),
    "MultiplyColumn": (["matrices"], "A matrix with one column multiplied by a scalar."),
    "RemoveRow": (["matrices"], "A matrix without one of its rows."),
    "RemoveColumn": (["matrices"], "A matrix without one of its columns."),
    "HermiteForm": (["matrices"], "The Hermite normal form of an integer matrix."),
    "EchelonForm": (["matrices"], "The echelon form of a matrix."),
    "Kernel": (["matrices"], "The kernel {v : v * A = 0} of a matrix, a subspace with its echelonized basis, and its inclusion map."),
    "NullSpace": (["matrices"], "The same as Kernel."),
    "Nullspace": (["matrices"], "The same as Kernel."),
    "SmithForm": (["matrices"], "The Smith normal form of an integer matrix."),
    "ElementaryDivisors": (["matrices"], "The elementary divisors of an integer matrix."),
    "LLL": (["matrices"], "An LLL-reduced basis of the lattice spanned by a matrix's rows."),
    "Determinant": (["matrices"], "The determinant of a square matrix."),
    "Transpose": (["matrices"], "The transpose of a matrix."),
    "NumberOfRows": (["matrices"], "The number of rows of a matrix."),
    "NumberOfColumns": (["matrices"], "The number of columns of a matrix."),
    "Nrows": (["matrices"], "The same as NumberOfRows."),
    "Ncols": (["matrices"], "The same as NumberOfColumns."),
    "Coercion": (["maps"], "The coercion map from one structure to another: x :-> C!(D!x)."),
    "Domain": (["maps"], "The domain of a map."),
    "Codomain": (["maps"], "The codomain of a map."),
    "Image": (["maps"], "The set of images of a map given by its graph."),
    "Inverse": (["maps"], "The inverse of a map given by a rule; applying it needs an inverse rule."),
    "Error": (["structures"], "An error object whose Object is x, for the error statement; try ... catch e gives one for the error it caught."),
    "SetVerbose": (["structures"], "Sets the verbose flag to level n; vprint, vprintf and vtime with this flag, and a level up to n, then print. User1 to User5 are for programs."),
    "GetVerbose": (["structures"], "The level that the verbose flag is set to; 0 to begin with."),
    "IsVerbose": (["structures"], "Whether the verbose flag is set to level n or higher; without n, whether it is set to 1 or higher."),
    "AssociativeArray": (["sequences and sets"], "An empty associative array, whose indexes are in the structure or collection U; without U, in the structure of the first index."),
    "IsDefined": (["sequences and sets"], "Whether the sequence or list S has a term at place i."),
    "Keys": (["sequences and sets"], "The set of the indexes at which A has a value."),
    "Strings": (["strings and printing"], "The structure of the strings."),
}

# name -> an example, written for Sagebrush: Magma input after the prompt
# "> ", each statement followed by the output Sagebrush prints for it.
# test/magma-examples.test.ts runs every one in a fresh Magma session and
# requires exactly this output; it also compares Magma 2.18's (recorded in
# test/magma-examples.json, made by scripts/magma-examples-table.py) and
# lists where the two differ.
EXAMPLES = {
    "WeightDistribution": "> WeightDistribution(HammingCode(GF(2),2));\n[ <0, 1>, <3, 1> ]",
    "HammingCode": "> Dimension(HammingCode(GF(2),3));\n4",
    "DerivedGroup": "> #DerivedGroup(Sym(3));\n3",
    "BadPrimes": "> BadPrimes(EllipticCurve([0,0,8,-16,0]));\n[ 37 ]",
    "MinimalModel": "> Discriminant(MinimalModel(EllipticCurve([0,0,8,-16,0])));\n37",
    "AbelianGroup": "> A := AbelianGroup([4, 6]); B, g := quo<A | A.1*2>; #B;\n12",
    "PowerSeriesRing": """\
> P<q> := PowerSeriesRing(Rationals()); P;
Power series ring in q over Rational Field""",
    "LaurentSeriesRing": """\
> L<t> := LaurentSeriesRing(Rationals()); L;
Laurent series field in t over Rational Field""",
    "O": """\
> P<q> := PowerSeriesRing(Rationals()); f := 1 + q + O(q^5); f; f^2; 1/f;
1 + q + O(q^5)
1 + 2*q + q^2 + O(q^5)
1 - q + q^2 - q^3 + q^4 + O(q^5)""",
    "Precision": """\
> P<q> := PowerSeriesRing(Rationals());
> f := 1 + q + O(q^5); f; f^2; 1/f; Precision(f);
1 + q + O(q^5)
1 + 2*q + q^2 + O(q^5)
1 - q + q^2 - q^3 + q^4 + O(q^5)

>> f := 1 + q + O(q^5); f; f^2; 1/f; Precision(f);
                                              ^
Runtime error in 'Precision': Bad argument types
Argument types given: RngSerPowElt[FldRat]""",
    "ComplexField": """\
> C<i> := ComplexField(10); C; z := 1 + 2*i; z; z^2;
Complex field of precision 10
1.000000000 + 2.000000000*i
-3.000000000 + 4.000000000*i""",
    "Real": """\
> C<i> := ComplexField(10); z := 1 + 2*i; Real(z), Imaginary(z);
1.000000000 2.000000000""",
    "Imaginary": """\
> C<i> := ComplexField(10); z := 1 + 2*i; Real(z), Imaginary(z);
1.000000000 2.000000000""",
    "SetDefaultRealField": """\
> SetDefaultRealField(RealField(20)); Pi(RealField());
3.1415926535897932385""",
    "Vector": """\
> Vector(Rationals(), [1, 2, 3]);
(1 2 3)""",
    "Solution": """\
> A := Matrix(Rationals(), 2, 2, [1, 2, 3, 4]);
> Solution(A, Vector(Rationals(), [4, 6]));
(1 1)""",
    "IdentityMatrix": """\
> IdentityMatrix(Rationals(), 2);
[1 0]
[0 1]""",
    "ZeroMatrix": """\
> ZeroMatrix(Integers(), 2, 3);
[0 0 0]
[0 0 0]""",
    "ScalarMatrix": """\
> ScalarMatrix(2, 7);
[7 0]
[0 7]""",
    "DiagonalMatrix": """\
> DiagonalMatrix(Rationals(), [1,2,3]);
[1 0 0]
[0 2 0]
[0 0 3]""",
    "HorizontalJoin": """\
> A := Matrix(Integers(),2,2,[1,2,3,4]); B := IdentityMatrix(Integers(),2);
> HorizontalJoin(A, B);
[1 2 1 0]
[3 4 0 1]""",
    "VerticalJoin": """\
> A := Matrix(Integers(),2,2,[1,2,3,4]); B := IdentityMatrix(Integers(),2);
> VerticalJoin(A, B);
[1 2]
[3 4]
[1 0]
[0 1]""",
    "DirectSum": """\
> A := Matrix(Integers(),2,2,[1,2,3,4]); B := IdentityMatrix(Integers(),2);
> DirectSum(A, B);
[1 2 0 0]
[3 4 0 0]
[0 0 1 0]
[0 0 0 1]""",
    "InsertBlock": """\
> A := Matrix(Integers(),2,2,[1,2,3,4]); B := IdentityMatrix(Integers(),2);
> InsertBlock(ZeroMatrix(Integers(),3,3), A, 2, 2);
[0 0 0]
[0 1 2]
[0 3 4]""",
    "BlockMatrix": """\
> A := Matrix(Integers(),2,2,[1,2,3,4]); B := IdentityMatrix(Integers(),2);
> BlockMatrix(1, 2, [A, B]);
[1 2 1 0]
[3 4 0 1]""",
    "MatrixRing": """\
> MatrixRing(Rationals(), 2);
Full Matrix Algebra of degree 2 over Rational Field""",
    "MatrixAlgebra": """\
> MatrixAlgebra(GF(5), 2);
Full Matrix Algebra of degree 2 over GF(5)""",
    "IsSymmetric": """\
> A3 := Matrix(Rationals(),3,3,[2,1,0, 1,3,1, 0,1,4]);
> IsSymmetric(A3);
true""",
    "Minors": """\
> Minors(Matrix(Integers(),2,3,[1,2,3,4,5,6]), 2);
[ -3, -6, -3 ]""",
    "Adjoint": """\
> B2 := Matrix(Rationals(),2,2,[1,2,3,4]);
> Adjoint(B2);
[ 4 -2]
[-3  1]""",
    "IsConsistent": """\
> B2 := Matrix(Rationals(),2,2,[1,2,3,4]);
> b, X := IsConsistent(B2, Matrix(Rationals(),1,2,[1,1])); X;
[-1/2  1/2]""",
    "Submatrix": """\
> C := Matrix(Integers(), 3, 3, [1, 2, 3, 4, 5, 6, 7, 8, 9]);
> Submatrix(C, 2, 2, 2, 2);
[5 6]
[8 9]""",
    "Subsets": """\
> #Subsets({1, 2, 3, 4}, 2);
6""",
    "Sym": """\
> #Sym(4);
24""",
    "DihedralGroup": """\
> G := DihedralGroup(5);
> G.1^2;
(1, 3, 5, 2, 4)""",
    "IsIsomorphic": """\
> b := IsIsomorphic(QuadraticField(5), QuadraticField(45));
> b;
true""",
    "VectorSpace": """\
> V := VectorSpace(Rationals(), 3);
> V![1, 2, 3] + V.2;
(1 3 3)""",
    "KMatrixSpace": """\
> M := KMatrixSpace(GF(7), 2, 3); M; Dimension(M);
Full KMatrixSpace of 2 by 3 matrices over GF(7)
6""",
    "KSpace": """\
> K := KSpace(Rationals(), 2);
> K;
Full Vector space of degree 2 over Rational Field""",
    "RSpace": """\
> W := RSpace(Integers(), 2);
> W.1 - 3*W.2;
( 1 -3)""",
    "Generators": """\
> V := VectorSpace(Rationals(), 3);
> #Generators(V);
3""",
    "Zero": """\
> Zero(RSpace(Integers(), 3));
(0 0 0)""",
    "Identity": """\
> G := Sym(3);
> Identity(G);
Id(G)""",
    "ISA": """\
> ISA(AlgMatElt, MtrxS);
true""",
    "GF": """\
> F<w> := GF(9);
> F;
Finite field of size 3^2
> w^4;
2
> #F, Characteristic(F);
9 3
> GF(7) ! 10;
3""",
    "FiniteField": """\
> FiniteField(7);
Finite field of size 7""",
    "GaloisField": """\
> GaloisField(2, 3);
Finite field of size 2^3""",
    "Characteristic": """\
> Characteristic(GF(25));
5""",
    "PrimitiveElement": """\
> PrimitiveElement(GF(7));
3""",
    "PrimeField": """\
> PrimeField(GF(16));
Finite field of size 2""",
    "Generator": """\
> F<a> := GF(16);
> Generator(F);
a
> Generator(GF(7));
1""",
    "ChangeRing": """\
> P<x> := PolynomialRing(Integers());
> ChangeRing(3*x^2 - x + 7, GF(5));
3*$.1^2 + 4*$.1 + 2""",
    "RootsInSplittingField": """\
> P<x> := PolynomialRing(GF(5));
> RootsInSplittingField(x^2 + 2);
[ <$.1^9, 1>, <$.1^21, 1> ]
Finite field of size 5^2""",
    "DefiningPolynomial": """\
> DefiningPolynomial(GF(16));
$.1^4 + $.1 + 1
> K<b> := GF(16); F<a> := GF(4);
> DefiningPolynomial(K, F);
$.1^2 + $.1 + a""",
    "IsSubfield": """\
> IsSubfield(GF(4), GF(16));
true
> IsSubfield(GF(8), GF(16));
false""",
    "Embed": """\
> Embed(GF(4), GF(16));
> GF(4).1 in GF(16);
true""",
    "Root": """\
> K<b> := GF(16);
> Root(b, 7);
b^13""",
    "IsPrimitive": """\
> IsPrimitive(GF(7)!3);
true""",
    "Order": """\
> Order(GF(7) ! 2);
3
> Order(GF(7) ! 3);
6
> F<w> := GF(16);
> Order(w);
15""",
    "Integers": """\
> Z := Integers();
> Z ! 17;
17
> Z ! (6/3);
2
> R := Integers(12);
> R ! 17;
5
> (R ! 5)^2;
1""",
    "IntegerRing": """\
> IntegerRing() eq Integers();
true""",
    "Rationals": """\
> Q := Rationals();
> Q ! (6/8);
3/4
> Parent(1/2) eq Q;
true
> Type(Q ! 3);
FldRatElt
> Q ! 2 eq 2;
true""",
    "RationalField": """\
> RationalField() eq Rationals();
true
> Type(RationalField() ! 3);
FldRatElt""",
    "RealField": """\
> R := RealField(10);
> R ! (2/7);
0.2857142857""",
    "Parent": """\
> Parent(5/3);
Rational Field
> Parent(5);
Integer Ring
> Parent(GF(7) ! 3);
Finite field of size 7
> P<x> := PolynomialRing(Integers());
> Parent(x^2);
Univariate Polynomial Ring in x over Integer Ring""",
    "Type": """\
> Type([1, 2]);
SeqEnum""",
    "AssignNames": """\
> P := PolynomialRing(Integers());
> AssignNames(~P, ["u"]);
> P.1^2 + 1;
u^2 + 1""",
    "IsPrime": """\
> IsPrime(101);
true
> IsPrime(91);
false""",
    "IsProbablePrime": """\
> IsProbablePrime(1009);
true""",
    "NextPrime": """\
> NextPrime(100);
101""",
    "PreviousPrime": """\
> PreviousPrime(100);
97""",
    "PrimesUpTo": """\
> PrimesUpTo(30);
[ 2, 3, 5, 7, 11, 13, 17, 19, 23, 29 ]""",
    "PrimesInInterval": """\
> PrimesInInterval(40, 60);
[ 41, 43, 47, 53, 59 ]""",
    "NthPrime": """\
> NthPrime(25);
97""",
    "PrimeDivisors": """\
> PrimeDivisors(360);
[ 2, 3, 5 ]""",
    "Divisors": """\
> Divisors(28);
[ 1, 2, 4, 7, 14, 28 ]""",
    "NumberOfDivisors": """\
> NumberOfDivisors(360);
24""",
    "SumOfDivisors": """\
> SumOfDivisors(28);
56""",
    "DivisorSigma": """\
> DivisorSigma(2, 6);
50""",
    "EulerPhi": """\
> EulerPhi(36);
12""",
    "MoebiusMu": """\
> MoebiusMu(30), MoebiusMu(12);
-1 0""",
    "IsPrimePower": """\
> IsPrimePower(243);
true 3 5""",
    "Factorization": """\
> Factorization(720);
[ <2, 4>, <3, 2>, <5, 1> ]
> Factorization(-12);
[ <2, 2>, <3, 1> ]
> P<x> := PolynomialRing(Rationals());
> Factorization(x^4 - 1);
[
    <x - 1, 1>,
    <x + 1, 1>,
    <x^2 + 1, 1>
]""",
    "Factorisation": """\
> Factorisation(1001);
[ <7, 1>, <11, 1>, <13, 1> ]""",
    "Gcd": """\
> Gcd(84, 120);
12""",
    "GCD": """\
> GCD(35, 21);
7""",
    "GreatestCommonDivisor": """\
> GreatestCommonDivisor(48, 180);
12""",
    "Lcm": """\
> Lcm(12, 18);
36""",
    "LCM": """\
> LCM(4, 10);
20""",
    "LeastCommonMultiple": """\
> LeastCommonMultiple(6, 15);
30""",
    "Xgcd": """\
> g, x, y := Xgcd(30, 42);
> g, 30*x + 42*y;
6 6""",
    "XGCD": """\
> g, x, y := XGCD(14, 9);
> g eq 14*x + 9*y;
true""",
    "ExtendedGreatestCommonDivisor": """\
> g := ExtendedGreatestCommonDivisor(20, 12);
> g;
4""",
    "Quotrem": """\
> Quotrem(47, 6);
7 5""",
    "Modexp": """\
> Modexp(3, 100, 7);
4""",
    "Modinv": """\
> Modinv(5, 17);
7""",
    "InverseMod": """\
> InverseMod(3, 11);
4""",
    "Binomial": """\
> Binomial(10, 3);
120""",
    "Factorial": """\
> Factorial(12);
479001600""",
    "Fibonacci": """\
> Fibonacci(30);
832040""",
    "IsSquare": """\
> IsSquare(144);
true 12
> IsSquare(50);
false""",
    "Isqrt": """\
> Isqrt(150);
12""",
    "IsEven": """\
> IsEven(10);
true""",
    "IsOdd": """\
> IsOdd(10);
false""",
    "Valuation": """\
> Valuation(96, 2);
5""",
    "Intseq": """\
> Intseq(1234);
[ 4, 3, 2, 1 ]
> Intseq(10, 2);
[ 0, 1, 0, 1 ]""",
    "Seqint": """\
> Seqint([4, 3, 2, 1]);
1234""",
    "ChineseRemainderTheorem": """\
> ChineseRemainderTheorem([2, 3], [5, 7]);
17""",
    "CRT": """\
> CRT([1, 4], [3, 5]);
4""",
    "IsZero": """\
> IsZero(0), IsZero(3/4);
true false""",
    "IsMinusOne": """\
> IsMinusOne(-1), IsMinusOne(1);
true false""",
    "IsOne": """\
> IsOne(1), IsOne(-1);
true false""",
    "IsUnit": """\
> IsUnit(-1), IsUnit(2);
true false""",
    "Abs": """\
> Abs(-7/3);
7/3""",
    "Sign": """\
> Sign(-12), Sign(0);
-1 0""",
    "Floor": """\
> Floor(17/5);
3""",
    "Ceiling": """\
> Ceiling(17/5);
4""",
    "Round": """\
> Round(7/2), Round(-13/4);
4 -3""",
    "Truncate": """\
> Truncate(-17/5);
-3""",
    "Numerator": """\
> Numerator(12/18);
2""",
    "Denominator": """\
> Denominator(12/18);
3""",
    "Sqrt": """\
> Sqrt(RealField(15) ! 3);
1.73205080756888""",
    "Exp": """\
> Exp(RealField(15) ! 2);
7.38905609893065""",
    "Log": """\
> Log(RealField(15) ! 10);
2.30258509299405""",
    "Pi": """\
> Pi(RealField(20));
3.1415926535897932385""",
    "Max": """\
> Max(3, 11);
11
> Max([4, 9, 2]);
9 2""",
    "Min": """\
> Min(3, 11);
3
> Min([4, 9, 2]);
2 3""",
    "Maximum": """\
> Maximum([4, 9, 2]);
9 2""",
    "Minimum": """\
> Minimum([4, 9, 2]);
2 3""",
    "IntegerToString": """\
> IntegerToString(255);
255
> IntegerToString(255, 16);
FF""",
    "StringToInteger": """\
> StringToInteger("4096") + 1;
4097""",
    "Sprint": """\
> s := Sprint([1, 2]);
> #s;
8""",
    "Sprintf": """\
> Sprintf("%o squared is %o", 7, 49);
7 squared is 49""",
    "Append": """\
> Append([1, 2], 3);
[ 1, 2, 3 ]""",
    "Include": """\
> Include({1, 2}, 5);
{ 1, 2, 5 }""",
    "Multiplicity": """\
> Multiplicity({* 1, 1, 2 *}, 1);
2""",
    "Explode": """\
> a, b := Explode([1, 2]); a; b;
1
2""",
    "Exclude": """\
> Exclude({1, 2, 5}, 2);
{ 1, 5 }""",
    "Remove": """\
> Remove([10, 20, 30], 2);
[ 10, 30 ]""",
    "Insert": """\
> Insert([10, 30], 2, 20);
[ 10, 20, 30 ]""",
    "Reverse": """\
> Reverse([1, 2, 3]);
[ 3, 2, 1 ]""",
    "Sort": """\
> Sort([5, 1, 4]);
[ 1, 4, 5 ]
> Sort(["pear", "fig", "apple"], func<a, b | #a - #b>);
[ fig, pear, apple ]
(1, 2)
> S := [30, 10, 20];
> Sort(~S, ~p);
> S;
[ 10, 20, 30 ]
> p;
(1, 2, 3)""",
    "ParallelSort": """\
> S := [3, 1, 2]; T := ["c", "a", "b"];
> ParallelSort(~S, ~T);
> S;
[ 1, 2, 3 ]
> T;
[ a, b, c ]""",
    "Prune": """\
> Prune([1, 2, 3]);
[ 1, 2 ]""",
    "Index": """\
> Index([7, 8, 9], 8);
2""",
    "Position": """\
> Position([7, 8, 9], 10);
0""",
    "IsEmpty": """\
> IsEmpty([]), IsEmpty({1});
true false""",
    "Seqset": """\
> Seqset([3, 1, 3, 2]);
{ 1, 2, 3 }""",
    "SetToSequence": """\
> Sort(SetToSequence({4, 2, 9}));
[ 2, 4, 9 ]""",
    "Setseq": """\
> #Setseq({1, 2, 3});
3""",
    "SequenceToSet": """\
> SequenceToSet([2, 2, 5]);
{ 2, 5 }""",
    "Set": """\
> Set([1, 1, 2]);
{ 1, 2 }""",
    "Eltseq": """\
> P<x> := PolynomialRing(Integers());
> Eltseq(3*x^2 + 1);
[ 1, 0, 3 ]""",
    "Universe": """\
> Universe([1/2, 3]);
Rational Field""",
    "Random": """\
> x := Random([1..10]);
> x in [1..10];
true
> Random({3});
3""",
    "Names": """\
> F := recformat< a, b >;
> Names(F);
[ a, b ]""",
    "Format": """\
> F := recformat< a, b >;
> r := rec< F | a := 1 >;
> Names(Format(r));
[ a, b ]""",
    "Polynomial": """\
> f := Polynomial([1,2,3]); f; Parent(f);
3*$.1^2 + 2*$.1 + 1
Univariate Polynomial Ring over Integer Ring""",
    "PolynomialRing": """\
> P<t> := PolynomialRing(Rationals());
> f := (t + 1)^3;
> f;
t^3 + 3*t^2 + 3*t + 1
> Degree(f), Coefficients(f);
3 [ 1, 3, 3, 1 ]
> Evaluate(f, 1/2);
27/8
> Q<y> := PolynomialRing(GF(5));
> (y + 1)^5;
y^5 + 1""",
    "TotalDegree": """\
> P<x,y> := PolynomialRing(Rationals(), 2);
> f := x^2*y + 3*x*y^2 - 1;
> TotalDegree(f);
3""",
    "Terms": """\
> P<x,y> := PolynomialRing(Rationals(), 2);
> f := x^2*y + 3*x*y^2 - 1;
> Terms(f);
[
    x^2*y,
    3*x*y^2,
    -1
]""",
    "Monomials": """\
> P<x,y> := PolynomialRing(Rationals(), 2);
> f := x^2*y + 3*x*y^2 - 1;
> Monomials(f);
[
    x^2*y,
    x*y^2,
    1
]""",
    "LeadingMonomial": """\
> P<x,y> := PolynomialRing(Rationals(), 2); LeadingMonomial(3*x*y^2 - 5*x);
x*y^2""",
    "Content": """\
> P<x> := PolynomialRing(Integers()); Content(6*x^2 - 9*x + 3);
3""",
    "PrimitivePart": """\
> P<x> := PolynomialRing(Integers()); PrimitivePart(-6*x^2 + 9*x - 3);
-2*x^2 + 3*x - 1""",
    "ContentAndPrimitivePart": """\
> P<x> := PolynomialRing(Integers()); ContentAndPrimitivePart(6*x^2 - 9*x + 3);
3 2*x^2 - 3*x + 1""",
    "Contpp": """\
> P<x> := PolynomialRing(Integers()); Contpp(10*x - 4);
2 5*x - 2""",
    "HasRoot": """\
> P<x> := PolynomialRing(Rationals()); HasRoot(x^2 - 1/4); HasRoot(x^2 + 1);
true -1/2
false""",
    "IsMonic": """\
> P<x> := PolynomialRing(Integers()); IsMonic(x^2 - 3), IsMonic(2*x);
true false""",
    "Reductum": """\
> P<x> := PolynomialRing(Integers()); Reductum(3*x^4 - x + 5);
-x + 5""",
    "TrailingTerm": """\
> P<x> := PolynomialRing(Integers()); TrailingTerm(3*x^4 - 2*x);
-2*x""",
    "TrailingCoefficient": """\
> P<x> := PolynomialRing(Integers()); TrailingCoefficient(3*x^4 - 2*x);
-2""",
    "Exponents": """\
> P<x> := PolynomialRing(Integers()); Exponents(x^5 + 2*x^3);
[ 3 .. 5 ]""",
    "Support": """\
> P<x> := PolynomialRing(Integers()); Support(x^5 + 2*x^3);
[ 3, 5 ]""",
    "SquarefreePart": """\
> P<x> := PolynomialRing(Integers()); SquarefreePart((x - 1)^3*(2*x + 1)^2); SquarefreePart(4*x^2 - 4);
2*x^2 - x - 1
4*x^2 - 4""",
    "IsDivisibleBy": """\
> P<x> := PolynomialRing(Integers()); IsDivisibleBy(x^3 - 1, x - 1); IsDivisibleBy(x^2 + 1, x - 1);
true x^2 + x + 1
false""",
    "Interpolation": """\
> P<x> := PolynomialRing(Rationals()); Interpolation([Rationals() | 1, 2, 3], [Rationals() | 1, 4, 9]);
x^2""",
    "ChebyshevT": """\
> P<x> := PolynomialRing(Integers()); ChebyshevT(5);
16*x^5 - 20*x^3 + 5*x""",
    "ChebyshevFirst": """\
> P<x> := PolynomialRing(Integers()); ChebyshevFirst(3);
4*x^3 - 3*x""",
    "ChebyshevU": """\
> P<x> := PolynomialRing(Integers()); ChebyshevU(5);
16*x^4 - 12*x^2 + 1""",
    "ChebyshevSecond": """\
> P<x> := PolynomialRing(Integers()); ChebyshevSecond(3);
4*x^2 - 1""",
    "HermitePolynomial": """\
> P<x> := PolynomialRing(Integers()); HermitePolynomial(4);
16*x^4 - 48*x^2 + 12""",
    "LegendrePolynomial": """\
> P<x> := PolynomialRing(Rationals()); LegendrePolynomial(4);
35/8*x^4 - 15/4*x^2 + 3/8""",
    "BernoulliPolynomial": """\
> P<x> := PolynomialRing(Rationals()); BernoulliPolynomial(4);
x^4 - 2*x^3 + x^2 - 1/30""",
    "CyclotomicPolynomial": """\
> P<x> := PolynomialRing(Integers()); CyclotomicPolynomial(12);
x^4 - x^2 + 1""",
    "SwinnertonDyerPolynomial": """\
> P<x> := PolynomialRing(Integers()); SwinnertonDyerPolynomial(3);
x^8 - 40*x^6 + 352*x^4 - 960*x^2 + 576""",
    "LaguerrePolynomial": """\
> P<x> := PolynomialRing(Rationals()); LaguerrePolynomial(3); LaguerrePolynomial(2, 1/2);
-1/6*x^3 + 3/2*x^2 - 3*x + 1
1/2*x^2 - 5/2*x + 15/8""",
    "GegenbauerPolynomial": """\
> P<x> := PolynomialRing(Rationals()); GegenbauerPolynomial(3, 1/2); GegenbauerPolynomial(2, 3);
5/2*x^3 - 3/2*x
24*x^2 - 3""",
    "DicksonFirst": """\
> P<x> := PolynomialRing(Integers()); DicksonFirst(4, 3);
x^4 - 12*x^2 + 18""",
    "DicksonSecond": """\
> P<x> := PolynomialRing(Integers()); DicksonSecond(4, 3);
x^4 - 9*x^2 + 9""",
    "LeadingTerm": """\
> P<x,y> := PolynomialRing(Rationals(), 2);
> f := x^2*y + 3*x*y^2 - 1;
> LeadingTerm(f);
x^2*y""",
    "GroebnerBasis": """\
> P<x,y> := PolynomialRing(Rationals(), 2);
> I := ideal<P | x^2 - y, x*y - 1>;
> GroebnerBasis(I);
[
    x - y^2,
    y^3 - 1
]""",
    "Degree": """\
> P<x> := PolynomialRing(Integers());
> Degree(x^5 - x);
5
> Degree(P ! 7);
0
> Degree(P ! 0);
-1
> K<a> := NumberField(x^2 + 1);
> Degree(K);
2""",
    "Coefficients": """\
> P<x> := PolynomialRing(Integers());
> Coefficients(2*x^3 - x + 7);
[ 7, -1, 0, 2 ]""",
    "Coefficient": """\
> P<x> := PolynomialRing(Integers());
> Coefficient(2*x^3 - x + 7, 1);
-1""",
    "LeadingCoefficient": """\
> P<x> := PolynomialRing(Integers());
> LeadingCoefficient(5*x^2 + x);
5""",
    "Evaluate": """\
> P<x> := PolynomialRing(Integers());
> f := x^2 + 1;
> Evaluate(f, 3);
10
> Evaluate(f, 1/2);
5/4
> Evaluate(f, GF(5) ! 2);
0""",
    "Derivative": """\
> P<x> := PolynomialRing(Integers());
> Derivative(x^4 + 3*x);
4*x^3 + 3""",
    "Integral": """\
> P<x> := PolynomialRing(Rationals());
> Integral(3*x^2 + 1);
x^3 + x""",
    "Normalize": """\
> P<x> := PolynomialRing(Rationals());
> Normalize(2*x^2 + 4*x + 6);
x^2 + 2*x + 3""",
    "Normalise": """\
> P<x> := PolynomialRing(Rationals());
> Normalise(-3*x + 1);
x - 1/3""",
    "SquarefreeFactorization": """\
> P<x> := PolynomialRing(Rationals());
> SquarefreeFactorization((x - 1)^2 * (x + 2)^3);
[
    <x - 1, 2>,
    <x + 2, 3>
]""",
    "Discriminant": """\
> P<x> := PolynomialRing(Integers());
> Discriminant(x^2 + x + 1);
-3""",
    "Resultant": """\
> P<x> := PolynomialRing(Integers());
> Resultant(x^2 - 2, x - 3);
7""",
    "IsIrreducible": """\
> P<x> := PolynomialRing(Rationals());
> IsIrreducible(x^4 + 1), IsIrreducible(x^2 - 4);
true false""",
    "Roots": """\
> P<x> := PolynomialRing(Rationals());
> Roots((x - 2)^2 * (x + 5));
[ <-5, 1>, <2, 2> ]""",
    "FunctionField": """\
> F<x> := FunctionField(Rationals());
> F;
Univariate rational function field over Rational Field
Variables: x
> (x^2 + 1)/(x - 1);
(x^2 + 1)/(x - 1)""",
    "RationalFunctionField": """\
> F<t> := RationalFunctionField(GF(5));
> F;
Univariate rational function field over GF(5)
Variables: t""",
    "FieldOfFractions": """\
> P<u> := PolynomialRing(Integers());
> F<x> := FieldOfFractions(P);
> F;
Univariate rational function field over Integer Ring
Variables: x""",
    "FractionField": """\
> P<u> := PolynomialRing(Rationals());
> F<x> := FieldOfFractions(P);
> F;
Univariate rational function field over Rational Field
Variables: x""",
    "BaseField": """\
> F<x> := FunctionField(GF(5));
> BaseField(F);
Finite field of size 5""",
    "PartialFractionDecomposition": """\
> F<x> := FunctionField(Rationals());
> P<y> := IntegerRing(F);
> PartialFractionDecomposition(1/(x^2 - 1));
[
    <y - 1, 1, 1/2>,
    <y + 1, 1, -1/2>
]""",
    "SquarefreePartialFractionDecomposition": """\
> F<x> := FunctionField(Rationals());
> P<y> := IntegerRing(F);
> SquarefreePartialFractionDecomposition(1/(x^2 - 1));
[
    <y^2 - 1, 1, 1>
]""",
    "Gamma0": """\
> Gamma0(11);
Gamma_0(11)""",
    "ModularSymbols": """\
> M := ModularSymbols(23, 2, 1);
> Dimension(M);
3""",
    "Dimension": """\
> M := ModularSymbols(37, 2, 1);
> Dimension(M);
3
> Dimension(CuspidalSubspace(M));
2
> Dimension(CuspForms(23));
2""",
    "CuspidalSubspace": """\
> S := CuspidalSubspace(ModularSymbols(11, 2, 1));
> Dimension(S);
1""",
    "NewSubspace": """\
> Dimension(NewSubspace(CuspidalSubspace(ModularSymbols(22, 2, 1))));
0""",
    "HeckePolynomial": """\
> S := CuspidalSubspace(ModularSymbols(23, 2, 1));
> HeckePolynomial(S, 2);
x^2 + x - 1""",
    "HeckeOperator": """\
> S := CuspidalSubspace(ModularSymbols(11, 2, 1));
> T := HeckeOperator(S, 5);
> Coefficients(CharacteristicPolynomial(T));
[ -1, 1 ]""",
    "CharacteristicPolynomial": """\
> S := CuspidalSubspace(ModularSymbols(11, 2, 1));
> Coefficients(CharacteristicPolynomial(HeckeOperator(S, 2)));
[ 2, 1 ]""",
    "NewformDecomposition": """\
> S := CuspidalSubspace(ModularSymbols(33, 2, 1));
> #NewformDecomposition(NewSubspace(S));
1""",
    "DimensionCuspFormsGamma0": """\
> DimensionCuspFormsGamma0(37, 2);
2""",
    "DimensionNewCuspFormsGamma0": """\
> DimensionNewCuspFormsGamma0(22, 2);
0""",
    "CuspForms": """\
> Dimension(CuspForms(23, 2));
2""",
    "ModularForms": """\
> Dimension(ModularForms(1, 12));
2""",
    "Newforms": """\
> #Newforms(CuspForms(11, 2));
1""",
    "qExpansion": """\
> f := Newforms(CuspForms(11, 2))[1][1];
> qExpansion(f, 6);
q - 2*q^2 - q^3 + 2*q^4 + q^5 + O(q^6)""",
    "Points": """\
> E := EllipticCurve([GF(7) | 1, 3]); Points(E);
{@ (0 : 1 : 0), (4 : 1 : 1), (4 : 6 : 1), (5 : 0 : 1), (6 : 1 : 1), (6 : 6 : 1) 
@}""",
    "RationalPoints": """\
> E := EllipticCurve([GF(7) | 1, 3]); RationalPoints(E);
{@ (0 : 1 : 0), (4 : 1 : 1), (4 : 6 : 1), (5 : 0 : 1), (6 : 1 : 1), (6 : 6 : 1) 
@}""",
    "IsPoint": """\
> E := EllipticCurve([GF(7) | 1, 3]); IsPoint(E, 4); IsPoint(E, 0);
true (4 : 1 : 1)
false""",
    "IsSupersingular": """\
> IsSupersingular(EllipticCurve([GF(7) | 1, 0])); IsSupersingular(EllipticCurve([GF(7) | 1, 3]));
true
false""",
    "IsOrdinary": """\
> IsOrdinary(EllipticCurve([GF(7) | 1, 0])); IsOrdinary(EllipticCurve([GF(7) | 1, 3]));
false
true""",
    "IsOrder": """\
> E := EllipticCurve([GF(7) | 1, 3]); P := E![4, 1]; Order(P); IsOrder(P, 6); IsOrder(P, 3);
6
true
false""",
    "QuadraticTwist": """\
> QuadraticTwist(EllipticCurve([GF(7) | 1, 3]), 3);
Elliptic Curve defined by y^2 = x^3 + 2*x + 4 over GF(7)""",
    "IsIsogenous": """\
> E := EllipticCurve([GF(11) | 1, 0]); IsIsogenous(E, EllipticCurve([GF(11) | 0, 1]));
true""",
    "IsEllipticCurve": """\
> IsEllipticCurve([GF(7) | 1, 3]); IsEllipticCurve([GF(7) | 0, 0]);
true Elliptic Curve defined by y^2 = x^3 + x + 3 over GF(7)
false""",
    "EllipticCurveFromjInvariant": """\
> E := EllipticCurveFromjInvariant(GF(7)!3); jInvariant(E);
3""",
    "EllipticCurveWithjInvariant": """\
> E := EllipticCurveWithjInvariant(GF(7)!3); jInvariant(E);
3""",
    "bInvariants": """\
> bInvariants(EllipticCurve([1, 3]));
[ 0, 2, 12, -1 ]""",
    "cInvariants": """\
> cInvariants(EllipticCurve([1, 3]));
[ -48, -2592 ]""",
    "Curve": """\
> E := EllipticCurve([GF(7) | 1, 3]); P := E![4, 1]; Curve(P);
Elliptic Curve defined by y^2 = x^3 + x + 3 over GF(7)""",
    "Scheme": """\
> E := EllipticCurve([GF(7) | 1, 3]); P := E![4, 1]; Scheme(P);
Elliptic Curve defined by y^2 = x^3 + x + 3 over GF(7)""",
    "BaseChange": """\
> E := EllipticCurve([GF(7) | 1, 3]); #BaseChange(E, 2); #BaseChange(E, GF(7^3));
60
378""",
    "BaseExtend": """\
> E := EllipticCurve([GF(7) | 1, 3]); #BaseExtend(E, 2); #BaseExtend(E, GF(7^3));
60
378""",
    "IsIdentity": """\
> E := EllipticCurve([GF(7) | 1, 3]); IsIdentity(E!0); IsIdentity(E![4, 1]);
true
false""",
    "Id": """\
> Id(AbelianGroup([2, 3])); Id(EllipticCurve([GF(7) | 1, 3]));
0
(0 : 1 : 0)""",
    "Invariants": """\
> Invariants(AbelianGroup([6, 4]));
[ 2, 12 ]""",
    "AbelianInvariants": """\
> AbelianInvariants(AbelianGroup([6, 4]));
[ 2, 12 ]""",
    "IsId": """\
> E := EllipticCurve([GF(7) | 1, 3]); IsId(E!0); IsId(E![4, 1]);
true
false""",
    "WeilPairing": """\
> E := EllipticCurve([GF(7) | 0, 2]); WeilPairing(E![0, 3], E![3, 1], 3);
4""",
    "EllipticCurve": """\
> E := EllipticCurve([0, 0, 1, -1, 0]);
> Conductor(E);
37
> aInvariants(E);
[ 0, 0, 1, -1, 0 ]
> jInvariant(E);
110592/37
> Discriminant(E);
37
> Conductor(EllipticCurve("11a1"));
11""",
    "Alt": """\
> A := Alt(4);
> #A;
12
> A.1;
(1, 2)(3, 4)""",
    "CyclicGroup": """\
> C := CyclicGroup(6);
> C.1;
(1, 2, 3, 4, 5, 6)
> IsAbelian(C);
true""",
    "Orbits": """\
> H := sub<Sym(5) | (1,2), (3,4,5)>;
> Orbits(H);
[
    GSet{@ 1, 2 @},
    GSet{@ 3, 4, 5 @}
]""",
    "Orbit": """\
> Orbit(Sym(5), 3);
GSet{@ 3, 4, 5, 1, 2 @}""",
    "Stabilizer": """\
> #Stabilizer(Sym(6), 2);
120""",
    "Stabiliser": """\
> #Stabiliser(Sym(6), 2);
120""",
    "IsTransitive": """\
> IsTransitive(sub<Sym(5) | (1,2), (3,4,5)>);
false""",
    "IsAbelian": """\
> IsAbelian(Alt(4));
false""",
    "IsSolvable": """\
> IsSolvable(Alt(5));
false
> IsSolvable(Sym(4));
true""",
    "AlternatingGroup": """\
> AlternatingGroup(5);
Permutation group acting on a set of cardinality 5
Order = 60 = 2^2 * 3 * 5
    (3, 4, 5)
    (1, 2, 3)""",
    "CycleStructure": """\
> CycleStructure(Sym(7)!(1,2,3)(4,5));
[ <3, 1>, <2, 1>, <1, 2> ]""",
    "CycleDecomposition": """\
> CycleDecomposition(Sym(6)!(1,4,2)(3,6));
[
    {@ 1, 4, 2 @},
    {@ 3, 6 @},
    {@ 5 @}
]""",
    "Cycle": """\
> Cycle(Sym(6)!(1,4,2)(3,6), 2);
{@ 2, 1, 4 @}""",
    "Fix": """\
> Fix(Sym(6)!(1,4,2)); Fix(sub<Sym(6) | (1,2), (4,5)>);
{ 3, 5, 6 }
{ 3, 6 }""",
    "Exponent": """\
> Exponent(Sym(4)); Exponent(DihedralGroup(6));
12
6""",
    "FactoredOrder": """\
> FactoredOrder(Sym(5));
[ <2, 3>, <3, 1>, <5, 1> ]""",
    "IsNilpotent": """\
> IsNilpotent(DihedralGroup(4)); IsNilpotent(Sym(3));
true
false""",
    "Rep": """\
> Rep(Sym(3));
Id($)""",
    "Representative": """\
> Representative(Sym(3));
Id($)""",
    "GSet": """\
> GSet(Alt(4));
GSet{@ 1, 2, 3, 4 @}""",
    "GeneratorsSequence": """\
> GeneratorsSequence(Sym(4));
[
    (1, 2, 3, 4),
    (1, 2)
]""",
    "NumberOfGenerators": """\
> NumberOfGenerators(Sym(4));
2""",
    "IsCyclic": """\
> IsCyclic(sub<Sym(5) | (1,2,3), (4,5)>); IsCyclic(Sym(3));
true
false""",
    "IsSimple": """\
> IsSimple(Alt(5)); IsSimple(Alt(4)); IsSimple(CyclicGroup(7));
true
false
true""",
    "IsPerfect": """\
> IsPerfect(Alt(5)); IsPerfect(Sym(5));
true
false""",
    "IsSoluble": """\
> IsSoluble(Sym(4)); IsSoluble(Alt(5));
true
false""",
    "IsTrivial": """\
> IsTrivial(sub<Sym(3) | >); IsTrivial(Alt(3));
true
false""",
    "IsElementaryAbelian": """\
> IsElementaryAbelian(sub<Sym(4) | (1,2)(3,4), (1,3)(2,4)>); IsElementaryAbelian(CyclicGroup(4));
true
false""",
    "IsAlternating": """\
> IsAlternating(sub<Sym(4) | (1,2,3), (2,3,4)>); IsAlternating(Sym(4));
true
false""",
    "IsAltsym": """\
> IsAltsym(Sym(5)); IsAltsym(DihedralGroup(5));
true
false""",
    "IsRegular": """\
> IsRegular(CyclicGroup(4)); IsRegular(DihedralGroup(4));
true
false""",
    "IsSemiregular": """\
> IsSemiregular(sub<Sym(4) | (1,2)(3,4)>); IsSemiregular(sub<Sym(4) | (1,2)>);
true
false""",
    "Transitivity": """\
> Transitivity(Sym(5)); Transitivity(Alt(5)); Transitivity(DihedralGroup(5));
5
3
1""",
    "IsNormal": """\
> IsNormal(Sym(4), Alt(4)); IsNormal(Sym(4), sub<Sym(4) | (1,2,3)>);
true
false""",
    "NormalClosure": """\
> #NormalClosure(Sym(4), sub<Sym(4) | (1,2)(3,4)>);
4""",
    "Core": """\
> #Core(Sym(4), sub<Sym(4) | (1,2,3,4), (1,3)>);
4""",
    "CommutatorSubgroup": """\
> #CommutatorSubgroup(Alt(4), Sym(4)); #CommutatorSubgroup(Sym(5));
12
60""",
    "DerivedSeries": """\
> [ #H : H in DerivedSeries(Sym(4)) ]; [ #H : H in DerivedSeries(Sym(5)) ];
[ 24, 12, 4, 1 ]
[ 120, 60 ]""",
    "DerivedLength": """\
> DerivedLength(Sym(4));
3""",
    "LowerCentralSeries": """\
> [ #H : H in LowerCentralSeries(DihedralGroup(8)) ];
[ 16, 4, 2, 1 ]""",
    "ChiefSeries": """\
> [ #H : H in ChiefSeries(Sym(4)) ];
[ 24, 12, 4, 1 ]""",
    "CompositionSeries": """\
> [ #H : H in CompositionSeries(Sym(4)) ];
[ 24, 12, 4, 2, 1 ]""",
    "FittingSubgroup": """\
> #FittingSubgroup(Sym(4));
4""",
    "FrattiniSubgroup": """\
> #FrattiniSubgroup(DihedralGroup(8));
4""",
    "MinimalNormalSubgroups": """\
> [ #H : H in MinimalNormalSubgroups(Sym(4)) ];
[ 4 ]""",
    "pCore": """\
> #pCore(Sym(4), 2);
4""",
    "Radical": """\
> #Radical(Sym(5));
1""",
    "Socle": """\
> #Socle(PermutationGroup<10 | (1,2,3,4,5), (1,2,3), (6,7,8,9,10), (6,7,8)>);
3600""",
    "SolubleRadical": """\
> #SolubleRadical(Sym(4));
24""",
    "SolvableRadical": """\
> #SolvableRadical(Sym(4));
24""",
    "Sylow": """\
> #Sylow(Sym(9), 2);
128""",
    "UpperCentralSeries": """\
> [ #H : H in UpperCentralSeries(DihedralGroup(8)) ];
[ 1, 2, 4, 16 ]""",
    "NilpotencyClass": """\
> NilpotencyClass(DihedralGroup(8)); NilpotencyClass(Sym(3));
3
-1""",
    "SolubleResidual": """\
> #SolubleResidual(Sym(5)); #SolubleResidual(Sym(4));
60
1""",
    "Centre": """\
> #Centre(DihedralGroup(4)); #Centre(Sym(4));
2
1""",
    "Transversal": """\
> T, f := Transversal(Sym(3), sub<Sym(3) | (1,2)>); T; f(Sym(3)!(2,3));
{@
    Id($),
    (1, 2, 3),
    (1, 3, 2)
@}
(1, 3, 2)""",
    "RightTransversal": """\
> T, f := RightTransversal(Sym(3), sub<Sym(3) | (1,2)>); T; f(Sym(3)!(2,3));
{@
    Id($),
    (1, 2, 3),
    (1, 3, 2)
@}
(1, 3, 2)""",
    "CosetAction": """\
> f, I, K := CosetAction(Sym(4), sub<Sym(4) | (1,2,3,4), (1,3)>); #I; #K; Degree(I);
6
4
3""",
    "CosetImage": """\
> #CosetImage(Sym(4), sub<Sym(4) | (1,2,3,4), (1,3)>);
6""",
    "CosetKernel": """\
> #CosetKernel(Sym(4), sub<Sym(4) | (1,2,3,4), (1,3)>);
4""",
    "GL": """\
> GL(2, GF(3));
GL(2, GF(3))""",
    "GeneralLinearGroup": """\
> G := GL(2, 3);
> GeneralLinearGroup(2, GF(3)) eq G;
true""",
    "SL": """\
> S := SL(2, 5);
> #S;
120""",
    "SpecialLinearGroup": """\
> #SpecialLinearGroup(2, 3);
24""",
    "WreathProduct": """\
> WreathProduct(Sym(3), Sym(2));
Permutation group acting on a set of cardinality 6
Order = 72 = 2^3 * 3^2
    (1, 4)(2, 5)(3, 6)
    (1, 2, 3)
    (1, 2)""",
    "CharacterTable": "> #CharacterTable(Sym(4));\n5",
    "InnerProduct": "> T := CharacterTable(Sym(3)); InnerProduct(T[3]^2, T[3]);\n1",
    "DerivedSubgroup": """\
> #DerivedSubgroup(Sym(4));
12""",
    "SymmetricGroup": "> G := SymmetricGroup(4); #G;\n24",
    "SylowSubgroup": "> G := SymmetricGroup(4); S := SylowSubgroup(G, 2); #S;\n8",
    "Normalizer": "> G := SymmetricGroup(4); N := Normalizer(G, sub<G | G!(1,2,3)>); #N;\n6",
    "Center": "> G := SymmetricGroup(4); Order(Center(G));\n1",
    "DirectProduct": "> D := DirectProduct(CyclicGroup(2), CyclicGroup(3)); #D;\n6",
    "NormalSubgroups": "> G := SymmetricGroup(4); #NormalSubgroups(G);\n4",
    "Subgroups": "> #Subgroups(Sym(3));\n4",
    "Ngens": """\
> G := PermutationGroup<4 | (1,2,3,4), (1,3)>;
> Ngens(G);
2""",
    "ConjugacyClasses": """\
> G := Sym(4);
> #ConjugacyClasses(G);
5
> ConjugacyClasses(G)[3];
<2, 6, (1, 2)>""",
    "Classes": """\
> [ c[2] : c in Classes(Alt(5)) ];
[ 1, 15, 20, 12, 12 ]""",
    "NumberOfClasses": """\
> NumberOfClasses(Sym(5));
7""",
    "Nclasses": """\
> Nclasses(CyclicGroup(12));
12""",
    "TraceOfFrobenius": """\
> E := EllipticCurve([0, -1, 1, 0, 0]);
> TraceOfFrobenius(E, 7);
-2""",
    "Conductor": """\
> Conductor(EllipticCurve([1, 0, 0, 0, 1]));
433""",
    "Genus": "> R<x> := PolynomialRing(GF(5)); Genus(HyperellipticCurve(x^5-x+1));\n2",
    "HyperellipticCurve": """\
> P<x> := PolynomialRing(Rationals());
> HyperellipticCurve(x^4 + 4*x + 4);
Hyperelliptic Curve defined by y^2 = x^4 + 4*x + 4 over Rational Field""",
    "FourDescent": """\
> P<x> := PolynomialRing(Rationals());
> #FourDescent(HyperellipticCurve(x^4 + 4*x + 4));
1""",
    "aInvariants": """\
> aInvariants(EllipticCurve([3, 5]));
[ 0, 0, 0, 3, 5 ]""",
    "jInvariant": """\
> jInvariant(EllipticCurve([0, 0, 1, -1, 0]));
110592/37""",
    "CremonaReference": """\
> CremonaReference(EllipticCurve([0, -1, 1, -10, -20]));
11a1""",
    "TwoTorsionSubgroup": """\
> #TwoTorsionSubgroup(EllipticCurve([-9,0]));
4""",
    "IsMinimalModel": """\
> IsMinimalModel(EllipticCurve([-81,0]));
false""",
    "TorsionSubgroup": """\
> #TorsionSubgroup(EllipticCurve([0, -1, 1, -10, -20]));
5""",
    "Rank": """\
> Rank(EllipticCurve([0, 0, 1, -1, 0]));
1
> Rank(Matrix(Integers(), 2, 2, [1, 2, 2, 4]));
1""",
    "NumberField": """\
> P<x> := PolynomialRing(Integers());
> K<a> := NumberField(x^3 - 2);
> a^4;
2*a
> Degree(K);
3
> Norm(a + 1);
3""",
    "QuadraticField": """\
> K<w> := QuadraticField(-5);
> w^2;
-5""",
    "MaximalOrder": """\
> K := QuadraticField(5);
> Discriminant(MaximalOrder(K));
5""",
    "RingOfIntegers": """\
> K := QuadraticField(-3);
> Discriminant(RingOfIntegers(K));
-3""",
    "Signature": """\
> P<x> := PolynomialRing(Integers());
> Signature(NumberField(x^3 - 2));
1 1""",
    "IntegralBasis": """\
> K<w> := QuadraticField(13);
> IntegralBasis(K)[2];
1/2*(w + 1)""",
    "ClassNumber": """\
> ClassNumber(QuadraticField(-23));
3""",
    "ClassGroup": """\
> G := ClassGroup(QuadraticField(-14));
> #G;
4""",
    "CyclotomicField": """\
> K<z> := CyclotomicField(5);
> z^5;
1
> Degree(K);
4""",
    "Basis": """\
> K<w> := QuadraticField(-5);
> Basis(K);
[ 1, w ]""",
    "BaseRing": """\
> P<x> := PolynomialRing(GF(7));
> BaseRing(P);
Finite field of size 7""",
    "CoefficientRing": """\
> CoefficientRing(Matrix(Rationals(), 2, 2, [1, 2, 3, 4]));
Rational Field""",
    "UnitGroup": """\
> U := UnitGroup(QuadraticField(-1));
> #U;
4""",
    "Regulator": """\
> Round(1000 * Regulator(QuadraticField(5)));
481""",
    "UnitRank": """\
> P<x> := PolynomialRing(Integers());
> UnitRank(NumberField(x^3 - 2));
1""",
    "Decomposition": """\
> O := MaximalOrder(QuadraticField(-1));
> #Decomposition(O, 5);
2""",
    "RamificationIndex": """\
> O := MaximalOrder(QuadraticField(-5));
> RamificationIndex(Decomposition(O, 2)[1][1]);
2""",
    "Norm": """\
> K<w> := QuadraticField(7);
> Norm(3 + w);
2""",
    "Trace": """\
> K<w> := QuadraticField(7);
> Trace(3 + w);
6""",
    "MinimalPolynomial": """\
> K<w> := QuadraticField(7);
> MinimalPolynomial(1 + w);
$.1^2 - 2*$.1 - 6""",
    "SwapRows": """\
> A := Matrix(2, 2, [1, 2, 3, 4]);
> SwapRows(A, 1, 2);
[3 4]
[1 2]""",
    "SwapColumns": """\
> A := Matrix(2, 2, [1, 2, 3, 4]);
> SwapColumns(A, 1, 2);
[2 1]
[4 3]""",
    "AddRow": """\
> A := Matrix(2, 2, [1, 2, 3, 4]);
> AddRow(A, 10, 1, 2);
[ 1  2]
[13 24]""",
    "AddColumn": """\
> A := Matrix(2, 2, [1, 2, 3, 4]);
> AddColumn(A, 10, 1, 2);
[ 1 12]
[ 3 34]""",
    "MultiplyRow": """\
> A := Matrix(2, 2, [1, 2, 3, 4]);
> MultiplyRow(A, 5, 2);
[ 1  2]
[15 20]""",
    "MultiplyColumn": """\
> A := Matrix(2, 2, [1, 2, 3, 4]);
> MultiplyColumn(A, 5, 2);
[ 1 10]
[ 3 20]""",
    "RemoveRow": """\
> A := Matrix(3, 2, [1, 2, 3, 4, 5, 6]);
> RemoveRow(A, 2);
[1 2]
[5 6]""",
    "RemoveColumn": """\
> A := Matrix(2, 3, [1, 2, 3, 4, 5, 6]);
> RemoveColumn(A, 1);
[2 3]
[5 6]""",
    "Matrix": """\
> A := Matrix(Integers(), 2, 3, [1, 2, 3, 4, 5, 6]);
> A;
[1 2 3]
[4 5 6]
> Transpose(A);
[1 4]
[2 5]
[3 6]
> B := Matrix(Rationals(), [[1, 2], [3, 4]]);
> Determinant(B);
-2
> B^-1;
[  -2    1]
[ 3/2 -1/2]""",
    "HermiteForm": """\
> HermiteForm(Matrix(Integers(), 2, 2, [2, 4, 3, 1]));
[ 1  7]
[ 0 10]""",
    "EchelonForm": """\
> EchelonForm(Matrix(Rationals(), 2, 3, [1, 2, 3, 2, 4, 7]));
[1 2 0]
[0 0 1]""",
    "Kernel": """\
> Kernel(Matrix(Integers(), 3, 2, [1, 2, 2, 4, 3, 6]));
RSpace of degree 3, dimension 2 over Integer Ring
Echelonized basis:
( 1  1 -1)
( 0  3 -2)""",
    "NullSpace": """\
> NullSpace(Matrix(Rationals(), 2, 1, [2, 4]));
Vector space of degree 2, dimension 1 over Rational Field
Echelonized basis:
(   1 -1/2)""",
    "Nullspace": """\
> Nullspace(Matrix(GF(5), 2, 2, [1, 2, 2, 4]));
Vector space of degree 2, dimension 1 over GF(5)
Echelonized basis:
(1 2)""",
    "SmithForm": """\
> D := SmithForm(Matrix(Integers(), 2, 2, [2, 4, 6, 8]));
> D;
[2 0]
[0 4]""",
    "ElementaryDivisors": """\
> ElementaryDivisors(Matrix(Integers(), 2, 2, [2, 4, 6, 8]));
[ 2, 4 ]""",
    "LLL": """\
> LLL(Matrix(Integers(), 2, 2, [1, 0, 99, 1]));
[1 0]
[0 1]""",
    "Determinant": """\
> Determinant(Matrix(Integers(), 3, 3, [2, 0, 1, 1, 3, 0, 0, 1, 4]));
25""",
    "Transpose": """\
> Transpose(Matrix(Integers(), 2, 3, [1, 2, 3, 4, 5, 6]));
[1 4]
[2 5]
[3 6]""",
    "NumberOfRows": """\
> NumberOfRows(Matrix(Integers(), 2, 3, [1, 2, 3, 4, 5, 6]));
2""",
    "NumberOfColumns": """\
> NumberOfColumns(Matrix(Integers(), 2, 3, [1, 2, 3, 4, 5, 6]));
3""",
    "Nrows": """\
> Nrows(Matrix(Integers(), 4, 1, [1, 2, 3, 4]));
4""",
    "Ncols": """\
> Ncols(Matrix(Integers(), 4, 1, [1, 2, 3, 4]));
1""",
    "Coercion": """\
> f := Coercion(Integers(), Rationals());
> f;
Mapping from: Integer Ring to Rational Field
> f(3);
3""",
    "Domain": """\
> f := map< Integers() -> Rationals() | n :-> n / 2 >;
> Domain(f);
Integer Ring""",
    "Codomain": """\
> f := map< Integers() -> Rationals() | n :-> n / 2 >;
> Codomain(f);
Rational Field""",
    "Image": """\
> f := map< {1, 2, 3} -> Integers() | [<1, 5>, <2, 5>, <3, 7>] >;
> Image(f);
{ 5, 7 }""",
    "Inverse": """\
> f := map< Integers() -> Integers() | n :-> n + 4, m :-> m - 4 >;
> g := Inverse(f);
> g(10);
6""",
    "Error": """\
> e := Error("too small"); e`Object; try error e; catch f print "caught:", f`Object; end try;
too small
caught: too small""",
    "SetVerbose": """\
> SetVerbose("User1", 1); vprint User1: "working"; SetVerbose("User1", 0); vprint User1: "silent";
working""",
    "GetVerbose": """\
> GetVerbose("User1"); SetVerbose("User1", 1); GetVerbose("User1");
0
1""",
    "IsVerbose": """\
> SetVerbose("LLL", 2); IsVerbose("LLL"); IsVerbose("LLL", 3);
true
false""",
    "AssociativeArray": """\
> A := AssociativeArray(); A["x"] := 5; A["x"];
5""",
    "IsDefined": """\
> IsDefined([4, 5], 2); IsDefined([4, 5], 3);
true
false""",
    "Keys": """\
> A := AssociativeArray(); A[1] := 5; A[4] := 6; Keys(A);
{ 1, 4 }""",
    "Strings": """\
> Strings(); "a" in Strings();
String structure
true""",
}


# An intrinsic of several signatures (lib/_magma.py's _signature: one name,
# a function for each type of argument) has an entry for each signature
# Sagebrush implements: name -> {its types, as "T" or "T1, T2": (summary,
# example)}, written for Sagebrush.  (Its TABLE summary and EXAMPLES entry
# are for the name as a whole.)
SIGNATURES = {
    "WeightDistribution": {
        "Code": ("The weights occurring in a linear code paired with their multiplicities.", "> WeightDistribution(HammingCode(GF(2),2));\n[ <0, 1>, <3, 1> ]"),
    },
    "HammingCode": {
        "FldFin, RngIntElt": ("The Hamming code of order r over the finite field F.", "> Dimension(HammingCode(GF(2),3));\n4"),
    },
    "DerivedGroup": {
        "GrpPerm": ("The commutator subgroup of a permutation group, also called DerivedSubgroup.", "> #DerivedGroup(Sym(3));\n3"),
    },
    "BadPrimes": {
        "CrvEll": ("The primes dividing the minimal discriminant of an elliptic curve over the rationals.", "> BadPrimes(EllipticCurve([0,0,8,-16,0]));\n[ 37 ]"),
    },
    "MinimalModel": {
        "CrvEll": ("The reduced global minimal model of an elliptic curve over the rationals. Only the curve is available.", "> Discriminant(MinimalModel(EllipticCurve([0,0,8,-16,0])));\n37"),
    },
    "Genus": {
        "CrvHyp": ("The genus of a smooth hyperelliptic curve of odd degree over a finite field of odd characteristic.", "> R<x> := PolynomialRing(GF(5)); Genus(HyperellipticCurve(x^5-x+1));\n2"),
    },
    "Coercion": {
        "Str, Str": ("The coercion map from D to C: an element of D, coerced into C; the preimage of y is D!y.",
                     "> Coercion(Integers(), GF(7))(10);\n3"),
    },
    "Vector": {
        "SeqEnum": ("A vector of the integers or rationals of a sequence (over the rationals if any is not an integer).",
                    "> Vector([3, -1]);\n( 3 -1)"),
        "Rng, SeqEnum": ("A vector over the integers, rationals or a finite field, with entries coerced from the sequence.",
                         "> Vector(Rationals(), [1, 2]) * Matrix(Rationals(), 2, 2, [1, 2, 3, 4]);\n( 7 10)"),
    },
    "Solution": {
        "RngIntElt, RngIntElt, RngIntElt": ("The least x >= 0 with a*x = b modulo m, and the modulus of all solutions; -1 where there is none.",
                                            "> Solution(6, 10, 14);\n4 7"),
        "SeqEnum, SeqEnum, SeqEnum": ("The least x >= 0 with a[i]*x = b[i] modulo m[i] for every i, or -1 where there is none.",
                                      "> Solution([3, 5], [2, 1], [7, 9]);\n38"),
        "MtrxS, ModTupRngElt": ("The unique vector v with v * A = w, over A's ring; an error when there is none.",
                                "> Solution(Matrix(Integers(), 2, 2, [2, 0, 0, 2]), Vector(Integers(), [2, 4]));\n(1 2)"),
    },
    "Submatrix": {
        "Mtrx, RngIntElt, RngIntElt, RngIntElt, RngIntElt": ("The p by q block of a matrix whose top left entry is in row i, column j.",
                                                             "> Submatrix(Matrix(Integers(), 2, 3, [1, 2, 3, 4, 5, 6]), 1, 2, 2, 2);\n[2 3]\n[5 6]"),
    },
    "Subsets": {
        "SetEnum": ("The set of all subsets of a set.", "> #Subsets({1, 2, 3});\n8"),
        "SetEnum, RngIntElt": ("The set of the subsets of a set that have k elements.", "> #Subsets({1..10}, 3);\n120"),
    },
    "Sym": {
        "RngIntElt": ("The symmetric group on 1 .. n; i^p is the image of i under a permutation p.",
                      "> G := Sym(3);\n> p := G!(1, 2, 3);\n> [i^p : i in [1..3]];\n[ 2, 3, 1 ]"),
        "SetEnum": ("All permutations of the given set, which must be {1..n} with n positive.",
                    "> Sym({1,2,3});\nSymmetric group acting on a set of cardinality 3\nOrder = 6 = 2 * 3"),
        "Cat, RngIntElt": ("Sym(GrpPerm, n): the same group as Sym(n); another category is refused.",
                           "> #Sym(GrpPerm, 4);\n24"),
        "Cat, SetEnum": ("Sym(GrpPerm, S): the same group as Sym(S); another category is refused.",
                         "> #Sym(GrpPerm, {1,2,3});\n6"),
    },
    "Alt": {
        "RngIntElt": ("The alternating group on 1 .. n.", "> Order(Alt(5));\n60"),
        "Cat, RngIntElt": ("Alt(GrpPerm, n): the same group as Alt(n); another category is refused.",
                           "> #Alt(GrpPerm, 5);\n60"),
    },
    "CyclicGroup": {
        "RngIntElt": ("The cyclic group of order n, generated by (1, 2, ..., n).", "> #CyclicGroup(7);\n7"),
        "Cat, RngIntElt": ("CyclicGroup(GrpPerm, n): the same group as CyclicGroup(n); another category is refused.",
                           "> #CyclicGroup(GrpPerm, 7);\n7"),
    },
    "Orbits": {
        "GrpPerm": ("The orbits on 1 .. n, smallest first, each from its least point.", "> #Orbits(PermutationGroup<6 | (1,6,2,5)>);\n3"),
    },
    "Orbit": {
        "GrpPerm, SetEnum": ("The images of a set of points under a permutation group.",
            "> Orbit(Alt(4), {1,2});\nGSet{@\n    { 1, 2 },\n    { 2, 3 },\n    { 1, 4 },\n    { 1, 3 },\n    { 2, 4 },\n    { 3, 4 }\n@}"),
        "GrpPerm, RngIntElt": ("The orbit of the point x, in the order its points are reached.", "> Orbit(Alt(5), 2);\nGSet{@ 2, 3, 4, 1, 5 @}"),
    },
    "Stabilizer": {
        "GrpPerm, SeqEnum": ("The elements of a permutation group that fix every point in a sequence.",
            "> #Stabilizer(Sym(5), [1,2]);\n6"),
        "GrpPerm, SetEnum": ("The elements of a permutation group that map a set of points to itself.",
            "> #Stabilizer(Sym(7), {2,3,5});\n144"),
        "GrpPerm, RngIntElt": ("The subgroup fixing the point x (its generators are Sagebrush's own).", "> #Stabilizer(Alt(5), 5);\n12"),
    },
    "Stabiliser": {
        "GrpPerm, SetEnum": ("Stabilizer's other spelling: the elements that map a set of points to itself.",
            "> #Stabiliser(Alt(6), {1,4});\n24"),
        "GrpPerm, RngIntElt": ("Stabilizer's other spelling: the subgroup fixing the point x.", "> #Stabiliser(Alt(5), 5);\n12"),
    },
    "IsTransitive": {
        "GrpPerm, RngIntElt": ("Whether a permutation group is k-transitive.",
            "> IsTransitive(Alt(5), 3); IsTransitive(Alt(5), 4);\ntrue\nfalse"),
        "GrpPerm": ("Whether the group has one orbit on 1 .. n.", "> IsTransitive(Sym(5));\ntrue"),
    },
    "IsAbelian": {
        "GrpPerm": ("Whether all elements of the group commute.", "> IsAbelian(CyclicGroup(6));\ntrue"),
        "GrpAb": ("An abelian group is abelian.", "> IsAbelian(AbelianGroup([4, 6]));\ntrue"),
    },
    "IsSolvable": {
        "GrpPerm": ("Whether the group's derived series reaches the trivial group.", "> IsSolvable(Alt(6));\nfalse"),
    },
    "CharacterTable": {
        "GrpPerm": ("The ordinary character table of a permutation group. The order is Sagebrush's own: rows by increasing degree, the trivial character first; columns as ConjugacyClasses lists the classes, and where it only counts them, by the order of their elements, then by length. x(g) is the value of the character x at g.", "> #CharacterTable(Sym(4));\n5"),
    },
    "InnerProduct": {
        "ModTupFldElt, ModTupFldElt": ("The bilinear inner product of two vectors over the same finite field or the rationals.",
                                       "> A := Matrix(GF(5),2,2,[3,1,2,2]); InnerProduct(A[1],A[2]);\n3"),
        "AlgChtrElt, AlgChtrElt": ("The inner product of two characters of the same group. Use a power or product for a tensor character.", "> T := CharacterTable(Sym(3)); InnerProduct(T[3]^2, T[3]);\n1"),
    },
    "DerivedSubgroup": {
        "GrpPerm": ("The subgroup generated by the commutators (its generators are Sagebrush's own).", "> #DerivedSubgroup(Alt(5));\n60"),
    },
    "SymmetricGroup": {
        "RngIntElt": ("The symmetric group on 1 .. n, also written Sym(n).", "> G := SymmetricGroup(4); #G;\n24"),
        "SetEnum": ("All permutations of the given set, which must be {1..n} with n positive.",
                    "> SymmetricGroup({1,2,3});\nSymmetric group acting on a set of cardinality 3\nOrder = 6 = 2 * 3"),
        "Cat, RngIntElt": ("SymmetricGroup(GrpPerm, n): the same group as SymmetricGroup(n); another category is refused.",
                           "> #SymmetricGroup(GrpPerm, 4);\n24"),
        "Cat, SetEnum": ("SymmetricGroup(GrpPerm, S): the same group as SymmetricGroup(S); another category is refused.",
                         "> #SymmetricGroup(GrpPerm, {1,2,3});\n6"),
    },
    "SylowSubgroup": {
        "GrpPerm, RngIntElt": ("A subgroup of order the largest power of the prime p dividing the group order.", "> G := SymmetricGroup(4); S := SylowSubgroup(G, 2); #S;\n8"),
    },
    "Normalizer": {
        "GrpPerm, GrpPerm": ("The elements of G that conjugate its subgroup H to itself.", "> G := SymmetricGroup(4); N := Normalizer(G, sub<G | G!(1,2,3)>); #N;\n6"),
    },
    "Center": {
        "GrpPerm": ("The subgroup of elements commuting with every element of G.", "> G := SymmetricGroup(4); Order(Center(G));\n1"),
    },
    "DirectProduct": {
        "GrpPerm, GrpPerm": ("The direct product of two permutation groups acting on disjoint sets of points.", "> D := DirectProduct(CyclicGroup(2), CyclicGroup(3)); #D;\n6"),
    },
    "NormalSubgroups": {
        "GrpPerm": ("The normal subgroups of G, as records with their orders.", "> G := SymmetricGroup(4); #NormalSubgroups(G);\n4"),
    },
    "Subgroups": {
        "GrpPerm": ("The subgroups of G up to conjugacy, for counting with #.", "> #Subgroups(Sym(3));\n4"),
    },
    "Ngens": {
        "GrpPerm": ("The number of the group's generators.", "> Ngens(Alt(4));\n2"),
        "GrpAb": ("The number of the generators an abelian group is defined on.", "> Ngens(AbelianGroup([4, 6]));\n2"),
    },
    "AbelianGroup": {
        "CrvEll": ("The group of points of an elliptic curve over a finite field, as an abstract abelian group; the second value is the map to the curve.",
            "> E := EllipticCurve([GF(7) | 0, 2]); A := AbelianGroup(E); Invariants(A);\n[ 3, 3 ]"),
    },
    "Generators": {
        "GrpPerm": ("The generators of a permutation group as a set.",
            "> #Generators(Sym(4));\n2"),
        "CrvEll": ("Points that generate the group of points of an elliptic curve over a finite field.",
            "> E := EllipticCurve([GF(7) | 0, 2]); #Generators(E);\n2"),
    },
    "IsIsomorphic": {
        "CrvEll, CrvEll": ("Whether two elliptic curves over a finite field are isomorphic over it.",
            "> E := EllipticCurve([GF(7) | 1, 3]); #E; IsIsomorphic(E, QuadraticTwist(E));\n6\nfalse"),
    },
    "Order": {
        "PtEll": ("The order of a point on an elliptic curve over a finite field.",
            "> E := EllipticCurve([GF(101) | 2, 3]); Order(E![3, 6]);\n12"),
    },
    "Log": {
        "PtEll, PtEll": ("The least k >= 0 with Q = k*P, for two points of an elliptic curve over a finite field; -1 if there is none.",
            "> E := EllipticCurve([GF(101) | 2, 3]); P := E![3, 6]; 5*P; Log(P, 5*P);\n(76 : 65 : 1)\n5"),
    },
    "Support": {
        "GrpPerm": ("The points that some element of a permutation group moves.",
            "> Support(sub<Sym(6) | (1,2), (4,5)>);\n{ 1, 2, 4, 5 }"),
        "GrpPermElt": ("The points that a permutation moves.",
            "> Support(Sym(6)!(1,4,2));\n{ 1, 2, 4 }"),
    },
    "IsPrimitive": {
        "GrpPerm": ("Whether a permutation group is primitive: transitive, with no blocks but the points and the whole set.",
            "> IsPrimitive(DihedralGroup(5)); IsPrimitive(DihedralGroup(4));\ntrue\nfalse"),
    },
    "IsSymmetric": {
        "GrpPerm": ("Whether a permutation group is the symmetric group on its points.",
            "> IsSymmetric(sub<Sym(4) | (1,2,3,4), (1,2)>); IsSymmetric(Alt(4));\ntrue\nfalse"),
    },
    "Set": {
        "GrpPerm": ("The elements of a permutation group as a set.",
            "> #Set(Alt(4)); Sym(4)!(1,2,3) in Set(Alt(4));\n12\ntrue"),
    },
    "IsIdentity": {
        "GrpPermElt": ("Whether a permutation is the identity.",
            "> IsIdentity(Sym(3)!(1,2)); IsIdentity((Sym(3)!(1,2))^2);\nfalse\ntrue"),
    },
    "ConjugacyClasses": {
        "GrpPerm": ("The conjugacy classes of a permutation group, by the order of their elements, then their length. For Alt(n) with n above 9, and any other group that isn't abelian but Sym(n), the order and the representatives are Sagebrush's own, not Magma's, and the table says so. Of an abelian group that isn't cyclic only the number of classes is given.",
                    "> #ConjugacyClasses(Sym(5));\n7"),
    },
    "Classes": {
        "GrpPerm": ("The conjugacy classes, as ConjugacyClasses.", "> #Classes(Alt(6));\n7"),
    },
    "NumberOfClasses": {
        "GrpPerm": ("The number of conjugacy classes of a permutation group.", "> NumberOfClasses(Sym(5));\n7"),
    },
    "Nclasses": {
        "GrpPerm": ("The number of conjugacy classes, as NumberOfClasses.", "> Nclasses(CyclicGroup(12));\n12"),
    },
    "Identity": {
        "GrpPerm": ("The identity permutation of a symmetric group.", "> Order(Identity(Sym(5)));\n1"),
    },
    "Polynomial": {
        "SeqEnum": ("The polynomial over the universe of Q with coefficients Q, constant term first.",
                    "> Polynomial([GF(7)|1,2]);\n2*$.1 + 1"),
        "Rng, SeqEnum": ("The polynomial over R with coefficients from Q, constant term first.",
                         "> P<x> := PolynomialRing(Rationals());\n> g := Polynomial(Rationals(),[1,2,3]); g; Parent(g) eq P;\n3*x^2 + 2*x + 1\ntrue"),
    },
    "ChangeRing": {
        "RngUPol, Rng": ("The univariate polynomial ring over R (the integers, the rationals or a finite field), and the map to it.",
                         "> P<x> := PolynomialRing(Integers());\n> ChangeRing(P, GF(25));\nUnivariate Polynomial Ring over GF(5^2)\nMapping from: RngUPol: P to Univariate Polynomial Ring over GF(5^2)"),
        "RngUPolElt, Rng": ("The polynomial with each coefficient coerced into R; between finite fields into an overfield or a subfield.",
                            "> K<b> := GF(16); U<u> := PolynomialRing(K); F<a> := GF(4);\n> ChangeRing(u^2 + b^5*u + 1, F);\n$.1^2 + a*$.1 + 1"),
        "Mtrx, Rng": ("The matrix with each entry coerced into R (the integers, the rationals or a finite field); of a vector, the vector.",
                      "> A := Matrix(2, 2, [1, 2, 3, 9]);\n> ChangeRing(A, GF(7));\n[1 2]\n[3 2]"),
        "CrvEll, FldFin": ("An elliptic curve over the rationals reduced modulo the field's characteristic (# is its number of points); where the model is singular, a plane curve.",
                           "> E := EllipticCurve([0, -1, 1, -10, -10]);\n> #ChangeRing(E, GF(101));\n111"),
    },
    "Trace": {
        "CrvEll": ("The trace of Frobenius of an elliptic curve over the field of q elements: q + 1 minus the number of points.",
            "> E := EllipticCurve([GF(101) | 2, 3]); #E; Trace(E);\n96\n6"),
        "RngIntElt": ("An integer is its own trace.", "> Trace(-7);\n-7"),
        "FldRatElt": ("A rational number is its own trace.", "> Trace(3/4);\n3/4"),
        "FldFinElt": ("The absolute trace of a finite field element: the sum of its conjugates, in the prime field.",
                      "> F<z> := GF(9);\n> Trace(z);\n1"),
        "FldFinElt, FldFin": ("The trace of a finite field element over a subfield of its field.",
                              "> K<b> := GF(16); F<a> := GF(4);\n> Trace(b, F);\n1"),
        "FldAlgElt": ("The trace of a number field element: the sum of its conjugates.",
                      "> K<w> := QuadraticField(7);\n> Trace(3 + w);\n6"),
        "RngOrdElt": ("The integer trace of an element of a number field order.",
                      "> P<x> := PolynomialRing(Rationals()); K<a> := NumberField(x^2-5); O := MaximalOrder(K);\n> I := Decomposition(O,11)[1][1]; g := Generators(I)[2];\n> Trace(g);\n8"),
        "MtrxS": ("The trace of a square matrix: the sum of its diagonal entries.",
                  "> Trace(Matrix(Integers(), 2, 2, [1, 2, 3, 4]));\n5"),
    },
}


# names lib/_magma.py exports that are not Magma intrinsics (its classes
# and internal aliases)
# (sagebrush_figures: Sagebrush's own, not a Magma intrinsic: in the catalog, catalog/magma/sagebrush.json, not here)
INTERNAL = {"sagebrush_figures", "MagmaError", "Multi", "Ref1", "RefK", "MSeq", "MRange", "MSet", "MTuple", "MRecFormat", "MRec",
            "MReal", "RealField_", "Perm", "MGamma0", "MModSym", "MModForms", "MNewform", "MList", "IntegerRing_", "MMap"}

# Magma's syntax that Sagebrush's Magma mode runs, by area (Sagebrush's words)
LANGUAGE = [
    ("statements", "assignment :=, op:= forms, if/elif/else, for (in a set or a range), while, repeat/until, case/when, break, continue"),
    ("functions", "function/procedure definitions and expressions, func< >, ~x reference arguments, $$ recursion, several return values"),
    ("expressions", "select ... else, comprehensions [ e : x in S | P ], ranges [a..b by c], &+ and other reductions, cat, join, meet, diff"),
    ("collections", "sequences (1-based, value semantics), sets, indexed sets, multisets, tuples, lists [* *]"),
    ("records", "recformat< ... >, rec< F | ... >, fields r`f and r``s, assigned, delete"),
    ("errors and output", "print, printf, error, assert. In a file, a statement Magma rejects before running it (an undeclared identifier, for example) "
     "is reported and the next one runs, and a runtime or syntax error stops the file; standard input (a session) reports every error and goes on; "
     "a notebook cell stops at its first error"),
    ("maps", "map< A -> B | x :-> e >, pmap< >, hom< > by a rule (with an inverse rule), a graph of pairs or arrows; f(x), x @ f, y @@ f, composition f * g"),
    ("polynomials", "P<x,y> := PolynomialRing(R, 2) over the rationals, integers or a prime field, and ideals ideal< P | f, g >"),
    ("constructors", "ext<F | n> extends a finite field by degree n. In ext<GF(p) | f>, f is irreducible of degree at least two over GF(p)."),
]


def _magma_signature(name, f):
    """name(x, y [, z] : Param): from the parameters of Sagebrush's own
    function (optional positional arguments in brackets; capitalized ones
    with defaults are Magma's named parameters)."""
    if name in ("StirlingFirst", "EulerianNumber"):
        return name + "(n, k)"
    # The one-argument form omits R. Q is positional in both forms.
    if name == "DiagonalMatrix":
        return name + "(R, Q)"
    from _pyjs_help import signature
    try:
        sig = signature(f) or ""
    except Exception:
        sig = ""
    if not (sig.startswith("(") and sig.endswith(")")):
        return name + "(...)"
    req, opt, named = [], [], []
    for p in [x.strip() for x in sig[1:-1].split(",") if x.strip()]:
        if p.startswith("**") or p in ("/", "*"):
            continue
        if p.startswith("*"):
            req.append("...")
            continue
        pname, eq, _ = p.partition("=")
        pname = pname.split(":")[0].strip()
        if not eq:
            req.append(pname)
        elif pname[:1].isupper() and pname != "R":
            named.append(pname)
        else:
            opt.append(pname)
    s = name + "(" + ", ".join(req)
    if opt:
        s += (" [, " if req else "[") + ", ".join(opt) + "]"
    if named:
        s += " : " + ", ".join(named)
    return s + ")"


CHECKS = {}


def _load_pieces():
    """The help of lib/_magma.py's _PIECES, which each module has beside its functions (HELP), into TABLE and
    EXAMPLES; CHECKS says how the answer of each of those examples is known."""
    import _magma
    if CHECKS:
        return
    for module in _magma._PIECES:
        for name, (summary, example, check) in (piece := __import__(module)).HELP.items():
            assert name not in TABLE and check.strip(), name
            TABLE[name], EXAMPLES[name], CHECKS[name] = (piece.AREAS, summary), example, check


def _function(name):
    """The function whose parameters and help the intrinsic's are."""
    import _magma
    return getattr(_magma._piece(name) or _magma, name)


def bound_names():
    """The intrinsics lib/_magma.py binds (its exports, but not its
    categories nor its internal classes)."""
    import _magma
    return [n for n in _magma.__all__ if not isinstance(getattr(_magma, n), str) and n not in INTERNAL]


def _signatures(name):
    """name's registered signatures (lib/_magma.py _signature), or []."""
    import _magma
    f = getattr(_magma, name, None)
    return getattr(getattr(f, "__wrapped__", f), "_magma_signatures", [])


def _sig_key(name, types):
    return "%s(%s)" % (name, ", ".join(types))


def _sig_text(f, types, ret):
    """(<RngIntElt> x) -> RngIntElt, as Magma lists a signature: the
    argument names of Sagebrush's own function, with the signature's types."""
    names = f.__code__.co_varnames[:f.__code__.co_argcount] if f else ["x%d" % (i + 1) for i in range(len(types))]
    return "(" + ", ".join("<%s> %s" % (t, n) for n, t in zip(names, types)) + ") -> " + ret


def _para(text, indent, width=80):
    """text as lines of at most `width` columns, each indented."""
    lines, line = [], ""
    for w in text.split():
        if line and len(indent) + len(line) + 1 + len(w) > width:
            lines.append(indent + line)
            line = w
        else:
            line = (line + " " + w) if line else w
    return "\n".join(lines + [indent + line])


def intrinsic_text(name):
    """An intrinsic as Magma mode prints it (Trace;): Magma's layout, with
    the signatures and summaries Sagebrush has."""
    _load_pieces()
    sigs = _signatures(name)
    out = ["Intrinsic '%s'" % name, "", "Signatures:", ""]
    if sigs:
        for types, f, ret in sigs:
            text = SIGNATURES.get(name, {}).get(", ".join(types), ("",))[0] if f else "Not supported yet in Sagebrush."
            out += ["    " + _sig_text(f, types, ret), "", _para(text, "        "), ""]
    else:
        text = TABLE.get(name, ([], ""))[1]
        out += ["    " + _magma_signature(name, _function(name))[len(name):], ""] + ([_para(text, "        "), ""] if text else [])
    return "\n".join(out)


def examples():
    """Every example, by name (and by name(types) for a signature's)."""
    _load_pieces()
    out = dict(EXAMPLES)
    for name, sigs in SIGNATURES.items():
        for types, (_, example) in sigs.items():
            out[_sig_key(name, types.split(", "))] = example
    return out


def _with_example(summary, example):
    return summary + ("\n\nExample:\n\n" + "\n".join("    " + line for line in example.split("\n")) if example else "")


def _own(name, types):
    """Whether the class of the first of these types has the intrinsic itself (its _own_intrinsics): a form of it, which
    SIGNATURES may say, without a registered signature."""
    import _magma
    import _magma_curves
    owner = {"CrvEll": _magma_curves.MCurveFF, "PtEll": _magma_curves.MPointFF, "GrpPerm": _magma._MSymGroup, "GrpPermElt": _magma._MPerm}.get(types[0])
    return owner is not None and name in getattr(owner, "_own_intrinsics", ())


def _own_forms(name):
    """The forms of SIGNATURES that _own knows and that aren't registered: [(types, summary, example)]."""
    registered = {tuple(types) for types, _, _ in _signatures(name) or ()}
    return [(tuple(t.split(", ")), text, example) for t, (text, example) in SIGNATURES.get(name, {}).items()
            if tuple(t.split(", ")) not in registered and _own(name, t.split(", "))]


def build_index():
    """[{name, module, kind, signature, summary, doc, examples, open_problem,
    language, areas}] for Magma mode's intrinsics, by name; one for each
    signature of an intrinsic of several (with its example's key)."""
    _load_pieces()
    out = []
    for name in sorted(bound_names(), key=str.lower):
        if name not in TABLE:
            continue  # (test/docsearch fails for these)
        areas, summary = TABLE[name]
        own = []  # (the forms a class has itself: after the others)
        for types, text, example in _own_forms(name):
            own.append({
                "name": name,
                "key": _sig_key(name, types),
                "module": "magma",
                "kind": "function",
                "signature": "(%s)" % ", ".join("<%s>" % t for t in types),
                "summary": text,
                "doc": _with_example(text, example),
                "examples": sum(1 for line in example.split("\n") if line.startswith("> ")),
                "open_problem": False,
                "language": "magma",
                "areas": areas,
            })
        sigs = _signatures(name)
        if sigs:
            listing = "\n".join("    %s%s%s" % (name, _sig_text(f, types, ret), "" if f else "    (not supported yet)")
                                for types, f, ret in sigs)
            for types, f, ret in sigs:
                if f is None or ", ".join(types) not in SIGNATURES.get(name, {}):
                    continue  # (check() reports a missing one)
                s_summary, example = SIGNATURES[name][", ".join(types)]
                out.append({
                    "name": name,
                    "key": _sig_key(name, types),
                    "module": "magma",
                    "kind": "function",
                    "signature": _sig_text(f, types, ret),
                    "summary": s_summary,
                    "doc": _with_example(s_summary, example) + "\n\nThe signatures of %s:\n\n%s" % (name, listing),
                    "examples": sum(1 for line in example.split("\n") if line.startswith("> ")),
                    "open_problem": False,
                    "language": "magma",
                    "areas": areas,
                })
            out += own
            continue
        example = EXAMPLES.get(name, "")
        doc = _with_example(summary, example)
        out.append({
            "name": name,
            "module": "magma",
            "kind": "function",
            "signature": _magma_signature(name, _function(name))[len(name):],
            "summary": summary,
            "doc": doc,
            "examples": sum(1 for line in example.split("\n") if line.startswith("> ")),
            "open_problem": False,
            "language": "magma",
            "areas": areas,
        })
        out += own
    return out


def check():
    """Names bound but not in TABLE (they need a summary), names in TABLE
    that are not bound, and names of TABLE without an example (or examples
    of names not in TABLE)."""
    _load_pieces()
    bound = set(bound_names())
    missing, extra = sorted(bound - set(TABLE)), sorted(set(TABLE) - bound)
    # (and each implemented signature of an intrinsic of several needs its
    # own summary and example: name(types) is missing, or extra)
    own = {_sig_key(n, types) for n in SIGNATURES if n in bound for types, _, _ in _own_forms(n)}
    have = {_sig_key(n, t.split(", ")) for n, sigs in SIGNATURES.items() for t in sigs} - own
    want = {_sig_key(n, types) for n in bound for types, f, _ in _signatures(n) if f is not None}
    missing += sorted(want - have)
    extra += sorted(have - want)
    return missing, extra, sorted(set(TABLE) ^ set(EXAMPLES))


def main(argv):
    if "--index" in argv:
        print(_json.dumps(build_index(), separators=(",", ":")))
        return 0
    if "--check" in argv:
        missing, extra, no_example = check()
        print(_json.dumps({"missing": missing, "extra": extra, "no_example": no_example}))
        return 1 if missing or extra or no_example else 0
    if "--checks" in argv:
        _load_pieces()
        print(_json.dumps(CHECKS))
        return 0
    if "--examples" in argv:
        print(_json.dumps(examples()))
        return 0
    print("usage: sagebrush -m _magma_docsearch --index | --check | --examples")
    return 2


if __name__ == "__main__":
    _sys.exit(main(_sys.argv[1:]))
