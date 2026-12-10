# Integer relations and LLL

## In plain words

An integer relation of real numbers v_1, ..., v_m is a nonzero integer
vector r with r_1 v_1 + ... + r_m v_m = 0. Given v to D digits, one looks for
it by reducing the lattice [I | round(10^D v)] with LLL: if a relation with
small entries exists and D is large enough, it shows up as a row of the
reduced basis. If none shows up, the reduced basis still proves something:
no relation below a certain height exists.

This corpus asks two questions of each engine. Does it find the planted
relation? And when there is none, what height does its reduced basis rule
out? It runs on the same VM as the main benchmark (`../README.md`), with the
same drivers where they exist.

## Where the cases come from

The *shape* of the corpus (which sizes, which digits, which heights) copies
the public benchmark in symbolica-dev/symbolica issue #162, "Integer
relations: benchmark suite + MREs for PSLQ ... and LLL ... vs PARI, flatter,
fplll, Mathematica, mpmath". Only the issue's text was used. Its numbers,
generator and gist were not used, and no Symbolica code was read. Our
generator, `gen_relations.py`, makes every case from a fixed seed with
Python's `random` and mpmath, so it gives the same cases on every machine.

- **P (planted), 17 cases.** t = (c_1 log p_1 + ... + c_n log p_n) / den over
  the first n primes, with |c_k| <= 10^h and 1 <= den <= 10^h (gcd 1, so the
  relation is primitive). v = (t, log p_1, ..., log p_n) and the relation is
  r = (den, -c_1, ..., -c_n). From 11 values at 100 digits (P01) to 301
  values at 5000 digits (P17).
- **S (sparse), 2 cases.** Like P, with only z of the c_k nonzero.
- **N (no relation), 6 cases.** v = (log p_1, ..., log p_{n+1}). The log of
  primes have no integer relation, so the result is the excluded height.
- **E (small), 8 cases.** The planted generator at the issue's small
  lattice sizes, 6x7 to 31x32, with h chosen from D so a relation can be
  found (h = floor(D / (1.6 (n+1))); the issue does not give h for these).

Every value is computed to at least D + 20 correct digits and rounded to D
digits after the point. The lattice has n+1 rows and n+2 columns; "cols" in
the table is n+1, the number of values, as in the issue.

**Not reproduced: R01 and R02**, the issue's two real cases. They need one
harmonic polylogarithm value and the full weight-5 (76) and weight-6 (195)
multiple-polylogarithm bases, as published values at 1500 and 2900 digits.
We don't have those values, and making them is a project of its own. P13
and P14 (198 and 201 values at 2050 and 2500 digits) stand in for R02's
size. For reference, the issue reports flatter at 117 s on R02 (196 values,
2900 digits), where every PSLQ engine took over 1800 s.

## The engines

| engine | what is called |
|---|---|
| sagebrush | `M.LLL(delta=0.99)` (`../drivers/sagebrush.sage`) |
| sage-fplll | Sage's `M.LLL(delta=0.99)`, its default fplll wrapper (`../drivers/sage.sage`) |
| pari-qflll | the same driver with `LLL_ALGORITHM=pari`: `M.LLL(delta=0.99, algorithm="pari")`, PARI's qflll (Sage's documentation says pari ignores delta) |
| pari-lindep | PARI's `lindep(v, D)` on the values, at realprecision D + 20 (`drivers/pari_lindep.sage`) |
| fplll | `fplll -a lll -d 0.99 -e 0.51` (`../drivers/fplll.py`) |
| flatter | `flatter` at its default quality, built from keeganryan/flatter at d2b8026f29b4 (`drivers/flatter.py`) |
| hex | `lllNative` (`../drivers/hex/`), compiled only for 6x7, 11x12, 21x22, 31x32 (and the main benchmark's 40x41, 80x81) |
| alkahest | `Lattice.lll_reduced()` (`../drivers/run_alkahest.py`) |

flatter is LGPL-3: we build it and run it, nothing more. fplll and flatter
times are the whole process, start-up and I/O included. The other times are
for the call alone. The timing rule is the one in `../README.md`: the
minimum of 3 runs, or 1 run when it takes over 10 s.

## Checks

`check_relations.py` trusts no engine.

- **Every LLL answer must be a basis of the lattice:** n+1 rows, each a
  lattice vector (x, x·a), with a the lattice's last column. They must be
  independent (positive Gram-Schmidt norms), and the product of those norms
  must equal the lattice's determinant (a sublattice's is at least twice
  as large). Anything else is "✗ (not a basis)".
- **P, S, E:** solved means the answer is such a basis and one of its rows
  is ±(r, r·a). For lindep, it means the returned vector is ±r. The logs of
  primes are linearly independent, so the relations are exactly the
  multiples of r. No other answer counts.
- **N:** for such a basis, every nonzero lattice vector has norm at least
  min_i ‖b_i*‖. Take a relation x of the exact values with max-norm H. Its
  lattice vector (x, x·a) has |x·a| ≤ ‖x‖₁/2, since a is 10^D v rounded.
  So its norm is at most H·sqrt((n+1)(1 + (n+1)/4)), and the cell shows
  **[10^x]**, with 10^x = min_i ‖b_i*‖ / sqrt((n+1)(1 + (n+1)/4)). The
  Gram-Schmidt norms come from the exact Gram matrix, computed in mpmath at
  128 bits. That makes the bound a floating estimate, like the issue's
  gs_bound. Our denominator is larger than the issue's suggestion of
  sqrt(n+1) because it counts the rounding in the last coordinate, so our
  heights are lower by up to 10^0.9 at 200 values.
- **lindep on N:** lindep always returns a vector. The cell shows whether
  it is spurious, meaning it fails r·v ≈ 0 when v is recomputed at
  2D + 20 digits (|x·v| > ‖x‖₁·10^(-3D/2); a true relation gives about
  10^(-2D)).

## Running it

On the benchmark VM, after `bash ../vm-run.sh setup`, with Sage installed:

```sh
SAGE=/path/to/sage bash run-relations.sh          # build flatter, then run all 8 engines
```

The script installs flatter's build dependencies (cmake, libgmp-dev,
libmpfr-dev, libfplll-dev, libeigen3-dev, libopenblas-dev) and builds
flatter at the pinned commit, as in flatter's README. Then it runs
`gen_relations.py` and starts the 8 engines at once, each pinned with
taskset to its own core (cores 1 to 8; set `CORES` to change them). Each
engine walks the cases from small to large, with a cap of 900 s per case
(1800 s for P16, P17 and N06). Once an engine times out, it skips every
later case that is at least as large in both values and digits. Everything
goes to `results/<date>/`: parts, logs, `env.txt` (with the flatter commit
and the PARI version), the merged answers, `checks.json` and `table.md`.
`bash run-relations.sh run ENGINE ...` reruns some engines.

Locally, with Sagebrush built at the repository's root:

```sh
python3 gen_relations.py && mkdir -p results/local
node ../../../build/cli/pyjs.cjs ../drivers/sagebrush.sage inputs results/local/sagebrush.json lllE1 lllP01 lllN01
$SAGE ../drivers/sage.sage inputs results/local/sage-fplll.json lllE1 lllP01 lllN01
python3 check_relations.py results/local
```

The inputs (15 MB) and the answer files are not tracked. `table.md` and
`checks.json` are.

## Caveats

- **Parallel, not alone.** The 8 engines run at the same time on 8 cores of
  one VM, so they share caches and memory bandwidth. On an n2-standard-16,
  cores 1 to 8 are on distinct physical cores. Timings are single runs
  above 10 s; take ratios as roughly ±20%, as the issue does.
- **Different flatter quality.** flatter runs at its default quality (root
  Hermite factor 1.0219), not "LLL with δ = 0.99". The issue does not say
  which options it used. Set `FLATTER_ARGS="-delta 0.99"` to compare.
- **Sagebrush runs as WebAssembly** (32-bit memory). From P10 (101 values,
  2500 digits) upward, its LLL refuses before doing any work. It reserves
  memory for the worst-case growth of its exact route (2.4 GB for P10's
  basis of about 10 MB), which exceeds its share. That is a defect, not a
  limit of the approach, and is filed as an issue. Those cells read "n/s".
- **Hex** has matrix sizes in its types, so it runs only the E cases, P01
  to P03 and N01. Alkahest takes no δ for big entries.
- **The precision rule.** The issue's rule of thumb is
  D ≳ 1.4 (n+1) log10 ‖r‖. The P cases follow the issue's (n, D, h), so
  some sit near that edge (P04, P06, S01). A miss there is an honest
  "not found", not a checker error.
- **N05 is not certified** at h = 2 by any LLL in the issue. Our height
  for it is a little above 1. That is expected for 126 values at 375
  digits.

## Results, 2026-12-06

`results/2026-12-06/table.md` has the full table. It was run on one GCP
n2-standard-16 spot VM, the 8 engines in parallel, one core each.
Sagebrush was at d76abe41e7, Sage 10.9 (PARI 2.17.3), fplll 5.4.5 and
flatter d2b8026f.

- **Every planted relation was found** by every engine that finished the
  case. Every no-relation case gave the same excluded height (within
  10^0.3) across the LLLs. PARI's `lindep(v, D)` returned a spurious vector
  on all six N cases, as the issue saw.
- **At width, flatter is the fastest:** 124-126 s on the 201-value,
  2500-digit cases (P14, P15, S02), 88 s on P13, 121 s on N06, and 735 s
  on P17 (301 x 5000), where fplll and Sage time out and PARI's stack
  overflows. The issue measured 117 s on its 196-value real case. Next
  come PARI lindep (148 s on P14), PARI qflll (198 s), then fplll and
  Sage's default LLL (435-454 s).
- **Sagebrush** finds every planted relation and certifies the same
  heights on every case it runs (E1-E8, P01-P09, S01, N01-N05):
  - against the fplll command line, a median of 2.3x slower (1.5-4.5x up
    to 500 digits: 2.2-4.5x on the cases under 0.2 s, E1-E8, P01, P02 and
    N01, with E2 the highest, and 1.5-2.4x from 0.2 s up; 2.2x on P07 at
    750 digits, 4.2-4.5x at 1500 digits, 12.6x on N04 at 3750 digits);
  - against flatter, a median of 1.5x (0.7x to 10x).

  High precision, not width, is where it falls behind. It refuses P10 and
  above (see Caveats).
- **Alkahest** is 2-12x behind fplll and times out from P12. Hex runs only
  its fixed sizes, up to 31 x 32.
