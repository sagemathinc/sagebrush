# test_modforms_corrected: recorded deviations from Sage 10.10

Run on December 22, 2026 with Sage 10.10 as a black box. `test_modforms_corrected.out` is Sagebrush's output; the ruling is
"be better than Sage" where Sage is provably wrong. See "Modular forms" in `design/sage-deviations.md` for the checks.

- Lines 1-2 (one-shot iterators): Sage prints `[] False`. The values of the list `[3, 1, 2]` are `[-1, 1, -2]` in both systems.
- Lines 3-7 (`victor_miller_basis(k, prec, cusp_only=True)`): Sage prints one row too many, so each check is `False`:
  `[1 + O(q^4)]`, `[0, O(q^1)]`, `[0, O(q^1), O(q^1)]`, `[0, q + O(q^2), O(q^2)]`, `[0, q + O(q^2), O(q^2), O(q^2)]`.
- Lines 8-11 (`eta_poly_relations`): Sage raises TypeError. Sage's own q-expansions satisfy the four relations to `O(q^398)` or better.
