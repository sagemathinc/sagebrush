# Joins of matrices: where we differ from Sage 10.10
These questions are left out of `test_matrix_joins.sage`, and the pairs of AA with a cyclotomic field (section 4) out of `test_vector_coercion.sage`. Names of rings, matrices and entries are those of its first table: both matrices have the given element first and then 0.
Each table shows the answers for two matrices; a matrix and a vector give the same in Sage and in ours unless the row says otherwise.

## 1. `augment` with the first over ZZ or GF(2)
Sage keeps the ring of the first and forces the entries of the second into it: residues are lifted to integers, fractions and reals reduced or refused. The manual has one rule for both methods, and Sage's own `stack` follows it.
Ours: the ring where the two meet, as `stack`; TypeError where there is none. The same rule holds with no rows, no columns and only zeros, where Sage also keeps the first ring.

| question | Sage 10.10 | ours |
|---|---|---|
| ZZ augment QQ | `!TypeError` | `2 x 2 over Rational Field: [3, 1/3, 0, 0]` |
| ZZ augment GF2 | `2 x 2 over Integer Ring: [3, 1, 0, 0]` | `2 x 2 over Finite Field of size 2: [1, 1, 0, 0]` |
| ZZ augment GF5 | `2 x 2 over Integer Ring: [3, 4, 0, 0]` | `2 x 2 over Finite Field of size 5: [3, 4, 0, 0]` |
| ZZ augment GF7 | `2 x 2 over Integer Ring: [3, 6, 0, 0]` | `2 x 2 over Finite Field of size 7: [3, 6, 0, 0]` |
| ZZ augment GF4 | `!TypeError` | `2 x 2 over Finite Field in a of size 2^2: [1, a, 0, 0]` |
| ZZ augment GF16 | `!TypeError` | `2 x 2 over Finite Field in b of size 2^4: [1, b, 0, 0]` |
| ZZ augment GF25 | `!TypeError` | `2 x 2 over Finite Field in c of size 5^2: [3, c, 0, 0]` |
| ZZ augment Z6 | `2 x 2 over Integer Ring: [3, 5, 0, 0]` | `2 x 2 over Ring of integers modulo 6: [3, 5, 0, 0]` |
| ZZ augment Z12 | `2 x 2 over Integer Ring: [3, 7, 0, 0]` | `2 x 2 over Ring of integers modulo 12: [3, 7, 0, 0]` |
| ZZ augment Z1 | `2 x 2 over Integer Ring: [3, 0, 0, 0]` | `2 x 2 over Ring of integers modulo 1: [0, 0, 0, 0]` |
| ZZ augment RR | `!TypeError` | `2 x 2 over Real Field with 53 bits of precision: [3.00000000000000, 2.50000000000000, 0.000000000000000, 0.000000000000000]` |
| ZZ augment RR100 | `!TypeError` | `2 x 2 over Real Field with 100 bits of precision: [3.0000000000000000000000000000, 0.33333333333333333333333333333, 0.00000000000000000000000000000, 0.00000000000000000000000000000]` |
| ZZ augment RR30 | `!TypeError` | `2 x 2 over Real Field with 30 bits of precision: [3.0000000, 0.33333333, 0.00000000, 0.00000000]` |
| ZZ augment RDF | `!TypeError` | `2 x 2 over Real Double Field: [3.0, 2.5, 0.0, 0.0]` |
| ZZ augment CDF | `!TypeError` | `2 x 2 over Complex Double Field: [3.0, 1.0 + 2.0*I, 0.0, 0.0]` |
| ZZ augment CC | `!TypeError` | `2 x 2 over Complex Field with 53 bits of precision: [3.00000000000000, 1.00000000000000 + 2.00000000000000*I, 0.000000000000000, 0.000000000000000]` |
| ZZ augment AA | `!ValueError` | `2 x 2 over Algebraic Real Field: [3, 1.414213562373095?, 0, 0]` |
| ZZ augment QQbar | `!ValueError` | `2 x 2 over Algebraic Field: [3, I, 0, 0]` |
| ZZ augment SR | `!TypeError` | `2 x 2 over Symbolic Ring: [3, pi, 0, 0]` |
| ZZ augment Qs2 | `!TypeError` | `2 x 2 over Number Field in s with defining polynomial x^2 - 2 with s = 1.414213562373095?: [3, s, 0, 0]` |
| ZZ augment Qi | `!TypeError` | `2 x 2 over Number Field in i with defining polynomial x^2 + 1 with i = 1*I: [3, i, 0, 0]` |
| ZZ augment NF2 | `!TypeError` | `2 x 2 over Number Field in r with defining polynomial z^2 - 2: [3, r, 0, 0]` |
| ZZ augment ZZx | `!TypeError` | `2 x 2 over Univariate Polynomial Ring in x over Integer Ring: [3, x, 0, 0]` |
| ZZ augment QQx | `!TypeError` | `2 x 2 over Univariate Polynomial Ring in x over Rational Field: [3, x, 0, 0]` |
| ZZ augment ZZy | `!TypeError` | `2 x 2 over Univariate Polynomial Ring in y over Integer Ring: [3, y, 0, 0]` |
| ZZ augment GF5x | `!TypeError` | `2 x 2 over Univariate Polynomial Ring in x over Finite Field of size 5: [3, x, 0, 0]` |
| ZZ augment QQxy | `!TypeError` | `2 x 2 over Multivariate Polynomial Ring in x, y over Rational Field: [3, y, 0, 0]` |
| ZZ augment FrQQx | `!TypeError` | `2 x 2 over Fraction Field of Univariate Polynomial Ring in x over Rational Field: [3, 1/x, 0, 0]` |
| GF2 augment QQ | `2 x 2 over Finite Field of size 2: [1, 1, 0, 0]` | `!TypeError` |
| GF2 augment GF5 | `2 x 2 over Finite Field of size 2: [1, 0, 0, 0]` | `!TypeError` |
| GF2 augment GF7 | `2 x 2 over Finite Field of size 2: [1, 0, 0, 0]` | `!TypeError` |
| GF2 augment Z1 (residues modulo 1) | `2 x 2 over Finite Field of size 2: [1, 0, 0, 0]` | `!TypeError` |
| GF2 augment GF4 | `!ValueError` | `2 x 2 over Finite Field in a of size 2^2: [1, a, 0, 0]` |
| GF2 augment GF16 | `!ValueError` | `2 x 2 over Finite Field in b of size 2^4: [1, b, 0, 0]` |
| GF2 augment AA | `!ValueError` | `!TypeError` |
| GF2 augment QQbar | `!ValueError` | `!TypeError` |
| GF2 augment ZZx | `!TypeError` | `2 x 2 over Univariate Polynomial Ring in x over Finite Field of size 2 (using GF2X): [1, x, 0, 0]` |
| GF2 augment ZZy | `!TypeError` | `2 x 2 over Univariate Polynomial Ring in y over Finite Field of size 2 (using GF2X): [1, y, 0, 0]` |

`Zmod(2)` is another ring than `GF(2)` in Sage; with it first, `augment` keeps it too. Out of `test_ff_b6079.sage` for this:

| question | Sage 10.10 | ours |
|---|---|---|
| `matrix(Zmod(2), [[1]]).augment(matrix(Zmod(1), [[0]]))` | `[1 0]` over `Zmod(2)` | `[0 0]` over `Zmod(1)`, as `stack` and `block_matrix` in Sage |
| `matrix(GF(2), [[1]]).augment(matrix(QQ, [[1/2]]))` | `!ZeroDivisionError` | `!TypeError` |

## 2. `augment` with the first over GF(4), GF(8), GF(16), ..., GF(512)
Sage, dense matrices: TypeError for a second one over ZZ, GF(2), Z/6 or ZZ['x'], and with any `subdivide=` argument, also for two over the same field; two fields such as GF(4,'a') and GF(16,'a'), or GF(4) and GF(16): the whole process ends.
With a vector over QQ or ZZ['x'] it answers over GF(4), having reduced the entries (1/3 becomes 1, x becomes a); with a vector without entries it gives the first back unchanged, whatever its number of rows.
Ours: as `stack`. `matrix(GF(4,'a'),2,1,[a,0]).augment(matrix(ZZ,2,1,[3,0]))` is `[a 1]` over GF(4); with QQ, GF(5), RR or GF(16,'a') TypeError; with ZZ['x'] the polynomials over GF(4); GF(4) with GF(16) is over GF(16), and with GF(8) over GF(64), as Sage's `stack` has it; lines as for every other ring; sizes are compared always.

## 3. A real algebraic number into RR, RDF, CC, CDF
Sage's entry is not the nearest number: sqrt(2) = 1.41421356237309504880... becomes 1.414213562373095 (Sage) instead of 1.4142135623730951. Ours is the nearest.

| question | Sage 10.10 | ours |
|---|---|---|
| RR augment AA | `2 x 2 over Real Field with 53 bits of precision: [2.50000000000000, 1.41421356237309, 0.000000000000000, 0.000000000000000]` | `2 x 2 over Real Field with 53 bits of precision: [2.50000000000000, 1.41421356237310, 0.000000000000000, 0.000000000000000]` |
| RR stack AA | `2 x 2 over Real Field with 53 bits of precision: [2.50000000000000, 0.000000000000000, 1.41421356237309, 0.000000000000000]` | `2 x 2 over Real Field with 53 bits of precision: [2.50000000000000, 0.000000000000000, 1.41421356237310, 0.000000000000000]` |
| RR augment Qs2 | `2 x 2 over Real Field with 53 bits of precision: [2.50000000000000, 1.41421356237309, 0.000000000000000, 0.000000000000000]` | `2 x 2 over Real Field with 53 bits of precision: [2.50000000000000, 1.41421356237310, 0.000000000000000, 0.000000000000000]` |
| RR stack Qs2 | `2 x 2 over Real Field with 53 bits of precision: [2.50000000000000, 0.000000000000000, 1.41421356237309, 0.000000000000000]` | `2 x 2 over Real Field with 53 bits of precision: [2.50000000000000, 0.000000000000000, 1.41421356237310, 0.000000000000000]` |
| RDF augment AA | `2 x 2 over Real Double Field: [2.5, 1.414213562373095, 0.0, 0.0]` | `2 x 2 over Real Double Field: [2.5, 1.4142135623730951, 0.0, 0.0]` |
| RDF stack AA | `2 x 2 over Real Double Field: [2.5, 0.0, 1.414213562373095, 0.0]` | `2 x 2 over Real Double Field: [2.5, 0.0, 1.4142135623730951, 0.0]` |
| RDF augment Qs2 | `2 x 2 over Real Double Field: [2.5, 1.414213562373095, 0.0, 0.0]` | `2 x 2 over Real Double Field: [2.5, 1.4142135623730951, 0.0, 0.0]` |
| RDF stack Qs2 | `2 x 2 over Real Double Field: [2.5, 0.0, 1.414213562373095, 0.0]` | `2 x 2 over Real Double Field: [2.5, 0.0, 1.4142135623730951, 0.0]` |
| CDF augment AA | `2 x 2 over Complex Double Field: [1.0 + 2.0*I, 1.414213562373095, 0.0, 0.0]` | `2 x 2 over Complex Double Field: [1.0 + 2.0*I, 1.4142135623730951, 0.0, 0.0]` |
| CDF stack AA | `2 x 2 over Complex Double Field: [1.0 + 2.0*I, 0.0, 1.414213562373095, 0.0]` | `2 x 2 over Complex Double Field: [1.0 + 2.0*I, 0.0, 1.4142135623730951, 0.0]` |
| CDF augment Qs2 | `2 x 2 over Complex Double Field: [1.0 + 2.0*I, 1.414213562373095, 0.0, 0.0]` | `2 x 2 over Complex Double Field: [1.0 + 2.0*I, 1.4142135623730951, 0.0, 0.0]` |
| CDF stack Qs2 | `2 x 2 over Complex Double Field: [1.0 + 2.0*I, 0.0, 1.414213562373095, 0.0]` | `2 x 2 over Complex Double Field: [1.0 + 2.0*I, 0.0, 1.4142135623730951, 0.0]` |
| CC augment AA | `2 x 2 over Complex Field with 53 bits of precision: [1.00000000000000 + 2.00000000000000*I, 1.41421356237309, 0.000000000000000, 0.000000000000000]` | `2 x 2 over Complex Field with 53 bits of precision: [1.00000000000000 + 2.00000000000000*I, 1.41421356237310, 0.000000000000000, 0.000000000000000]` |
| CC stack AA | `2 x 2 over Complex Field with 53 bits of precision: [1.00000000000000 + 2.00000000000000*I, 0.000000000000000, 1.41421356237309, 0.000000000000000]` | `2 x 2 over Complex Field with 53 bits of precision: [1.00000000000000 + 2.00000000000000*I, 0.000000000000000, 1.41421356237310, 0.000000000000000]` |
| CC augment Qs2 | `2 x 2 over Complex Field with 53 bits of precision: [1.00000000000000 + 2.00000000000000*I, 1.41421356237309, 0.000000000000000, 0.000000000000000]` | `2 x 2 over Complex Field with 53 bits of precision: [1.00000000000000 + 2.00000000000000*I, 1.41421356237310, 0.000000000000000, 0.000000000000000]` |
| CC stack Qs2 | `2 x 2 over Complex Field with 53 bits of precision: [1.00000000000000 + 2.00000000000000*I, 0.000000000000000, 1.41421356237309, 0.000000000000000]` | `2 x 2 over Complex Field with 53 bits of precision: [1.00000000000000 + 2.00000000000000*I, 0.000000000000000, 1.41421356237310, 0.000000000000000]` |
| AA augment RR | `2 x 2 over Real Field with 53 bits of precision: [1.41421356237309, 2.50000000000000, 0.000000000000000, 0.000000000000000]` | `2 x 2 over Real Field with 53 bits of precision: [1.41421356237310, 2.50000000000000, 0.000000000000000, 0.000000000000000]` |
| AA stack RR | `2 x 2 over Real Field with 53 bits of precision: [1.41421356237309, 0.000000000000000, 2.50000000000000, 0.000000000000000]` | `2 x 2 over Real Field with 53 bits of precision: [1.41421356237310, 0.000000000000000, 2.50000000000000, 0.000000000000000]` |
| AA augment RDF | `2 x 2 over Real Double Field: [1.414213562373095, 2.5, 0.0, 0.0]` | `2 x 2 over Real Double Field: [1.4142135623730951, 2.5, 0.0, 0.0]` |
| AA stack RDF | `2 x 2 over Real Double Field: [1.414213562373095, 0.0, 2.5, 0.0]` | `2 x 2 over Real Double Field: [1.4142135623730951, 0.0, 2.5, 0.0]` |
| AA augment CDF | `2 x 2 over Complex Double Field: [1.414213562373095, 1.0 + 2.0*I, 0.0, 0.0]` | `2 x 2 over Complex Double Field: [1.4142135623730951, 1.0 + 2.0*I, 0.0, 0.0]` |
| AA stack CDF | `2 x 2 over Complex Double Field: [1.414213562373095, 0.0, 1.0 + 2.0*I, 0.0]` | `2 x 2 over Complex Double Field: [1.4142135623730951, 0.0, 1.0 + 2.0*I, 0.0]` |
| AA augment CC | `2 x 2 over Complex Field with 53 bits of precision: [1.41421356237309, 1.00000000000000 + 2.00000000000000*I, 0.000000000000000, 0.000000000000000]` | `2 x 2 over Complex Field with 53 bits of precision: [1.41421356237310, 1.00000000000000 + 2.00000000000000*I, 0.000000000000000, 0.000000000000000]` |
| AA stack CC | `2 x 2 over Complex Field with 53 bits of precision: [1.41421356237309, 0.000000000000000, 1.00000000000000 + 2.00000000000000*I, 0.000000000000000]` | `2 x 2 over Complex Field with 53 bits of precision: [1.41421356237310, 0.000000000000000, 1.00000000000000 + 2.00000000000000*I, 0.000000000000000]` |
| Qs2 augment RR | `2 x 2 over Real Field with 53 bits of precision: [1.41421356237309, 2.50000000000000, 0.000000000000000, 0.000000000000000]` | `2 x 2 over Real Field with 53 bits of precision: [1.41421356237310, 2.50000000000000, 0.000000000000000, 0.000000000000000]` |
| Qs2 stack RR | `2 x 2 over Real Field with 53 bits of precision: [1.41421356237309, 0.000000000000000, 2.50000000000000, 0.000000000000000]` | `2 x 2 over Real Field with 53 bits of precision: [1.41421356237310, 0.000000000000000, 2.50000000000000, 0.000000000000000]` |
| Qs2 augment RDF | `2 x 2 over Real Double Field: [1.414213562373095, 2.5, 0.0, 0.0]` | `2 x 2 over Real Double Field: [1.4142135623730951, 2.5, 0.0, 0.0]` |
| Qs2 stack RDF | `2 x 2 over Real Double Field: [1.414213562373095, 0.0, 2.5, 0.0]` | `2 x 2 over Real Double Field: [1.4142135623730951, 0.0, 2.5, 0.0]` |
| Qs2 augment CDF | `2 x 2 over Complex Double Field: [1.414213562373095, 1.0 + 2.0*I, 0.0, 0.0]` | `2 x 2 over Complex Double Field: [1.4142135623730951, 1.0 + 2.0*I, 0.0, 0.0]` |
| Qs2 stack CDF | `2 x 2 over Complex Double Field: [1.414213562373095, 0.0, 1.0 + 2.0*I, 0.0]` | `2 x 2 over Complex Double Field: [1.4142135623730951, 0.0, 1.0 + 2.0*I, 0.0]` |
| Qs2 augment CC | `2 x 2 over Complex Field with 53 bits of precision: [1.41421356237309, 1.00000000000000 + 2.00000000000000*I, 0.000000000000000, 0.000000000000000]` | `2 x 2 over Complex Field with 53 bits of precision: [1.41421356237310, 1.00000000000000 + 2.00000000000000*I, 0.000000000000000, 0.000000000000000]` |
| Qs2 stack CC | `2 x 2 over Complex Field with 53 bits of precision: [1.41421356237309, 0.000000000000000, 1.00000000000000 + 2.00000000000000*I, 0.000000000000000]` | `2 x 2 over Complex Field with 53 bits of precision: [1.41421356237310, 0.000000000000000, 1.00000000000000 + 2.00000000000000*I, 0.000000000000000]` |

## 4. Pairs without a ring in Sage
The real and the imaginary numbers lie together in QQbar, and Frac(QQ['x']) and a number field K in Frac(K['x']); our sum of two elements says so too. Sage refuses.
For QQ['x','y'] with Frac(QQ['x']) Sage takes polynomials in y over the fractions in x; ours takes the fractions in x and y, the ring of our sum. Both hold the entries exactly.
Frac(QQ['x','y']) with a number field K is likewise over Frac(K['x','y']) in ours, refused by Sage.

| question | Sage 10.10 | ours |
|---|---|---|
| AA augment Qi | `!TypeError` | `2 x 2 over Algebraic Field: [1.414213562373095?, I, 0, 0]` |
| AA stack Qi | `!TypeError` | `2 x 2 over Algebraic Field: [1.414213562373095?, 0, I, 0]` |
| Qs2 augment FrQQx | `!TypeError` | `2 x 2 over Fraction Field of Univariate Polynomial Ring in x over Number Field in s with defining polynomial x^2 - 2 with s = 1.414213562373095?: [s, 1/x, 0, 0]` |
| Qs2 stack FrQQx | `!TypeError` | `2 x 2 over Fraction Field of Univariate Polynomial Ring in x over Number Field in s with defining polynomial x^2 - 2 with s = 1.414213562373095?: [s, 0, 1/x, 0]` |
| Qi augment AA | `!TypeError` | `2 x 2 over Algebraic Field: [I, 1.414213562373095?, 0, 0]` |
| Qi stack AA | `!TypeError` | `2 x 2 over Algebraic Field: [I, 0, 1.414213562373095?, 0]` |
| Qi augment FrQQx | `!TypeError` | `2 x 2 over Fraction Field of Univariate Polynomial Ring in x over Number Field in i with defining polynomial x^2 + 1 with i = 1*I: [i, 1/x, 0, 0]` |
| Qi stack FrQQx | `!TypeError` | `2 x 2 over Fraction Field of Univariate Polynomial Ring in x over Number Field in i with defining polynomial x^2 + 1 with i = 1*I: [i, 0, 1/x, 0]` |
| NF2 augment FrQQx | `!TypeError` | `2 x 2 over Fraction Field of Univariate Polynomial Ring in x over Number Field in r with defining polynomial z^2 - 2: [r, 1/x, 0, 0]` |
| NF2 stack FrQQx | `!TypeError` | `2 x 2 over Fraction Field of Univariate Polynomial Ring in x over Number Field in r with defining polynomial z^2 - 2: [r, 0, 1/x, 0]` |
| QQxy augment FrQQx | `2 x 2 over Univariate Polynomial Ring in y over Fraction Field of Univariate Polynomial Ring in x over Rational Field: [y, 1/x, 0, 0]` | `2 x 2 over Fraction Field of Multivariate Polynomial Ring in x, y over Rational Field: [y, 1/x, 0, 0]` |
| QQxy stack FrQQx | `2 x 2 over Univariate Polynomial Ring in y over Fraction Field of Univariate Polynomial Ring in x over Rational Field: [y, 0, 1/x, 0]` | `2 x 2 over Fraction Field of Multivariate Polynomial Ring in x, y over Rational Field: [y, 0, 1/x, 0]` |
| FrQQx augment Qs2 | `!TypeError` | `2 x 2 over Fraction Field of Univariate Polynomial Ring in x over Number Field in s with defining polynomial x^2 - 2 with s = 1.414213562373095?: [1/x, s, 0, 0]` |
| FrQQx stack Qs2 | `!TypeError` | `2 x 2 over Fraction Field of Univariate Polynomial Ring in x over Number Field in s with defining polynomial x^2 - 2 with s = 1.414213562373095?: [1/x, 0, s, 0]` |
| FrQQx augment Qi | `!TypeError` | `2 x 2 over Fraction Field of Univariate Polynomial Ring in x over Number Field in i with defining polynomial x^2 + 1 with i = 1*I: [1/x, i, 0, 0]` |
| FrQQx stack Qi | `!TypeError` | `2 x 2 over Fraction Field of Univariate Polynomial Ring in x over Number Field in i with defining polynomial x^2 + 1 with i = 1*I: [1/x, 0, i, 0]` |
| FrQQx augment NF2 | `!TypeError` | `2 x 2 over Fraction Field of Univariate Polynomial Ring in x over Number Field in r with defining polynomial z^2 - 2: [1/x, r, 0, 0]` |
| FrQQx stack NF2 | `!TypeError` | `2 x 2 over Fraction Field of Univariate Polynomial Ring in x over Number Field in r with defining polynomial z^2 - 2: [1/x, 0, r, 0]` |
| FrQQx augment QQxy | `2 x 2 over Univariate Polynomial Ring in y over Fraction Field of Univariate Polynomial Ring in x over Rational Field: [1/x, y, 0, 0]` | `2 x 2 over Fraction Field of Multivariate Polynomial Ring in x, y over Rational Field: [1/x, y, 0, 0]` |
| FrQQx stack QQxy | `2 x 2 over Univariate Polynomial Ring in y over Fraction Field of Univariate Polynomial Ring in x over Rational Field: [1/x, 0, y, 0]` | `2 x 2 over Fraction Field of Multivariate Polynomial Ring in x, y over Rational Field: [1/x, 0, y, 0]` |

## 5. ZZ into a dense matrix over RDF
Sage cuts large integers towards 0: 2^53 + 3 becomes 9007199254740994.0; the nearest double, and RDF(2^53 + 3) in Sage too, is 9007199254740996.0. 144 of 307 values asked were not nearest in Sage, 0 in ours. 2^1024 becomes 1.7976931348623157e+308 in Sage, +infinity in ours, as RDF(2^1024).

## 6. A number field without an embedding, with RIF
z^2 - 2 and z^2 - z - 1: Sage takes the larger root silently. Nothing distinguishes a root, so ours is a TypeError (RR, CC and QQbar refuse in Sage too).

## 7. QQ with Frac(GF(5)['x'])
Sage gives the fractions mod 5 (1/2 becomes 3, and 1/5 fails). Rational numbers have no map there: ours is a TypeError, as for QQ with GF(5) or with GF(5)['x'] in Sage itself. (Our build before this change answered as Sage.)

## 8. SR with a ring of characteristic p, no entries
`matrix(SR,0,1).stack(matrix(GF(5),0,1))`: Sage gives SR, though it refuses every matrix that has entries. Ours: TypeError in both cases.

## 9. A second operand that is no matrix or vector
Sage: `augment` with A over ZZ gives AttributeError for a list, a number, None, a string, ...; TypeError for A over QQ and for `stack`. Ours: always TypeError. (Vertices of polyhedra: AttributeError in Sage, TypeError in ours.)

## 10. Quotient rings over ZZ beside those over QQ or GF(5)
`a` the class of z in `ZZ['z'].quotient(z^2 + 1)`, `b` that in the quotient of `QQ['z']`, `c` that in the quotient of `GF(5)['z']`, all named q. Sage takes the ring over ZZ, for a sum as well: there is no map from the
other two into it. So `matrix([[a]]).stack(matrix([[b/2]]))` is a TypeError in Sage, and `matrix([[a]]).stack(matrix([[c]]))` gives residues mod 5 as integers. Ours: over QQ, `[q, 1/2*q]`, and over GF(5).
With two names for the classes (`q` and `r`) and one modulus Sage prints each entry with the name it came with; ours are all entries of the one ring, with the first one's name. For moduli of which neither
divides the other (z^4 - 1 and z^6 - 1) and two names, Sage's answer depends on which rings the session made before: TypeError in a new one, as in ours.

## 11. Fractions of ZZ['x'] beside power series in x over QQ
`matrix([[1/x]]).stack(matrix([[t]]))`, t the generator of `QQ[['x']]`: TypeError in Sage, for the sum too; ours is over the Laurent series, `[x^-1, x]`, the ring of our sum. Both entries are exact there.

## 12. Functions of different arguments
`f(x) = a*x`, `k(t) = t^3`. The entries of a matrix with functions are functions of the same arguments. Sage's sum of two functions, of two matrices and its vectors take the arguments of both, `(t, x)`; its matrices
do so only where one function has the arguments of the other. Else a matrix is over the symbolic ring, without arguments, or over the ring of one of the functions, by the order of the entries. Ours: always the arguments that the sum of the entries has.

| question | Sage 10.10 | ours |
|---|---|---|
| `f + k` | `(t, x) \|--> t^3 + a*x` | the same |
| `matrix([[f, 1]]) + matrix([[1, k]])` | `[(t, x) \|--> a*x + 1 (t, x) \|--> t^3 + 1]` | the same |
| `matrix([[f, k]])` | `[a*x t^3]` | `[(t, x) \|--> a*x (t, x) \|--> t^3]` |
| `matrix([[f, k, f]])` | `[x \|--> a*x x \|--> t^3 x \|--> a*x]` | `[(t, x) \|--> a*x (t, x) \|--> t^3 (t, x) \|--> a*x]` |
| `matrix([[k, f, k]])` | `[t \|--> t^3 t \|--> a*x t \|--> t^3]` | `[(t, x) \|--> t^3 (t, x) \|--> a*x (t, x) \|--> t^3]` |
| `matrix([[f], [1]]).augment(matrix([[1], [k]])).det()` | `a*t^3*x - 1` | `(t, x) \|--> a*t^3*x - 1` |
| `matrix([[f], [1]]).augment(matrix([[1], [k]])).det()(3, 5)` | `!TypeError` | `135*a - 1` |

## 13. Elimination in matrices of functions
Sage's `rref` of `matrix([[f], [1]]).augment(matrix([[1], [f]]))`, as of the same matrix typed in, stops at `[1, a*x; 0, -a^2*x^2 + 1]`, and its `inverse` is `[0, 1; 1, -a*x]`, which isn't the inverse. Ours are the identity and the inverse.

## 14. Elimination over power series and intervals
For a matrix over `QQ[['q']]` Sage 10.10 refuses `rank`, `pivots` and the kernels (NotImplementedError), and `rref` where the rank is less than the number of rows; ours gives them, for a join as for the same matrix typed in:
`matrix([[q, 1], [0, 1]]).augment(identity_matrix(2))` has rank 2 and pivots (0, 1). Over intervals Sage's `rref` leaves the quotient of a pivot by itself, `1.?`, and what it subtracts, `0.?`; ours has 1 and 0 there. Where every
possible pivot of a column is an interval with 0 in it, Sage takes it for 0 or not by its rounding, and ours refuses (NotImplementedError), as before joins kept their ring.
