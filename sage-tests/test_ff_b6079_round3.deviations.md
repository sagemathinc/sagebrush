# test_ff_b6079_round3: deviations from Sage 10.10

Lines of `test_ff_b6079_round3.out` that are Sagebrush's; every other line is Sage's.

The generator of `GF(7, modulus='primitive')` is 3, and a homomorphism takes it to 3, however the homomorphism was made (`design/sage-deviations.md`, "Finite fields: exponents in a string, and the map from Python's int"). In Sage the coercion into another field prints `3 |--> 1` and has `im_gens() == [1]`, though it takes 3 to 3, and it is unequal to the same map given by the image of the generator.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 221 | `G.hom(K) => Ring morphism: \|   From: Finite Field of size 7 \|   To:   Finite Field in a of size 7^2 \|   Defn: 3 \|--> 1` | `G.hom(K) => Ring morphism: \|   From: Finite Field of size 7 \|   To:   Finite Field in a of size 7^2 \|   Defn: 3 \|--> 3` |
| 222 | `K.coerce_map_from(G) => Ring morphism: \|   From: Finite Field of size 7 \|   To:   Finite Field in a of size 7^2 \|   Defn: 3 \|--> 1` | `K.coerce_map_from(G) => Ring morphism: \|   From: Finite Field of size 7 \|   To:   Finite Field in a of size 7^2 \|   Defn: 3 \|--> 3` |
| 223 | `G.hom(K).im_gens() => [1]` | `G.hom(K).im_gens() => [3]` |
| 225 | `(G.hom(K) == G.hom([3],K), G.hom([3],K) == G.hom(K), G.hom(K) != G.hom([3],K)) => (False, False, True)` | `(G.hom(K) == G.hom([3],K), G.hom([3],K) == G.hom(K), G.hom(K) != G.hom([3],K)) => (True, True, False)` |
| 226 | `len(set([G.hom(K), G.hom([3],K), K.coerce_map_from(G), Hom(G,K)[0]])) => 2` | `len(set([G.hom(K), G.hom([3],K), K.coerce_map_from(G), Hom(G,K)[0]])) => 1` |
| 227 | `(GG.coerce_map_from(G) == G.hom([3],GG), G.hom([3],GG) == GG.coerce_map_from(G)) => (False, False)` | `(GG.coerce_map_from(G) == G.hom([3],GG), G.hom([3],GG) == GG.coerce_map_from(G)) => (True, True)` |
