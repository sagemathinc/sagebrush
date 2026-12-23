# test_numeric_coercion: where Sagebrush differs from Sage 10.10

A number of SR and an algebraic number have the value and the printed form that Sage has: `SR(2) + AA(5).sqrt()` is
`4.236067977499789?`.

- Sage's symbolic ring holds an irrational algebraic number, so the parent of that sum is SR there. Sagebrush's
  symbolic ring does not hold one, and the parent is AA or QQbar. A rational or Gaussian result is in SR, as in Sage,
  and so is a sum with `sqrt(2)`, `pi` or `x`.
- An algebraic number that has no exact expression here, such as `AA(2)^(1/3)`, beside an algebraic expression that is
  no plain number, such as `sqrt(2)`, gives an element of AA or QQbar: `sqrt(2) + AA(2)^(1/3)` is
  `2.674134612267968?`. In Sage it is `sqrt(2) + 1.259921049894873?` in SR. Beside `pi` or `x` it is refused.
- `AA(5).sqrt()*SR(I)` is a TypeError in Sage, which has no common ring for its field Q(I) and AA; here it is
  `2.236067977499790?*I`, as `AA(5).sqrt()*QQbar(I)` is in both.
- `SR(RDF(2))/AA(5).sqrt()` is `0.894427190999916` in Sage and `0.8944271909999159` here, the double nearest to
  $2/\sqrt{5} = 0.89442719099991587856...$
