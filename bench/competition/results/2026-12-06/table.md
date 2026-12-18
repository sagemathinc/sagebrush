# Results

Times are the minimum of the runs (see README.md); ✓ passed the checks in check.py, ? could not be checked; (ref) is Sage's answer where it is the only reference.

| problem | Sagebrush | Hex | Symplex | Alkahest | Sage | fplll |
|---|---|---|---|---|---|---|
| zmul | 23.4 ms ✓ | 4.7 ms ✓ | 73.7 ms ✓ | 0.94 ms ✓ | 0.86 ms ✓ | - |
| zgcd | 15.6 ms ✓ | timeout | 5.4 ms ✓ | 0.72 ms ✓ | 0.89 ms ✓ | - |
| zfactor.a | 199 ms ✓ | 201 ms ✓ | 115 ms ✓ | 5.2 ms ✓ | 9.7 ms ✓ | - |
| zfactor.b | 5.6 ms ✓ | 238 ms ✓ | 221 ms ✓ | 0.03 ms ✓ | 3.6 ms ✓ | - |
| zfactor.c | 27.2 ms ✓ | 10.5 ms ✓ | 89.8 ms ✓ | 2.2 ms ✓ | 2.4 ms ✓ | - |
| fpfactor | 682 ms ✓ | timeout | 2.92 s ✓ | 36.7 ms ✓ | 40.2 ms ✓ | - |
| fpmul | 50.7 ms ✓ | 818 ms ✓ | 1.19 s ✓ | not supported | 5.0 ms ✓ | - |
| det | 29.3 ms ✓ | 136 ms ✓ | 66.9 ms ✓ | 5.5 ms ✓ | 4.1 ms ✓ | - |
| rank | 885 ms ✓ | 70.26 s ✓ | 2.99 s ✓ | 253 ms ✓ | 201 ms ✓ | - |
| snf | 25.1 ms ✓ | not supported | 34.6 ms ✓ | not supported | 8.9 ms ✓ | - |
| lll40 | 83.7 ms ✓ | 1.41 s ✓ | 17.73 s ✓ | 329 ms ✓ | 37.9 ms ✓ | 38.3 ms ✓ |
| lll80 | 348 ms ✓ | 8.46 s ✓ | 63.99 s ✓ | 2.94 s ✓ | 199 ms ✓ | 224 ms ✓ |
| mgcd | 55.2 ms ✓ | not supported | 4.1 ms ✓ | 3.6 ms ✓ | 3.7 ms ✓ | - |
| mfactor | 68.7 ms ✓ | not supported | 2.09 s ✓ | 3.4 ms ✓ | 5.1 ms ✓ | - |
| cyclic5 | 24.3 ms ✓ | not supported | 24.8 ms ✓ | 2.3 ms ✓ | 1.5 ms ✓ | - |
| cyclic6 | 147 ms ✓ | not supported | not supported | 16.7 ms ✓ | 74.5 ms ✓ | - |
| integrate | 18.4 ms ✓ | not supported | 5.7 ms ✓ | 4.0 ms ✓ | 4.8 ms ✓ | - |
| factorint | 366 ms ✓ | not supported | 11.83 s ✓ | 30.8 ms ✓ | 23.4 ms ✓ | - |
| isprime | not supported | timeout | not supported | 1.82 s ✓ | 1.58 s ✓ | - |
| classgroup | 127 ms ✓ | not supported | not supported | not supported | 24.3 ms ✓ | - |
| classnum3 | 489 ms ✓ | not supported | not supported | not supported | 29.2 ms ✓ | - |
| s2_389 | 510 ms ✓ | not supported | not supported | not supported | 371 ms ✓ | - |
| unit94 | not supported | not supported | not supported | not supported | 7.2 ms ✓ | - |

## Versions

- Sagebrush: d76abe41e7fa
- Hex: hex 7750a15d0c07 (split repos at tag v0.12.0)
- Symplex: symplex 0.60.1 (e70d9464f417)
- Alkahest: alkahest 3.15.1
- Sage: SageMath 10.9
- fplll: fplll 5.4.5

## Notes

- zgcd, Hex: timeout: killed by the per-problem time limit
- fpfactor, Hex: timeout: killed by the per-problem time limit
- fpmul, Alkahest: not supported: no GF(p)[x] type with arithmetic in the Python API
- snf, Hex: not supported: no such function in hex (see the capability notes in README.md)
- snf, Alkahest: not supported: Smith normal form is in the Rust crate only (no Python binding)
- mgcd, Hex: not supported: no such function in hex (see the capability notes in README.md)
- mfactor, Hex: not supported: no such function in hex (see the capability notes in README.md)
- cyclic5, Hex: not supported: no such function in hex (see the capability notes in README.md)
- cyclic6, Hex: not supported: no such function in hex (see the capability notes in README.md)
- cyclic6, Symplex: not supported: refused: groebner_basis could not be computed: the Gröbner basis computation exceeded its work budget
- integrate, Hex: not supported: no such function in hex (see the capability notes in README.md)
- factorint, Hex: not supported: no such function in hex (see the capability notes in README.md)
- isprime, Sagebrush: not supported: NotImplementedError: a primality proof above 3.3e24 is not implemented: n passes BPSW, which is not a proof (call is_prime with proof=False)
- isprime, Hex: timeout: killed by the per-problem time limit
- isprime, Symplex: not supported: isprime is BPSW (no proof); it said Some(true) in 0.0039 s
- classgroup, Hex: not supported: no such function in hex (see the capability notes in README.md)
- classgroup, Symplex: not supported: no such function in symplex (see the capability notes in README.md)
- classgroup, Alkahest: not supported: class groups only through the optional PARI bridge (not Alkahest's own)
- classnum3, Hex: not supported: no such function in hex (see the capability notes in README.md)
- classnum3, Symplex: not supported: no such function in symplex (see the capability notes in README.md)
- classnum3, Alkahest: not supported: class groups only through the optional PARI bridge (not Alkahest's own)
- s2_389, Hex: not supported: no such function in hex (see the capability notes in README.md)
- s2_389, Symplex: not supported: no such function in symplex (see the capability notes in README.md)
- s2_389, Alkahest: not supported: modular forms only through the optional PARI bridge (not Alkahest's own)
- unit94, Sagebrush: not supported: AttributeError: 'NumberField_absolute' object has no attribute 'units'
- unit94, Hex: not supported: no such function in hex (see the capability notes in README.md)
- unit94, Symplex: not supported: no such function in symplex (see the capability notes in README.md)
- unit94, Alkahest: not supported: unit groups only through the optional PARI bridge (not Alkahest's own)
