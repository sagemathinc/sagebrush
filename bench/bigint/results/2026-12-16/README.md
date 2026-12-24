# Big-integer arithmetic against GMP and FLINT, December 16, 2026 (master 6e879855)

This run is on one c3d-standard-4 spot VM (AMD EPYC 9B14, the CPU of the December 12 c3d run), on one pinned core, with rustc 1.99.1, GMP 6.3.0 and FLINT 3.6.0 (`--enable-avx2`, `fft_small`). It comes after the truncated Fourier transform (#13194) and the short signed arithmetic and medium NTT routing (#14493). Every result was checked.

- [sota-c3d.tsv](sota-c3d.tsv): `bench/bigint/sota/run.sh`, products and squares from $2^{17}$ to $2^{23}$ bits.
- [mid-c3d.tsv](mid-c3d.tsv): `bench/bigint/mid/run.py`, the 65 signed operations from 31 to 500,000 bits, against FLINT's `fmpz` (GMP's `mpn` at these sizes). `--check` passed: 6,232 cases agree with FLINT, GMP and Python.

## Summary

- **Mid sizes:** 33 of the 65 rows are within 1.5x of `fmpz` (17 before #14493; #14493's title reports 34, and its committed `final.tsv` gives 32), and 15 are at or below 1.0x. The slowest rows are division at 31/31 bits (3.67x), square and product at 128 bits (3.2x), product at 192 bits (2.3x) and division at 500,000/250,000 bits (2.2x).
- **Large products, from $2^{18}$ bits:** the engine takes 0.95 to 1.39 times GMP's time and 2.17 to 3.50 times FLINT's. On December 12 the ranges were 1.5 to 3.1 and 3.7 to 8.4.
- **Large squares, from $2^{18}$ bits:** the engine takes 1.00 to 1.50 times GMP's time and 1.77 to 3.18 times FLINT's. On December 12 the ranges were 1.7 to 3.9 and 3.3 to 7.9.
- **Rows within 1.5x of GMP:** 48 of the 50 rows from $2^{17}$ bits.

## The padding cliff

This is $t(1.25 \cdot 2^k)/t(2^k)$ for products. On December 12, on this machine type (c3d), the engine's was 1.94 to 1.96.

| $k$ | engine | FLINT 3.6 | GMP |
|---|---|---|---|
| 17 | 2.08 | 0.90 | 1.25 |
| 18 | 1.36 | 0.87 | 1.34 |
| 19 | 1.34 | 0.89 | 1.22 |
| 20 | 1.35 | 0.92 | 1.38 |
| 21 | 1.36 | 0.95 | 1.23 |
| 22 | 1.34 | 0.96 | 1.43 |

At $k = 17$ the ratio is high because $2^{17}$ itself got much faster: 0.368 ms, against 0.573 ms on December 12. The time at $1.25 \cdot 2^{17}$, which is at the NTT routing crossover, fell only from 0.801 ms to 0.765 ms. The $k = 19$ bump of #13201 doesn't show in this run.

## Large sizes (ms)

| bits | op | engine | GMP | FLINT 3.6 | engine/GMP | engine/FLINT |
|---|---|---|---|---|---|---|
| 2^17 | mul | 0.368 | 0.270 | 0.179 | 1.36 | 2.06 |
| 2^17 | sqr | 0.251 | 0.182 | 0.148 | 1.38 | 1.69 |
| 1.25·2^17 | mul | 0.765 | 0.337 | 0.160 | 2.27 | 4.78 |
| 1.25·2^17 | sqr | 0.542 | 0.257 | 0.123 | 2.11 | 4.39 |
| 1.50·2^17 | mul | 0.598 | 0.426 | 0.286 | 1.40 | 2.09 |
| 1.50·2^17 | sqr | 0.410 | 0.273 | 0.245 | 1.50 | 1.67 |
| 1.75·2^17 | mul | 0.705 | 0.515 | 0.209 | 1.37 | 3.38 |
| 1.75·2^17 | sqr | 0.481 | 0.336 | 0.155 | 1.43 | 3.10 |
| 2^18 | mul | 0.796 | 0.580 | 0.367 | 1.37 | 2.17 |
| 2^18 | sqr | 0.542 | 0.373 | 0.305 | 1.45 | 1.78 |
| 1.25·2^18 | mul | 1.081 | 0.777 | 0.321 | 1.39 | 3.37 |
| 1.25·2^18 | sqr | 0.745 | 0.497 | 0.245 | 1.50 | 3.04 |
| 1.50·2^18 | mul | 1.281 | 1.044 | 0.582 | 1.23 | 2.20 |
| 1.50·2^18 | sqr | 0.878 | 0.625 | 0.496 | 1.41 | 1.77 |
| 1.75·2^18 | mul | 1.511 | 1.290 | 0.436 | 1.17 | 3.46 |
| 1.75·2^18 | sqr | 1.029 | 0.815 | 0.323 | 1.26 | 3.18 |
| 2^19 | mul | 1.709 | 1.498 | 0.759 | 1.14 | 2.25 |
| 2^19 | sqr | 1.155 | 0.952 | 0.629 | 1.21 | 1.83 |
| 1.25·2^19 | mul | 2.297 | 1.831 | 0.677 | 1.25 | 3.39 |
| 1.25·2^19 | sqr | 1.579 | 1.170 | 0.516 | 1.35 | 3.06 |
| 1.50·2^19 | mul | 2.725 | 2.569 | 1.198 | 1.06 | 2.27 |
| 1.50·2^19 | sqr | 1.856 | 1.505 | 1.018 | 1.23 | 1.82 |
| 1.75·2^19 | mul | 3.218 | 3.026 | 0.941 | 1.06 | 3.42 |
| 1.75·2^19 | sqr | 2.184 | 1.822 | 0.697 | 1.20 | 3.13 |
| 2^20 | mul | 3.640 | 3.136 | 1.571 | 1.16 | 2.32 |
| 2^20 | sqr | 2.445 | 2.039 | 1.296 | 1.20 | 1.89 |
| 1.25·2^20 | mul | 4.908 | 4.316 | 1.444 | 1.14 | 3.40 |
| 1.25·2^20 | sqr | 3.346 | 2.820 | 1.098 | 1.19 | 3.05 |
| 1.50·2^20 | mul | 5.799 | 5.796 | 2.472 | 1.00 | 2.35 |
| 1.50·2^20 | sqr | 3.945 | 3.653 | 2.083 | 1.08 | 1.89 |
| 1.75·2^20 | mul | 6.866 | 6.358 | 2.005 | 1.08 | 3.42 |
| 1.75·2^20 | sqr | 4.638 | 3.879 | 1.494 | 1.20 | 3.10 |
| 2^21 | mul | 7.729 | 6.944 | 3.203 | 1.11 | 2.41 |
| 2^21 | sqr | 5.196 | 4.460 | 2.631 | 1.16 | 1.97 |
| 1.25·2^21 | mul | 10.502 | 8.513 | 3.058 | 1.23 | 3.43 |
| 1.25·2^21 | sqr | 7.116 | 5.383 | 2.341 | 1.32 | 3.04 |
| 1.50·2^21 | mul | 12.321 | 11.204 | 3.611 | 1.10 | 3.41 |
| 1.50·2^21 | sqr | 8.400 | 7.161 | 2.713 | 1.17 | 3.10 |
| 1.75·2^21 | mul | 14.588 | 13.316 | 4.175 | 1.10 | 3.49 |
| 1.75·2^21 | sqr | 9.825 | 8.462 | 3.121 | 1.16 | 3.15 |
| 2^22 | mul | 16.415 | 14.478 | 6.561 | 1.13 | 2.50 |
| 2^22 | sqr | 11.032 | 9.250 | 5.352 | 1.19 | 2.06 |
| 1.25·2^22 | mul | 22.049 | 20.717 | 6.309 | 1.06 | 3.49 |
| 1.25·2^22 | sqr | 15.038 | 13.389 | 4.818 | 1.12 | 3.12 |
| 1.50·2^22 | mul | 26.062 | 26.522 | 7.563 | 0.98 | 3.45 |
| 1.50·2^22 | sqr | 17.683 | 16.439 | 5.648 | 1.08 | 3.13 |
| 1.75·2^22 | mul | 30.595 | 28.489 | 8.734 | 1.07 | 3.50 |
| 1.75·2^22 | sqr | 20.704 | 18.075 | 6.523 | 1.15 | 3.17 |
| 2^23 | mul | 34.637 | 36.515 | 13.527 | 0.95 | 2.56 |
| 2^23 | sqr | 23.238 | 23.277 | 10.938 | 1.00 | 2.12 |

GMP and FLINT are LGPL, so they are yardsticks here, never dependencies, and are run only as black boxes.
