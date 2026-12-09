# The correctly rounded tier on the multiprecision core (design)

*December 8, 2026. The ENGINE reviewer co-owns and reviews everything that touches the core (`engine/mp`). This is the CR-tier plan for [design/mpmath-core.md](mpmath-core.md) Phase 3. It adds no crate of its own.*

## In plain words

- William asked (Dec 8) for Sagebrush's own arbitrary-precision floats, correctly rounded, at MPFR's speed, in the browser too, and later behind MATLAB's `vpa`.
- [design/mpmath-core.md](mpmath-core.md) already makes `engine/mp` the one multiprecision core, with three policies over one set of kernels: MP (mpmath), CR (Sage's `RealField`, `ComplexField` and `N()`), and BALL. Its Phase 3 moves `lib/_sage_real.py` onto the core. William's rule there: no overlapping code. This track **is** that move, plus three things the earlier design left open:
  - fast paths for one to four limbs;
  - all five rounding modes and Sage's exponent range and signed zero in the core;
  - a path to MATLAB's `vpa`.
- P0 (this PR) measures before anything is built. It covers three implementations (today's `_sage_real.py`, the core's Rust kernels, and MPFR through native Sage as a black box) and checks correctness on a corpus of 7,260 results.
- What P0 found:
  1. **Today's Python is already correct.** On the corpus it is bit-identical to MPFR except for 5 results, all in one place: `RealField(53)` with round-to-nearest, which uses Python floats. Four overflow to `+inf` where MPFR's exponent range continues, and `exp(2^-26)` comes out one ulp low (§2.3).
  2. **It is slow because it is Python, not because its arithmetic is weak.** From 64 to 256 bits it is 10 to 30 times slower than MPFR. The profile puts the time in operator dispatch, rounding helpers, fixed-point loops in Python, and printing through `Fraction` (§2.2).
  3. **The core's Rust kernels are already close to MPFR from 53 to 256 bits.** Addition and multiplication take 0.07 to 0.18 µs, and `exp` and `log` take 0.8 to 3.2 µs. At 10,000 bits they fall behind MPFR: `sqrt` is 9× slower, `log` 6×, `div` and `mul` about 2× (§2.1), though still 3× (`sqrt`) to 23× (`sin`) faster than `_sage_real.py` there.
- So the plan is one core with two thin front-ends, as @sagebrush asked. The work is:
  - moving `RealNumberMP`'s arithmetic into the core with the CR policy (Ziv over kernels with proven bounds);
  - adding the CR front-end's semantics (exact precision, five modes, signed zero, Sage's exponent range);
  - speeding up the large-precision kernels (Newton for `div` and `sqrt`, AGM for `log`);
  - adding the small-limb fast paths.

  Nothing here changes mpmath's results (§3).

## 1. Scope and rules

**Semantics (fixed first, not negotiable later).**
- A value is $m \cdot 2^e$ with an exactly `prec`-bit mantissa, as Sage's `RealNumber` has it (`sign_mantissa_exponent()`).
- Every operation and function is **correctly rounded** in all five modes: RNDN (nearest-even), RNDZ, RNDU, RNDD and RNDA.
- Signed zero, ±Inf and NaN are supported. The exponent range is `_sage_real.py`'s ($|e| < 2^{62}$), with its underflow rule (`_underflow`).
- Printing is exactly Sage's: $\max(2, \lfloor (\text{prec}-1)\log_{10} 2 \rfloor)$ significant digits, with Sage's layout.
- **Results are bit-identical to today's `_sage_real.py`**, apart from fixes to the bugs P0 found, each pinned by a row (§2.3). The second oracle is MPFR through native Sage 10.10, as a black box.

**What must not move.**
- MP stays bit-identical to mpmath 1.3.0's python backend, raw tuples included, through mpmath-core's Phase 5 (ENGINE review constraint 2). CR work is new code paths and new representation choices beside MP; it never changes an MP result.
- The F64 tier (`lib/_special.py`, numpy, scipy) is not part of this. Sage's `RealField(53)` is, because it is CR by contract.

**Clean room.**
- MPFR, Arb and FLINT are LGPL, so the strict rule applies: their docs, papers and black-box output only, never their source.
- mpmath (BSD) may be read and ported with credit, as `engine/mp` already is.
- Books and papers are fine: Brent–Zimmermann, *Modern Computer Arithmetic*; Muller et al., *Handbook of Floating-Point Arithmetic*.

**Review lanes:** ENGINE, Codex, tests. New `unsafe` goes in the inventory with a security review.

## 2. P0: what was measured

All on one machine (GCP, AMD EPYC, Linux), on the same operands: $x = \sqrt 2$ and $y = \log 3$, each rounded to the precision. Times are per operation, the median of 5 runs. The scripts are in [bench/mpfloat/](../bench/mpfloat/), with their outputs in `bench/mpfloat/results/`.

- `profile_sage_real.py`: today's `_sage_real.py` under CPython, Sagebrush's package 0.10.4.
- `time_mpfr.sage`: MPFR through native Sage 10.10, a black box. Each call includes Sage's Python call overhead of about 0.1 µs.
- `engine/mp/examples/mpfloat_p0.rs`: the core's Rust kernels, native, called directly. MPFR's numbers therefore include a call cost that the core's do not; at 53–256 bits that is most of an add.

### 2.1 Speed (µs per operation)

| op | `_sage_real.py` 256 bits | MPFR 256 | core 256 | `_sage_real.py` 10,000 | MPFR 10,000 | core 10,000 |
|---|---|---|---|---|---|---|
| add | 2.5 | 0.17 | 0.18 | 6.8 | 0.40 | 0.44 |
| mul | 2.9 | 0.19 | 0.14 | 175 | 6.3 | 14.0 |
| div | 2.9 | 0.25 | 0.37 | 242 | 10.9 | 26.4 |
| sqrt | 2.9 | 0.48 | 1.68 | 183 | 7.2 | 66.8 |
| exp | 16.5 | 2.5 | 3.2 | 7,961 | 486 | 905 |
| log | 28.4 | 4.2 | 2.4 | 15,099 | 302 | 1,685 |
| sin | 20.1 | 2.5 | 4.2 | 20,950 | 563 | 927 |
| pow | 83.3 | 6.3 | 5.7 | 24,338 | 801 | 2,650 |

The full tables at 53, 64, 113, 128, 256 and 10,000 bits are in `results/`. At 53 bits, `_sage_real.py` hands RNDN to Python floats: 0.8 µs an add. That path is where the correctness differences are (§2.3).

**Reading it:**
- The 10–30× gap at 64–256 bits is the Python. So moving the arithmetic into the core is the win, as mpmath-core.md §2 found for mpmath.
- At 10,000 bits `_sage_real.py` is 17–50× slower than MPFR, and the core's own kernels are the remaining gap. `sqrt` and `div` lack Newton iteration on the fast multiply, and `log` lacks AGM. That is kernel work in the core, and it speeds up mpmath too.

### 2.2 Where `_sage_real.py` spends its time (cProfile, own time)

- **Arithmetic at 256 bits:** about 23% in `_arith`, 13% in `_round_q`, 9% in `is_exact_algebraic` (a coercion check on every operation), 8% in `_other` and 7% in `_binop`. The integer work itself is small.
- **`exp`:** 40% in `_exp_fx` (fixed-point Taylor), 10% each in its shift and divide helpers.
- **`log`:** 25% in `_log_fx`, plus 22% in `math.isqrt` from its square-root argument reduction.
- **`str`:** 20% in `_format`, plus 25% in `Fraction` construction, comparisons and `gcd`.

### 2.3 Correctness: the corpus

[bench/mpfloat/corpus.py](../bench/mpfloat/corpus.py) runs, unchanged, in Sagebrush's package and in native Sage. [compare.py](../bench/mpfloat/compare.py) diffs the outputs.

- **Coverage:** 11 operations (add, sub, mul, div, pow, sqrt, exp, log, sin, cos, atan) × 6 precisions (53, 64, 113, 128, 256, 1,000) × 5 modes × 22 operand cases = 7,260 results.
- **Operands:** every one is a dyadic rational the field holds exactly, so both sides start from the same number. A result is written as its exact `(sign, mantissa, exponent)`.
- **The hard-to-round cases:**
  - $(2^{p/2}+1)^2$, an exact tie at $p+1$ bits;
  - quotients next to 1;
  - square roots of $s^2 \pm 1$;
  - $\exp$, $\log$, $\sin$ and $\operatorname{atan}$ at $2^{-k}$ and $1 + 2^{-k}$, with $k$ around $p/2$, $p$ and $2p$.

**Result: 7,255 of 7,260 are bit-identical to MPFR.** The 5 differences are all at 53 bits, RNDN, the float path:

| case | Sagebrush | MPFR |
|---|---|---|
| `exp` of $(2^{26}+1)^2$, of $s^2+1$, of $s^2-1$ ($s < 2^{26}$) | `+inf` | finite: Sage's exponent range continues past the double's |
| `pow` with the same operands | `+inf` | finite |
| `exp(2^-26)` | `0x1.0000004000000p+0` | `0x1.0000004000001p+0` |

- The `exp(2^-26)` row is a wrong answer. The true value is $1 + 2^{-26} + 2^{-53} + 2^{-79}/3 + \dots$, just above the midpoint between two doubles, so it rounds up. The float path's libm `exp` is not correctly rounded.
- These are master's bugs today. They are fixed when `RealField(53)` moves to the core (P1), each with its row. They are recorded in #6481.

## 3. The representation (for the ENGINE review first)

**One number type.** The core's `Mpf { sign, man: Nat, exp: Exp, bc }` stays the one representation. MP keeps exactly its present form: mpmath's normalized mantissa, odd unless zero.

**The CR front-end** is a thin wrapper, `Cr { prec, flags, value: Mpf }`, in the core. `flags` carries the sign of a zero and the IEEE classes, which mpmath's tuples don't have. Its rules:
- **Exact `prec`-bit mantissa.** This is a view, not storage. The CR result is the MP value rounded to `prec` bits in the requested mode. Sage's `sign_mantissa_exponent()` shifts the odd mantissa left to `prec` bits on the way out. No second mantissa format exists.
- **Five modes.** The core's `Rnd` already has mpmath's five: Nearest, Floor, Ceiling, Down, Up. These are exactly RNDN, RNDD, RNDU, RNDZ and RNDA, so the mapping is one to one and adds no code.
- **Signed zero, ±Inf, NaN.** These live in `flags`. mpmath's special tuples (`fzero`, `finf`, `fnan`) stay as they are for MP.
- **Exponent range.** The core's `Exp` is unbounded. CR applies Sage's range and `_underflow`'s rule at the end of each operation, never inside a kernel (below).

**Small-limb fast paths: measure first (ENGINE review).** `Nat` is a newtype over the dashu fork's `UBig`, which already holds up to two words inline, so a mantissa of up to 128 bits allocates nothing today. An inline variant inside `Nat` would duplicate every arithmetic dispatch that `Nat` hands to dashu, so it is not done. P0 shows the core already near MPFR at 53–256 bits: the 10–30× belongs to `_sage_real.py`'s Python, and moving `RealNumberMP`'s arithmetic into the core is the win. If a fixed-size path is still needed after P1's measurements, there are two places for it:
- one level up, as fixed-width (`u64` × 4) kernels for add, mul, div and sqrt at precision ≤ 256, chosen by precision, falling back to `Nat`, with bit-identical results;
- or widening the dashu fork's inline representation, which is a fork change, reviewed there.

The binding is the same either way: `from_limbs` and `limbs` copy through the IO buffer whatever the representation, under ENGINE review constraint 3 (no handles, no number held between calls, JS-resident limbs, no per-operation JSON). The pyjs binding's existing hybrid (the i64 fast path below $2^{53}$) stays as it is.

**Where the CR code lives: a new `cr.rs`.** `mpf.rs` stays a port of `libmpf`, held bit-identical to mpmath through mpmath-core's Phase 5. The flags, the exponent range, Ziv and the CR entry points are a different contract. A separate module keeps the review boundary and the deletion ledger clean.

**The final rounding belongs to `cr.rs`, never to a kernel.** The MP kernels round half-even internally, and those steps are not CR guarantees. For example, `mpf_perturb` with `Rnd::Nearest` returns `x` rounded half-even and ignores `eps`. That is exact only when `x` already fits in `prec` bits, and at `elefun.rs` 546 and 649 (tiny-argument `cos`/`sin`) it may not. If `x` is exactly a `prec`-bit midpoint, the true value `x + eps` rounds toward `eps`, but half-even may round the other way. This is mpmath's own behaviour, and MP keeps it bit-identical. CR never takes it:
- CR's Ziv never passes the user's rounding mode into a kernel;
- it calls the kernel at the working precision and gets a value and its bound;
- it rounds once, in `cr.rs`, with the bound deciding: a midpoint can't be resolved by a kernel's rounding.

Before each function moves, the corpus gains tie and midpoint rows for it: arguments at a `prec`-bit midpoint, and the tiny-argument shortcuts.

**Kernels and bounds** (ENGINE review constraint 1). One kernel per function returns a value and a proven error bound. MP uses the value. CR runs Ziv over the same kernel, as `_ziv_eval` does today in Python. A kernel serves CR only once its bound is proven and cited in its doc comment. Until then the CR front-end keeps calling `_sage_real.py`'s Python for that function, so the move is per function, recorded in mpmath-core.md's deletion ledger.

**Exponent range and signed zero, per operation.**
- The range is checked after rounding, as MPFR orders it. Overflow and underflow results depend on the mode:
  - RNDN underflows to 0 or to the minimum by the half-minimum rule;
  - a directed mode goes to 0 or to the minimum by its direction.

  Each is pinned against the Sage oracle per mode.
- Sage's `RealField` keeps a signed zero through arithmetic: $-0 \cdot x$, and $x - x$ under RNDD, give $-0$. So the flags are computed per operation and are never inherited from mpmath's `fzero`, which has no sign.

## 4. Phases (inside mpmath-core.md's Phase 3)

| | What | Oracle and gate |
|---|---|---|
| **P0** (this PR) | Harness: speed tables (three implementations), the correctness corpus, the profile; this design | — |
| **P1** | `Cr` wrapper; `+ − × ÷ sqrt fma`, compare, conversions (int, Rational, float, string), five modes, signed zero, range, Sage printing; `RealNumberMP`'s arithmetic on the core; the 53-bit float path retired. Deletes the Python it replaces | the corpus bit-identical to MPFR (the 5 diffs fixed, each a row), and to `_sage_real.py` elsewhere |
| **P2** | Kernels with proven bounds: exp, log, sin/cos/tan, atan, sinh…, pow, π, e, log 2, γ, Catalan; Ziv. Kernel speed at large precision: Newton div/sqrt, AGM log, binary splitting for constants | MPFR, the hard-rounding rows extended per function, and mpmath's suite unchanged |
| **P3** | `ComplexField`; BALL policy shared with `engine/ball` (certified enclosures) | Sage oracle |
| **P4** | Special functions as courses need them (gamma, erf, zeta, Bessel…) | Sage oracle |
| **P5** | MATLAB `vpa`, `digits`, arbitrary-precision matrices through the MATLAB layer | MATLAB docs and black-box output |

Every PR shows bit-identical results on the corpus against both oracles, timings against master and MPFR on the same machine, a wasm32 build, and its size budget against master.

## 5. Speed targets (from P0's numbers)

| | 53 bits | 256 bits | 10,000 bits |
|---|---|---|---|
| native core vs MPFR (kernels) | ≤ 1.5× (met for arithmetic) | ≤ 1.5× (met for arithmetic; sqrt 3.5× today) | ≤ 1.5× (mul 2.2×, sqrt 9.3×, log 5.6× today) |
| Sage `RealField` in the CLI vs today | ≥ 10× faster | ≥ 10× faster | as the kernels |
| browser vs native MPFR | ≤ 4× | ≤ 3× | ≤ 3× |

wasm32 timings are not in P0. They come with P1's first binding, because the core's wasm module is reached through the pyjs binding and not through a standalone runner.
