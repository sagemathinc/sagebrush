# test_modsym_characters: recorded deviations from Sage 10.10

Every other line of test_modsym_characters.out is Sage 10.10's output.

- Line 20 (`empty`): the q-expansion basis of the zero cuspidal subspace of `ModularSymbols(Gamma1(8))` at sign 0. Sage 10.10 raises TypeError at sign 0 but returns `[]` at signs 1 and -1 (line 21). Sagebrush returns `[]` at every sign: S_2(Gamma1(8)) is zero, so the empty list is its basis ([design/sage-deviations.md](../design/sage-deviations.md#modular-symbols-boundary-rank-and-zero-cuspidal-spaces)).
