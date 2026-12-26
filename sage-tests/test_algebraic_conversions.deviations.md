# test_algebraic_conversions: deviations from Sage 10.10

Lines 186, 188 and 190 of `test_algebraic_conversions.out` (`sqrt(2)`, over CC, CDF and ComplexField(100)) are Sagebrush's, and so
is line 91, `K(L(a))` (`test_nf_review2.deviations.md`); every other line is Sage 10.10's. Each of the three compares the constant polynomial `sqrt(2)` over QQbar with the one of the floating
$\sqrt2$, and the same times $i$: Sage has `(False, False)`, Sagebrush `(True, True)`. An irrational algebraic number equals a floating number when
that is its correct rounding (`test_b104_p1.deviations.md`), and `R(2).sqrt()` is the correctly rounded $\sqrt2$. Sage compares
with a rounding of its own, one unit lower in the last digit.
