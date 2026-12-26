# test_radical: where our answer differs from Sage 10.10

20 of the 477 printed answers. `->` ours, `Sage:` Sage's.

- **D1** (OPEN 1) The generators are always the whole reduced Groebner basis for degrevlex; Sage's list sometimes leaves some of them out. QQ[x,y,z] `R.ideal(x^2-y, x^3-z).radical().gens()` -> `[y^2 - x*z, x*y - z, x^2 - y]`; Sage: `[x*y - z, x^2 - y]` (17 lines). The ideals are equal: the last block of the test compares ours with the ideal of Sage's list. Only the list of generators depends on the choice, and the reduced basis is the one that can be described.
- **D2** (OPEN 2) ZZ[x,y] `R.ideal(x^2, x*y).radical()` -> NotImplementedError `radical for an ideal over ZZ (change_ring(QQ) gives the ideal over QQ)`; Sage: `[x]`. The method is for polynomial rings over a perfect field.
- **D3** Number fields: QuadraticField(-1)[x,y] `R.ideal(x^2+1, y^2).radical()` -> NotImplementedError; Sage: `[y, x^2 + 1]`. As before; the package is for QQ and GF(q).
- **D4** RR[x,y] `R.ideal(x^2, y^2).radical()` -> NotImplementedError; Sage: TypeError. Both refuse.

Errors printed as `...` have our own text.
