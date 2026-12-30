# nu.lp-basis-lu: sparse LU of a simplex basis with Forrest-Tomlin updates

## What is computed
Input: a sparse m x n matrix A by columns (`ColMatrix`) and a list of m column numbers.
Number j < n is column j of A; number n + i (0 <= i < m) is the slack column e_i.
The listed columns, in the order of the list, are the basis B. "Slot p" is the p-th place of the list.

**`BasisLu::factor`** finds a sequence of pivots (row r_k, slot c_k), k = 0..rank-1, and
P B Q = L U, where P and Q put the pivot rows and slots in that order, L is unit lower triangular
and U is upper triangular.
1. *Peeling.* A slot with one entry in the remaining rows is a column singleton: it is the pivot, and the
   other remaining entries of its row go to U. A row with one entry in the remaining slots is a row singleton: it is
   the pivot, and the other remaining entries of its column, divided by the pivot, go to L. This goes on until there
   is no singleton. No entry of the rest changes. Exception: a row singleton whose multipliers would exceed 1e100 is
   left to step 2. After such a refusal the largest entry that its column had then also decides for later row singletons in that column.
2. *Nucleus.* Markowitz pivoting on what is left, as long as there is an eligible entry. An entry is *eligible* if |a_ij| > `rank_tol` * g_ij, where g_ij
   tells how large the numbers behind it were: g_ij = |a_ij| at first, and when l_i times the pivot row r is subtracted, with
   l_i = a_ic / p for the pivot p = a_rc, g_ij becomes the largest of g_ij, |l_i| g_rj, |a_rj| g_ic / |p| and |a_rj| |l_i| g_rc / |p|. The last
   two are there because l_i is itself uncertain when a_ic or p has lost digits. An empty place that gets such
   terms gets an entry, also when a_rj or l_i has cancelled to 0. (Scaling a row or column of B by powers of two scales g alike.) A pivot must be eligible and have
   |a_ij| >= tau * (largest eligible magnitude of its column). Columns with 1 entry are searched, then rows with 1 entry,
   columns with 2, rows with 2, and so on. The least (r_i - 1)(c_j - 1) wins, then the larger |a_ij|, then the smaller
   row, then the smaller slot, *among the entries searched*. The search ends when no later line can have a smaller
   merit (one of the same merit with a larger |a_ij| may be left unseen), or after 4 lines, once a pivot is known. A difference of at most
   2^-50 times its larger operand becomes zero. The place stays, with its g_ij, and counts in r_i, c_j and `max_entries` until it is
   eliminated; zeros are not stored in L or U.
3. *Second look.* The g_ij only grow, so in a large nucleus they can reject sound entries. When no entry is eligible, the slots c that are left
   and still have entries are taken one after the other, and B itself decides. With the pivots found so far, z is the vector
   by slots with z_c = 1, zero in the other slots without a pivot, and (Bz)_k = 0 in every pivot row k; y is the vector by rows with y_i = 1,
   zero in the other rows without a pivot, and (y'B)_q = 0 in every pivot slot q. Then a_ic = s = y'Bz. Both are solved for with one step of
   refinement against B. The entries of the column are replaced by the s computed so, and the largest one with
   |s| > `rank_tol` * |y|'|B||z| is the pivot; if the errors left in y and z could make up half of s, it isn't taken, nor is any entry of a column for which these
   numbers leave the range of double precision. If there is none, slot c stays without
   a pivot for good. tau and the counts r_i, c_j play no part here. With `rank_tol` = 0 every entry that isn't 0 is eligible, and there is no second look.
4. *Stability.* If the nucleus isn't empty, B x = B v and B'y = B'v are solved without refinement for one fixed
   vector v of signs. The residual is measured beside the smaller of T (see "The guarantee") and max_i (|(Bv)_i| + sum_j |b_ij|), its value for the exact solution v, for a
   wrong and huge x has a huge T. If a relative residual exceeds 1e-10, the nucleus is factored again with tau = 0.5, then 0.9 (values not
   above the given tau are skipped). The same is done if pivots are missing and the entries of some column of the nucleus have
   grown (as measured by g) by more than 1e6, since growth can swallow small entries. An attempt that finds all pivots with residuals up to 1e-10,
   or misses pivots without such growth, is the answer at once. So **a later attempt with a smaller rank can replace an earlier one with
   a larger rank**: the earlier one had a bad residual or growth, and its last pivots can be rounding noise. If no attempt ends the
   search, the largest rank is kept, and among those the least residual. If a later attempt ends with an error, so does the call.

**Singular B** is not an error. The factors then multiply back to B only in the pivoted slots: what L and U would give
for a dependent slot is not kept, and `info().factor_entries` doesn't count it. `rank()`, `unpivoted_rows()` and `dependent_slots()` describe it, and
`slack_repair()` pairs them. Solves and updates then return `Error::Singular`.

`refactor` too returns factors, not an error, when the rank is below m: look at `rank()` each time.

**`ftran`** solves B x = a (a by rows, x by slots). **`btran`** solves B'y = c (c by slots, y by rows).
`ftran_sparse` and `btran_sparse` take and return (index, value) lists; the order of the returned list is not specified.

**`update(p, a)`** replaces slot p by the column a, by the Forrest-Tomlin rule. With r the pivot row of slot p:
the spike s = R^-1 L^-1 a replaces column p of U; row r of U is removed by one row eta mu, the solution of
mu' U = (row r of U without its diagonal); the new pivot is s_r - mu's; p moves to the last position.
`prepare(a)` and `replace(p, &entering)` are its two halves: a simplex code needs alpha = B^-1 a before it knows p.
The result holds the new pivot d', the disagreement |d' - alpha_p d| / max(|d'|, |alpha_p d|) (d the old pivot; the
denominator is this pack's choice), and four flags that ask for refactorisation: disagreement > 1e-7, or alpha_p itself
uncertain by more than 1e-7 |alpha_p|; |d'| < 1e-11 max|s_i|; stored entries > 3 times those of the fresh factors; 100 or
more updates. The disagreement flag is also up if that uncertainty is not a finite number. The update has been made even when a
flag is up. The flags describe this one update and are not kept: once a flag for a small pivot or a disagreement has been
ignored, flags that are down later say nothing until `refactor`. `refactor` factors the current B.

*The uncertainty of alpha_p.* d' and alpha_p d come from the same factors, so an error that earlier updates left there can be
in both and not show in the disagreement. It is therefore measured against B: with t_i as in the residual test below, r the
computed residual a - B alpha and rho = B'^-1 e_p, the uncertainty is sum_i |rho_i| (|r_i| + 2^-52 t_i). (e_r - mu)'U = d e_r', so
d rho costs one more solve, with (L R_1 ... R_k)'; rho is not refined or tested.

## Input range
0 <= m <= 2^31 - 2 (`MAX_ROWS`; the room of a growing line, 2n + 4 for n < m entries, is a 32-bit number). Any finite entries, subnormal numbers included; explicit zeros are dropped. Entries stored in
B (without the explicit zeros) are at most `max_entries`, an option of the caller, without a limit by default. So are those of the factors, and during `factor`
those of the factors made so far together with the rest of the matrix still to be eliminated (with the places of entries that cancelled); this is tested before the fill of
each column is stored. The limit counts entries, not bytes: in the example of RESULTS.md the peak was 30 to 35 bytes for each
entry allowed, and other bases can need several times that; a second look keeps a second copy of L and U meanwhile. A caller whose memory is bounded sets a limit and gets `TooLarge`; without one an allocation can fail.
An update is held to the same limit by the entries of B and of the factors as they will be after it.
After updates the arrays that hold B and U have at most 4 (entries + m) places.

## Error values
| value | when |
|---|---|
| `IndexOutOfRange` | a row, column, slot or basis number is outside its range |
| `RepeatedIndex` | a row twice in one column or right-hand side, or a column number twice in the basis |
| `NonFinite` | an infinite or NaN entry in the input |
| `Shape` | wrong lengths, or column pointers that are not increasing |
| `BadOption` | tau outside (0, 1], rank_tol outside [0, 0.1], max_entries = 0 |
| `TooLarge` | m, or the number of entries, over the limit |
| `Singular` | a solve or update with a singular B |
| `ZeroPivot` | an update whose new pivot is zero, not finite, or at most 1e-13 times the largest number met in its computation, or whose alpha_p is not larger than its uncertainty, if that is finite. If `updates()` > 0 this can be the fault of the factors: see "Not claimed" |
| `Overflow` | the solution or a factor leaves the range of double precision |
| `Residual` | the residual test below fails after refinement |
| `UpdateLimit` | more than 2^31 updates without a fresh factorisation: places in the pivot order are 32-bit numbers |
| `Stale` | `replace` with an `Entering` prepared with other factors: before an update or a `refactor` (also if the basis is the same), or by another object. A clone has the same factors, so an `Entering` of either serves both until one of them changes, and then only the other |
| `Cancelled` | the caller's cancel function returned true |

After any error from `prepare`, `replace` or `update` the factors are as they were before the call.

## The guarantee, and its proof
Every x returned by a solve (and the alpha of `prepare`) satisfies, exactly and not only as computed,

    max_i |(Bx - a)_i| <= 1e-9 ( norm(B) norm(x) + norm(a) ),

if no row of B (for `btran`: no column) has more than 10^6 entries. With K entries in the longest one, K above 10^6, the same proof gives 0.7e-9 + 2.3e-16 K in place of 1e-9.

norm(x) = max |x_i|, norm(B) the largest absolute row sum; for `btran` the same with B' and c.

*Test.* Compute r = a - Bx in double precision, and t_i = |a_i| + sum_j |b_ij x_j|. Accept if
max|r_i| <= 0.7e-9 T, T = max t_i, all numbers are finite and T >= 1e-290. If not, or if some |r_i| > 1e-11 t_i, do a
refinement step (none if max|r_i| is infinite or NaN as computed: such a solution goes on to the second test at once), and after it, if the refined solution is kept and the same holds for it, a second one. A refined solution is kept unless its max|r_i| is larger than that of
the one before and also above 1e-14 min(T, T'), T and T' belonging to the two; that much is taken for rounding. The residuals themselves are compared, not max|r_i| / T: a wrong
and huge solution has a huge T, and can pass the test while a much better one fails it. If the solution kept isn't accepted, repeat the test with T replaced by
norm(B) norm(x) + norm(a), after scaling B and x by powers of two so that their largest entries lie in [1, 2).

*Proof.* Let u = 2^-53. Let a row have at most 10^6 terms, so that each term of r_i takes part in at most k = 10^6 + 1
roundings, and |r_i computed - r_i| <= g t_i + e with g = ku/(1 - ku) < 1.2e-10, where e <= 10^6 * 2^-1075 < 1e-317
covers underflow in the products. Likewise the computed T is at most (1 + g) T + e. T >= 1e-290 makes e negligible
(e < 1e-26 T). So an accepted x has |r_i| <= 0.7e-9 (1 + g) T + g T + 2e < 0.83e-9 T, and
T <= norm(B) norm(x) + norm(a). In the scaled test norm(B) norm(x) >= 1, so the same bounds hold; the scaling factors
are exact except for entries that become subnormal, which adds less than 1e-316 to a row. If scaling a overflows, the
test fails, which is only a refusal. If a = 0 the answer is x = 0. []

The guarantee is about the *residual*. It says nothing about the error of x when B is ill conditioned, and since it is
measured in one norm it says little about rows of B that are tiny beside others. `Quality::rowwise` returns
the computed max |r_i| / t_i, which does see such rows. But a large `rowwise` need not mean a bad solution: in a row whose true terms
a_i and b_ij x_j are all 0, t_i consists of errors only, and |r_i| / t_i is about 1 however small they are. That is why `rowwise` decides whether to
refine, but not which solution is kept.

If w is the exact value of max |r_i| / t_i, then |x - B^-1 a| <= w |B^-1| (|a| + |B| |x|) in every component, since x - B^-1 a = -B^-1 r. (`rowwise` is w up to rounding, a few 1e-16 for short rows, which counts when |B^-1| |B| is above about 1e10. That holds only while no term b_ij x_j underflows or overflows. For B with the columns (1, 1e-200) and (0, 1) and
a = (1e-200, 0) the answer is x = a: the term 1e-400 of row 1 is lost and `rowwise` is 0, while w = 1. Where terms or sums leave the range of double precision, `rowwise` can be infinite beside a right solution.) A solution with
`rowwise` up to 1e-11 is not refined. So with k = norm(|B^-1| |B|) its error can be about 2e-11 k beside its largest component: 2e-5 for k = 10^6.

`prepare` gives an `Entering`; its `alpha()` can be read but not changed, since `replace` relies on it.

## What else is proved
- *Peeling, elimination, update:* in exact arithmetic P B Q = L U, and after updates B = L R_1 ... R_k U with U a permuted
  triangle. (Huangfu and Hall, section 2.1. Row r of U becomes d' e_r'; every other row keeps its order, and the
  spike's entries all lie in rows before r in the new order.) In exact arithmetic d' = alpha_p d, since both
  sides are d det(B new) / det(B old).
- *Second look:* let A11 be the block of the pivots found so far. In exact arithmetic a_ic after their elimination is the entry of
  the Schur complement A22 - A21 A11^-1 A12, and y'Bz is the same number. If B changes to B + E with |E| <= w |B| entry by entry, it changes by
  y'Ez up to terms of second order in E, so by at most w |y|'|B||z|, and this is reached for a suitable E. So, to first order and apart from
  rounding, an entry is rejected here just when a relative change of the entries of B by at most `rank_tol` can make it 0. If one slot is
  left, B is singular just when that entry is 0.
- *Repair:* in exact arithmetic, if the entries left without a pivot are zero, putting the slacks of the
  unpivoted rows into the dependent slots gives a nonsingular basis: its determinant is, up to sign, the product of the
  pivots found. In floating point a pivot can be rounding noise; see "Not claimed".
- *Uncertainty of alpha_p:* let x be any approximation of alpha and r = a - Bx exactly. Then alpha = x + B^-1 r, so
  alpha_p = x_p + rho'r. If the new basis is singular, alpha_p = 0 and |x_p| = |rho'r| <= sum |rho_i| |r_i|. So with the exact rho
  and r a singular new basis always meets the test for `ZeroPivot`. The rho and r used are computed ones. The flag goes up
  at a 10^7 times smaller uncertainty, which leaves room for their errors, but no bound for the error of rho is proved.
- *Cost of peeling:* O(m + entries of B), counting a look into a hash table as one step. A row is looked at when it becomes a row
  singleton, which happens once since the counts only fall, and when it is a pivot. A column is scanned when it is a pivot and when a row
  singleton in it is tested for the first time. If that one is refused, the largest entry is remembered, and later tests in the column
  don't scan it.
- *Cost of the second look:* for each slot left with entries, two solves with L and U, each with a multiplication by B, and two more with L; for each row that
  these do not rule out, two solves with U' and L'. They visit only positions that can become nonzero, kept in a heap, which costs a factor log m. A
  nonsingular basis whose entries are all eligible in time has no second look. RESULTS.md has times.
- *Cost of a sparse solve:* the depth-first search visits only positions that can become nonzero and their entries
  (Gilbert and Peierls), so each triangular solve costs O(flops + entries of the right-hand side). There are four additions:
  the row etas in `ftran` are all read (at most their total length); the residual test reads the columns (rows) of B
  where x is nonzero; when a search has visited more than about (m + entries)/8 it stops and the loop runs over
  all positions; and when the first residual test fails after refinement, the second one reads all of B.
  The first call after `factor`, and after an error, allocates work arrays of length m. Builds with debug assertions also scan the
  work arrays at each use, so there a sparse solve costs O(m).
  Each step of refinement adds a solve and a test.

- *Cost of an update:* one sparse forward solve with its test, one sparse solve with U' for mu, one with (L R_1 ... R_k)' for
  rho, and scans of the rows and
  columns of U and of the rows of B that lose an entry. When the gaps left in an array outgrow its entries, it is copied once.

## Not claimed
- Minimum fill. The problem is NP-complete (M. Yannakakis, SIAM J. Algebraic Discrete Methods 2 (1981) 77-79; that paper was not read, R. Luce et al., section 3.1, say so with it as their source).
- The rank near singularity. It is decided in floating point: `rank_tol` = 1e-13 by default. The g_ij are an estimate of size, not a
  bound for the error, and the second look has rounding errors of its own. So an exactly singular basis can be called nonsingular; none was in the
  runs of RESULTS.md, but that is a test, not a proof. With entries of size 1e200 and 1e-200 it does happen, since a multiplier that underflows to 0 hides the dependence: the columns
  (1e200, 1e-200) and (2e200, 2e-200) get rank 2. A nonsingular basis is called singular when it is near enough to a singular one: this
  has been seen when the entries are of very different sizes (RESULTS.md has counts). It has also been seen for a few well conditioned bases
  with entries from 1e-150 to 1e150, where the numbers of the second look overflow. A larger tau need not help; a smaller `rank_tol` can, at the price of
  dependences that are missed. The rank can also be found too low for a basis that is singular already.
- That one round of `slack_repair` always gives a nonsingular basis. If a pivot was rounding noise, it need not. Factor the
  repaired basis, and repair again if its rank is still below m.
- That an update always recognises a singular new basis. It may be accepted with a flag up; `refactor` then decides the rank. If
  earlier flags for a small pivot or a disagreement were ignored, it can be accepted with all flags down; such cases are known. If those
  flags were heeded, cases are known for entries of size 1e-140 to 1e140 and beyond (a reviewer found about 3 to 8 in 100 000 such updates). For sizes from 1e-100 to 1e100
  that review found none, and neither did the runs of RESULTS.md, but that is a test, not a proof.
- That a solve notices a singular B which `factor` or an update has accepted. It can return an x with a residual within the guarantee, also when
  the system has no solution, and nothing in `Quality` need show it: an x close to a null vector of B can satisfy every row up to rounding, so
  `rowwise` can be near 2^-53 as well as near 1. Nor need x be huge.
- That no nonsingular update is refused. After earlier updates `ZeroPivot` can hit any basis, also a well conditioned one, when
  large terms of an earlier ill conditioned basis are still in the factors, and no flag need have been up before. So after `ZeroPivot` with `updates()` > 0,
  call `refactor` and try the update again. With `updates()` = 0 the new basis is close to a singular one or badly scaled,
  and `factor` on it decides. It can still be nonsingular in exact arithmetic: (1, 1), (1, 1 + 1e-13) is refused, and `factor` gives it rank 1.
- That factors are accurate as long as no flag is up. After updates of badly scaled bases, with every flag heeded, entries of
  B - L R_1 ... R_k U can be of the size of B itself (a reviewer found 0.35 max|b_ij|). Each solution is still tested against B.
- That `Residual` comes only after a flag was ignored: a reviewer saw it, rarely, with every flag heeded and entries of sizes 1 and 1e3 or 1e6.
- That two refinement steps are enough after updates. The factors can be so inaccurate, with every flag heeded, that refinement converges slowly or not at all, and then a solution within the guarantee
  can be wrong in its largest component, also for a well conditioned basis. A few updates with small integers can do. Among bases with norm(|B^-1| |B|) <= 1e12, digits, a quarter of them times 1e8, and m <= 12, 11 of 3.2 million solves had an error above
  10 % of the largest component, and one was 3e9 times that component; an error of 23 % was seen with a norm of |B^-1| |B| of 8. With 1e6 in place of 1e8 none of
  9.4 million was above 10 %, and 2 were above 1e-4. That is a count, not a bound: with entries like these (digits, digits times 1e6, m = 3) a chain of six updates is known, with every flag down, after which `ftran` gives
  (-5e-7, -7.5e-13, 2.5e-6) for (-5e-7, 0, 1e-6), an error of 1.5 times the largest component. `rowwise` is 3.4e-12 there, so nothing is refined, and the norm of |B^-1| |B| is 9e11. A `rowwise` above 1e-11 after refinement can come from such an error or from a row of zeros as above, and `Quality` doesn't tell which, nor does
  `refined`: it can be up or down. So code on top of this should take `rowwise` > 1e-11 after an update as the sign to call `refactor` and solve again. (Both examples have fixed tests, `wrong_solutions_within_the_guarantee`, and `refactor` cures both. The
  first shows that the sign can be missing.)
- That a solution with fresh factors is right when B is well conditioned but has entries of very different sizes. The guarantee is in one norm, so a row that is tiny beside others can be
  violated altogether: with entries digit 10^e, e from -100 to 100, m <= 6, 1 258 of 1.49 million fresh solutions had an error above 1 % of the largest component, also with a norm of |B^-1| |B| of 1.000002 (the third case of
  the same test, where the error is 1e37 times that component). `rowwise` was above 1e-6 in all cases counted; those with a smaller one were not looked at. `refactor` can't help there. With e from -6 to 6 and m <= 12 there was no such case in 1.52 million.
- That the choice between a solution and the refined one always takes the one with the smaller error. It goes by the residual.
- That `refactor` cures every `Residual`. It is the thing to try after updates, and it cured those. But if the exact solution is near or below the
  smallest numbers of the format (B = (1e300), a = (1e-20)), no x passes the test.
- Speed on a nucleus with a long row or column. Each pivot that meets such a line walks through all of it, so `factor` takes time
  proportional to m^2 for an arrow matrix or one dense column beside a cycle, where a factorisation without fill has only
  O(m) operations. At m = 10^6 that would be hours (extrapolated, not run). The same holds for several full columns whose row
  singletons are refused, and for `refactor` after such lines have come in by updates. `cancel` is polled meanwhile. RESULTS.md has times.
- Speed on a nonsingular basis with entries of very different sizes. The second look can then be asked for many entries: random bases with digits and 1e6 in a fifth of the places
  took 6 to 8 s for m = 1 000, and for m = 2 000 one had not ended after 400 s. It is not only the extreme sizes: a reviewer stopped a basis with digits beside 1e5 (m = 2 000) and
  one with entries like 0.05, 1.1, 12 and 365 (m = 3 000) after 15 s each. `cancel` is polled meanwhile.
- A quick answer to `cancel`. It is polled by work done, not by time, and not while B is copied or transposed. A reviewer measured gaps of
  0.6 to 2.9 s in `factor` at m = 10^6 on a busy machine, and another 1.0 s in an update by a full column.
- A bound for growth, in `factor` or in the updates. The tests above detect harm; they don't prevent it.
- That `ftran_sparse` and `ftran` agree bit for bit: the order of the subtractions differs.

## What exists already in Sagebrush
`lib/_matlab_lu.py` is a general left-looking sparse LU in Python with a fill-reducing ordering. The engine (Rust) has dense LU
only. Nothing has basis updates, spikes or sparse right-hand sides solved by a symbolic search.
