# test_ff_b6079_round2: deviations from Sage 10.10

Lines of `test_ff_b6079_round2.out` that are Sagebrush's; every other line is Sage's.

The generator of `GF(7, modulus='primitive')` is 3, and a homomorphism takes it to 3, however the homomorphism was made (`design/sage-deviations.md`, "Finite fields: exponents in a string, and the map from Python's int"). In Sage the coercion into another field prints `3 |--> 1` and has `im_gens() == [1]`, though it takes 3 to 3, and it is unequal to the same map given by the image of the generator.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 38 | `G.hom(GF(49,'b')) => Ring morphism: \|   From: Finite Field of size 7 \|   To:   Finite Field in b of size 7^2 \|   Defn: 3 \|--> 1` | `G.hom(GF(49,'b')) => Ring morphism: \|   From: Finite Field of size 7 \|   To:   Finite Field in b of size 7^2 \|   Defn: 3 \|--> 3` |
