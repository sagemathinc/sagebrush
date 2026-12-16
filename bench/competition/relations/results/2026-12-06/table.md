# Integer relations and LLL: results

Seconds for the call (the whole process for fplll and flatter). Planted (P, S, E): "✓" = the planted relation is a row of the reduced basis (lindep: the returned vector); "✗ (not found)" = it is not. No relation (N): [10^x] = the max-norm height excluded by min |b_i*| (see check_relations.py); lindep: whether its vector is spurious at 2D+20 digits. "timeout" = over the cap; "skip" = not run, a case no larger in both columns and digits timed out; n/s = not supported. cols = n+1, the number of values.

Versions: Sagebrush: d76abe41e7fa; Sage (fplll): SageMath 10.9; PARI qflll: SageMath 10.9 (LLL algorithm=pari); PARI lindep(v,D): PARI 2.17.3 (SageMath 10.9); fplll -a lll: fplll 5.4.5; flatter: flatter d2b8026f29b4a69e987b15d4b240f8a5053275d3; Hex: hex 7750a15d0c07 (split repos at tag v0.12.0); Alkahest: alkahest 3.15.1

| case | kind | cols | digits | h | Sagebrush | Sage (fplll) | PARI qflll | PARI lindep(v,D) | fplll -a lll | flatter | Hex | Alkahest |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| E1 | E | 6 | 20 | 2 | 0.0087 ✓ | 0.0001 ✓ | 0.0008 ✓ | 0.0007 ✓ | 0.0028 ✓ | 0.0068 ✓ | 0.0012 ✓ | 0.0005 ✓ |
| E2 | E | 6 | 30 | 3 | 0.013 ✓ | 0.0002 ✓ | 0.0009 ✓ | 0.0006 ✓ | 0.0029 ✓ | 0.0071 ✓ | 0.0021 ✓ | 0.0007 ✓ |
| E3 | E | 11 | 30 | 1 | 0.011 ✓ | 0.0005 ✓ | 0.0028 ✓ | 0.0023 ✓ | 0.0031 ✓ | 0.0092 ✓ | 0.012 ✓ | 0.0030 ✓ |
| E4 | E | 11 | 60 | 3 | 0.0077 ✓ | 0.0009 ✓ | 0.0035 ✓ | 0.0029 ✓ | 0.0034 ✓ | 0.011 ✓ | 0.025 ✓ | 0.0055 ✓ |
| E5 | E | 11 | 100 | 5 | 0.013 ✓ | 0.0013 ✓ | 0.0048 ✓ | 0.0041 ✓ | 0.0041 ✓ | 0.016 ✓ | 0.045 ✓ | 0.0091 ✓ |
| P01 | P | 11 | 100 | 6 | 0.010 ✓ | 0.0014 ✓ | 0.0044 ✓ | 0.0035 ✓ | 0.0040 ✓ | 0.015 ✓ | 0.046 ✓ | 0.0097 ✓ |
| E6 | E | 21 | 100 | 2 | 0.027 ✓ | 0.0084 ✓ | 0.025 ✓ | 0.019 ✓ | 0.011 ✓ | 0.033 ✓ | 0.368 ✓ | 0.080 ✓ |
| E7 | E | 21 | 200 | 5 | 0.042 ✓ | 0.017 ✓ | 0.035 ✓ | 0.027 ✓ | 0.019 ✓ | 0.051 ✓ | 0.953 ✓ | 0.117 ✓ |
| P02 | P | 21 | 200 | 6 | 0.042 ✓ | 0.016 ✓ | 0.035 ✓ | 0.032 ✓ | 0.019 ✓ | 0.050 ✓ | 0.953 ✓ | 0.165 ✓ |
| E8 | E | 31 | 100 | 2 | 0.068 ✓ | 0.028 ✓ | 0.062 ✓ | 0.053 ✓ | 0.030 ✓ | 0.069 ✓ | 1.25 ✓ | 0.257 ✓ |
| N01 | N | 21 | 375 | 12 | 0.108 [10^16.7] | 0.033 [10^16.7] | 0.047 [10^16.7] | 0.040 (returned a vector, spurious, log10 max=17.7) | 0.035 [10^16.7] | 0.078 [10^16.7] | 2.71 [10^16.7] | 0.236 [10^16.7] |
| P03 | P | 31 | 400 | 6 | 0.271 ✓ | 0.112 ✓ | 0.142 ✓ | 0.132 ✓ | 0.111 ✓ | 0.160 ✓ | 9.79 ✓ | 1.08 ✓ |
| N02 | N | 46 | 375 | 6 | 0.626 [10^6.5] | 0.391 [10^6.5] | 0.483 [10^6.4] | 0.379 (returned a vector, spurious, log10 max=8.2) | 0.371 [10^6.5] | 0.417 [10^6.4] | n/s | 3.39 [10^6.4] |
| P04 | P | 46 | 375 | 3 | 0.620 ✓ | 0.387 ✓ | 0.549 ✓ | 0.430 ✓ | 0.363 ✓ | 0.433 ✓ | n/s | 3.29 ✓ |
| P05 | P | 41 | 500 | 6 | 0.711 ✓ | 0.361 ✓ | 0.387 ✓ | 0.345 ✓ | 0.338 ✓ | 0.355 ✓ | n/s | 3.25 ✓ |
| P06 | P | 61 | 500 | 6 | 2.02 ✓ | 1.31 ✓ | 1.32 ✓ | 1.25 ✓ | 1.23 ✓ | 0.964 ✓ | n/s | 10.9 ✓ |
| S01 | S | 61 | 500 | 6 | 2.02 ✓ | 1.3 ✓ | 1.38 ✓ | 1.05 ✓ | 1.22 ✓ | 0.984 ✓ | n/s | 10.8 ✓ |
| N04 | N | 24 | 3750 | 100 | 7.1 [10^155.0] | 0.582 [10^155.0] | 0.653 [10^155.1] | 0.447 (returned a vector, spurious, log10 max=156.0) | 0.563 [10^155.0] | 0.689 [10^155.1] | n/s | 9.63 [10^155.0] |
| N03 | N | 70 | 500 | 3 | 2.91 [10^5.0] | 2.06 [10^5.0] | 2.13 [10^5.0] | 1.78 (returned a vector, spurious, log10 max=7.3) | 1.91 [10^5.0] | 1.47 [10^5.1] | n/s | 16.8 [10^5.0] |
| P07 | P | 61 | 750 | 6 | 4.02 ✓ | 1.99 ✓ | 1.73 ✓ | 1.41 ✓ | 1.87 ✓ | 1.36 ✓ | n/s | 17.1 ✓ |
| P08 | P | 61 | 1500 | 6 | 17.6 ✓ | 4.13 ✓ | 3.07 ✓ | 2.25 ✓ | 3.9 ✓ | 2.33 ✓ | n/s | 42 ✓ |
| N05 | N | 126 | 375 | 2 | 17.4 [10^0.1] | 8.87 [10^0.1] | 12.6 [10^0.1] | 9.9 (returned a vector, spurious, log10 max=3.5) | 8.3 [10^0.1] | 8.27 [10^0.2] | n/s | 78 [10^0.1] |
| P09 | P | 77 | 1500 | 6 | 36.7 ✓ | 9.03 ✓ | 7.63 ✓ | 5.84 ✓ | 8.7 ✓ | 4.34 ✓ | n/s | 87.2 ✓ |
| P10 | P | 101 | 2500 | 6 | n/s | 39.1 ✓ | 23.8 ✓ | 16.1 ✓ | 36.9 ✓ | 14.8 ✓ | n/s | 423 ✓ |
| P11 | P | 101 | 2500 | 9 | n/s | 38.6 ✓ | 26.3 ✓ | 16.1 ✓ | 37.1 ✓ | 15 ✓ | n/s | 426 ✓ |
| P12 | P | 151 | 2500 | 6 | n/s | 160 ✓ | 89.3 ✓ | 62.1 ✓ | 146 ✓ | 47.2 ✓ | n/s | timeout |
| P13 | P | 198 | 2050 | 7 | n/s | 330 ✓ | 483 ✓ | 125 ✓ | 309 ✓ | 87.6 ✓ | n/s | timeout |
| P14 | P | 201 | 2500 | 6 | n/s | 449 ✓ | 198 ✓ | 148 ✓ | 435 ✓ | 126 ✓ | n/s | skip |
| P15 | P | 201 | 2500 | 9 | n/s | 454 ✓ | 197 ✓ | 148 ✓ | 449 ✓ | 124 ✓ | n/s | skip |
| S02 | S | 201 | 2500 | 9 | n/s | 452 ✓ | 229 ✓ | 148 ✓ | 440 ✓ | 123 ✓ | n/s | skip |
| N06 | N | 197 | 2900 | 10 | n/s | 511 [10^10.9] | 241 [10^11.0] | 163 (returned a vector, spurious, log10 max=15.9) | 488 [10^10.9] | 121 [10^11.2] | n/s | skip |
| P16 | P | 201 | 5000 | 9 | n/s | 1140 ✓ | 376 ✓ | 257 ✓ | 1058 ✓ | 220 ✓ | n/s | skip |
| P17 | P | 301 | 5000 | 6 | n/s | timeout | n/s | error | timeout | 735 ✓ | n/s | skip |

## Sagebrush vs flatter on the ~200-column cases

| case | cols | digits | Sagebrush | flatter | Sagebrush / flatter |
|---|---|---|---|---|---|
| P13 | 198 | 2050 | n/s | 87.6 ✓ | - |
| P14 | 201 | 2500 | n/s | 126 ✓ | - |
| P15 | 201 | 2500 | n/s | 124 ✓ | - |
| S02 | 201 | 2500 | n/s | 123 ✓ | - |
| N06 | 197 | 2900 | n/s | 121 [10^11.2] | - |
| P16 | 201 | 5000 | n/s | 220 ✓ | - |
| P17 | 301 | 5000 | n/s | 735 ✓ | - |

For reference, the public issue reports flatter at 117 s on its real 196-column, 2900-digit case (R02, not reproduced here), where every PSLQ engine exceeded 1800 s.

## Notes (errors and refusals, as the engines reported them)

- Sagebrush, P10: ValueError: LLL: resource limit exceeded (memory in admission: 2430228664 > 1775958620; the limit, 1797721292 bytes, is this reduction's share of the memory observed free); not reduced
- Sagebrush, P11: ValueError: LLL: resource limit exceeded (memory in admission: 2431566888 > 1775958620; the limit, 1797721292 bytes, is this reduction's share of the memory observed free); not reduced
- Sagebrush, P12: ValueError: LLL: resource limit exceeded (memory in admission: 7893989832 > 1749239420; the limit, 1797721292 bytes, is this reduction's share of the memory observed free); not reduced
- Sagebrush, P13: ValueError: LLL: resource limit exceeded (memory in admission: 14531026080 > 1728994700; the limit, 1797721292 bytes, is this reduction's share of the memory observed free); not reduced
- Sagebrush, P14: ValueError: LLL: resource limit exceeded (memory in admission: 18401977672 > 1711960220; the limit, 1797721292 bytes, is this reduction's share of the memory observed free); not reduced
- Sagebrush, P15: ValueError: LLL: resource limit exceeded (memory in admission: 18393790200 > 1711960220; the limit, 1797721292 bytes, is this reduction's share of the memory observed free); not reduced
- Sagebrush, S02: ValueError: LLL: resource limit exceeded (memory in admission: 18396087368 > 1711960220; the limit, 1797721292 bytes, is this reduction's share of the memory observed free); not reduced
- Sagebrush, N06: ValueError: LLL: resource limit exceeded (memory in admission: 20009966504 > 1702225148; the limit, 1797721292 bytes, is this reduction's share of the memory observed free); not reduced
- Sagebrush, P16: ValueError: LLL: resource limit exceeded (memory in admission: 36193559928 > 1627508060; the limit, 1797721292 bytes, is this reduction's share of the memory observed free); not reduced
- Sagebrush, P17: ValueError: LLL: resource limit exceeded (memory in admission: 120104229784 > 1416645660; the limit, 1797721292 bytes, is this reduction's share of the memory observed free); not reduced
- PARI qflll, P17: PariError: the PARI stack overflows (current size: 1073741824; maximum size: 1073741824)
You can use pari.allocatemem() to change the stack size and try again
- PARI lindep(v,D), P17: PariError: the PARI stack overflows (current size: 1073741824; maximum size: 1073741824)
You can use pari.allocatemem() to change the stack size and try again
- Hex, N02, P04, P05, P06, S01, N04, N03, P07, P08, N05, P09, P10, P11, P12, P13, P14, P15, S02, N06, P16, P17: this driver is compiled for 40x41 and 80x81 (and 6x7, 11x12, 21x22, 31x32)
