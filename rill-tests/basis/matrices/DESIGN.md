# Design (written before the code)
Written from the definitions on the help pages, chapters named in TASK.md and CASES.md, not from any program text.

## One picture for everything: the grid
A value with extents is seen as a *grid*: a flat column-major list plus a list of extents. For extents d1..dk the *stride* of
dimension j is s_j = d1*...*d(j-1), and the cell (i1..ik), counted from 0, lies at sum i_j*s_j. Everything here is one of
three walks over such a grid:

1. **Relabelling** (matrix by rows, t, row, col, slice.index, triangles): the value at a cell depends on its coordinates only.
   They are written with list repetition and slicing (`a[i::r]`), not cell by cell.
2. **Folding** (rowSums and kin): with the first `dims` dimensions as one block of p cells and the rest as q cells,
   the grid is p by q. A column is the slice `[j*p:(j+1)*p]`, a row the slice `[i::p]`. One fold per slice.
3. **Combining two grids** (products, kronecker).
   - Product: result cell (i, k) is the sum over j of a(i,j)*b(j,k) (Golub and Van Loan 1.1, inner-product form).
     `crossprod` and `tcrossprod` are defined by the page as t(x)%*%y and x%*%t(y): one routine takes two *views*
     (list of row slices of the left, list of column slices of the right), so no transposed copy with its own rules exists.
   - Kronecker: dimension j of the result has extent dX_j*dY_j, and the cell with coordinates (x_j*dY_j + y_j) is
     FUN(X[x], Y[y]) (Golub and Van Loan 12.3; page kronecker). FUN is called once with X's terms each repeated length(Y)
     times and Y repeated length(X) times; then the values are put in place by an index list built dimension by dimension.

## Exactness
- Sums: `exact_sum`, rounded once; means: the exact sum divided once more, as in the finished part "means".
- Products: finite double entries of moderate size go to `matmul` (engine). The usual bound is |error| <= n*u*sum|a||b|.
  Not rounded once: said openly in DIFFERENCES.md, with the rate measured against R.
- Missing or infinite entries never go to the engine: an own loop in plain double arithmetic (page options, "matprod").

## Bounds
| Function | Time | Memory beyond the result |
|---|---|---|
| matrix, row, col, slice.index | O(cells) | O(1) slices |
| t, triangles | O(cells) | one slice, and an eighth of the result: the list it grows in |
| rowSums and kin | O(cells) | one slice |
| products | O(r*n*c) in the engine | copies of the two operands |
| kronecker | O(cells of the result) | two operands of the result's size, one index list |
`reserve()` is asked for the result, and for the copies and pieces named here, before any list of that size is built; test/rill-part-matrices.test.ts measures that the peak stays below it.

## What Rill must give
The helpers of lib/_rill/adapt.py, among them `as_matrix(sess, x)` (as.matrix() of a data frame, the part `frames`; refused until that is there),
`standing_function()`, which looks up a function by name for kronecker(), and `repeated()`, which is rep().

## Arguments
Each argument has one reader (`_extent`, `_flag`, ...) that returns a Python value or raises RError/NotSupported; the
functions below never look at raw arguments twice.

## Added 12-25 01:39 UTC, after the questions to R, before the code
- The engine takes whole matrices, so `crossprod` and `tcrossprod` turn one operand once (by slices) and then use the same routine.
- Cells touched by NA, NaN or Inf are worked out beside the engine: it gets zeros there, and only the places j with such a factor are walked (BASIS D12). Time O(r*c*s), s such places per cell, and a walk ends at the first NaN or NA.
- slice.index is built extent by extent: with weight w of a dimension, the list so far is repeated with w*i added.
- (round 2) Overflow: the engine's entries are looked after only if the largest factors could pass the range; one entry is then settled from the exact terms, whatever their order, or refused (BASIS D20).
- (round 2) A frame's row names have one reader, `_row_names()`, for extents and labels alike; it trusts only what page row.names says and refuses the rest.
- (round 2, changed in round 3) What an operand brings to FUN is rep()'s matter. The table KNOWN_CLASSES guards the places where R would call as.matrix(), length() or as.vector() of a list; what isn't in it is refused (BASIS A6).
- (round 3) Complex cells with NA are checked for Inf - Inf with exact fractions, only if the largest parts could pass the range and the cell came out as NA (BASIS D12).
- Product signatures take only `...`, because R matches them by place (BASIS D1).
- (round 4) An operand of FUN is *whole* (as many extents as the product) or *padded*. That one distinction decides over names and dimnames, for operands with values (`_own_names`) and without (`_stretched`) (BASIS E9, E10). What FUN stands for has one reader, `_function_of()`: None is the built-in product, and only the text "*" or no FUN gives it (BASIS E5).
