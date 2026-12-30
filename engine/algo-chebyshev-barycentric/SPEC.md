# nu.int-barycentric: barycentric Lagrange and Hermite interpolation

All arithmetic is IEEE binary64, U = 2^-53. Real numbers (`f64`) and complex ones (`C64`); nodes and values have the same type.

## 1. What is computed
- `Nodes::new(x)`: n distinct finite nodes in any order, as many as memory holds, and l'(x_j) = prod_{k != j} (x_j - x_k); weights w_j = 1 / l'(x_j).
- `Nodes::family`: Chebyshev points of the first and second kind and equispaced points on [a, b], ascending, from closed forms in O(n).
- `scaled_weights`: every weight as a mantissa (largest component in [1, 2)) and an exponent of its own; there for every set of nodes.
- `weights`: mantissas with one common power of 2. **If the exponents lie more than 2044 apart, no common power brings all of them into the normal range, and the call gives `Error::WeightRange` with both ends**; `scaled_weights` and everything else go on working. On equispaced nodes n = 2001 still fits and n = 2100 does not. The common exponent is that of the largest weight if the exponents lie at most 1022 apart, else 1022 less than it. For complex weights this speaks of the larger component; the smaller one can be subnormal.
- `Lagrange`: p of degree < n with p(x_j) = f_j, for `columns` value vectors at once.
  - `evaluate(points, form)`: first form l(x) sum_j w_j f_j / (x - x_j), or second form (sum_j w_j f_j / (x - x_j)) / (sum_j w_j / (x - x_j)). A point equal to a node gives the node's values as they are, bound 0.
  - `derivatives(points, order)`: p, p', ..., p^(order) at any points, nodes included, any order.
  - `add_node` in O(n); `replace_values`, which doesn't touch the weights (it costs the copying of the values).
- `Nodes::matrix`: the differentiation matrix. `Nodes::lebesgue`: the largest value of the Lebesgue function on given points.
- `Hermite`: the polynomial of degree < N = sum s_j with p^(i)(x_j) given for i < s_j, s_j >= 1. The data are plain derivatives, **not divided by i!**. `weights` gives w_(j,r) of 1 / prod (x - x_k)^(s_k) = sum_j sum_(r < s_j) w_(j,r) / (x - x_j)^(s_j - r); `derivatives` evaluates (order 0: p itself); `add_node`, `replace_values` as above.
- `save` and `restore` (`Nodes`, `Hermite`): what took O(n^2) steps as plain numbers, and the object made from them again, bit for bit, in O(n) steps. `Nodes::restore` takes the numbers of the first nodes too and adds the others. `restore` believes what it is given.

Not claimed: that p is near any function the values came from, or a cure for an ill-conditioned set of nodes.

## 2. Exponents kept apart, and the bounds in double-double arithmetic
`Big` (src/num.rs) is m 2^e, m a double-double number (pair) with its largest component in [1, 2), e an i64. Products, quotients and sums of such numbers can't overflow, and none underflows as a whole: mantissas stay near 1, and exponents stay below 2^38 in absolute value. Each operation gives its exact result times (1 + d), |d| <= EPS (for complex numbers with one exception, see there):
- real: EPS = 10 U^2. From the theorems quoted in dd.rs: sum 3 U^2 (+ 13 U^3), product 5 U^2, quotient 9.8 U^2. A summand below 2^-220 of the other is dropped, which costs less than 2^-218.
- complex, in absolute value: sum 3 U^2; product: each component has at most 8 U^2 (|a c| + |b d|), together 8 sqrt 2 U^2 < 11.4 U^2; quotient z conj(w) / |w|^2: 11.4 + 8 + 9.8 < 30 U^2 = EPS. A component far smaller than the other one can lose digits, or vanish, below about 2^-1000 of the larger one (in a sum: of the larger summand). In a product or quotient that is covered by EPS; in a sum whose large components cancel, the error is that small relative to the summands, not to the sum. The rule below needs no more.

The difference of two binary64 numbers is an exact pair (TwoSum). If one is above 2^1022, both are divided by 4 first; a bit lost by that is below 2^-2000 of the difference.

**The rule for every bound here.** Next to each number a magnitude is computed by the same steps with absolute values, and with + for each -. Written out, a computed number is a sum of products of inputs and reciprocals of exact differences, each times (1 + d_1) ... (1 + d_r). If no term goes through more than r operations, the error is at most ((1 + EPS)^r - 1) times the magnitude; r EPS < 2^-60 for every size that fits into memory, so 1.01 r EPS times the computed magnitude covers it, together with the binary64 rounding of the magnitude (relative 2^-27 at most).

- **Lagrange weights**: n - 1 products and one reciprocal, then rounding to binary64: relative error at most 1.01 U, as `scaled_weights` gives them. Proved. `weights` scales them to the common exponent. That is exact for real ones; in a complex one a component that becomes subnormal is rounded again, so there the error is at most 1.01 U of the mantissa's size plus 2^-1074 (up to 1.5 U was seen next to 2^-1022).
- **Hermite weights**: W_j(z) = prod_{k != j} (x_j - x_k + z)^(-s_k) mod z^(s_j), by s_k divisions of a series by (d + z), a_r <- (a_r - a_(r-1)) / d. A term moves on by a factor or by a coefficient, two operations each: r <= 2 (N + s_j). `errors` holds the bound, in units of 2^(exponent) like the mantissa. A weight that cancels to 0 gets the exponent of its terms if the bound would be infinite otherwise. Proved.
- **Taylor coefficients of p at x**: r <= 5 N + 11 max s + 4 order + 20 (weights 2 N + 2 s, i! s + 1, moving the data to another node 4 s, product with the weights 1 + s, division series 3 s + 2 order, sum over the nodes N, l 2 N, last product order + 2, order! order + 1); closed forms, whose weights take up to 5 N and whose differences have 3 U^2: at most 8.3 N in place of 5 N. The code uses 10 N + 16 max s + 8 order + 300.

## 3. Closed forms
Exact nodes: x_j = c - h cos((2 j + 1) pi / (2 n + 2)), c - h cos(j pi / n), a + j (b - a) / n for j = 0..n, c = (a + b) / 2, h = (b - a) / 2. With m = n + 1 nodes:
- first kind: |l'(x_j)| = (h / 2)^n (n + 1) / sin((2 j + 1) pi / (2 n + 2));
- second kind: 2 n (h / 2)^n, twice that at both ends;
- equispaced: j! (n - j)! ((b - a) / n)^n; the sign is (-1)^(n - j) for all three.

These are Berrut and Trefethen's (5.1), (5.3), (5.4) with the common factors they leave out; the certificate proves them case by case in the tests.

**The object belongs to the exact points, not to their rounded values.** Rounded Chebyshev points have other weights (near the ends by about n^2 U). So each node is kept in two parts, x_j + low_j, and every bound is about the polynomial through (exact node, f_j). `points` gives the first parts: the nodes rounded, but for two cases within the uncertainty below, a node almost half-way between two numbers (either of them) and a node far smaller than c (off by some units in its last place, or by some hundred: 438 were seen for a node of 1.2e-19 at c = 1.6). A point equal to a number in `points` means the exact node. If the polynomial through the rounded points is wanted, use `Nodes::new(points)`.

The two parts are within 2^-100 (|x_j| + |c|) + 2^-1073 of the exact node (without |c| for equispaced ones, whose ends are exact; a node 0 is exact if c doesn't enter). Reason: sin(pi p / q) by its series up to the 30th power, the argument at most pi / 4: angle 5.5 U^2, series and product below 12 U^2, the tail below 2^-110, together below 18 U^2 (the proofs use 30); then a product and a sum: together below 40 U^2 (|x_j| + |c|), and 2^-100 = 64 U^2. In the tests (counts 2 to 640) the certificate finds less than half of it used. The 2^-1073 is for equispaced points on intervals of width near 2^-900: an inner node can be as small as about 2^-992 there (2^20 points, a + (b - a) / n nearly 0), and the last bits of its low part fall below the smallest number. (Above 2^-950 the 2^-100 has room for that, and the code adds nothing.) This uncertainty is in the bound of every value and derivative. It is felt where a difference x - x_j is only a few units in the last place of x_j or c: next to a node, and everywhere on an interval so narrow that its nodes are that close together.

**Differences of nodes** (for the matrix, whose entries come without bounds of their own) are not taken from the two parts but from formulas without cancellation: with n + 1 nodes and i != j,
- first kind: x_i - x_j = (b - a) sin(pi (i + j + 1) / (2 n + 2)) sin(pi (i - j) / (2 n + 2));
- second kind: x_i - x_j = (b - a) sin(pi (i + j) / (2 n)) sin(pi (i - j) / (2 n));
- equispaced: (i - j) (b - a) / n.

The first two are cos s - cos t = 2 sin((s + t) / 2) sin((t - s) / 2) with 2 h = b - a. b - a is an exact pair (TwoSum), each sine is within 30 U^2 of its value, relatively (above; an angle beyond pi / 2 is taken from pi, exactly, in whole numbers), and two operations of `Big` follow: relative error below 81 U^2 for every interval allowed.

Refused (`Error::Interval`): not a < b, an end above 2^900 in absolute value, b - a < 2^-900, or two nodes with the same first part. One point: the middle. Such nodes take no further node (`Error::ClosedForm`).

## 4. The bounds in binary64 arithmetic
Quotients q_j = w_j / (x - x_j), terms t_j = q_j f_j, both rounded; sums by Ogita, Rump and Oishi's compensated summation (Sum2): the result is within U |result| + g^2 sum |t_j| of the sum of the computed terms, g = n U / (1 - n U). Up to 2^20 terms g <= 2^-32, so g^2 <= 2^-11 U, which the 1 % below covers; for more terms 1.01 n^2 U units are added to the error of each q_j.

Relative errors in units of U, first order:

| | real | complex |
|---|---|---|
| w_j, x - x_j | 1.01, 1 | the same |
| quotient | 1 | 5.83: product 2 sqrt 2, square of the denominator 2, division 1 |
| q_j | 3.01 | 7.85 |
| product | 1 | 2.83 |
| a closed form adds to q_j | 2 + (node's uncertainty) / (abs(x - x_j) U) | |

(x - x_j) - low_j has 3 units: x isn't the rounded node x_j, and where low_j points towards x it is at most half of |x - x_j|, so the first subtraction's error is at most 2 units of the result; where it points away the result is the larger one. An error r relative to exact numbers is at most r / (1 - r) relative to the computed ones; the code takes 1.01 times that, and the 1 % covers products of errors, g^2, and the rounding of the bound.

One product of errors is not small: next to a closed form's node x_j that is known badly, x - x_j can be wrong by a factor 1 + d with |d| up to 0.25 (beyond that the bound is infinite), in l(x) and in q_j. But there d drops out of l(x) q_j, and what is left of it is d l(x) times the sum of the *other* terms, which the first part of the bound below covers alone. Only one node can be so near: an error above 2^-30 needs |x - x_j| < 2^-70 (|x_j| + |c|), so |x_j| < 2^-15 |c|, since other floating point numbers aren't that close (at least 2^-54 |x_j| away); then the interval is about as wide as |c| or wider, and the other nodes are at least 2^-39 |c| away from x, with errors below 2^-58. (Or the 2^-1073 is to blame: then |x - x_j| < 2^-1043, x_j is one of the tiny equispaced nodes of section 3, and the others are at least 2^-921 away, with errors below 2^-78.)

- **First form.** l(x) is a double-double product, rounded: 1.01 units. With A = sum |t_j|, bound = |l| A (q + product) + |value| (sum 1 + l 1.01 + product). But for the uncertainty of closed forms' nodes, no term depends on n for n <= 2^20: the bound is a small multiple of U sum_j |l_j(x) f_j|, so the form is backward stable in f with a constant that doesn't grow with n; Higham's theorem 3.2 has 5 n + 5 for plain arithmetic.
- **Second form.** Numerator N and denominator D with bounds e_N, e_D found in the same way: |N/D - exact| <= (|N/D| e_D + e_N) / (|D| - e_D), and one more quotient. If |D| <= e_D nothing is known: the bound is infinite, and the value may be anything, NaN included.

Both are proved bounds, their own rounding included, not estimates. `Infinity` means "nothing is known". Besides the second form's lost denominator it occurs where
- the value is infinite. Then p is above the range, or only what the terms leave when they cancel: far outside the nodes the first form gives an infinite value for f = 1 too, though p = 1;
- the bound alone is above the range, and the value is finite: for the nodes -1, -0.5, 0, 0.5, 1 and f = x at 1e81, p is 1e81, but the terms are about 1e324 (the value found is worth nothing);
- for closed forms, x is so near a node that the node's uncertainty hides the difference.

The first two hold for derivatives as well, with a magnitude in place of the terms, and only where both ways of section 7 fail. That happens most with nodes of very different sizes and orders from 2 on. The third happens only next to Chebyshev points other than the interval's ends that are far smaller than the interval's middle, such as the second of four points of the second kind on [-1, 3], which is 0 but for rounding. For the first kind the first and the last point can be such nodes too, since they aren't ends of the interval: the first of two points on [-0.2928932188134524, 1.7071067811865475] is 3.2e-17. `derivatives` gives a finite bound there.

Numbers whose exponents are far apart take another path: exponents aside, terms below 2^-1074 of the largest dropped (covered by the 1 %). For real nodes given to `Nodes::new` it gives the same bits as plain arithmetic, but for terms so small that they become subnormal next to the largest one. Results below 2^-969 add 2^-1073 to the bound, for the rounding to subnormal numbers.

## 5. The second form's warning, and the Lebesgue function
`suspect` counts the values for which the denominator's share of the bound is more than 8 times the numerator's, |value| e_D > 8 e_N, or the denominator is lost, |D| <= e_D (a column of zeros is never counted: its value 0 is exact). In Higham's example (30 equispaced points, f = 0, ..., 0, 1) that is so at each of his 100 points where the Lebesgue function is above 13.4, 44 of them. It is a statement about bounds: the actual loss may be smaller. What to do: take the first form. (Next to a closed form's node that is known too badly it can't help either; `derivatives` with order 0 does.) Without a warning, the second form's bound is at most about 9 (1 + r) / (1 - r) times the first form's, r = e_D / |D|: about 9 as a rule, and more only where the denominator is nearly lost. (Without a warning the numerator of its bound is at most 9 e_N, and it is divided by |D| (1 - r); the first form's bound is at least |l| e_N but for roundings, and |l| = 1 / |exact D| >= 1 / (|D| (1 + r)).)

Far outside the nodes the Lebesgue function of two or more nodes grows like |x|^(n - 1), so far enough out the second form loses every digit for every f. The first form's error stays a few units of sum_j |l_j(x) f_j|, as long as its terms are in the number range: that is small beside p for data whose terms don't cancel, but for f = 1 it is the Lebesgue function, and no digit is left there either.

`lebesgue` and `Evaluation::lebesgue` give lower bounds of L(x) = sum_j |l_j(x)|: computed as |l| sum |q_j| (first form) and lowered by twice the sum of the relative error of the q_j and l and 8 U. The sum of the sizes is compensated like the others (Sum2), so its own error is at most 1.01 U and doesn't grow with n; with the sizes, products and quotients of the last steps that is at most 13 U for complex numbers, and the doubling leaves room for it. In the second form it is sum |q_j| / (|D| + e_D), far too low where L is above about 10^14. A caller may conclude: the Lebesgue constant of an interval is *at least* the largest value found on points in it; so a large value proves that some values are ill-conditioned there. A small value proves nothing about the points between.

## 6. The differentiation matrix
D_ij = l'(x_i) / (l'(x_j) (x_i - x_j)) for i != j, in double-double arithmetic, rounded: the error is at most 1.01 U |D_ij| plus 2^-1074. (The second part is for results below 2^-1022, which are rounded twice, to 53 bits and to a subnormal number. Complex entries need the sum of both parts: up to 1.12 * 2^-1074 was seen next to 2^-1022.) For closed forms this too is about the exact nodes: x_i - x_j is taken from the formulas of section 3, so it holds on the narrowest interval allowed. (The errors before the last rounding: twice 5 n EPS for the l', 81 U^2 for the difference, two operations; together below 10^-7 U.) D_ii = -(sum of the row's other entries as stored), summed with compensation: error at most 1.01 U (sum over the row of |D_ij|). Why not sum_k 1 / (x_i - x_k), which is as exact as we like? The derivative of a constant must be 0. With this diagonal, D f = sum_{j != i} D_ij (f_j - f_i) up to the rounding of one entry, so the errors of the entries multiply differences of values and not the values. An entry above the range: `Error::MatrixRange` with its place.

## 7. Derivatives at a point
With h = the distance from x, d_j = x - x_j, b_j = W_j times the Taylor polynomial given at x_j, cut to s_j terms:
- direct: p(x + h) = l(x + h) sum_j sum_i b_(j,i) (d_j + h)^(i - s_j);
- from the nearest node m, T its Taylor polynomial: p(x + h) = T(x + h) + the same sum over j != m for the data minus those of T. (p - T is the interpolant of the changed data, since deg T < s_m <= N.)

The first loses digits near a node, the second where T is much larger than the data elsewhere. The direct one is tried first; unless each of its bounds is at most 2 U |value| (complex: the larger component of the value), the second is computed too and the smaller bound wins entry by entry. Where only overflows (infinite value and bound) stand against this, the second way replaces them alone, if it can: next to a node with large data the terms of the direct way, or what they leave, can be above the range though the derivative isn't. At a node only the second works, and what was given there comes back bit by bit. From the N-th derivative on, everything is 0, exactly. All in double-double arithmetic with the bound of section 2, plus 1.01 U for the last rounding. For closed forms the nodes' uncertainty joins the relative error f of the terms; f is summed to first order, products bring it to f / (1 - f) at most, and that is below the 1.01 f taken as long as f < 0.0098: beyond, the way counts as giving nothing. (Only the direct way comes there, next to a badly known node; the other one takes the uncertainty of the nearest node as an absolute error of x - x_m.)

With r_j the relative uncertainty of d_j, the code takes sum_j r_j + (order + 1) max_j r_j: once for each factor of l, and once more for each division by d_j. The second part is more than a proof needs: a mistake in it can't make a bound wrong. (So no test can show one in the nearest node's share by a wrong bound, and none looks for it; the other nodes' share has a test that holds the code to the formula.) Reason: every d_j is formed once and used everywhere, so what is computed is, up to roundings, sum_j b_j prod_(k != j) (d_k + h) for slightly wrong d_k (closed forms have s_j = 1, and their b_j come from formulas without the d). No d_k occurs twice in a product, so each coefficient is off by at most prod (1 + r_k) - 1 times the same sum of absolute values, and the magnitude computed is at least that. sum_j r_j is enough.

In all, most results are correctly rounded or next to it.

## 8. Order of the nodes; growing objects
What is proved doesn't depend on the order. The bits of values and bounds can: products and sums are taken in the order given. Adding nodes one at a time gives the bits of a fresh object with the same order, because a fresh object multiplies in exactly that order (Lagrange and Hermite; compared bit by bit in the tests).

Only +, -, *, / and sqrt are used, so machines with IEEE arithmetic and the same build options give the same bits. A build for targets with a fused multiply-add uses it for exact products only (dd.rs). Both kinds of product give the same pair unless a part of it underflows. That can happen here for complex numbers with one component more than about 2^400 times smaller than the other, and isn't excluded for closed forms on intervals near 2^-900; there the last bits can differ between such builds. The bounds hold for both.

## 9. Errors, limits, cost
There is no limit on the number of nodes given one by one, on multiplicities or on the order. Closed forms have at most 2^20 points (`MAX_FAMILY`): sections 3 and 4 use that such nodes aren't closer together.

`Empty`, `TooLarge` (more points of a closed form, or a size that overflows), `Length`, `NotFinite` (input and index), `EqualNodes` (`second` is the first node equal to an earlier one, `first` that one; 0 and -0 are equal), `Multiplicity`, `MemoryLimit`, `Allocation` (the system refused memory), `Cancelled`, and those named above. After an error in `add*` or `replace_values` the object is as it was. NaN is looked for in the whole input of a call before its O(n^2) work; equal nodes are found during it.

`max_bytes` limits the arrays of one call: each is charged before it is asked for (`MemoryLimit` says what would have been needed up to there). What the object held before the call isn't counted, though both exist for a moment in `add*` and `replace_values`; nor are up to 16 kB on the stack. `cancel` is asked at the start and then at least once for every 4096 steps (a step: one node, one pair of nodes, one entry, one coefficient of one data row; copying and comparing that goes along with such steps isn't counted; one pass over the s rows of a node or over order + 1 coefficients isn't interrupted); `true` ends the call with `Cancelled`.

| | operations |
|---|---|
| `Nodes::new` | n (n - 1) double-double products; `add`: 2 n |
| `family` | O(n) |
| `evaluate` | per point n quotients and a sum of n terms, one more sum per column; first form: n double-double products |
| `matrix` | n^2 products and quotients; for Chebyshev points a table of at most n + 1 sines more, and two products more for each entry |
| `Hermite::new` | about N^2 double-double quotients and as many sums |
| `derivatives` | per point O(N (order + 1)) for l and for each column, once or twice; a new nearest node m: sum_j s_j (s_j + s_m) per column |

## 10. Deviations from the entry
- The second form isn't offered for Hermite data. It exists (Sadiq and Viswanath, (1.4)); here the first one, in double-double arithmetic and with the way of section 7 near nodes, comes with a proved bound, so a second one would only add a choice.
- Closed forms are real only, and take no further node.
- "Replacing the values in O(1) work on the weights": none at all.
- The entry asks for rational arithmetic as the test's truth. check/ uses Newton's divided differences in ball arithmetic, with more bits until each comparison is decided: also a proof, and it takes the irrational Chebyshev points too.
- The entry's formulas were checked in that arithmetic (check/, tests) and are right. Two of its sources have misprints, see PROVENANCE.md.

Large sizes: nothing here uses the engine's integers in src/. check/ does, up to 32,768 bits, far below the 128,000 where the frozen engine is known to fail.
