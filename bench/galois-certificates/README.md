# Proven Galois groups at huge index: benchmark

`engine/galois` (`examples/bench_certificate.rs`): for each polynomial, the least of 3 runs of
`galois_group_with(f, Proof::Never)` (the unproven answer) and of `Proof::Always` (the
certificate built and checked by the independent checker), one process at a time. Rows: the
constructions of `rows.txt` (groups known from their construction, see its header and
`engine/galois/tests/certificate.rs`) and the degree-23 rows of
`engine/galois/tests/data/prime-degree-magma.txt`.

Machine: a quiet GCP spot n2-standard-16 (Intel, 16 vCPUs, 64 GB), Dec 22 2026, one thread.
"master" is the base commit of this change (its unproven time is its default answer; its
proof=True refused every step of huge index). Magma 2.18 ran on the same machine,
`GaloisGroup(f)` (unproven), least of 3 by `Cputime`. Magma's `GaloisProof(f, S)` on the first
M23 polynomial did not finish within its 1200 s cap (nor within an hour on a shared machine).

The target was at most 10x the unproven time on the degree-23 rows, and under 60 s for M23:
the M23 rows take 1.25-1.28 s, 8.9-9.1x; every degree-23 row is within 9.1x.  Harder M23
inputs exceed 10x: Tschirnhausen transforms of the M23 polynomials took 11-48x and f(x + 5)
12-13x, all well under 60 s (an independent verification's single runs on a loaded machine;
on this machine f(x + 5) 12.1x and two Tschirnhausen transforms 18.6-18.7x, below).

| row | group | master: unproven (s) | master: proof=True | this branch: proven (s) | proven / unproven | Magma 2.18 GaloisGroup, unproven (s) | how |
|---|---|---:|---:|---:|---:|---:|---|
| M(23) paper-ex1.1 | 23T5 | 0.144 | error | 1.282 | 8.9 | 5.510 | p = 29, from A_n: orbit of 253 7-sets; maximal subgroups ruled out by Frobenius |
| M(23) paper-ex3.4 | 23T5 | 0.138 | error | 1.250 | 9.1 | 5.790 | p = 29, from A_n: orbit of 253 7-sets; maximal subgroups ruled out by Frobenius |
| S23 x^23-x-1 | 23T7 | 0.016 | 0.016 | 0.017 | 1.1 | 0.480 | the only candidate left by the cycle types mod 1 primes |
| A23 x^23-13248x+12672 | 23T6 | 0.016 | 0.015 | 0.018 | 1.1 | 0.300 | the only candidate left by the cycle types mod 1 primes |
| AGL(1,23) x^23-2 | 23T4 | 0.020 | error | 0.039 | 1.9 | 0.550 | p = 47, from S_n: orbit of 46 11-sets; maximal subgroups ruled out by Frobenius, Frobenius |
| C(23) real_cyclotomic_47 | 23T1 | 0.344 | error | 1.329 | 3.9 | 34.280 | p = 3, from A_n: orbit of 253 7-sets, orbit of 23 11-sets, integral value; maximal subgroups ruled out by none (no maximal transitive subgroups) |
| PSL(2,16) Bosman | 17T6 | 0.880 | error | 1.311 | 1.5 | 1.360 | p = 5, from A_n: orbit of 68 5-sets, integral value, integral value; maximal subgroups ruled out by Frobenius |
| 17:16 x^17-2 | 17T5 | 0.010 | error | 0.014 | 1.4 | 0.420 | p = 103, from S_n: orbit of 34 8-sets; maximal subgroups ruled out by Frobenius |
| C(17) periods_103/17 | 17T1 | 0.869 | error | 1.548 | 1.8 | 3.040 | p = 3, from A_n: orbit of 68 5-sets, integral value, integral value, orbit of 17 2-sets, integral value; maximal subgroups ruled out by none (no maximal transitive subgroups) |
| 19:18 x^19-2 | 19T6 | 0.015 | error | 0.028 | 1.9 | 0.700 | p = 191, from S_n: orbit of 38 9-sets; maximal subgroups ruled out by Frobenius, Frobenius |
| C(19) periods_191/19 | 19T1 | 0.045 | error | 0.095 | 2.1 | 0.520 | p = 3, from A_n: orbit of 19 9-sets, integral value, integral value; maximal subgroups ruled out by none (no maximal transitive subgroups) |
| M(12) Malle_M12 | 12T295 | 0.202 | 3.961 | 0.309 | 1.5 | 0.300 | p = 151, from A_n: orbit of 132 6-sets; maximal subgroups ruled out by Frobenius, Frobenius, Frobenius, Frobenius, Frobenius, Frobenius, Frobenius |
| M(11) Malle_M11 | 11T6 | 0.060 | 1.417 | 0.100 | 1.7 | 0.170 | p = 433, from A_n: orbit of 66 5-sets; maximal subgroups ruled out by Frobenius |
| L(11) Malle_L2(11) | 11T5 | 0.057 | 0.677 | 0.125 | 2.2 | 0.250 | p = 59, from A_n: orbit of 66 5-sets, integral value; maximal subgroups ruled out by Frobenius |
| PΓL(2,9) Malle_Aut(S6) | 10T35 | 0.024 | 0.364 | 0.032 | 1.3 | 0.110 | p = 239, from S_n: orbit of 30 4-sets; maximal subgroups ruled out by Frobenius, Frobenius, Frobenius, Frobenius |
| PGL(2,9) Malle_PGL(2,9) | 10T30 | 0.027 | 0.473 | 0.036 | 1.3 | 0.150 | p = 47, from S_n: orbit of 30 4-sets, integral value; maximal subgroups ruled out by Frobenius, Frobenius |
| M(10) Malle_M10 | 10T31 | 0.025 | 0.368 | 0.036 | 1.4 | 0.090 | p = 199, from A_n: orbit of 30 4-sets; maximal subgroups ruled out by Frobenius |
| 13:12 x^13-2 | 13T6 | 0.007 | error | 0.009 | 1.3 | 0.180 | p = 53, from S_n: orbit of 26 6-sets; maximal subgroups ruled out by Frobenius, Frobenius |
| C(13) periods_53/13 | 13T1 | 0.020 | error | 0.035 | 1.8 | 0.210 | p = 3, from A_n: orbit of 13 4-sets, orbit of 13 3-sets, integral value; maximal subgroups ruled out by none (no maximal transitive subgroups) |
| 11:10 x^11-2 | 11T4 | 0.024 | error | 0.028 | 1.2 | 0.100 | p = 43, from S_n: orbit of 22 5-sets; maximal subgroups ruled out by Frobenius, Frobenius |
| 23T4 magma | 23T4 | 0.019 | error | 0.037 | 1.9 | 0.560 | p = 47, from S_n: orbit of 46 11-sets; maximal subgroups ruled out by Frobenius, Frobenius |
| 23T4 magma | 23T4 | 0.022 | error | 0.040 | 1.8 | 0.550 | p = 47, from S_n: orbit of 46 11-sets; maximal subgroups ruled out by Frobenius, Frobenius |
| 23T4 magma | 23T4 | 0.020 | error | 0.038 | 1.9 | 0.560 | p = 47, from S_n: orbit of 46 11-sets; maximal subgroups ruled out by Frobenius, Frobenius |
| 23T4 magma | 23T4 | 0.020 | error | 0.039 | 1.9 | 0.550 | p = 47, from S_n: orbit of 46 11-sets; maximal subgroups ruled out by Frobenius, Frobenius |
| 23T1 magma | 23T1 | 0.317 | error | 1.368 | 4.3 | 34.280 | p = 3, from A_n: orbit of 253 7-sets, orbit of 23 11-sets, integral value; maximal subgroups ruled out by none (no maximal transitive subgroups) |
| 23T1 magma | 23T1 | 0.328 | error | 1.455 | 4.4 | 39.150 | p = 3, from A_n: orbit of 253 7-sets, orbit of 23 11-sets, integral value; maximal subgroups ruled out by none (no maximal transitive subgroups) |
| 23T1 magma | 23T1 | 0.352 | error | 1.530 | 4.3 | 68.830 | p = 3, from A_n: orbit of 253 7-sets, orbit of 23 11-sets, integral value; maximal subgroups ruled out by none (no maximal transitive subgroups) |
| 23T2 magma | 23T2 | 0.239 | error | 1.601 | 6.7 | 3.520 | p = 3, from S_n: orbit of 46 11-sets, orbit of 23 2-sets; maximal subgroups ruled out by Frobenius |
| 23T2 magma | 23T2 | 0.286 | error | 1.856 | 6.5 | 4.510 | p = 5, from S_n: orbit of 46 11-sets, orbit of 23 2-sets; maximal subgroups ruled out by Frobenius |
| 23T7 magma | 23T7 | 0.016 | 0.016 | 0.019 | 1.2 | 0.570 | the only candidate left by the cycle types mod 1 primes |
| 23T7 magma | 23T7 | 0.017 | 0.017 | 0.019 | 1.1 | 0.490 | the only candidate left by the cycle types mod 1 primes |
| 23T7 magma | 23T7 | 0.017 | 0.017 | 0.019 | 1.1 | 0.650 | the only candidate left by the cycle types mod 1 primes |
| 23T7 magma | 23T7 | 0.016 | 0.016 | 0.019 | 1.2 | 0.530 | the only candidate left by the cycle types mod 1 primes |
| 23T7 magma | 23T7 | 0.016 | 0.016 | 0.018 | 1.1 | 0.510 | the only candidate left by the cycle types mod 1 primes |
| 23T7 magma | 23T7 | 0.016 | 0.017 | 0.018 | 1.1 | 0.540 | the only candidate left by the cycle types mod 1 primes |
| 23T7 magma | 23T7 | 0.016 | 0.017 | 0.020 | 1.2 | 0.360 | the only candidate left by the cycle types mod 1 primes |

Where the time goes for M23 (one run, a shared machine): the descent 0.15 s; the certificate
0.8 s (the roots to about 1000 bits 0.1 s; for each of the 11 Frobenius orbits of 23 heptads,
the factor and cofactor of f over Z_q 0.27 s and the orbit's traces 0.13 s; the product tree
of h, G and Q 0.25 s); the checker 0.4 s (identification of the roots of h at precision p^1:
0.06 s; the identity h | h'^2 f_i - sum G_a Q_b modulo 68 word primes, 4114 bits: 0.33 s).
In WebAssembly (the engine module, node 24) M23 with proof=true takes about 3.1 s.

## The default: Proof::WhenCheap and its budget

By default (`galois_group(f)`, `Proof::WhenCheap`) the certificate is built and checked within
a work budget: 4 times the descent's own work in the engine's meter units, and at least 100M
units (about 0.1 s here). The units are counted, not timed, so WebAssembly meets the same
budget: by default the first M23 polynomial stops at 243332988 units of a 60833247-unit
descent, natively and in the engine module alike. Over the budget the same group is returned,
its log saying "certificate skipped: over the WhenCheap budget (...)", proven by the descent's
own step proofs where it made them (each cheap step's value an integer at its precision, as
before certificates), else unproven; `proof=True` has no budget. Of the 1118 test rows of
`engine/galois/tests/data`, 1109 are proven by default (982 before certificates, none lost);
the other 9 are over the budget with no such step proofs: M23 (2 rows), 23T1 (3), 23T2 (2) and
19T2 (2). A skipped certificate still costs its work up to the budget: the default takes
2.7-5.2 times the unproven time on these rows (the units run ahead of the time, relative to
the descent's, by up to 2.9 times: see notes/galois-certificates.md).

The same machine and method with `--when-cheap 1`, Dec 22 2026: the M23 rows, three transforms of
the first (f(x + 5) and the Tschirnhausen transforms by y^2 + y and y^2 - 3y + 1), the rows of
`prime-degree-magma.txt` that the default leaves unproven, with its 17T2 rows, and three rows
with large coefficients or an expensive certificate. The other 42 rows of
`prime-degree-magma.txt` are proven by default in up to 2.6 times the unproven time (`proof=True`:
up to 2.1 times). The default computes the descent's own step proofs where they are cheap, as
before certificates, so it can take longer than `proof=True` (the second 17T2 row; x^10 - 2^2051).
The 17T2 rows' `proof=True` fell from 17.7 s and 24.4 s to 9.6 s and 8.2 s with this change: the
orbit certificate of their step 17T7 > 17T6 would need 2 GB, and is now refused before its roots
are lifted (17 s), not after; the step is proven by its integral value instead.

| row | group | unproven (s) | proof=True (s) | ratio | default (s) | default / unproven | proven by default |
|---|---|---:|---:|---:|---:|---:|---|
| M(23) paper-ex1.1 | 23T5 | 0.137 | 1.236 | 9.0 | 0.469 | 3.4 | no (over the budget) |
| M(23) paper-ex3.4 | 23T5 | 0.134 | 1.183 | 8.8 | 0.476 | 3.5 | no (over the budget) |
| M(23) f(x + 5) | 23T5 | 0.138 | 1.678 | 12.1 | 0.442 | 3.2 | no (over the budget) |
| M(23) Tschirnhausen y^2 + y | 23T5 | 0.139 | 2.599 | 18.7 | 0.536 | 3.9 | no (over the budget) |
| M(23) Tschirnhausen y^2 - 3y + 1 | 23T5 | 0.143 | 2.693 | 18.8 | 0.546 | 3.8 | no (over the budget) |
| 17T2 magma | 17T2 | 4.894 | 9.558 | 2.0 | 9.860 | 2.0 | yes |
| 17T2 magma | 17T2 | 2.869 | 8.170 | 2.8 | 11.121 | 3.9 | yes |
| 19T2 magma | 19T2 | 0.076 | 0.644 | 8.4 | 0.389 | 5.1 | no (over the budget) |
| 19T2 magma | 19T2 | 0.079 | 0.527 | 6.7 | 0.406 | 5.2 | no (over the budget) |
| 23T1 magma | 23T1 | 0.332 | 1.285 | 3.9 | 0.933 | 2.8 | no (over the budget) |
| 23T1 magma | 23T1 | 0.345 | 1.406 | 4.1 | 1.015 | 2.9 | no (over the budget) |
| 23T1 magma | 23T1 | 0.348 | 1.478 | 4.3 | 1.000 | 2.9 | no (over the budget) |
| 23T2 magma | 23T2 | 0.227 | 1.545 | 6.8 | 0.626 | 2.8 | no (over the budget) |
| 23T2 magma | 23T2 | 0.282 | 1.816 | 6.4 | 0.772 | 2.7 | no (over the budget) |
| x^10 - 2^2051 | 10T5 | 0.251 | 0.618 | 2.5 | 1.255 | 5.0 | yes |
| x^8 - 2^8193 | 8T8 | 0.102 | 0.385 | 3.8 | 0.659 | 6.4 | yes |
| x^12 - 3 | 12T13 | 0.019 | 0.204 | 10.6 | 0.231 | 11.9 | yes (the descent's step proofs) |
