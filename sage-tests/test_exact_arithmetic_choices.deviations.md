# test_exact_arithmetic_choices: deviations from Sage 10.10

The `.out` file is Sagebrush's output. Sage's is quoted below; each entry says why ours is right.

- `sigma(6, -1)`, `sigma(2, -1)`: Sage raises an AttributeError. The sum of d^-1 over the divisors d of n is
  1 + 1/2 + 1/3 + 1/6 = 2 and 1 + 1/2 = 3/2.
- `euler_phi(1/2)` is 1 in Sage, whose `euler_phi(3/2)` is an error; there are no integers mod 1/2 to count.
- `inverse_mod(1/2, 7)`, `inverse_mod(3/1, 7)`, `inverse_mod(Mod(2, 15), 5)`: Sage raises a TypeError about iterables.
  1/2 is 4 mod 7 and 4*2 = 1 mod 7; 3*5 = 1 mod 7; reduction from Z/15 to Z/5 is well defined, since 5 divides 15,
  and 2*3 = 1 mod 5.
- `cyclotomic_polynomial(5/2)`: Sage returns the constant 1. There is no 5/2-th cyclotomic
  polynomial, and no cyclotomic polynomial is constant: its degree is phi(n) >= 1.
- `Mod(1, 1).log()`: Sage raises an ArithmeticError. In the zero ring 1 = 0, the unit group is trivial, and the
  logarithm of its only element to its only base is 0.
- The full subspace of `GF(5)^2` equals the space in both systems. In Sage their hashes differ, so a set holds both;
  equal objects must have equal hashes.
- `matrix(GF(4), ...).augment(matrix(GF(2), ...))`: Sage fails inside with "object of type 'Matrix_mod2_dense' has no
  len()". GF(2) is a subfield of GF(4), so the entries have one image there.
- `solve_right` over RR of (1, 1)^T x = (1, 3) and of [[1, 1], [1, 1]] x = (1, 2): Sage returns (1) and (1, 0). Every
  number here is exact in RR, and neither vector solves its system: the second equations read 1 = 3 and 1 = 2.
- Singular values of `t*[[1, 1], [1, 1]]`: the matrix has rank 1, so the second one is exactly 0; Sage's is a rounding
  residue.
- The matrix with rows (0, 1, 0, 0), 0, 0 and t*(-1, 0, 1, -1), t = 2^-1074: its nonzero rows are orthogonal, so the
  singular values are 1 and sqrt(3)*t. The double nearest to 1.73*t is 2*t, printed 1e-323; Sage prints t, 5e-324.
- `factor(-12) * (-3)`: Sage prints `-1 * -3 * 2^2 * 3`, with -3 as a prime beside 3; the product is 36 = 2^2 * 3^2.
  `factor(12) * 0`: Sage prints `0 * 2^2 * 3`; 0 has no factorization, and `factor(0)` is an ArithmeticError in both.
- `factor(48*49, limit=1)` and `limit=2`: Sage takes out the 3 (and the 2) as well. The limit is documented as the
  bound on the primes of the trial division: there is no prime <= 1, and only 2 is <= 2.
- `matrix(RR, [[0.1, 0.2], [0.3, 0.6]]).solve_right((0.1, 0.31))`: Sage returns (1, 0), which misses the second equation
  by 0.01. A solution that misses each equation by a few units of rounding only is returned, as in Sage: (0.3, 0.9)
  gives (3, 0).
- `gcd([RR("NaN")])`: Sage gives 1. A NaN is no number, so it has no divisors.
- `GF(1000003, modulus="conway")`: Sage has no table entry for this prime and raises a RuntimeError. The Conway
  polynomial of degree 1 is x - g for the least primitive root g by definition, and 2 is one mod 1000003.
- `power_mod(7.0, 1000, 10^18 + 9)`: Sage gives -3.05803805175054e17, squaring in RR, where the products of 19-digit
  numbers are rounded. 7^1000 is congruent to -180256572260099281 modulo 10^18 + 9; Sagebrush computes with integers when
  the squares of the modulus do not fit the real field's precision.
- `vector(SR, [2, 1]) in (QQ^2).subspace([[2, 1]])`: Sage gives False in a new session, and True for the same line
  once other spaces have been made in it. The vector is the basis vector, so it is in the span; (2, 2) is not.
- `Factorization([(2, 1), (2, 2)], simplify=False).radical()`: Sage gives `2 * 2` with the value 4. The radical is the
  product of the distinct primes; the only one is 2.
- `3 * 2 * 3^-1` as given, times or divided into the empty factorization: Sage gives 2/3 and 3/2, dropping the first
  3 and keeping 3^-1. The product with 1 has the same value, 2, and the quotient is 1/2.
- `F/F` with the integer unit 5: Sage fails to find a common ring for 5 and 1/5. Every number over itself is 1.
- `inverse_mod(QQ(1), t^2)` and `inverse_mod(r, t^2)`, r^2 = 2: Sage reads the modulus as an ideal of the constants'
  ring and fails. 1*1 = 1 and r*(r/2) = 1 hold already before the reduction modulo t^2.
- The symmetric matrix [[0, 1, 1e308], [1, 1e150, 0], [1e308, 0, 1e300]]: Sage's middle eigenvalue is 0.0. The two
  others are near -1e308 and 1e308, and the determinant is -1e150*1e616 up to a relative 1e-100, so their product
  -1e616 leaves 1e150 for the middle one.
- `matrix(CC, [[1, 2], [2, 4]]).eigenvalues()`: the determinant is 0 exactly, so 0 is an eigenvalue; Sage's own first
  value is 0 as well, and the test pins that ours is not a rounding residue.
- `S.solve_left(b)` for the singular CDF matrix whose third row is the sum of the first two, and the inverse of
  [[1e200, 1e200], [1e-200, 1e-200]] over RDF: the determinants of these doubles are 0 exactly. Sage raises an error
  where the rounding of its elimination happens to leave a pivot 0, as it does for `S.solve_right(b)`; here it returns
  numbers near 2.7e16 and 1e200 that are rounding residue. A matrix that is exactly singular never has an
  inverse here, and a system with it is refused unless the solution found solves it.
- [[1, 2, 3], [4, 5, 6], [7, 8, 9]] x = b over RDF for a b in the column space: Sage raises a LinAlgError. The solution
  found solves the system to rounding.
