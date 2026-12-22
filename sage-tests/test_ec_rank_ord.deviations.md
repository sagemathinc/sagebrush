# test_ec_rank_ord: recorded deviations from Sage 10.10
test_ec_rank_ord.out is Sage 10.10's output. Every line in it is Sage's, verbatim. One curve was left out of the rows; its difference is recorded here and pinned by a `# sagebrush only` doctest in `EllipticCurve_rational_field.rank_bounds`.
- 960d1, `rank_bounds()`: Sage gives (0, 2), and Sagebrush gives (0, 0). Both are correct bounds, and the rank is 0 in both. 960d1 has a rational point of order 2, and Sha[2] has order 4.
  - Sage's full 2-descent counts Sha[2], so its upper bound is 2.
  - Sagebrush's descent for curves with a point of order 2 goes via 2-isogeny, which is weaker than a full 2-descent. There, a certified analytic rank 0 or 1 gives the bounds instead. That keeps curves such as y^2 = x^3 - 33^2 x at Sage's (0, 0), where the 2-isogeny descent alone gives (0, 2).
  - Follow-up: a full 2-Selmer computation for curves with a point of order 2 would make both match (backlog issue #20893).
- y^2 = x^3 - 313^2 x, `rank_bounds()`: Sage gives (2, 2), and Sagebrush gives (1, 2). Both are correct bounds. The row
  in the test prints only `rank(proof=True)`, which is 2 in both, because parity narrows (1, 2) to 2.
  `rank_bounds()` gives the descent's own bounds and does not apply parity. Same cause and follow-up as above (#20893).
- 571a1, `rank_bounds()`: Sage gives (0, 2), and Sagebrush gives (0, 0). The rank is 0 in both. The row leaves out `rank_bounds()` for 571a1, and a `# sagebrush only` doctest in `EllipticCurve_rational_field.rank_bounds` pins the value.
  - Sha(571a1)[2] has order 4, so the 2-Selmer group has dimension 2, and Sage's bound stops at 2.
  - Sagebrush also runs 4-descent above each 2-covering. The certificate is the 2-coverings y^2 = g(x) with g = -3x^4 + 4x^3 + 104x^2 - 68x - 916, -7x^4 + 12x^3 + 98x^2 - 88x - 379 and -11x^4 + 20x^3 + 92x^2 - 92x - 232. Each is everywhere locally soluble, and none has an everywhere locally soluble 4-covering above it. The class groups are certified, under GRH, which project policy counts as proven.
  - The image of the 4-Selmer group in the 2-Selmer group is the kernel of the Cassels pairing. That pairing is alternating, so a class outside the kernel lowers the dimension by 2. This gives rank <= 0.
  - Magma's `FourDescent` also finds no 4-covering above the first of these quartics.
