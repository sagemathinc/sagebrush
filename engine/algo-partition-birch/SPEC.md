# al.l-birch: BIRCH clustering-feature tree with numerically stable (BETULA) features

Sources: [ZRL] Zhang, Ramakrishnan, Livny, SIGMOD 1996; [LS] Lang, Schubert, BETULA, SISAP
2020; scikit-learn 1.9.1 `_birch.py` (BSD). [Shewchuk] 1997. Details in PROVENANCE.md.

## 0. What our own code already has
No other BIRCH clustering. The pack uses std only. `engine/algo-linkage` has Ward's clustering from all pairwise distances;
the small Ward step here (section 7) needs memory only for the means, and `lib/_packs/partition_birch.py` asks it where
there are too many of them for all distances.

## 1. Features
Points `x_1, x_2, …` in `R^d` come in a given order, with weights `w_i > 0` (default 1).

**BETULA feature** [LS 3.3, eq. 1]: `(n, μ, S)` with `n = Σ w_i`, `μ = Σ w_i x_i / n`,
`S = Σ w_i ||x_i − μ||²`. One point is `(w, x, 0)`. `S` is a scalar.

**Merge** `A ⊕ B` [LS eqs. 2, 3; eq. 4 rewritten with `μ_AB − μ_B = (n_A/n_AB)(μ_A − μ_B)`]:
```
n_AB = n_A + n_B,   δ = μ_B − μ_A,   μ_AB = μ_A + (n_B/n_AB) δ,
S_AB = S_A + S_B + (n_A n_B/n_AB) ||δ||²
```
*Proof in real arithmetic.* `Σ_{A∪B} w||x − μ_AB||² = S_A + n_A||μ_A − μ_AB||² + S_B +
n_B||μ_B − μ_AB||²`, because `Σ_A w(x − μ_A) = 0` and the same for B. With
`μ_A − μ_AB = −(n_B/n_AB)δ` and `μ_B − μ_AB = (n_A/n_AB)δ` the two extra terms add up to
`(n_A n_B² + n_B n_A²)/n_AB² · ||δ||² = (n_A n_B/n_AB)||δ||²`. ∎

**The mean is kept in two parts.** Added in one double, the step `(n_B/n_AB) δ` is lost once it
is below half a unit in the last place of `μ`, and on ordered data the losses add up: 16500
copies of 1e12 followed by 16500 copies of 1e12 + 1 then give mean 1e12 and twice the true `S`.
So the mean is `mean + low`: `mean` is the sum rounded to double, `low` the rest. For `A ⊕ B`,
coordinate by coordinate and in this order of operations:
```
δ = (mean_B − mean_A) + (low_B − low_A)
S_AB = (S_A + S_B) + ((n_A/n_AB)·n_B)·Σ δ²            (summed in the order of the coordinates)
H = the heavier of A and B (A if equal), L = the lighter
inc = (n_L/n_AB)·δ, with the sign from H to L
s = mean_H + inc,  z = s − mean_H,  t = low_H + ((mean_H − (s − z)) + (inc − z))
mean_AB = s + t,   low_AB = t − (mean_AB − s)
```
The last two lines are Two-Sum and Fast-Two-Sum [Shewchuk, Theorems 7 and 6]. Starting from the
heavier side keeps the step at most half the distance, so a far point of tiny weight cannot
wipe out the mean. A single point has `low = 0`. Every distance between means in this pack
(descent, leaf test, splits, nearest labels, Ward) is `Σ δ²` with this `δ`.

**Radius** `R = sqrt(S/n)`: the root mean square distance to the mean [LS eqs. 10, 25]. The
diameter of [ZRL 3] is not used.

**Classic form** (`FeatureForm::Classic`, for comparison only): `(N, LS, SS)`, `LS = Σ w x`,
`SS = Σ w||x||²`, merged by adding; centroid `LS/N`; squared radius `SS/N − ||LS/N||²`,
reported as 0 when negative (so `S` is reported as `N` times that). The steps are those of
scikit-learn 1.9.1, and three of them matter for the last bits and so for near-ties:
- A single point is `(w, w x, w ⟨x,x⟩)` with centroid `x` itself, not `LS/N`.
- In a leaf merge the centroid is `(1/N)·LS`: the reciprocal first, then the products. The leaf
  test is `SS/N − Σ ((1/N)·LS)²` with the same rounding.
- Everywhere above the leaves the centroid is `LS/N`, one division per coordinate. After a split
  the two parent entries are summed from 0 over the entries of the halves and divided once, also
  when a half has only one entry: its feature is **not** copied, so its centroid can differ in
  the last bit from the one below it.

The subtraction
cancels when `||μ||²` is much larger than `S/N` [LS 3.5]: two points 0.82 apart at 1e8 get
radius exactly 0; the BETULA form gives 0.41 (`tests/stability.rs`).

## 2. Tree and insertion
Threshold `T`, branching factor `B`. A node is a list of entries. A leaf entry is a feature
with an id; a non-leaf entry is a feature with a child node. The start is one empty leaf.
Inserting a feature `P` with mean `x`:

1. **Descend.** In each non-leaf node take the entry with the smallest computed
   `Σ_k δ_k²` (section 1), summed in the order of `k`; the first one on ties.
2. **Leaf.** Take the nearest entry `E` by the same rule. If the computed `S/n` of `E ⊕ P`
   is `≤ T·T`, replace `E` by `E ⊕ P`: `E` absorbs `P`. Else, or if the leaf is empty,
   append `P` with a new id.
3. **Split** a node that now has `B + 1` entries. Seeds: the pair `(i, j)`, `i < j`, with the
   largest computed squared distance of the means; the first pair in row order on ties.
   Entry `k` goes to the first half if `k = i` or `dist(k,i) < dist(k,j)`, else to the
   second. Entries keep their order. The first half takes the old node's place; the second
   follows it in the leaf chain and is appended last in the parent. The parent's two entries
   are the merges of the halves, taken one entry after the other in order. Splits go upward; a root split adds a level.
4. **Ancestors.** Where no split arrives from below, the entry on the path becomes
   `entry ⊕ P`.

**Leaf order** is the order of the leaf chain, not the depth-first order of the tree.

*Proved, by induction over the insertions:*
- Both halves are non-empty: `i` is in the first, and `j` in the second because
  `dist(j,i) < dist(j,j) = 0` is impossible. So both have at most `B` entries.
- All leaves have the same depth; every node of a non-empty tree has 1 to `B` entries.
- Every inserted point belongs to exactly one leaf entry. In exact arithmetic every entry is
  the feature of the points beneath it.
- The computed `S/n` of every leaf entry made by a merge is `≤ T·T` in the BETULA form (the
  test and the merge do the same operations).

**What follows from the rule and may surprise:**
- The result depends on the order of the points.
- Copies of one point can end in different entries, because a later copy may be routed to
  another leaf ([ZRL], end of 4.2). For tiny `T`, distinct points never share an entry, but
  "duplicates are merged" is sure only while the tree is a single leaf. The entry asks for it
  without this restriction; the prescribed rule does not give it. `tests/extremes.rs` counts
  such cases.
- "Weight `w` equals `w` consecutive copies" is **false in general**. Counterexample
  (`tests/weights.rs`): points 0, 1 with `T = 0.45`. Weight 3 at 1 gives merged radius
  `√3/4 = 0.433`, one entry; three copies test `1/2 > T` first, two entries. It is true in a
  single leaf when `T < δ√(W−1)/W`, with `δ` the smallest distance of distinct points and
  `W ≥ 2` the total weight, all weights being integers. Proof: merging weights `a, b` at
  distance `≥ δ` gives radius `≥ δ√(ab)/(a+b) ≥ δ√(W−1)/W > T`, since `√(ab)/(a+b)` is least
  for `a = 1` and then falls with the sum. So each entry holds copies of one point only, and
  a further copy finds it at distance 0.

**Compared with scikit-learn 1.9.1.** Same rules, with three differences in the computed
numbers:
- The leaf test. scikit-learn computes the squared radius as `SS/N − ||LS/N||²`, which cancels
  far from 0 (section 1); the BETULA form (the default) does not. This changes the tree without
  any near-tie: points `1e8` and `1e8 + 0.82`, `T = 0.3` (exact merged radius 0.41) give 2
  entries here and 1 in scikit-learn (`tests/stability.rs`). The classic form takes
  scikit-learn's steps in the leaf test.
- It routes by `||c||² − 2⟨c,x⟩`; we sum squared differences, with the low part of the means,
  which does not cancel far from 0.
- It looks for the farthest pair in a matrix computed as `(−2⟨a,b⟩ + ||a||²) + ||b||²`. This
  is not symmetric after rounding, so its first maximum can be `(j, i)` with `j > i`, which
  swaps the two halves. Ours has `i < j` always, because `δ` only changes its sign when
  the two entries are exchanged. A swap changes the order of children and leaves, not the sets, as
  long as no tie depends on the order.

So the claim is only: on data near 0 without near-ties, the same tree up to the order of
children. This is tested, not proved. `check/compare_sklearn.py` (300 points, `d = 2`,
`T = 0.5`, `B = 10`, 20 data sets per shift): the same tree in 20 of 20 at the shifts 0, 1e3
and 1e5, in 19 of 20 at 1e6 and in 0 of 20 at 1e8, in both forms. Far from 0 the trees differ
in both forms, because the routing differs too. Where that starts depends on the data, so no
bound is claimed. At ties nothing is claimed.

The merging refinement of [ZRL 4.2] is not done; scikit-learn does not do it either.

## 3. Interface
- `Tree::new(Params { threshold, branching, form })`. `T` finite and `> 0`; `B ≥ 2`.
- `insert_batch(points, weights, cancel)`: dense row-major or CSR (columns may be unsorted).
  Can be called again with more points; this equals one long batch. The first non-empty
  batch fixes `d ≥ 1`. Returns for each point the id of the absorbing entry. The
  whole batch is checked before the first insertion. Coordinates: finite, `|x| ≤ 1e145`: with
  weights 1 no sum of squares can overflow below that, since `4 · 1e290 · 2^53 < 1e307`.
  Weights: in `[1e-100, 1e100]`.
- `insert_batch_limited(…, max_entries, …)`: section 6.
- `rebuild(T')`, `T' ≥ T`. On an error the tree is unchanged.
- `leaf_entries()`: id, `n`, mean, its low part, `S`, radius, in leaf order. `height()` (1 for a root
  leaf), `node_counts()` (leaves, non-leaves), `nodes()`. `root_feature()`: total `n`, mean and `S`; the
  mean is only the part rounded to double, without its low part.
- `resolve(id)`, `resolve_all(ids)`: current leaf-order index of the entry that holds the id,
  also after rebuilds.
- `leaf_entries()`, `resolve`, `resolve_all`, `root_feature` and `node_counts` take no `cancel`:
  they make one pass over the tree and the ids. `resolve_all` also follows each id through the
  rebuilds that merged it, at most one step per rebuild. (1e6 points, 1e6 entries: 0.1 to 0.5 s.)
  `resolve` for one id costs as much as `resolve_all`, so use the latter for many.
- `nearest_labels(points, cancel)`: index of the nearest leaf mean `mean + low` by brute force,
  first on ties. It can differ from the absorbing entry; both are available.
- `global_labels(…)`: section 7. Point label = global label of the nearest leaf entry.
- `ward_labels(means, sizes, d, k, cancel)`: the Ward step alone, for any means. Means finite
  with `|x| ≤ 1e145`, sizes in `[1e-100, 1e120]`; else `NonFinite`, `OutOfRange`, `BadWeight`;
  `Overflow` if a cluster's cost to every other one is infinite.
- `ward_labels_low(means, low, sizes, d, k, cancel)`: the same for the means `means + low`.
- `next_threshold(cancel)`: the threshold the memory control would take next (section 6).
- `set_max_bytes(b)`, `counted_bytes()`: the caller's memory bound (section 4). None by default.
- `to_parts(cancel)`, `Tree::from_parts(params, parts, cancel)`: the tree as plain arrays and back (default form
  only). Insertions after it give the same tree, to the bit, as without it (`tests/parts.rs`); the ids are
  numbered anew.
- `nearest_means(points, means, low, cancel)`: `nearest_labels` without the tree.

`cancel` is a `&dyn Fn() -> bool`. While inserting, rebuilding and searching a threshold it is
asked before a step (a point, an entry, a row of the search): before the first one, and then when
256 steps or 2^23 coordinate differences were done since the last question; also at every labelled point and at every step
of the Ward chain; in the check of a batch after 2^22 values; and inside a split after 2^23 differences, since one
split can be long (`B = 4096`, `d = 5000`: 4e10 differences). A tree that was cancelled inside a split holds a point
that its upper entries don't count: `Cancelled` comes as always, and every later call that inserts, rebuilds, searches a
threshold or takes the parts gives `Broken`. The engine's `interrupt` crate is not used: it reports an interruption by a panic.

## 4. Errors
`BadThreshold`, `BadBranching`, `BadDimension`, `DimensionMismatch`, `BadShape` (lengths, number of weights; CSR
pointers, columns `≥ d` or repeated in a row), `NonFinite`, `OutOfRange`, `BadWeight`,
`BadLimit`, `BadLabels`, `BadK`, `TooLarge`, `TreeFull`, `Overflow`, `Cancelled`, `Broken`, `Internal`.
A batch with 0 columns is `BadDimension` on a tree without a dimension, also when it has no
rows; on a tree of dimension `d` every other number of columns, 0 included, is
`DimensionMismatch` (`tests/adversarial.rs`). `ward_labels` with `d = 0` is `BadShape`.

- `Cancelled{inserted}` and `TreeFull{inserted}`: the tree holds exactly the first `inserted`
  points of the batch and stays usable, but for a cancel inside a split (section 3). Their entry ids are not returned.
- `TreeFull`: the next step would take the tree above the bound that the caller set by `set_max_bytes`;
  without one it doesn't occur. It is decided before the tree is changed,
  and only when an entry must be appended: a point that is absorbed needs no memory.
  Counted are **all** entries, leaf and non-leaf, two vectors of `d` numbers each, the nodes,
  the ids, spare capacity and allocator overhead: about `16 d + 256` bytes per entry, 560 per
  node and 24 per id. The count is meant to lie above the real use, but it is no bound on it: for a moment
  during a split the old entry list lives beside the two new ones, and with `B = 4096`, `d = 1`
  review measured 1.11 times the count (about 1 MB) at the first split. After the insertions the
  real use was below the count in every run. Not counted: the results handed out,
  the second tree during a rebuild, which has the same bound of its own, and the working copies
  of `nearest_labels` and of the global step: a copy of the leaf entries and their means packed
  for the distance loop, about `32 d` bytes per leaf entry. Review measured (1e5 × 100, every point
  its own entry, `B = 50`) 195.5 MB counted, a peak of 349 MB while labelling one point and
  354 MB at the start of Ward, about 1.8 times the count. So a tree near the bound can need about
  twice the bound while it labels.
- **What fits depends on the data and on `B`.** 1e6 points with `d = 100` fitted at `B = 50`, also
  with 866 727 entries. For small `B` they need not: see section 5.
- Under `insert_batch_limited` the entry above the limit is stored for a moment, so the bound
  must leave room for it.
- `Overflow`: `next_threshold()` returns it when `2T` is infinite. An insertion returns it when a weight,
  a sum of squares or the radius in the leaf test is infinite, which needs weights far above 1 (section 3);
  the tree is `Broken` then.
- `Internal` marks a broken invariant instead of a panic; no test has ever produced it.

**Underflow.** A coordinate difference below about 1e-162 squares to 0 whatever the weights
are, and with weights below 1 the product of weight and square can vanish earlier. Such points
count as equal. Where a product is not 0 but subnormal (below about 2e-308), it and `S` keep only a few
correct digits, so the leaf test and comparisons of distances can go either way. A `T` below about 1e-162 acts like 0, since `T·T` is 0: then only merges with
computed `S = 0` happen.

## 5. Cost
Insertion `O(h·B·d)` per point, `h` the height; a split `O(B²·d)`, and one insertion can split
once per level. Memory `O(d)` per entry, **leaf and non-leaf**, plus one word per id. Nearest
labels `O(points · m · d)` for `m` leaf entries. Threshold search `O(m·B·d)`. Ward `O(m²·d)`
time, `O(m·d)` memory.

**The height is not logarithmic in the worst case.** Splits can be as uneven as 1 to `B`, and a
non-leaf node can have one entry. Uniform points in `[0,1]^100` with `B = 2`, `T = 0.5` give a
height near `n` and about `n²/2` nodes, each entry with `d` numbers. This follows from the
prescribed rule; scikit-learn 1.9.1 builds the same shape (found in review). 4 GiB are
full after about 1900 points. One-hot rows also grow faster than their data, more slowly.
Use a larger `B` or `T` for such data.

## 6. Rebuild and memory limit
`rebuild(T')` inserts the leaf entries, in leaf order, as features into an empty tree with
threshold `T'`, by section 2. An appended entry keeps its id; a merged one forwards it. This
is the reinsertion of [LS 3.2]. It is **not** the path-by-path rebuild of [ZRL 5.1.1], so the
Reducibility Theorem there (the new tree is not larger) is not claimed.

`insert_batch_limited`: when an insertion leaves more than `max_entries` leaf entries, `T` is
raised to `max(2T, r)` and the tree is rebuilt, until the limit holds. Here `r` is the smallest
merged radius of two entries in one leaf node. The rule is ours. The heuristic of [ZRL 5.1.2]
also uses regression on the growth of the data; it is not implemented. A cancel or
`TreeFull` during a rebuild leaves the tree from before it, possibly above the limit.

- *It ends.* `T` at least doubles. From the smallest positive double (2^-1074) it passes
  2^512 after at most 1586 doublings. Then `T·T` is infinite, every leaf test passes, and
  the tree has one entry. So the 4096 rounds after which it would stop are never reached.
- *Totals.* `n` is kept exactly for integer weights with sum below 2^53. `μ` and `S` are kept
  in exact arithmetic, and to rounding in floating point (`tests/rebuild.rs`: relative 1e-12).

## 7. Global step (labels for the leaf entries)
- `Identity`: entry `i` gets `i` (scikit-learn's `n_clusters=None`).
- `Caller(labels)`: returned as given; the length must be `m`.
- `Ward{k, weighted}`: Ward clustering of the leaf means (centres with a low part,
  section 1), each of size 1 (as scikit-learn) or of size `n`. The merge cost is `n_A n_B/(n_A+n_B) ||c_A − c_B||²`, by the nearest-neighbour
  chain; the merges are sorted by cost and the first `m − k` applied. Without ties this is
  the greedy result (Müllner 2011, Theorem 1 and Proposition 2; tested against a greedy program). With ties the result is still a partition into exactly
  `k` classes, because the `m − 1` merges form a spanning tree. For `k ≥ m` it is `Identity`.
  Labels are numbered by first appearance, so compare partitions with scikit-learn, not
  numbers.

The entry's words "built-in single pass" are read as this: one built-in global step on the
leaf means, with no further pass over the points.

## 8. Not proved, only tested or measured
- **The independent check** (`check/birch_check.py`) is told the parameters and the form, and
  refuses a dump that claims others. What its PASS means:
  - BETULA form: a second program replays the insertions with the operations of section 1 and
    wants the same tree bit by bit, the leaf radii included, so ties do not weaken it. Entry ids
    are only tested for being distinct, since section 2 fixes no values for them.
  - Both forms: a radius must be `≥ 0` and `sqrt(S/n)` of the exact `S`, `n` within the
    tolerance; a non-leaf node must have no leaf chain link. (Round 3 compared only the square
    of the radius, so a negated radius passed.)
  - Classic form: no replay bit by bit. Up to 1000 points a naive program on point lists must
    give the same points under every node, in the same order; if it differs after a near-tie, or
    with more points, the verdict is INCONCLUSIVE. The tolerance for the numbers of a classic
    dump grows with `||μ||²`, so far from 0 they are hardly tested. Near 0 it is wide too: a
    radius too large by a relative 1e-14, or 1e-9 in place of 0, passes in the classic form
    (in the BETULA form a relative 4e-16 is refused).
  - Both forms: `-0.0` in place of a zero radius passes, since it equals 0.
  - Squares below the normal range of doubles (section 4, "Underflow"): if an error of `S` is no
    larger than that rounding can make it, the verdict is INCONCLUSIVE, not FAIL.
  - Ward: the labels must come from a greedy order of the merges with exact costs, where costs
    within a relative 1e-9 count as tied. So labels that are wrong only by such a near-tie
    pass: for the means -1e50, 0.5, 1e50 and `k = 2` both `0 0 1` and `0 1 1` do. If it finds no such order but cannot exclude one, or if a cost is so small that it
    underflows in doubles, the verdict is INCONCLUSIVE.
- **Accuracy of the BETULA features.** No error bound is proved. In the tests (random, sorted,
  reversed; up to 1e6 points; radius near 1) the relative error of `S` was at most 3e-14, the
  same at shifts from 0 to 1e12, and `mean` was within 1e-12 of the exact mean beyond half a
  unit in its last place (`tests/stability.rs`). It is not always the correctly rounded mean:
  review found 85 of 6972 coordinates one unit off. These are
  observations, not bounds: review saw 5.8e-14 for `S` on other data with 1e6 points in one entry. The
  error can grow with the number of points, as in any running sum.
- **Radius at the threshold.** The exact radius of an entry can pass `T` by rounding.
- **Translation.** Shifted integer data, up to 1e15, gave the same tree and labels in all runs.
  Means round differently after a shift, so at exact ties the choice may differ.
- **No panics.** There is no `unwrap`, `expect` or `panic!` in the library (`src/`, without
  the command-line program), and `unsafe` is forbidden. This rests on review and on the
  hostile tests, not on a formal proof. Running out of memory aborts, as always in Rust.
