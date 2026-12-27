# test_padic_b6084_round3: deviations from Sage 10.10

Lines of `test_padic_b6084_round3.out` that are Sagebrush's; every other line is Sage's.

Two series, or a series and a number, that have the same digits in their common ring are equal, whichever stands first (`design/sage-deviations.md`, "p-adic zeros keep their precision"). Sage says so of Laurent series, of series with an O-term and of 0, but not of two exact power series over different rings. For two elements `O(3^-1)`, one of `Zp(3, 2)` and one of its extension, Sage raises an error.

In `mem(c, Q)`, the first two answers are for unramified extensions. Sage finds no truncated series over one in `ZZ['x']` unless its coefficients are 0, though `K(1) in ZZ`, `f in QQ['x']` and `f == ZZ['x'].gen()` are True.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 388 | `both(PowerSeriesRing(B,"s")([1,2]), PowerSeriesRing(K,"s")([1,2])) => (False, False, True, True)` | `both(PowerSeriesRing(B,"s")([1,2]), PowerSeriesRing(K,"s")([1,2])) => (True, True, False, False)` |
| 389 | `both(PowerSeriesRing(B,"s")(1), K(1)) => (False, False, True, True)` | `both(PowerSeriesRing(B,"s")(1), K(1)) => (True, True, False, False)` |
| 390 | `both(PowerSeriesRing(B,"s")([1,2]), PowerSeriesRing(Z,"s")([1,2])) => (False, False, True, True)` | `both(PowerSeriesRing(B,"s")([1,2]), PowerSeriesRing(Z,"s")([1,2])) => (True, True, False, False)` |
| 391 | `both(PowerSeriesRing(B,"s")(1), Z(1)) => (False, False, True, True)` | `both(PowerSeriesRing(B,"s")(1), Z(1)) => (True, True, False, False)` |
| 392 | `both(PowerSeriesRing(B,"s")([1,2]), PowerSeriesRing(W,"s")([1,2])) => (False, False, True, True)` | `both(PowerSeriesRing(B,"s")([1,2]), PowerSeriesRing(W,"s")([1,2])) => (True, True, False, False)` |
| 393 | `both(PowerSeriesRing(B,"s")(1), W(1)) => (False, False, True, True)` | `both(PowerSeriesRing(B,"s")(1), W(1)) => (True, True, False, False)` |
| 394 | `both(PowerSeriesRing(B,"s")([1,2]), PowerSeriesRing(W2,"s")([1,2])) => (False, False, True, True)` | `both(PowerSeriesRing(B,"s")([1,2]), PowerSeriesRing(W2,"s")([1,2])) => (True, True, False, False)` |
| 395 | `both(PowerSeriesRing(B,"s")(1), W2(1)) => (False, False, True, True)` | `both(PowerSeriesRing(B,"s")(1), W2(1)) => (True, True, False, False)` |
| 396 | `both(PowerSeriesRing(C,"s")([1,2]), PowerSeriesRing(K,"s")([1,2])) => (False, False, True, True)` | `both(PowerSeriesRing(C,"s")([1,2]), PowerSeriesRing(K,"s")([1,2])) => (True, True, False, False)` |
| 397 | `both(PowerSeriesRing(C,"s")(1), K(1)) => (False, False, True, True)` | `both(PowerSeriesRing(C,"s")(1), K(1)) => (True, True, False, False)` |
| 398 | `both(PowerSeriesRing(C,"s")([1,2]), PowerSeriesRing(Z,"s")([1,2])) => (False, False, True, True)` | `both(PowerSeriesRing(C,"s")([1,2]), PowerSeriesRing(Z,"s")([1,2])) => (True, True, False, False)` |
| 399 | `both(PowerSeriesRing(C,"s")(1), Z(1)) => (False, False, True, True)` | `both(PowerSeriesRing(C,"s")(1), Z(1)) => (True, True, False, False)` |
| 400 | `both(PowerSeriesRing(C,"s")([1,2]), PowerSeriesRing(W,"s")([1,2])) => (False, False, True, True)` | `both(PowerSeriesRing(C,"s")([1,2]), PowerSeriesRing(W,"s")([1,2])) => (True, True, False, False)` |
| 401 | `both(PowerSeriesRing(C,"s")(1), W(1)) => (False, False, True, True)` | `both(PowerSeriesRing(C,"s")(1), W(1)) => (True, True, False, False)` |
| 402 | `both(PowerSeriesRing(C,"s")([1,2]), PowerSeriesRing(W2,"s")([1,2])) => (False, False, True, True)` | `both(PowerSeriesRing(C,"s")([1,2]), PowerSeriesRing(W2,"s")([1,2])) => (True, True, False, False)` |
| 403 | `both(PowerSeriesRing(C,"s")(1), W2(1)) => (False, False, True, True)` | `both(PowerSeriesRing(C,"s")(1), W2(1)) => (True, True, False, False)` |
| 404 | `both(PowerSeriesRing(ZZ,"s")([1,2]), PowerSeriesRing(K,"s")([1,2])) => (False, False, True, True)` | `both(PowerSeriesRing(ZZ,"s")([1,2]), PowerSeriesRing(K,"s")([1,2])) => (True, True, False, False)` |
| 405 | `both(PowerSeriesRing(ZZ,"s")(1), K(1)) => (False, False, True, True)` | `both(PowerSeriesRing(ZZ,"s")(1), K(1)) => (True, True, False, False)` |
| 406 | `both(PowerSeriesRing(ZZ,"s")([1,2]), PowerSeriesRing(Z,"s")([1,2])) => (False, False, True, True)` | `both(PowerSeriesRing(ZZ,"s")([1,2]), PowerSeriesRing(Z,"s")([1,2])) => (True, True, False, False)` |
| 407 | `both(PowerSeriesRing(ZZ,"s")(1), Z(1)) => (False, False, True, True)` | `both(PowerSeriesRing(ZZ,"s")(1), Z(1)) => (True, True, False, False)` |
| 408 | `both(PowerSeriesRing(ZZ,"s")([1,2]), PowerSeriesRing(W,"s")([1,2])) => (False, False, True, True)` | `both(PowerSeriesRing(ZZ,"s")([1,2]), PowerSeriesRing(W,"s")([1,2])) => (True, True, False, False)` |
| 409 | `both(PowerSeriesRing(ZZ,"s")(1), W(1)) => (False, False, True, True)` | `both(PowerSeriesRing(ZZ,"s")(1), W(1)) => (True, True, False, False)` |
| 410 | `both(PowerSeriesRing(ZZ,"s")([1,2]), PowerSeriesRing(W2,"s")([1,2])) => (False, False, True, True)` | `both(PowerSeriesRing(ZZ,"s")([1,2]), PowerSeriesRing(W2,"s")([1,2])) => (True, True, False, False)` |
| 411 | `both(PowerSeriesRing(ZZ,"s")(1), W2(1)) => (False, False, True, True)` | `both(PowerSeriesRing(ZZ,"s")(1), W2(1)) => (True, True, False, False)` |
| 412 | `both(PowerSeriesRing(QQ,"s")([1,2]), PowerSeriesRing(K,"s")([1,2])) => (False, False, True, True)` | `both(PowerSeriesRing(QQ,"s")([1,2]), PowerSeriesRing(K,"s")([1,2])) => (True, True, False, False)` |
| 413 | `both(PowerSeriesRing(QQ,"s")(1), K(1)) => (False, False, True, True)` | `both(PowerSeriesRing(QQ,"s")(1), K(1)) => (True, True, False, False)` |
| 414 | `both(PowerSeriesRing(QQ,"s")([1,2]), PowerSeriesRing(Z,"s")([1,2])) => (False, False, True, True)` | `both(PowerSeriesRing(QQ,"s")([1,2]), PowerSeriesRing(Z,"s")([1,2])) => (True, True, False, False)` |
| 415 | `both(PowerSeriesRing(QQ,"s")(1), Z(1)) => (False, False, True, True)` | `both(PowerSeriesRing(QQ,"s")(1), Z(1)) => (True, True, False, False)` |
| 416 | `both(PowerSeriesRing(QQ,"s")([1,2]), PowerSeriesRing(W,"s")([1,2])) => (False, False, True, True)` | `both(PowerSeriesRing(QQ,"s")([1,2]), PowerSeriesRing(W,"s")([1,2])) => (True, True, False, False)` |
| 417 | `both(PowerSeriesRing(QQ,"s")(1), W(1)) => (False, False, True, True)` | `both(PowerSeriesRing(QQ,"s")(1), W(1)) => (True, True, False, False)` |
| 418 | `both(PowerSeriesRing(QQ,"s")([1,2]), PowerSeriesRing(W2,"s")([1,2])) => (False, False, True, True)` | `both(PowerSeriesRing(QQ,"s")([1,2]), PowerSeriesRing(W2,"s")([1,2])) => (True, True, False, False)` |
| 419 | `both(PowerSeriesRing(QQ,"s")(1), W2(1)) => (False, False, True, True)` | `both(PowerSeriesRing(QQ,"s")(1), W2(1)) => (True, True, False, False)` |
| 420 | `both(s,a) => (False, False, True, True)` | `both(s,a) => (True, True, False, False)` |
| 421 | `both(PowerSeriesRing(B,"s")(1),K(1,1)) => (False, False, True, True)` | `both(PowerSeriesRing(B,"s")(1),K(1,1)) => (True, True, False, False)` |
| 422 | `both(PowerSeriesRing(K,"s")(0),a-a) => (False, False, True, True)` | `both(PowerSeriesRing(K,"s")(0),a-a) => (True, True, False, False)` |
| 425 | `C(1,-1)==Z(1,-1) => ValueError` | `C(1,-1)==Z(1,-1) => True` |
| 426 | `Z(1,-1)==C(1,-1) => ValueError` | `Z(1,-1)==C(1,-1) => True` |
| 427 | `mem([0,1],ZZ) => [False, False, True, True]` | `mem([0,1],ZZ) => [True, True, True, True]` |
| 428 | `mem([2,1],ZZ) => [False, False, True, True]` | `mem([2,1],ZZ) => [True, True, True, True]` |
| 429 | `mem([0,3],ZZ) => [False, False, False, False]` | `mem([0,3],ZZ) => [True, True, False, False]` |
