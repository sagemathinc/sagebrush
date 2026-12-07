# Integer relations and LLL: results

Seconds for the call (the whole process for fplll and flatter). Planted (P, S, E): "✓" = the planted relation is a row of the reduced basis (lindep: the returned vector); "✗ (not found)" = it is not. No relation (N): [10^x] = the max-norm height excluded by min |b_i*| (see check_relations.py); lindep: whether its vector is spurious at 2D+20 digits. "timeout" = over the cap; "skip" = not run, a case no larger in both columns and digits timed out; n/s = not supported. cols = n+1, the number of values.

Versions: Sagebrush: sagebrush; Sage (fplll): SageMath 10.10; PARI qflll: SageMath 10.10 (LLL algorithm=pari); PARI lindep(v,D): PARI 2.17.1 (SageMath 10.10)

| case | kind | cols | digits | h | Sagebrush | Sage (fplll) | PARI qflll | PARI lindep(v,D) |
|---|---|---|---|---|---|---|---|---|
| E1 | E | 6 | 20 | 2 | 0.0032 ✓ | 0.0002 ✓ | 0.0009 ✓ | 0.0007 ✓ |
| E2 | E | 6 | 30 | 3 | 0.0036 ✓ | 0.0002 ✓ | 0.0009 ✓ | 0.0007 ✓ |
| E3 | E | 11 | 30 | 1 | 0.0073 ✓ | 0.0005 ✓ | 0.0029 ✓ | 0.0024 ✓ |
| E4 | E | 11 | 60 | 3 | 0.0040 ✓ | 0.0008 ✓ | 0.0036 ✓ | 0.0030 ✓ |
| E5 | E | 11 | 100 | 5 | 0.0044 ✓ | 0.0013 ✓ | 0.0050 ✓ | 0.0042 ✓ |
| P01 | P | 11 | 100 | 6 | 0.0041 ✓ | 0.0013 ✓ | 0.0045 ✓ | 0.0037 ✓ |
| E6 | E | 21 | 100 | 2 | 0.016 ✓ | 0.0082 ✓ | 0.026 ✓ | 0.020 ✓ |
| E7 | E | 21 | 200 | 5 | 0.032 ✓ | 0.016 ✓ | 0.036 ✓ | 0.028 ✓ |
| P02 | P | 21 | 200 | 6 | 0.033 ✓ | 0.017 ✓ | 0.036 ✓ | 0.033 ✓ |
| E8 | E | 31 | 100 | 2 | 0.046 ✓ | 0.028 ✓ | 0.066 ✓ | 0.055 ✓ |
| N01 | N | 21 | 375 | 12 | 0.101 [10^16.7] | 0.031 [10^16.7] | 0.049 [10^16.7] | 0.041 (returned a vector, spurious, log10 max=17.7) |
| P03 | P | 31 | 400 | 6 | 0.248 ✓ | 0.108 ✓ | 0.145 ✓ | 0.137 ✓ |

## Sagebrush vs flatter on the ~200-column cases

(needs both Sagebrush's and flatter's results on the cases with 190 or more columns)
