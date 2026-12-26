# Quadratic assignment: FAQ, 2-exchange, and an exact search for small sizes

## What is computed
Given real n x n matrices A and B and a permutation p of 0..n-1,

    f(p) = sum over i, j of A[i,j] B[p(i),p(j)] = trace(A' P B P'),   P[i,p(i)] = 1.

Matrices are row by row in slices of n * n f64. Every method minimizes f, or maximizes it with `maximize`. `partial_match`
is a list of pairs (i, j), in any order, that fix p(i) = j; the other rows and columns are called free, and m is their number.
All methods return p (`col_ind`) and `fun`, the f64 nearest to f(p) (a tie: the even one): the sum is exact and rounded once.

- `objective(n, a, b, p)`: `fun` for a given p.
- `faq`: the FAQ method of `scipy.optimize.quadratic_assignment`, also with seeds. An approximation: nothing is
  promised about the distance to the optimum.
- `two_opt`: local search by exchanges, SciPy's method `2opt`. No exchange of the images of two free rows improves the f
  of its result, in exact arithmetic for the f64 entries given (`local_optimum`).
- `exact`: for n <= 10, an optimal p: among all optimal ones the first in lexicographic order.

## FAQ
P is an m x m doubly stochastic matrix over the free rows and columns (columns in increasing order, or in the order `shuffle`).
With A and B split by matched (1) and free (2) indices, the gradient is
G = A21 B21' + A12' B12 + A22 P B22' + A22' P B22. One step:
1. Q is the permutation matrix of a least (greatest) assignment for G.
2. x in [0,1] optimizes f on xP + (1-x)Q, a parabola: its critical point if it is a minimum (maximum) and in [0,1]; else the
   better end, and Q if they are equal.
3. P becomes xP + (1-x)Q. The method ends if ||P_old - P_new||_F / sqrt(m) < tol, or after `max_iter` steps. (SciPy's
   documentation writes <=, its code tests <; so does this one.)

Then p is the assignment that maximizes the sum of P[i,p(i)]. `nit` counts the steps; `converged` says which end it was.

Defaults: `max_iter` 30, `tol` 0.03. The start is one of
- the barycenter, all entries 1/m;
- a given matrix: no negative entry, and every row and column sum within 1e-5 + 1e-8 of 1 (numpy.allclose);
- m x m numbers from [0,1]: they are balanced by Sinkhorn's iteration until every sum is within 1e-3 of 1 (at most 1000
  rounds after the first), and averaged with the barycenter. SciPy's `randomized` draws these numbers itself. Numbers so small that
  1/x overflows (all 5e-324, say) are refused as `NotBalanced`, though they could be balanced.

Ties. The assignment looks at rows and columns in SciPy's order, so equal costs are decided alike as long as the costs are
equal in floating point in both programs. A tie isn't rare, even for random matrices: if a step ends strictly between two
corners P and Q, both have the same product with the new gradient, since the derivative along the segment is 0 there. If both
are then least, only rounding decides between them. RESULTS.md counts how often this shows.

On plain undirected graphs (symmetric 0/1 matrices with zero diagonal) many assignments are equal from the first step on, and
the permutation is almost never SciPy's: from the barycenter at n = 20, 40 and 80 none of 100 agreed, at n = 16, 32 and 64, where 1/n is exact, 63 to 81 did.
The values are as often better as worse.

Rounding. The steps are computed in f64, without a bound on their error. Where the gradient cancels to the size of its rounding (as for A
antisymmetric and B nearly symmetric), rounding decides the step, and p can be another one than exact steps give, also a worse one.
`fun` is right for the p returned in every case.

## 2-exchange
The start: matched pairs; then the pairs of `partial_guess` whose row and column are both unmatched; the rows left get the
columns left, both in increasing order, or by the permutation `fill` (SciPy draws it). The exchanges (i, j), i < j, of free
rows are tested in lexicographic order. The first one that improves f is made, and the scan starts again at the first pair. It ends when a whole
scan finds none, or after `max_tests` tests. `tests` counts the exchanges tested; `nit` is SciPy's count, which adds the
pairs (i, i) its loop also visits.

The number of moves is finite, since f strictly improves, but no useful bound is known: finding a local optimum
for this neighbourhood is PLS-complete, and exponentially many moves are possible. Use `max_tests` or the callback.

**The change of f by an exchange.** Let r = p(i), s = p(j), and Y[k,l] = B[p(k),p(l)]. Only the terms with an index i or j change.
Collecting them,

    change = sum over k not i, j of (A[i,k]-A[j,k]) (Y[j,k]-Y[i,k]) + (A[k,i]-A[k,j]) (Y[k,j]-Y[k,i])
             + (A[i,i]-A[j,j]) (Y[j,j]-Y[i,i]) + (A[i,j]-A[j,i]) (Y[j,i]-Y[i,j]).

**Its sign.** The sum has 2n - 2 terms. Each is computed with a relative error below 3u + O(u^2), u = 2^-53, and at most
2n + 6 additions follow, so the error is below (2n + 9) u S + O(u^2), S the sum of the sizes of the terms, which is itself
computed with a small relative error. The code uses twice that, (2n + 16) 2u S. A and B are first multiplied by powers of two that take their
largest entries into [1, 2): only entries below 2^-1021 of the largest lose bits then, less than 2^-1074 each, and products
underflow by less than that; 2^-1060 per term covers both. If the computed sum is inside the bound, the sign is
computed from the original entries without rounding (`ExactSum`). If the entries are integers times a power of two and
small enough for every partial sum to be below 2^53 of its units, the f64 sum is exact and no bound is used.

## Exact sums
A product of two f64 is an integer below 2^106 times 2^e, e >= -2148. `ExactSum` holds a sum of them as a number in base 2^32 with
136 signed places of 64 bits from 2^-2148 to beyond 2^2200. A product changes a place by less than 2^33; carries are done after 2^28
products, so no place overflows.

## Exact search
Rows are placed in the order: matched rows, then the others increasing; columns are tried in increasing order, so permutations
are met in lexicographic order. For a partial placement, the Gilmore-Lawler bound: a free row i at a free column r costs its own terms (those
with itself and with the rows placed) and at least the scalar product of the rest of row i of A, increasing, with the rest
of row r of B, decreasing. (The rearrangement inequality holds for all real numbers: adding a constant to all
entries of one vector changes every pairing's sum by the same amount.) A least assignment for these costs bounds every completion.

The bound used isn't the assignment's cost but its dual: for any u and v, sum(u) + sum(v) + m min(0, min(c[i,r] - u[i] - v[r]))
is below every assignment's cost, whatever rounding did to u and v. A branch ends if its bound is above the best value, or
equal to it when the best one was already met in this order.

Rounding. A and B are scaled so that |A|, |B| < 2. A cost is a sum of at most 19 products, below 76. One row more in the
assignment changes |u| and |v| by at most the largest reduced cost, so with D_k their largest size after k rows, D_(k+1) <= 3 D_k + 76
and D_10 < 2^22. The dual value then has partial sums below 2^28 and fewer than 40 operations: its error is below 2^-19 at the very worst;
the terms add 2^-40. The margin 2^-20 is subtracted from the bound and added to the best value, 2^-19 together.
Permutations whose values are closer than that are compared exactly. If every number of the search is an integer below
2^53 times one power of two (checked by the bits of A and B and 26 more), the margin is 0.

## Errors
`Shape` (a slice isn't n * n long), `NotFinite`, `TooLarge` (n > 10 for `exact`; n * n beyond the address space), `PartialMatch` and `PartialGuess` (an index
past n - 1, or a row or column twice), `Order` (`shuffle`, `fill` or p isn't a permutation of the right size), `Start`, `NotBalanced`,
`Option` (`max_iter` 0, or `tol` not positive or NaN), `Overflow` (f(p) rounds beyond the largest f64), `Memory`, `Cancelled`.
n = 0 gives an empty p and 0. If every row is matched, `faq` and `two_opt` return the match with nit 0. No input panics.

## Cost
- `faq`: a step costs two dense products of size m (one if A and B are both symmetric) and one assignment, O(m^3) each. SciPy
  multiplies four times: here A P B' and A' P B are carried along, since they are linear in P and Q only permutes
  rows. The barycenter's first products are those of row and column sums. Memory: 12 m^2 numbers and 2 n^2 more at the start.
- `two_opt`: O(n) for a test, O(n) for a move, 5 n^2 numbers besides the inputs. SciPy computes f anew, O(n^2) for a test.
- `exact`: up to n! leaves; for matrices of numbers of like size without many equal values, far fewer (RESULTS.md). Two things make it slow: many equal values
  that aren't small integers times a power of two, and one entry far larger than the others in both A and B (the usual way to forbid a pair), since the margin
  2^-19 is relative to the largest entries. At n = 10 either can take about 10 seconds. The answer is right all the same, and the search can be cancelled.

No method but `exact` has a largest n of its own: the arrays above must fit in memory, and nothing else depends on n (`ExactSum` has room for more than 2^90 products, the
bound of an exchange's sign holds for every n below 2^40). `exact` ends at 10 because its margin is proved for that size ("Exact search", Rounding).

The callback is asked about every 2^20 elementary steps, where an exchange decided by `ExactSum` counts as 256 n; the passes over whole matrices ask too.

## Differences from SciPy 1.18.1 (each run, see RESULTS.md)
1. `fun` is correctly rounded.
2. An exchange is made only if it improves f. SciPy compares rounded values: on matrices of tenths it leaves improving exchanges,
   and makes some that change nothing.
3. With every row matched, SciPy returns the columns in the order of the pairs: a wrong permutation and value unless the pairs are sorted by row.
4. SciPy asks for a guess sorted by row, and otherwise starts elsewhere without a word. A guess whose row is matched to another column can end
   in a result that isn't a permutation, and one whose column is matched in an indexing error. Here the order is free and such pairs are left out.
5. Scaling: entries like 1e200 in both matrices make SciPy's gradient overflow ("cost matrix is infeasible"); here only f(p) itself can.
6. NaN entries are errors in both methods (SciPy's `2opt` returns fun = nan), and so is tol = NaN.
7. Numbers that can't be balanced are an error; SciPy goes on with what it has after 1000 rounds.
8. No random numbers are drawn: the caller passes what SciPy would draw.
