# test_nth_root: where our answer differs from Sage 10.10

25 of the 945 printed answers. The numbers in brackets are the OPEN points of SPEC.md. `->` ours, `Sage:` Sage's.
Errors printed as `...` in the test differ, or may differ, in their text only.

- **D1** A constant of ZZ[x] to a power: `R(2)^(1/2)` -> `not a 2nd power`; Sage: `2 is not a 2nd power`. Same type. The text comes from our `Polynomial.__pow__`, which isn't part of the package; `R(2).nth_root(2)` has Sage's text.
- **D2** (14) n that is an integer of another type: ZZ[x] `((x+1)^2).nth_root(2.0)` -> `x + 1`, ZZ[x,y] `((x+y)^2).nth_root(4/2)` -> `x + y`; Sage: TypeError. Nothing is gained by refusing them.
- **D3** Printing only: QQbar[x] `((x-QQbar(2).sqrt())^2).nth_root(2)` -> `-1.000000000000000?*x + 1.414213562373095?`; Sage: `-x + 1.414213562373095?`. Our QQbar doesn't recognise this coefficient as -1 when it prints.
- **D4** (8) p divides n, several variables over GF(p): GF(3) `((a*x-y)^3).nth_root(3)` -> `-x - y`; Sage: AttributeError (6 lines, GF(3) and GF(5)). The root exists and is unique up to the rule for the lowest coefficient.
- **D5** Printing only: QQ[t][x,y] `((x-t)^2).nth_root(2)` -> `-1*x + t`; Sage: `-x + t`. Our nested rings print every such polynomial this way.
- **D6** (9) RR[x,y] `((x-y)^2).nth_root(2)` -> `x - y`; Sage: TypeError. This is the existing function for inexact coefficients.
- **D7** (11, 12) Rational: `(9/4).nth_root(2.7)` -> TypeError; Sage: `3/2`. `(9/4).nth_root(1/2)` -> TypeError; Sage: ValueError. `(9/4).nth_root(-2^31)` -> OverflowError; Sage: ValueError.
- **D8** (14) `F(x^2)^2.0` in Frac(QQ[x]) -> `x^4`; Sage: TypeError.
- **D9** `F(9/4*x^6/(x-2)^6)^(-2/3)` in Frac(ZZ[x]) -> `9 is not a 3rd power`; Sage: `256 is not a 3rd power`. Same type. We take the root first and then the power, so we name another number.
- **D10** (6) A unit shared by numerator and denominator: ZZ `(F(-x^2)/F(-(x+1)^2))^(1/2)` -> `x/(x + 1)`, QQ `(F(2*x^2)/F(2*y^2))^(1/2)` -> `x/y`; Sage: ValueError (4 lines). The fraction is a square; how it is stored shouldn't decide.
- **D11** (5) Frac(GF(7)[x]) `F((x-1)^2/(x+1)^2).nth_root(2)` -> `(6*x + 1)/(x + 1)`; Sage: AttributeError.
- **D12** (7) Constants of Frac(GF(5)[x,y]): `F(4)^(1/2)` -> `-2`, `F(1)^(1/2)` -> `1`; Sage: `2/(-1)`, `(-1)/(-1)`. Equal values, printed our way.
- **D13** (5) The parent of `F(4).nth_root(2)` over GF(5)[x,y] -> the fraction field; Sage: the polynomial ring. An n-th root of an element lies in the element's own field.

Not in the test, because Sage's process ends there: `F(0)^QQ(-1)` in Frac(GF(3)[x]) -> ZeroDivisionError (10).
