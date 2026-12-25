# test_element_order_deviations: recorded deviations from Sage 10.10
Every line is Sagebrush's output. In each comparison the six numbers are `==`, `!=`, `<`, `<=`, `>`, `>=`, first one way round, then the other.
- Comparisons with a NaN in either part of a complex number, also as a coefficient of a polynomial: only `!=` is true, as IEEE 754 (clause 5.11) says. Sage 10.10 gives both `CC(0) < a` and `a < CC(0)` for `a = CC(RR("NaN"))`.
- `AA(1/3) == RR(1/3)` and `QQbar(1/3) == CC(1/3)`: true here, false in Sage. The exact number is rounded once to the float's precision and then compared; this is also what makes `AA(1) + 2^-80 == RR(1)` true in both.
- `r` beside `r + 2^-n` for an exact algebraic `r`: the smaller number always comes first. One run of Sage 10.10 gave false for both `<` and `>` with n = 200, another gave the strict order.
- `t < t + 1` over Qp(3), elements of a number field without a real embedding, factors in several variables over a finite field, polynomials over SR beside others, numbers outside the other type's range of exponents, and splitting over RR, CC and AA: refused here, as no public source or printed answer settles them.
- The other lines, comparisons with an object of the user's own class, are the reflected method's answer, as Python's data model says.
