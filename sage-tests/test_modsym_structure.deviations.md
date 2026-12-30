# test_modsym_structure: recorded deviations from Sage 10.10

Every other line of test_modsym_structure.out is Sage 10.10's output. On these lines Sagebrush gives the provably right value and Sage 10.10 does not ([design/sage-deviations.md](../design/sage-deviations.md#modular-symbols-boundary-rank-and-zero-cuspidal-spaces)).

- Lines 1-2, 4, 6, 8-9, 152 and 196-215: the rank of `boundary_space()`. Sage 10.10 counts only the cusps found by an earlier computation in the same parent, so it reports 0 for a fresh space and the full rank later. Sagebrush always reports the full rank, the value Sage reaches after the cusp computation (for example 4 for Gamma0(33), which has 4 cusps, in weight 2 with sign 0). Line 210 (`rank empty old dual`) changes for the zero-module reason below as well.
- Line 50 (`zero dual`) and line 210: `dual_hecke_matrix` of a zero subspace. Sage 10.10 raises TypeError in a fresh space. Sagebrush returns the 0 x 0 matrix: the dual of the zero module is zero, and every linear map on it has the empty matrix.
- Lines 24-28 (`mixed dual`, `unresolved dual`): Sage 10.10 raises RuntimeError. Each subspace is the whole part of the space at its Hecke eigenvalues, so it has a Hecke complement and an embedded dual. `check_duals` in `engine/py/test_modular_forms.py` checks that the dual pairs perfectly with the subspace and that the action is the transpose.
