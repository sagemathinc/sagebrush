# test_matrix_sr_methods: recorded deviations from Sage 10.10

The rows after "where Sage refuses or claims more than is known" and the adjugates after them differ from Sage 10.10 on
purpose (`R.<q> = PowerSeriesRing(QQ)`, `L.<w> = LaurentSeriesRing(QQ)`; Sage's output first).

- Rank, pivots, kernels, `rref`, `echelon_form` and `solve_right` of matrices of power series or Laurent series, such as
  `matrix([[q, 1], [1, 0]]).rank()`: Sage raises NotImplementedError ("Echelon form over generic non-exact rings not
  implemented at present", "Smith form over non-exact rings ..."). Ours eliminates with the entries as they are, a pivot
  being an entry that isn't 0: rank 2, pivots (0, 1). Where a pivot isn't a unit of a power series ring,
  `echelon_form` (over the ring) is refused; `rref` is over the field of fractions, as Sage's.
- `matrix([[1, q], [q, q^2]]).inverse()`: Sage raises NotImplementedError; the determinant is exactly 0, so ours raises
  ZeroDivisionError, as for any singular matrix. `matrix([[1, w], [1/w, 1]]).solve_right(vector([1, 1]))`: ValueError,
  the system has no solution.
- `matrix([[1, RIF(1, 2)], [0, 1]]).rref()`: Sage gives `[1 0.?] [0 1]`. The entry is exactly 0 in the reduced form of
  every matrix in the interval: ours gives `[1 0] [0 1]`.
- `matrix([[RIF(0)]]).solve_right(vector([1]))`: Sage gives `(0)`, which doesn't solve 0 x = 1. Ours raises ValueError
  (matrix equation has no solutions).
- The adjugates. Each entry of ours is a cofactor, a determinant of its own, so an entry known only to a precision keeps
  it and no coefficient is claimed that isn't known. Sage's (its first two rows):
  `matrix([[O(q^2), 0], [0, q^4]]).adjugate()` is `[O(q^2) 0] [0 -q^4]` in Sage, where the adjugate of a diagonal matrix
  is `[q^4 0] [0 O(q^2)]`; `matrix([[O(q^3), 1], [O(q), O(q^2)]])` gives `[O(q^3) -1] [O(q) O(q^2)]` in Sage, ours
  `[O(q^2) -1] [O(q) O(q^3)]`: the entry in place (0, 0) is O(q^2), the entry in place (1, 1) of the matrix. The other
  rows are cofactors in the same way: Sage's `[2 + O(q^2), -3 + q, -3 + q, 1 + O(q^2)]` has the exact entry 2 known to
  O(q^2) only, and in the 3 x 3 rows Sage gives `q^4` where the cofactor is O(q^3), `O(q^2)` where it is exactly `q^2`.
  On 300 random 2 x 2 and 3 x 3 matrices of such entries, with random coefficients in place of the unknown terms, Sage's
  adjugate claimed a wrong coefficient for 61, ours for none. For intervals, `[[1, 2], [3, RIF(4, 5)]]`: Sage `1.?`,
  ours the exact entry `1`.

## The m1740 ruling (inexact entries: prove or refuse)

After "the m1740 ruling" the rows are over power or Laurent series again (Sage's output as the comment of each, where it differs).

- Codex's witness `matrix([[1 + w^10, 1], [1, 1 - w^10]])` over `LaurentSeriesRing(QQ)`: its determinant is `-w^20`, a unit of the Laurent field, so the matrix is invertible and the system has one solution. Sage and master raise NotImplementedError ("Echelon form not implemented over 'Laurent Series Ring ...'") for `inverse` and `solve_right`; ours answers them by the adjugate and determinant: the inverse is `[-w^-20 + w^-10, w^-20; w^-20, -w^-20 - w^-10]` and `solve_right([1, 1 - w^10])` is the exact `(0, 1)`. `rank`, `pivots`, `echelon_form` and `right_kernel` can't be proven (the pivot in the second column is only `O(w^20)`), so, like Sage and master, ours refuses them.
- `matrix([[1, q], [O(q), q]]).inverse()`: Sage gives `[1, -1; 0, q^-1]`, treating the `O(q)` entry as an exact 0. It isn't: with a nonzero coefficient there the inverse is other. Ours is `[1 + O(q), -1 + O(q); O(q^0), q^-1 + O(1)]`, claiming only what is known; likewise `solve_right([1, 1])` is `(O(q), q^-1 + O(1))`, not Sage's `(0, q^-1)`.
- `matrix([[1 + q, O(q^2), 2], [O(q^3), 1, q], [0, q, 1]]).inverse()` (determinant `1 + q - q^2 - q^3 + O(q^4)`, a unit): ours gives each entry to the precision the `O()` terms allow (the first is `1 - q + q^2 - q^3 + O(q^4)`); Sage carries every entry to `O(q^20)`, past what the `O(q^2)` and `O(q^3)` inputs determine.

On 420 random matrices of power series (2 x 2 and 3 x 3), with random values put in for the unknown terms and the result compared over the field of rational functions, no answer of `inverse`, `solve_right`, `solve_left`, `rank`, `pivots`, `rref`, `echelon_form`, `right_kernel` or `adjugate` claims a coefficient that isn't certain; where a decision can't be proven, each refuses.
