# Short and closest vectors and theta series of definite integer forms
The method is known under the names of Fincke and Pohst (1985) and Schnorr and Euchner (1994); their papers were not opened. Every step is proved here in full.

Input: G, n x n, symmetric, integers. Q(x) = x^T G x. All arithmetic is on integers; no floating point decides anything.

## 1. Positive definite, and the triangular form
Fraction-free elimination: b(0) = G, d_0 = 1, b(i)_jk = (b(i-1)_ii b(i-1)_jk - b(i-1)_ji b(i-1)_ik) / d_{i-1} for j, k > i, and d_i = b(i-1)_ii.
Fact A. b(i)_jk (j, k > i) is the determinant of G's rows 1..i, j and columns 1..i, k; so it is an integer, the division is exact, and d_i is the i-th leading minor.
Proof. By induction this is Sylvester's identity: for the matrix N on rows 1..i-1, i, j and columns 1..i-1, i, k,
det N * det N[1..i-1] = det N[..i;..i] det N[..j;..k] - det N[..i;..k] det N[..j;..i].
Block elimination by A = N[1..i-1] (invertible, as d_{i-1} != 0) proves it: with S the 2 x 2 Schur complement, det N = det A det S, and each of the four minors is det A times an entry of S; multiply out.
Fact B. G is positive definite exactly when d_1, ..., d_n > 0.
Proof. If definite, every leading block is definite, so its determinant (a product of positive eigenvalues) is positive. Conversely the identity (1) below writes Q as a sum of squares with positive factors of n linear forms that are triangular with nonzero diagonal, so Q(x) = 0 forces x = 0.
If some d_i <= 0: stop, "not positive definite". No division by d_i is made before d_i > 0 is known.

Put L_i(x) = sum_{j >= i} b_ij x_j with b_ij = b(i-1)_ij, so b_ii = d_i. Then
(1)  Q(x) = sum_i L_i(x)^2 / (d_{i-1} d_i).
Proof. Let S_i(x) be the form of the Schur complement of the leading i x i block, on x_{i+1..n}; S_0 = Q, S_n = 0. By Fact A, its matrix is b(i) / d_i (det of the bordered block = d_i times the Schur entry). One step of completing the square: S_{i-1} = (d_{i-1} / d_i) (L_i / d_{i-1})^2 + S_i, as S_{i-1} has the corner d_i / d_{i-1} and first row b_ij / d_{i-1}. Sum over i.

## 2. The bound at every level, exactly
T_i(x) = d_i S_i(x) = sum_{j,k > i} b(i)_jk x_j x_k is an integer and depends only on x_{i+1..n}. T_n = 0, T_0 = Q(x).
(2)  T_{i-1} = (d_{i-1} T_i + L_i^2) / d_i, an exact division (T_{i-1} is an integer by its definition).
For a bound B: Q(x) <= B implies S_{i-1}(x) <= B at every level, since the terms of (1) are not negative. By (2), S_{i-1} <= B is
(3)  L_i^2 <= d_{i-1} (d_i B - T_i) =: R_i.
With s = isqrt(R_i) (the largest integer with s^2 <= R_i; R_i >= 0 because S_i <= B held one level up) and L_i an integer, (3) is |L_i| <= s. With C_i = sum_{j > i} b_ij x_j, L_i = d_i x_i + C_i, so
(4)  ceil((-s - C_i) / d_i) <= x_i <= floor((s - C_i) / d_i).
So the search over x_n, x_{n-1}, ..., x_1 with (4) visits every x with Q(x) <= B exactly once and, at the last level, (3) with i = 1 is Q(x) <= B itself (d_0 = 1, T_0 = Q). Nothing is missed and nothing is extra. It ends: every range is finite.
The level is a loop with its own stack, not recursion; it looks for Stop at every node of level 2 and up and every some thousand values of level 1.

## 3. One of each pair
Q(x) = Q(-x). While all of x_n, ..., x_{i+1} are 0 (then C_i = 0), take only x_i >= 0. This keeps exactly those x whose last nonzero coordinate is positive, and 0. Output sign: turned so that the first nonzero entry in the caller's coordinates is positive.

## 4. A lower bound
low <= Q(x) at level 1: T_0 = (T_1 + L_1^2) / d_1 >= low is L_1^2 >= d_1 low - T_1. If the right side is > 0, let u = isqrt(right side - 1) + 1, the least u >= 0 with u^2 >= right side; then x_1 runs over the two ends of (4) outside |L_1| < u. Same proof as (4).

## 5. Another basis first (speed only)
For a unimodular U, G' = U^T G U and x = U y is a one to one map of Z^n to itself with Q(x) = Q'(y). So the answer does not depend on how good the reduction is. G' is computed from U exactly, and det U = 1 or -1 is checked; if the check fails, that is an error of ours and is said as one. U comes from our own LLL (engine/poly/src/l2.rs).

A target goes along: x - t = U (y - U^-1 t), so the search runs with r' = U^-1 r, integers again, and the answers come back as x = U y.

## 6. theta, minimum, represent
theta(B): at level 1, add 2 to count[T_0] (1 for x = 0). No vector is kept.
minimum: start with B = the least diagonal entry of G' (a value that is taken, by a basis vector); collect the vectors with Q <= B, x != 0; whenever Q(x) < B, put B = Q(x) and drop what was collected. Lowering B during the search is allowed: (3) with a smaller B drops only x with Q(x) > B, which can't be least. Own choice.
represent(m): low = high = m, stop at the first. m = 0: the zero vector; m < 0: none.

## 7. Closest vectors
For t = r / m (r integers, m >= 1): m^2 Q(x - t) = Q(m x - r). Put y = m x - r; y runs over the class of -r modulo m. Steps 1 and 2 hold for every integer y; only (4) changes: L_i = d_i y_i + C_i with y_i = m x_i - r_i, so x_i lies between ceil and floor of (-s - C_i + d_i r_i) / (d_i m) and (s - C_i + d_i r_i) / (d_i m). Step 3 is not used unless m = 1 and r = 0.
Start: x by rounding from level n down (a lattice vector, so its value B is a bound that is taken); then as minimum. All nearest vectors are given, and the squared distance as the fraction B / m^2.

## 8. Numbers
Machine integers (128 bits) with every operation checked; an overflow anywhere starts the whole call again in big integers. Never a wrapped value. Own choice, because the forms people ask about are small and the search is long.

A restart drops everything that was counted or kept before it. A bound B < 0 ends the call before any root is taken: nothing has such a value.
How many vectors a listing, minimum or closest keeps isn't known before; each asks for memory as its list doubles, and a no from the caller ends the call with an error in words. theta keeps B + 1 counts, asked for at the start.

## 9. How it is tested
- against a search over a box: Q(x) <= B gives x_i^2 <= B (G^-1)_ii (Cauchy and Schwarz in the inner product of G: x_i = <x, G^-1 e_i>), so the box with these sides holds every solution. Independent of steps 1 to 5.
- theta series known as products or divisor sums, computed from those formulas: sums of 2, 4, 8 squares (Jacobi), E8 (240 sigma_3), D4.
- the same form in random other bases gives the same counts and the same vectors mapped back.
- nearly singular forms (Gram matrices of bases with entries of 200 bits), n = 0 and 1, B = 0, B < 0, low > high, not symmetric, semidefinite, indefinite.
- each of the steps broken on purpose once (a range one short at each end, isqrt one less, a wrong sign rule) must turn a test red. Two such changes can't, as they change no answer: the start of closest is any lattice vector, and the inverse of U is multiplied back.

## 10. In plain words
What it does: for a positive definite form with integer coefficients it lists all vectors up to a given value, finds the shortest vectors, the lattice vectors nearest to a rational point, one vector of a given value, and counts how many vectors have each value up to a bound.
Why nothing is missing: the form is a sum of n squares with positive factors, the last of them in one coordinate only. The bound on the whole limits each square, so it limits the coordinates one after another, and the limits are found with integer square roots, not with rounded numbers. A better basis, found first, changes how long this takes and not what it finds.
How one can tell: the answers agree with a search through every point of a box that provably holds them, in thousands of random forms in up to four variables, and the counts agree with Jacobi's formula for four squares and with the divisor sums for E8 and D4, in bases where these forms can't be recognised. In more variables than that, apart from E8, only the proof stands behind the lists.
