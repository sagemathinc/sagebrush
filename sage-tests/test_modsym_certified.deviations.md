# test_modsym_certified: recorded deviations from Sage 10.10

Lines 1-32 and 35-47 of test_modsym_certified.out are Sage 10.10's output. Lines 33-34 are Sagebrush's, and each row prints its own check alongside ([design/sage-deviations.md](../design/sage-deviations.md#modular-symbols-boundary-rank-and-zero-cuspidal-spaces)).

- Line 33 (`fresh boundary rank`): Sage 10.10 prints `[(0, 2), (0, 4), (0, 12)]`; Sagebrush prints `[(2, 2), (4, 4), (12, 12)]`. Proof: in weight 2 with sign 0 the boundary space has one generator for each cusp, and Gamma0(11), Gamma0(33) and Gamma0(36) have 2, 4 and 12 cusps (the second entry). Sage 10.10 reports these ranks too, but only after a cuspidal computation in the same parent.
- Line 34 (`zero cuspidal`): Sage 10.10 raises TypeError; Sagebrush prints `[([], (0, 0), 0), ([], (0, 0), 0)]`. Proof: S_2(Gamma0(10)) and S_4(Gamma0(4)) are zero (the third entry, `CuspForms(N, k).dimension()`). The basis of the zero space is empty, and the dual Hecke operator on it is the 0 x 0 matrix. Sage 10.10 already returns `[]` at signs 1 and -1.
