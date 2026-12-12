# Big-integer multiplication against the state of the art

The baseline for beating GMP and FLINT at large sizes. It covers products ($n \times n$ bits) and squares from $2^{17}$ to $2^{23}$ bits: each power of two and 1.25, 1.5 and 1.75 times it. Inputs are random words, masked to the requested bit length, with the top bit set. Per operation, the time is the minimum over 3 runs, each a loop of at least 0.3 s, on one pinned core. Every result is checked against a second library.

| column | what it times |
|---|---|
| `engine_ms` | the route `mul_ubig`/`sqr_ubig` take (`ntt_route`, `ntt_route_sqr`): dashu below the crossover, the NTT above |
| `ntt_ms` | `ntt::mul_words` alone |
| `dashu_ms` | dashu's own `a * b` and `a.sqr()` |
| `gmpy2_ms` | GMP 6.3.0 through gmpy2's wheel (its bundled GMP; the distro's libgmp, `gmp_c_ms`, is up to 1.4 times slower) |
| `flint_wheel_ms` | python-flint's wheel, which multiplies through GMP's mpn up to about $2^{20}$ bits: not FLINT's own FFT |
| `flint36_ms` | FLINT 3.6.0 built from its release tarball with `--enable-avx2`, so its `fft_small` module is in use: the real FLINT reference, run as a black box through `fmpz_mul` |

```sh
bench/bigint/sota/run.sh c3d     # from the repository root, on a spot VM: results/<date>/c3d.tsv
```

`run.sh` builds `engine/bigint/examples/sota_mul.rs`, installs gmpy2 and python-flint in a venv, and builds FLINT. It then runs the three harnesses (`sota_mul`, `ref.py`, `flint_mul.c`) with `taskset -c 1` and merges them into one TSV. Each harness also takes bit sizes as arguments (any size from 1 bit). `run.sh` checks that the three harnesses' rows agree on size and operation before merging them.

## December 12, 2026 (master fc6141a8)

[results/2026-12-12](results/2026-12-12) has c3d-standard-4 (AMD EPYC 9B14) and n2d-standard-4 (AMD EPYC 7B13), each as a TSV and a table. The two machines agree within a few percent. From $2^{18}$ bits up:

- **Against GMP:** the engine is 1.5 to 3.1 times slower on products, 1.7 to 3.9 on squares.
- **Against FLINT 3.6 with `fft_small`:** the engine is 3.7 to 8.4 times slower on products and 3.3 to 7.9 on squares. FLINT is itself 1.6 to 3.4 times faster than GMP on products and 1.2 to 2.9 on squares.
- **The padding cliff:** going just past a power of two doubles the engine's time. $t(1.25 \cdot 2^k)/t(2^k)$ is 1.90 to 1.97 for every $k$ from 18 to 22, where FLINT's is 0.80 to 1.05 and GMP's 1.20 to 1.51. The transform length is rounded up to a power of two.
- **Squares:** a square costs the engine 0.71 to 0.74 of a product, GMP 0.56 to 0.67 and FLINT 0.72 to 0.85 (at exact powers of two: 0.72 to 0.73, 0.58 to 0.65 and 0.80 to 0.83).
- **Cache:** the smaller-cache n2d is 1.10 times slower than c3d at $2^{23}$ for the engine, 1.12 for GMP and 1.08 for FLINT.

The order of work these numbers set, all from W. Hart, *Algorithms* (private notes, Dec 2026), chapter 2:

1. the truncated Fourier transform (ch. 2.4), which removes the cliff;
2. the transform's constant factor, since even at exact powers of two the engine is 3.7 to 4.2 times slower than FLINT on products;
3. the cache-friendly matrix Fourier algorithm (ch. 2.3) for the largest sizes.

GMP and FLINT are LGPL, so they are yardsticks here, never dependencies, and are run only as black boxes.
