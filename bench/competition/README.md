# Sagebrush against other open computer algebra systems

## In plain words

This benchmark gives the same exact-arithmetic problems to Sagebrush and to
three other open systems that are new, permissively licensed, and aim at the
same ground:

- **Hex** (leanprover/hex at 7750a15d0c07): verified Lean 4 libraries,
  compiled to native code;
- **Symplex** (cgorski/symplex at e70d9464f417, tag v0.60.1): a pure-Rust
  library;
- **Alkahest** (pip `alkahest==3.15.1`): a Python package with a Rust core
  over FLINT;

with Sage as the reference answer and a reference time, and fplll's
command-line tool as a reference for LLL. It asks two questions about each
problem: does the system have a function for it, and if so, how long does
the call take and is the answer right?

Every answer is checked, Sage's included (see "Checks"). A time is shown
only for an answer that passed.

It is run by hand on one cloud VM, not in CI. Results with a date are in
`results/`.

## The problems

`gen.py` makes every input from a fixed seed with Python's own `random`
(the same in every Python 3) and exact integer arithmetic, into `inputs/`
(not tracked; run `python3 gen.py`). Integers are decimal strings.

| id | problem |
|---|---|
| zmul | multiply two degree-1000 polynomials over Z with signed coefficients below 2^100 |
| zgcd | gcd over Z of A·G and B·G, with A, B, G of degrees 300, 200, 200 and 30-bit coefficients |
| zfactor.a | factor over Z a product of 4 random irreducible degree-25 polynomials with 10-bit coefficients |
| zfactor.b | factor x^120 − 1 |
| zfactor.c | factor the Swinnerton-Dyer polynomial S_5 (degree 32, the product of x ± √2 ± √3 ± √5 ± √7 ± √11; irreducible, but it splits into linear and quadratic factors modulo every prime) |
| fpfactor | factor a random monic degree-300 polynomial over GF(p), p = 2147483629 = 2^31 − 19 (Hex and Symplex refuse p ≥ 2^31) |
| fpmul | multiply two random degree-20000 polynomials over the same GF(p) |
| det | determinant of a 100×100 integer matrix with entries in [−99, 99] |
| rank | rank over Q of a 200×200 matrix of rank 150 (a 200×150 times a 150×200 matrix, entries in [−5, 5]) |
| snf | the Smith normal form's diagonal of a 50×50 integer matrix with entries in [−9, 9] |
| lll40, lll80 | LLL with δ = 0.99 of the n×(n+1) knapsack basis whose row i is (e_i, 2^16·a_i), a_i uniform 200-bit integers (in [2^199, 2^200)), n = 40 and 80 |
| mgcd | gcd over Z of A·G and B·G in 4 variables, each of A, B, G with 40 terms of total degree up to 8 and coefficients in [−1000, 1000] |
| mfactor | factor over Z a product of 3 random polynomials in 3 variables, each with 15 terms of total degree up to 5 and coefficients in [−50, 50] |
| cyclic5, cyclic6 | the reduced Gröbner basis over Q, grevlex with x0 > x1 > …, of the cyclic-n system |
| integrate | the antiderivative of (3x^10 − x^9 + 2x^7 + 5x^5 − x^4 + 7x^2 − 4x + 1) / ((x−1)(x+2)(x−3)(x+4)(x²+1)(x²+x+1)(x²+2x+5)(x²+3)); the answer needs logs and arctangents |
| factorint | factor a 40-digit product of two 20-digit primes |
| isprime | prove that a 300-digit prime (the next prime after 10^299 + a seeded offset) is prime |
| classgroup | the class group of Q(√−10007) (Sagebrush and Sage only) |
| classnum3 | the class number of the cubic field defined by x³ − x² − 1000x + 1 (Sagebrush and Sage only) |
| s2_389 | the dimension of S_2(Γ0(389)), its number of newforms and the degrees of their Galois orbits (Sagebrush and Sage only) |
| unit94 | a fundamental unit of Q(√94), as a + b√94 > 1 (Sagebrush and Sage only) |

## How each system is called

Each driver times one call per problem, with the input built beforehand
(untimed) and built afresh for each run. Where a system has several
functions, the driver uses the fast one its documentation points to.

- **Sagebrush** (`drivers/sagebrush.sage`) and **Sage** (`drivers/sage.sage`)
  run the same code, `drivers/common.sage`: Sage's own functions
  (`f*g`, `f.gcd(g)`, `f.factor()`, `M.det()`, `M.rank()`,
  `M.elementary_divisors()`, `M.LLL(delta=0.99)`, `I.groebner_basis()`,
  `integrate`, `factor`, `is_prime(n, proof=True)`, `K.class_group()`,
  `K.class_number()`, `K.units()`; Sagebrush's `newform_orbits` where Sage
  has `Newforms`). Number fields get a new generator name each run, as Sage
  caches them by their definition; the four number-field and modular-form
  problems are timed on their first run only.
- **Hex** (`drivers/hex/`): a Lean package with no Mathlib, pinned to the
  hex-* repositories at the commits of Hex's own lake-manifest.json, with
  one compiled executable per problem family. It reads the input JSON at run
  time, so nothing is computed at compile time. Functions: `ZPoly.mulFast`;
  for zgcd, which Hex lacks, the content gcd times the primitive part of
  `DensePoly.pseudoGcd` of the primitive parts; `ZPoly.factorize`;
  `Berlekamp.berlekampFactor`; `FpPoly.mulFast`; `Matrix.bareiss` (not
  `Matrix.det`, the Leibniz formula); `(Matrix.rowReduce M).rank` over `Rat`;
  `lllNative` (exact, never the optional fpLLL path); `Hex.Nat.isPrime`.
  Matrix sizes are part of Hex's types, so they are fixed in the source.
- **Symplex** (`drivers/symplex/`): a Rust crate on symplex by git commit,
  one binary per problem family: `Poly::mul`, `Poly::gcd`,
  `factor_zassenhaus_with_content`, `factor_mod_p`, `DensePoly::mul` over
  `Fp64`, `ZMatrix::det`, `QMatrix::rank`, `ZMatrix::smith_normal_form`,
  `ZMatrix::lll`, `MultiPoly::gcd`, `factor_multivariate`,
  `try_groebner_basis`, `Ex::try_integrate`, `ntheory::factorint`.
  Its `isprime` is BPSW, not a proof, so isprime is "not supported" (the
  BPSW time is in the notes).
- **Alkahest** (`drivers/run_alkahest.py`): `UniPoly` `*`, `gcd`, `factor_z`;
  `factor_univariate_mod_p`; `Matrix.det`, `Matrix.rank`; `lll_reduce_rows`
  when the entries fit 64 bits, else `Lattice.lll_reduced` (which takes no δ;
  the check holds it to δ = 0.99); `MultiPoly.gcd`, `factor_z`;
  `GroebnerBasis.compute(order="grevlex")`; `integrate`; `factorint`;
  `isprime` (a proof). It has no GF(p)[x] arithmetic and no Smith form in
  Python, and class groups, units and modular forms only through an
  optional PARI bridge, which is not Alkahest's own and is not used.
- **fplll** (`drivers/fplll.py`): `fplll -a lll -d 0.99 -e 0.51` on lll40
  and lll80. Its time is the whole process, start-up included.

A system without the function shows "not supported" with the reason in the
notes; so does a function that refuses (Symplex's Gröbner work budget, for
one) or fails.

## Timing

The call alone, between two reads of a monotonic clock
(`time.perf_counter`, `Instant::now`, `IO.monoNanosNow`). The minimum of 3
runs, or 1 run when the first takes over 10 seconds; no more runs once a
problem's runs add up to 300 seconds; a first run over 300 seconds is a
timeout. Each problem runs in its own process under a 360-second limit
(`vm-run.sh`), so a call that never returns is a timeout too. Each run's
time is kept in the answer files (`times`).

## Checks

`check.py` checks every answer two ways where it can, and calls it wrong if
either fails:

- **against Sage's answer**, both put in the same canonical form first
  (factor lists sorted by degree and coefficients with positive leading
  coefficients; Gröbner bases made monic and sorted; gcds up to sign);
- **exactly, in Python**, trusting no system: products by multiplying (zmul
  exactly, fpmul at random points modulo p); factorizations by multiplying
  the factors back, and their number of irreducible factors against Sage's;
  gcds by dividing both inputs, and by having the inputs' common content with
  cofactors coprime modulo a prime (so a too-small gcd, such as 1, is wrong); the determinant by Chinese remaindering past
  twice Hadamard's bound; the rank modulo two primes (with the inner
  dimension 150 as the upper bound, that proves it); the Smith form by its
  divisibility chain and the product of its diagonal against |det|; LLL by
  the same lattice (the output is U times the input with U integral and
  det U = ±1) and by the size-reduction (|μ| ≤ 0.51, fplll's and Sage's η)
  and Lovász (δ = 0.99) conditions in exact fractions; the antiderivative
  by differentiating it with sympy, at 7 points to 60 digits and then
  exactly; factorint by the product and the primality of the factors;
  the fundamental unit by its norm.

The class groups, class number and modular forms are compared with Sage
only; there, and for cyclic-n, Sage's cell shows "(ref)". That a factor is
irreducible is also checked only against Sage, by the factor count: a
factorization with two factors merged into one passes the exact checks,
and so would Sage's own.

## Output format

Each driver writes `{"system", "version", "results": {id: {"status",
"time", "times", "output", "error"}}}` with status "ok", "not supported",
"timeout" or "error". The outputs: coefficient lists (constant first) as
decimal strings; factorizations as `{"content", "factors": [[coefficients,
multiplicity], ...]}`; multivariate polynomials as `[[exponents,
coefficient], ...]`; the determinant and rank; the Smith diagonal; the
reduced basis's rows; the Gröbner basis as a list of polynomials; the
antiderivative as a string; `[[prime, exponent], ...]`; true or false; the
class-group invariants; the unit as `[a, b]`.

## Running it

On a fresh Ubuntu 24.04 VM with 8 vCPUs (a spot instance is enough), with
a copy of this folder:

```sh
SAGEBRUSH_REV=<commit> bash vm-run.sh      # install, build, run; about 1 to 2 hours
```

`vm-run.sh` installs Node 24 (with pnpm and bun) and builds the Sagebrush
CLI from that commit (`pnpm install --frozen-lockfile`, `node
scripts/wasm-fetch.mjs --force`, `npx tsc -p .`, `node
scripts/build-cli.mjs`); elan with Hex's toolchain, and builds the Hex
executables (checking the resolved lake-manifest.json against the pins);
rustup (stable, at least 1.93) and the Symplex binaries; a Python venv with
alkahest 3.15.1 and sympy 1.14.0; and fplll-tools from apt. A build that
fails is recorded in `build-status.txt` and that system's problems show
"error"; the rest goes on. Then it runs `gen.py` and each driver, problem by
problem, on one core (`taskset -c 2`) with thread pools at one thread.
Everything goes to `results/<date>/`: the answers (`<system>.json`), the
versions and CPU (`env.txt`), the build steps and their times, the logs, and
the inputs' checksums. `bash vm-run.sh setup` and `bash vm-run.sh run
[SYSTEM ...]` do the two halves.

Then, on a machine with Sage, with the results copied back:

```sh
python3 gen.py
DATE=<date> SAGE=/path/to/sage bash vm-run.sh run sage   # or: $SAGE drivers/sage.sage inputs results/<date>/sage.json
python3 check.py results/<date>                      # writes results/<date>/table.md and checks.json
```

The answer files are about 1 MB each and are not tracked; `table.md`,
`checks.json`, `env.txt`, `build-status.txt` and Hex's resolved manifest
are.

Locally, Sagebrush alone: build the CLI at the root (`node scripts/wasm-fetch.mjs --force && npx tsc -p . &&
node scripts/build-cli.mjs`), then
`node build/cli/pyjs.cjs bench/competition/drivers/sagebrush.sage
bench/competition/inputs out.json [ID ...]`.

## Caveats

- **One core.** Every system runs single-threaded on one pinned core.
  Alkahest's Gröbner engines and FLINT can use more; that is not measured.
- **Sagebrush runs as WebAssembly under node**, the way it runs in a
  browser; the other systems run native code. Its times include no start-up
  (the call alone), but every call crosses from Python (compiled to
  JavaScript) into the wasm engine.
- **Hex compiled, not interpreted.** Hex's README examples use `#eval`,
  which runs most of Hex in Lean's interpreter; here everything is compiled
  to native code through Lean's C backend, which is much faster and is how
  Hex would be used in a program. Hex proves its functions correct; the
  benchmark measures only their speed. Its gcd over Z is built here from a
  pseudo-remainder sequence because Hex has none, and `Hex.Nat.isPrime`
  falls back to trial division when its certificate search fails, which on a
  300-digit prime would not finish.
- **Symplex is pre-release** (0.60): its API is not frozen, and its Gröbner
  bases have a fixed work budget (about 5 seconds) after which they refuse.
- **Alkahest bundles FLINT**, so where it is fast, that is mostly FLINT's
  speed.
- **The Hex, Symplex and Alkahest drivers were written from those systems'
  sources at the pinned commits.** Each one ran on the VM, and the
  Alkahest driver was fixed there (its LLL and multivariate answers). A
  "not supported" means the system has no function for the problem, or
  refused it (the note gives the reason). It never means our driver failed.
- **Sage's times are from the machine where it runs.** In the 2026-12-06
  run, that's Sage 10.9 on the VM beside the others. The answers are
  checked against Sage 10.10 run elsewhere on the same inputs
  (`check.py --oracle`), and 10.9 agreed with it everywhere.
- Cloud VMs vary (CPU model, turbo, neighbours); `env.txt` records the CPU,
  and the runs' spread is in `times`.

## Results, 2026-12-06

`results/2026-12-06/table.md` has the full table. It was run on one GCP
n2-standard-16 spot VM (Intel Xeon at 2.80 GHz), each system on one pinned
core, with Sagebrush at d76abe41e7. Every answer that every system gave
passed the checks.

- **Coverage** of the 23 problems: Sagebrush 21; Sage 23; Alkahest 15;
  Symplex 16 (cyclic6 refused by its work budget); Hex 10, with 3 more
  timing out at 360 s. Of those 3, zgcd uses our pseudo-remainder sequence,
  since Hex has no gcd over Z, and isprime falls back to trial division.
  Sagebrush is the only one of the four besides Sage with class groups and
  modular forms. It has no proved primality above about $3.3 \cdot 10^{24}$
  and no number-field units yet.
- **Speed against Sage:**
  - Alkahest, through FLINT, is within 1.6x of Sage, or faster, on 15 of
    its 17 timed problems. LLL is the exception, at 9-15x slower.
  - Sagebrush is 1.4-27x slower than Sage, with a median of 10x. It runs
    as WebAssembly. It is closest on LLL, modular forms, Smith form and
    cyclic6 (1.4-2.8x), and furthest on the small polynomial problems
    (zmul 27x, zfactor.a 21x, zgcd 18x).
- **Speed against the others:**
  - Sagebrush is faster than Hex on 7 of the 9 problems both finish, and
    faster than Symplex on 13 of 17.
  - On LLL it is the fastest of the four (lll80: Sagebrush 0.35 s,
    Alkahest 2.9 s, Hex 8.5 s, Symplex 64 s; Sage and fplll 0.2 s).
  - On rank: Sagebrush 0.89 s, Symplex 3.0 s, Hex 70 s, Alkahest 0.25 s.
