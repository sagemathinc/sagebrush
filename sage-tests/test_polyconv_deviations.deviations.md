# test_polyconv_deviations: recorded deviations from Sage 10.10
Every line of test_polyconv_deviations.out is Sagebrush's output. Sage 10.10 raises TypeError for each of the first twelve.
- The fields are `QQ[sqrt(-2)]`, `QQ[sqrt(-6)]` and `QQ[sqrt(-3)]`, their generator is `a`, and the expressions are `I*sqrt(d)*w`, `2*I*sqrt(d)*w` and `w^2 - 3*I*sqrt(d)*w + 1` for `d` = 2, 6 and 3, converted to polynomials in `w`. The last line for each field compares the first one with `a*w`.
- `I*sqrt(d)` is `sqrt(-d)`, the generator `a`, so `a*w` is the right value. Sage has it too for the number alone, `K(I*sqrt(2))` is `a`, and in a sum, `w + I*sqrt(2)` is `w + a`; and it converts `sqrt(-2)*w` to `a*w`.
- In Sagebrush `sqrt(-2)*w` and `I*sqrt(2)*w` are one expression, so both are converted.
- The last three lines are factors over RDF. Each root is the double nearest to the exact one, as in test_element_order_deviations. Sage 10.10 prints `(t - 13.08276253029822) * (t - 0.9172374697017802)`, `(t - 3.0000000000000004) * (t - 1.9999999999999998)` and `(t - 1.9999999999999996) * (t + 2.0000000000000004)`; the exact root of the first is 0.917237469701780...
