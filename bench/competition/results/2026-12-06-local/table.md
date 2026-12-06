# Results

Times are the minimum of the runs (see README.md); ✓ passed the checks in check.py, ? could not be checked; (ref) is Sage's answer where it is the only reference.

| problem | Sagebrush | Sage |
|---|---|---|
| zmul | 42.1 ms ✓ | 0.99 ms ✓ |
| zgcd | 41.3 ms ✓ | 0.80 ms ✓ |
| zfactor.a | 984 ms ✓ | 41.1 ms ✓ |
| zfactor.b | 6.0 ms ✓ | 8.5 ms ✓ |
| zfactor.c | 54.5 ms ✓ | 5.4 ms ✓ |
| fpfactor | 1.08 s ✓ | 93.7 ms ✓ |
| fpmul | 128 ms ✓ | 11.8 ms ✓ |
| det | 25.7 ms ✓ | 7.0 ms ✓ |
| rank | 2.31 s ✓ | 280 ms ✓ |
| snf | 89.1 ms ✓ | 8.4 ms ✓ |
| lll40 | 220 ms ✓ | 84.6 ms ✓ |
| lll80 | 1.06 s ✓ | 243 ms ✓ |
| mgcd | 78.4 ms ✓ | 6.5 ms ✓ |
| mfactor | 109 ms ✓ | 47.4 ms ✓ |
| cyclic5 | 38.9 ms ✓ | 1.8 ms (ref) |
| cyclic6 | 192 ms ✓ | 89.3 ms (ref) |
| integrate | 19.3 ms ✓ | 13.8 ms ✓ |
| factorint | 819 ms ✓ | 34.6 ms ✓ |
| isprime | not supported | 2.37 s ✓ |
| classgroup | 1.54 s ✓ | 85.2 ms (ref) |
| classnum3 | 1.11 s ✓ | 392 ms (ref) |
| s2_389 | 1.46 s ✓ | 915 ms (ref) |
| unit94 | not supported | 119 ms (ref) |

## Versions

- Sagebrush: d76abe41e7fa
- Sage: SageMath 10.10

## Notes

- isprime, Sagebrush: not supported: NotImplementedError: a primality proof above 3.3e24 is not implemented: n passes BPSW, which is not a proof (call is_prime with proof=False)
- unit94, Sagebrush: not supported: AttributeError: 'NumberField_absolute' object has no attribute 'units'
