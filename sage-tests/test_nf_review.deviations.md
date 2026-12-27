# test_nf_review: deviations from Sage 10.10

Seven of the 78 lines differ. Line 7 differs in the last digit: $-\sqrt2 = -1.41421356237309504880...$ as a number of 53 bits is
-1.41421356237310, the nearest one. Sage has -1.41421356237309.

**The order without an embedding.** Lines 50 to 52 and 59 to 61 are Sagebrush's too: `z = r` of `NumberField(x^3-2, 'r')` and `z = h` of
`NumberField(x^4-2, 'h')` beside 1, 1/2 and `K(1)`. Sage 10.10 prints `False False True True False False True True`: `z > t` and
`t > z` are both True. Sagebrush prints `True True False False False False True True`: `z < t` from both sides, by the total order of
`test_nf_edges.deviations.md` (the first roots are $-0.63-1.09i$ and $-1.19$).
