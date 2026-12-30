# scipy.special.hyp2f1

The kernel for real arguments is `src/runtime/hyp2f1.ts`: F(a, b; c; x) for doubles, one element at a time. Scalars and arrays run it
alike; float32 columns are computed in double and rounded once. The method is from the literature (DLMF chapter 15;
Pearson, Olver and Porter 2017, whose survey of regions and failures it follows; Forrey 1997 for the transformations;
Michel and Stoitsov 2008 and Doornik 2015 for what goes wrong next to the integers). SciPy's (Cephes's) code gives only
the conventions at special points.

## Three tiers

Each tier returns a value together with an error estimate. A value whose estimate is too large goes to the next tier,
and past the last one to the kernel in engine/algo-hypergeo-hyp2f1 (lib/_packs/hypergeo_hyp2f1.py), whose work has no limit
but Stop and memory. That kernel has all the complex x too. What needs more precision or terms than its arithmetic has is
refused by name (NotImplementedError).

1. **Doubles.** The value is taken when little cancels and few roundings add up: with M the sum of the absolute terms and
   D that of the terms times their index, M + |D|/4 is at most 20 times the sum. At 1 - x, the terms added are at most 10
   times the value.
2. **Pairs of doubles** (106 bits; Dekker 1971). The estimate is the terms' absolute sum, weighted by their index,
   times 2^-96. It has to be below 2^-56 of the value, so that the result is the nearest double or its
   neighbour. Terms below 2^-20 (2^-46 near z = 1) of the sum are summed in
   doubles, and their error is added to the estimate; if that is what fails, the sum is repeated in pairs throughout.
3. **Integers** (BigInt). Every term is an integer over 2^P, with a bound on its error carried by the same recurrence,
   and the tail is bounded by a geometric series. P grows from 160 until the bound on the relative error is below 2^-72.
   (The bound is itself computed in doubles, with a margin for their rounding; it is not a machine-checked proof.) The
   arithmetic is exact in a, b, c and x, so there are no degenerate cases and no gammas. The work is limited: the terms
   times their length in 256 bits to 200,000, 20,000 terms before they start to fall, and 6,000 bits. Two values are never
   compared for agreement; the bound decides.

The constants 20 (`WIDE`), 10 (`NARROW`), 0.02 and 2^-54 in the doubles are choices, not theorems: they were set so that no
value in the seeded families is off by more than 1e-13, and tests hold them (with `NARROW` = 300 one row is off by 1.2e-13).

All of the estimates are of plain relative error at the exact input doubles. Conditioning excuses nothing: an integer or
half-integer parameter is exact, however large its condition number.

The integer tier came first: it alone reproduces mpmath on the corpus (to the last bit in all but the ties), and the
tests hold the other tiers to it.

## Region map (x < 1, neither a polynomial nor a special point)

| x | doubles | pairs |
|---|---|---|
| [-0.3, 0.75] | the series (15.2.1) | the series, x > -0.5 |
| (0.75, 1) | w = 1 - x: 15.8.4, or 15.8.10 at integer c-a-b | the series to 0.9, then w |
| [-3, -0.3) | Pfaff (15.8.1), z = x/(x-1) <= 0.75, the series in z | the same |
| below -3 | Pfaff, then w = 1 - z = 1/(1-x) as for x near 1 | the series to z = 0.9, then w |

Pfaff's transformation has two forms, (a, c-b) and (b, c-a). The one with less negative parameters is used: its terms
alternate least. After it, c - a' - b' = b - a, so an integer a - b beyond x = -1 is the same degenerate case as an
integer c - a - b near 1, and one code serves both.

- c - a, c - b and z are not rounded: their low parts enter the term ratios (next to a pole of 1/(c+k) or a zero of
  1/Gamma the low part is all there is), and z's enters as z's rounding times the sum's derivative.
- 1/Gamma is its Taylor series at 1 (5.7.1) times the recurrence from the nearest integer, exact near the poles; at most
  40 factors in doubles and 4,000 in pairs.
- For c > (|a| + 30)(|b| + 30)/10 the terms fall fast at any x < 1, so the series is used there too.
- If a or b is a nonpositive integer the series is a polynomial, for any x. If c - a or c - b is, Euler's transformation
  leaves a polynomial.

## Integer and near-integer c - a - b

With s = c - a - b, the two terms of 15.8.4 cancel to 1/|s - n| of their size.

- s an integer n, or within 2^-54 |c| of one (c = a + b + n rounded): the logarithmic sum 15.8.10 in doubles, at the c
  that makes s exactly n. All the parameters move together, or 1/Gamma near its zeros amplifies the difference. The
  change of c, times the size of log w and of psi at the parameters, counts in the estimate.
- |s - n| >= 0.02: 15.8.4 in doubles.
- Otherwise, or where the sum above fails its test, 15.8.4 in pairs. The cancellation costs log2(1/|s - n|) of 106 bits.
  s - n is formed exactly from a, b and c, and the factors that are s - n alone (in Gamma(s), Gamma(-s) and the two series)
  take it as it is: taken from s in 106 bits, they would lose the digits of n. With h = 2^-17 / max(8, |log w|, |a|/8,
  |b|/8, |c|/8), rounded to a power of two, 15.8.4 is used for |s - n| >= h. Closer, F as a function of a (it is entire in
  a) is interpolated by the cubic through s = n - 3h, n - h, n + h, n + 3h.
- The interpolation's error is estimated from the differences of the four values: the fourth, which it leaves out, is
  about the third times the rate at which they fall (at least 2^-16). A bound from h and the parameters alone is not
  enough. For parameters in the tens, F can be 2^25 below the terms that cancel, and such a bound let errors to 4e-11
  through.

## Polynomials whose terms cancel

For a = -n the contiguous relation in a (15.5.11), upwards from F(0) = 1 and freed of divisions,

    P_(k+1) = (c + 2k - (b + k) x) P_k - k (c + k - 1) (1 - x) P_(k-1),    F = P_n / (c)_n,

is run in pairs. A forward error bound would grow like the worst solution of the recurrence. Instead the transposed
recurrence is run down from n in doubles: it gives the weight with which the rounding of each step reaches P_n, to first
order, and the estimate is the sum of the weighted roundings. Legendre polynomials of degree 1000 take 40 microseconds
this way. Where the weights are too large the integers take over.

## Factors out of a double's range

A value of ordinary size can have a factor that is not: for a = 1.5, b = 0.25, c = 2, x = -3e214, F is 2.7e-54 and (1 - x)^-a
is 1.9e-322, with 5 bits left. The rule is that a summand may underflow and a factor may not. What a summand loses is far below the sum,
whose size is checked; what a factor loses is lost in the product.

- Doubles: a power outside [1e-290, 1e290] is taken as the square of o^(q/2), and one half multiplies last (`pow2`).
  No other factor or value below 1e-290 (`LOW`) is accepted. 1 - x has to be below 2^990.
- A term that underflows is not the end of the series: only a factor a + k or b + k that is 0 is. A term below 1e-260 counts
  as 1e-260 where the bound on the later terms multiplies it.
- Pairs: the powers and the gammas carry their exponents apart. For a or b below 1e-60 the gammas at 1 - x are not used, and
  for |c| below 1e-40 neither doubles nor pairs are: the first terms' products would be subnormal and then grow.
- (1 - x)^p with an exponent p log(1 - x) past 1e15 is taken at 1e15: 0 or infinite either way, where the exponential in
  pairs could no longer reduce its argument.
- For x > 1, whether c - a - b is an integer, and its parity, come from the fractions and parities of a, b and c: past 2^53
  the integer need not be a double. The same holds for c - a = -n and c - b = -n, but a sum of over 2^53 terms is refused.
- a = -1 is 1 - b x / c, from factors scaled to [1, 2), rounded once in pairs.
- Integers: the terms have no exponent to lose, but their error bound is a double. It is kept in units of 2^-1000 of the last
  place, rescaled as it grows, and changes of scale are made in two steps, since the factor alone can be below 2^-1074 where
  its product with the bound is not.

## The integers' continuation

For z > 0.9 the series at 0 is summed at 1/2, together with z F'. From there the differential equation 15.10.1 is solved
by Taylor series at 1 - 2^-j, j = 1, 2, ..., each step to half the remaining distance from 1, about one bit per term. With
v the step times 2^j and m = 2^j - 1, the terms Y_n obey

    m (n+2) Y_(n+2) = v^2 (n+a)(n+b)/(n+1) Y_n - v ((1-m) n + c(m+1) - (a+b+1) m) Y_(n+1)

whose coefficients are nonnegative for large n, so the error bound follows the terms. Pfaff's (1-x)^-a is multiplied in
pairs.

## Series that grow back

For c < 0 with |c| in the hundreds, the terms can fall below 1e-300, and grow again after k = -c up to 1e226. They can also
grow again without passing 0, when a factor a + k or b + k has just turned positive and is still small (a = 1000,
b = -300.5, c = 1). So no sum stops
before k passes -a, -b and -c on the size of its terms alone. `tail` bounds the sum of all the terms left: it runs through
them in doubles, each with its own exponent, until a bound on all later ratios (`ratioBound`) is below 1 and a geometric
series does the rest. A sum ends early only if that bound is negligible, and otherwise goes on or is handed on.
mpmath's `hyp2f1` stops too early there at any
precision ("raise it until it is stable" doesn't notice), so `reference.py` sums the series itself for c < -20, and
`arb.py` takes Arb's values.

## Checks

`corpus.py` writes the seeded families, `reference.py` mpmath's values (the precision doubles until two agree to 40 digits)
and condition numbers, `arb.py` Arb's values (python-flint, as a black box) or exact sums for polynomials, `values.py` evaluates a build, `relative.py` prints the relative errors against Arb and `accuracy.py` the ulps against mpmath, `bench.py` the speeds, `special.py`
a grid of special points, `cross.mjs` compares the first two tiers with the third, `mkrefs.py` the rows pinned in `test/scipy_hyp2f1_refs.json`, and `mutants.mjs` plants the
mutants. The Python files run in a data directory:

    python corpus.py 2000
    python reference.py NAME...            # large-far:400 for its first 400 rows: they are slow
    node dist/src/cli.js values.py out NAME...
    python arb.py NAME...
    python relative.py out NAME...
    python accuracy.py out NAME...

Conditioned ulps are |y - ref| / (ulp(ref) max(1, |x f_x/f|, |a f_a/f|, |b f_b/f|, |c f_c/f|)). An integer parameter that ends
the series is taken as exact: its derivative isn't counted.

## What bounds the speed

Near x = 0.75 a series takes over 100 terms, and near 1 the time is two series and seven gammas. After that it is the share
of elements that need pairs (10% of the box (-5, 5)^3 with |x| < 0.9, 13% beyond x = -1), at 1 to 20 microseconds each:
a - b an integer with x below -3 is the slowest common family, since a rejected logarithmic sum costs four evaluations of
15.8.4 in pairs. The integers take 0.1 to 10 ms for parameters to a few hundred. The work limit stops an element, computed
or refused, after about 0.25 s at worst; the loop polls for interruption inside an element too.
