# test_ff_moduli_maps: recorded deviations from Sage 10.10

test_ff_moduli_maps.out is SageMath 10.10's output (the project's oracle), verbatim. These inputs are not in the .sage file, because Sagebrush's answer differs on purpose. They are pinned in test/sage-ff-deviations.test.ts.

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `GF(4,'a').gen().frobenius(1/2)` | `a` | TypeError | x -> x^(p^k) is defined for an integer k; Sage truncates 1/2 to 0. `frobenius_endomorphism(1/2)` is a TypeError in Sage too. |
| `GF(4,'a').gen().frobenius(1.5)` | `a + 1` | TypeError | The same, with 1.5 truncated to 1. |
| `GF(5, impl='givaro') == GF(5)` | False | True | Sagebrush has one implementation of each field, so they are the same object. |
| `GF(4, 'a')([1, 1, 1])` | ValueError | 0 | A coefficient list is read as a polynomial in a, reduced by the modulus: 1 + a + a^2 = 0. |
| `GF(25).coerce_map_from(F)` for `F = GF(5, modulus=[1,1])`, as printed | `Defn: 4 \|--> 1` | `Defn: 4 \|--> 4` | F's generator is 4 and the map sends 4 to 4 (Sage's map does too; only its printed definition is wrong). |
| `GF(5, prefix='w') is GF(5)` | False | True | A prime field has no variable to name. |
| `GF(81,'c',modulus=[1,1,1,1,1]).subfield(2)` | a random irreducible modulus | the Conway polynomial | The generator's power that generates GF(9) for a primitive generator lies in GF(3) here, since the generator has order 5. Sage then picks the subfield's modulus at random, a different one in each session. |

`GF(q, modulus='primitive')` uses the Conway polynomial, which is primitive. Sage picks a random primitive polynomial, so only `modulus().is_primitive()` is compared.
