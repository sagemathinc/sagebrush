# Submodules of R^m, syzygies and free resolutions

R = K[x_1..x_n], K a field with exact arithmetic (Q, F_p, GF(q), a number field). Code: `lib/_sage_poly_modules.py`.
Written from the proofs below. Textbook background: Cox, Little, O'Shea, *Using Algebraic Geometry*, chapters 5 and 6
(modules, syzygies, graded resolutions); Eisenbud, *Commutative Algebra*, chapters 15, 19 and 20. No other program's source
was read. "Own choice" marks what isn't in these books.

## 1. A module as part of an ideal (own choice)

A vector (f_0, .., f_N) with N + 1 places becomes the polynomial f_0 u^N + f_1 u^(N-1) v + .. + f_N v^N in S = R[u, v].
For vectors g_1..g_k let J be the ideal of S made by their polynomials and by all u^(N+1-i) v^i, i = 0..N+1.

**The part of J of degree N in u, v is exactly the module M = <g_1..g_k>.** All generators of J are homogeneous in (u, v), the
g_j of degree N, the others of degree N + 1. So an element of J of degree N in (u, v) is a sum of a_j g_j with a_j of degree 0
in (u, v), that is, a_j in R.

**The elements of degree N of the reduced Groebner basis of J are a Groebner basis of M**, for the order that the monomials
x^a u^(N-i) v^i of S give to the monomials x^a e_i. The reduced basis of an ideal that is homogeneous in a grading consists
of homogeneous elements, and none has degree below N. If f in M isn't 0, its leading monomial is divisible by that of an element
b of the basis, and b has degree N in (u, v), as f has. Reducing by these elements therefore gives 0 just for the elements of M,
and two submodules are equal just when these reduced bases are.

Why not one variable for each place: the products of any two of these variables have to be put into J, about (m + k)^2/2
polynomials instead of N + 2. Both were tried: for 5 quadrics in 5 variables 139 s against 0.5 s, with the same numbers of
syzygies.

## 2. Syzygies

Let g_1..g_k in R^m be homogeneous for shifts s_0..s_(m-1): every entry i of g_j that isn't 0 is homogeneous of degree
d_j - s_i. With a further variable t take the vectors, of m + k places,

    G_j = (t^(s_i) g_ji for i < m, then t^(d_j) at place m + j)

(one number is subtracted from all s_i, d_j so that they are at least 0). As polynomials of S[t] all generators of J are now
homogeneous for the usual degree. The order is degrevlex with x > t > u > v.

**The basis elements of J of degree N = m + k - 1 in (u, v) whose leading monomial has v-exponent at least m are, after t = 1,
generators of Syz(g) = {a : sum a_j g_j = 0}.**
- Such an element is homogeneous, and among monomials of the same degree degrevlex puts those with a smaller exponent of v
  first. So all its monomials have v-exponent at least m: its first m places are 0.
- An element of J in degree N is sum a_j G_j with a_j in K[x, t]. Its first m places are 0 just when sum a_j t^(s_i) g_ji = 0
  for all i, just when a is a syzygy of g over K[x, t], as t^(s_i) isn't a zero divisor. Its last places are a_j t^(d_j).
  With t = 1 this is a syzygy over R.
- If a over R is a syzygy, then sum a_j G_j = (0, a_j t^(d_j)) is in J and reduces to 0 by the basis. By the first point only
  the elements named above take part in that. Put t = 1: a is a combination of them.

## 3. Vectors that aren't homogeneous

Homogenize each g_j with a new variable h to the largest degree of its entries, take the syzygies of these over R[h], put h = 1.
Each result is a syzygy of g. All of them come: let sum a_j g_j = 0 and D large. The homogenizations A_j of a_j to degree
D - d_j satisfy sum A_j G_j = 0, since this sum is homogeneous and becomes 0 at h = 1, and a homogeneous polynomial that becomes
0 at h = 1 is 0. A is a combination of the computed ones; put h = 1.

## 4. Fewest generators of a graded module

Go through the homogeneous generators by degree d. L is the module of those kept so far with degree below d. In degree d keep
those whose normal forms modulo L are linearly independent over K (elimination). Normal forms modulo a Groebner basis are linear
and 0 just for elements of L. So a generator is dropped just when it is a K-combination of the others kept in its degree plus an
element of L, and what is kept generates the same module. It is minimal: a relation with a constant c != 0 at some kept
generator of degree d writes it by kept ones of its degree with constant coefficients and lower ones, which was excluded.
(Graded Nakayama: the number in every degree doesn't depend on the choice.)

**Without another basis, for the syzygies of section 2.** These come as a reduced Groebner basis B, all homogeneous. For a degree d let
B' be the elements of B of degree below d and L the module they generate. B' reduces every element of degree below d of the
syzygies to 0, so it is a Groebner basis of L up to degree d - 1. By Buchberger's algorithm in a graded module the normal forms
modulo B' of the S-polynomials of degree d of pairs in B' and of the elements of degree d of L span the same space W: L in degree d
is W plus what B' reduces to 0. An element of B of degree d is redundant just when its normal form is in W plus the span of
those kept in degree d. So divisions and elimination over K are enough. Pairs (i, j) whose lcm m is divisible by the leading
monomial of a third element k, with lcm(i, k) and lcm(j, k) both different from m, are left out: S(i, j) is a combination of
multiples of S(i, k) and S(j, k), which have smaller degree and so reduce to 0 (Buchberger's chain criterion).

## 5. The graded resolution

F_0 = R^m with the shifts given. d_1 has the minimal generators of M as columns, d_(i+1) those of Syz(columns of d_i). It is
exact by section 2 and minimal by 4. Hilbert's syzygy theorem: the minimal resolution has length at most n, so it ends.

## 6. The resolution when M isn't graded (own arrangement of known facts)

Let B be the reduced Groebner basis of M of section 1; its order compares the degree in x first. M^h, the module of all
homogenizations of elements of M, is generated by those of B: for f in M divide f by B; as degrees lead in the order, no product
in the division has a larger degree than f, so the division can be homogenized.
- h isn't a zero divisor on Q = R[h]^m / M^h, because h f in M^h just when f is in M^h. So Q has depth at least 1 and by
  Auslander and Buchsbaum its minimal graded resolution over R[h] (n + 1 variables) has length at most n.
- h - 1 isn't a zero divisor on any graded module: the lowest part of (h - 1) q is minus the lowest part of q. So putting h = 1 in
  the resolution keeps it exact, and it becomes a resolution of R^m / M.
- Then units are cancelled. If d_i, i > 1, has a constant c != 0 at (r, s): replace every other column j by
  column j - (d_i[r, j]/c) column s, remove row r and column s, remove row s of d_(i+1) and column r of d_(i-1). This is a
  change of bases of F_i and F_(i-1) after which R --c--> R splits off. F_0 is never changed.
The result is exact and has no constant entry in d_2, d_3, .. It isn't called minimal: without a grading that has no meaning.

## Koszul complexes

If I = (g_1..g_k) isn't R and has dimension n - k, the Koszul complex of g_1..g_k is a free resolution of R/I: R is
Cohen-Macaulay, so the depth of I is its codimension k, and then the complex has no homology but in place 0 (Eisenbud, Theorems
17.4 and 18.7). This needs no grading. If the g_i are homogeneous of positive degree all entries are in the maximal ideal, so it
is the minimal one. The second map gives the syzygies g_j e_i - g_i e_j. The dimension comes from the ordinary Groebner basis of I.
A test compares both ways for the same ideals.

## 7. Weights

For variables of degrees w_i put x_i^(w_i) for x_i in the vectors before section 2 and take it back afterwards. All polynomials
in the computation stay in K[x_1^(w_1), .., t, u, v], as S-polynomials and reductions of such polynomials are such. Over the
larger ring the syzygies are those of R times that ring, because it is free over R, so taking it back gives generators.

## A check that can fail

None of these uses the code that made the resolution:
1. d_i d_(i+1) = 0, multiplied out.
2. Dimensions. For an exact graded resolution and every degree d, dim (R/I)_d = sum over i, j of (-1)^i binom(d - s_ij + n - 1, n - 1),
   where s_ij are the degrees of the generators of F_i. The left side is counted from the leading monomials of the ordinary Groebner
   basis of I. A syzygy that is missing or one too many changes the right side.
3. Minimality: no constant entry.
4. Without a grading: at random points p of F_q^n the ranks of the matrices d_i(p) satisfy rank d_i + rank d_(i+1) = rank F_i
   wherever p isn't a zero of I (there R/I is 0 and the complex is split exact).
5. Known numbers: the Koszul complex of n variables (binomials), Hilbert-Burch for determinantal ideals, a line and a conic in
   P^3 that don't meet: (1, 4, 4, 1), the tensor product of two Koszul complexes without its first steps.

## In plain words

A list of polynomials g_1, .., g_k usually has relations: combinations a_1 g_1 + .. + a_k g_k that are 0. `syzygy_module` gives
relations from which all others follow. These relations are related in turn, and so on; Hilbert proved that this stops after at
most as many steps as there are variables. `free_resolution` gives the whole chain, `graded_free_resolution` also says in which
degrees its members live, and for homogeneous polynomials these degrees and their numbers belong to the ideal, not to the way it
was written down. For the three minors of a 2 by 3 matrix of linear forms (in general position) the chain is 1, 3, 2: three equations and two
relations between them, the rows of the matrix.

How do you know it is right? For homogeneous polynomials there is a second way to count: the number of independent polynomials of
degree d modulo the ideal can be counted directly from its Groebner basis, and must also come out as an alternating sum of
binomial coefficients read off the chain. The tests do both and compare them, degree by degree. A relation that was forgotten
makes the two counts differ.

What it doesn't do: rings over Z, local orders and rounded coefficients are refused in words. The matrices may differ from Sage's by
the choice of generators; the ranks and degrees of a graded resolution can't.
