# test_ec_rank_ord: recorded deviations from Sage 10.10
test_ec_rank_ord.out is Sage 10.10's output. Every line in it is Sage's, verbatim. One curve was left out of the rows; its difference is recorded here and pinned by a `# sagebrush only` doctest in `EllipticCurve_rational_field.rank_bounds`.
- 960d1, `rank_bounds()`: Sage gives (0, 2), and Sagebrush gives (0, 0). Both are correct bounds, and the rank is 0 in both. 960d1 has a rational point of order 2, and Sha[2] has order 4.
  - Sage's full 2-descent counts Sha[2], so its upper bound is 2.
  - Sagebrush's descent for curves with a point of order 2 goes via 2-isogeny, which is weaker than a full 2-descent. There, a certified analytic rank 0 or 1 gives the bounds instead. That keeps curves such as y^2 = x^3 - 33^2 x at Sage's (0, 0), where the 2-isogeny descent alone gives (0, 2).
  - Follow-up: a full 2-Selmer computation for curves with a point of order 2 would make both match.
