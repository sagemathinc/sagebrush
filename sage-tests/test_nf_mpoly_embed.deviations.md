# test_nf_mpoly_embed: recorded deviations from Sage 10.10

The .out file is Sage 10.10's output. These rows differ in the printed digits only, so they are not in it (`y`, `z` of the ring over the field on the left):

| Input | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| `CyclotomicField(3).gen()*y + z`, z over `QQbar`; the same for 6 | the real part prints as `-0.500000000000000?`, `0.500000000000000?` | `-0.50000000000000000?`, `0.50000000000000000?`: the same number, exactly 1/2, known in a narrower interval |
| `CyclotomicField(4).gen()*y + z`, z over `ComplexField(40)` | `(7.4435474805e-13 + 1.0000000000*I)*y + z` | `1.0000000000*I*y + z`: zeta4 is I, its real part is 0 |
