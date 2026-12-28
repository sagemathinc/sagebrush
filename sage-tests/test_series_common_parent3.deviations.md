# test_series_common_parent3: recorded deviations from Sage 10.10

592 of the 1,210 lines. 590 of them are compositions `f(g)` with `f` or `g` over ZZ or Zmod(m) and the other over a residue ring of it, or comparisons of such a value with 0. The other lines are Sage's output.

Sagebrush takes both series to the common ring first (design/sage-deviations.md, "A series at a series over a ring that maps to its coefficients", with the proof). Sage 10.10 cuts the argument at a precision that it computes from the valuation before the reduction, and so states a lower precision than is known: `x^2 + O(x^4)` over GF(2) at `2*y + y^2` is `y^4 + O(y^5)` in Sage and `y^4 + O(y^8)` here, the value at `y^2`.

- 586 lines: Sagebrush's precision is higher, and each of Sage's known coefficients is the same here (every line was compared).
- `x^-1` over GF(4) at a series over Zmod(4) that is 0 in GF(4): ZeroDivisionError; Sage raises a ValueError.
- 3 lines print a value and two comparisons with 0. Two of them change from True to False, as `O(y^6)` is `y^6 + O(y^12)` here, which isn't 0.

The values were also checked without Sage: 600 random compositions over Zmod(4), Zmod(5), Zmod(8), Zmod(9) and Zmod(12), each against exact polynomials with random terms beyond the stated precisions, agree up to the precision that Sagebrush states.

The other two lines are `F==AA` (Sage: False) and `Laurent F+AA` (Sage: TypeError), a series over `Frac(QQ['a'])` beside one over AA: Sagebrush finds the ring over `Frac(AA['a'])`, so they are `True` and `2*x` (design/sage-deviations.md, "Series over fraction fields beside other rings").
