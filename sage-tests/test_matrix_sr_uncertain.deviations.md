# test_matrix_sr_uncertain: recorded deviations from Sage 10.10

Ours answers what the known coefficients prove and refuses the rest.

- `is_singular` where the answer is proved: Sage raises NotImplementedError ("Echelon form over generic non-exact rings
  not implemented at present") for most matrices of power series. Ours answers from the determinant: True for an exact
  0 (row 3), False for one that is certainly not 0 (rows 4, 9, 10).
- `is_singular` where it isn't proved: `matrix([[O(q^3)]])` is True in Sage, though the entry may be q^3 (row 2);
  `[[1, 1], [1, RIF(0, 2)]]` is True in Sage, though its determinant is the interval from -1 to 1 (row 6). Ours raises
  NotImplementedError for both, as Sage does for `[[1, 1], [1, 1 + O(q^2)]]`.
- Over `QQ[['q']][['t']]`, with `z = O(q^2)` as a constant (rows 9 to 12): the determinant of `[[z, 1], [1, 1 + O(t^2)]]`
  is `-1 + O(q^2)` in Sage, which claims the coefficient of t^2, a product of two unknown terms, to be exactly 0; ours is
  `-1 + O(q^2) + O(t^2)`. Sage has no inverse and no rank there; ours has the inverse with the precision that is known,
  and the rank where it is proved.
- The adjugates are cofactors, as in test_matrix_sr_methods: that of `[[z, 1], [1, 1]]` is `[1 -1] [-1 O(q^2)]`; Sage's
  `[1 + O(q^2) -1] [-1 0]` has 0 in the place of the entry O(q^2).
- `is_invertible` where what is known of the determinant doesn't tell: Sage gives False for a determinant `O(q^0)` over
  `QQ[['q']]` and `O(w^2)` over `QQ(('w'))`, though each may be a unit, and True for the interval from 0 to 1, though it
  may be 0. Ours raises NotImplementedError. `O(q^2)` over `QQ[['q']]` is False in both: its constant term is 0.

160 random 2 x 2 and 3 x 3 matrices over `QQ[['q']][['t']]`, four times each with random coefficients in place of the
unknown terms: no determinant, adjugate, inverse, rank or `is_singular` of ours contradicts them.
