# test_mpoly_mixed_names: deviations from Sage 10.10

Lines of `test_mpoly_mixed_names.out` that are Sagebrush's; every other line is Sage's:

- Where the two rings have their variables in different orders (`QQ['x']['y']` and `QQ['y,x']`), Sage has no common parent: a sum is refused and `==` is `False`. Here the polynomial is read by the names of its variables.
- Beside a real polynomial some fractions are exact here (`design/sage-deviations/real-nested-fractions.md`), and some sums are refused.
- Line 8 has no fraction: `x == b` for `x` of `QQ['x,z']['y']` and `b` of `QQ['y,x']` is `False`, a wrong answer that the fractions don't share.
- The rest is the order in which the terms are printed.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 6 | `(x*y + 1.00000000000000)/y` | `(x*y + 1)/y` |
| 7 | `(y^2 + 1.00000000000000)/y` | `(y^2 + 1)/y` |
| 8 | `True` | `False` |
| 9 | `y + z` | `refused` |
| 10 | `y + x` | `refused` |
| 11 | `(y^2 + 1.00000000000000)/y` | `(y^2 + 1)/y` |
| 15 | `refused` | `(z*y + 1)/y` |
| 18 | `2.00000000000000*x` | `2*x` |
| 19 | `2.00000000000000*x` | `2*x` |
| 20 | `(x*y + 1.00000000000000)/y` | `(x*y + 1)/y` |
| 22 | `1.00000000000000/(x*y)` | `1/(x*y)` |
| 27 | `x + y` | `y + x` |
| 28 | `x + y` | `y + x` |
| 29 | `(y^2 + 1.00000000000000)/y` | `(y^2 + 1)/y` |
| 30 | `y/y` | `1` |
| 31 | `1.00000000000000/y^2` | `1/y^2` |
| 36 | `refused` | `y + x` |
| 37 | `refused` | `y + x` |
| 38 | `refused` | `(y^2 + 1)/y` |
| 39 | `refused` | `1` |
| 40 | `refused` | `1/y^2` |
| 41 | `refused` | `y^2` |
| 43 | `False` | `True` |
| 44 | `False` | `True` |
| 45 | `refused` | `2*x` |
| 46 | `refused` | `2*x` |
| 47 | `refused` | `(x*y + 1)/y` |
| 48 | `refused` | `x/y` |
| 49 | `refused` | `1/(x*y)` |
| 50 | `refused` | `x*y` |
| 54 | `refused` | `y + x` |
| 55 | `refused` | `y + x` |
| 56 | `refused` | `(y^2 + 1)/y` |
| 57 | `refused` | `1` |
| 58 | `refused` | `1/y^2` |
| 59 | `refused` | `y^2` |
| 63 | `refused` | `x + z` |
| 64 | `refused` | `x + z` |
| 65 | `refused` | `(z*y + 1)/y` |
| 66 | `refused` | `z/y` |
| 67 | `refused` | `1/(z*y)` |
| 68 | `refused` | `z*y` |
| 99 | `2.0*x` | `2*x` |
| 100 | `2.0*x` | `2*x` |
| 101 | `(x*y + 1.0)/y` | `(x*y + 1)/y` |
| 103 | `1.0/(x*y)` | `1/(x*y)` |
| 108 | `x + y` | `y + x` |
| 109 | `x + y` | `y + x` |
| 110 | `(y^2 + 1.0)/y` | `(y^2 + 1)/y` |
| 111 | `y/y` | `1` |
| 112 | `1.0/y^2` | `1/y^2` |
| 117 | `refused` | `y + x` |
| 118 | `refused` | `y + x` |
| 119 | `refused` | `(y^2 + 1)/y` |
| 120 | `refused` | `1` |
| 121 | `refused` | `1/y^2` |
| 122 | `refused` | `y^2` |
| 124 | `False` | `True` |
| 125 | `False` | `True` |
| 126 | `refused` | `2*x` |
| 127 | `refused` | `2*x` |
| 128 | `refused` | `(x*y + 1)/y` |
| 129 | `refused` | `x/y` |
| 130 | `refused` | `1/(x*y)` |
| 131 | `refused` | `x*y` |
| 135 | `refused` | `y + x` |
| 136 | `refused` | `y + x` |
| 137 | `refused` | `(y^2 + 1)/y` |
| 138 | `refused` | `1` |
| 139 | `refused` | `1/y^2` |
| 140 | `refused` | `y^2` |
| 144 | `refused` | `x + z` |
| 145 | `refused` | `x + z` |
| 146 | `refused` | `(z*y + 1)/y` |
| 147 | `refused` | `z/y` |
| 148 | `refused` | `1/(z*y)` |
| 149 | `refused` | `z*y` |
| 252 | `x + y` | `y + x` |
| 253 | `x + y` | `y + x` |
| 279 | `refused` | `y + x` |
| 280 | `refused` | `y + x` |
| 281 | `refused` | `(y^2 + 1)/y` |
| 282 | `refused` | `1` |
| 283 | `refused` | `1/y^2` |
| 284 | `refused` | `y^2` |
| 286 | `False` | `True` |
| 287 | `False` | `True` |
| 288 | `refused` | `2*x` |
| 289 | `refused` | `2*x` |
| 290 | `refused` | `(x*y + 1)/y` |
| 291 | `refused` | `x/y` |
| 292 | `refused` | `1/(x*y)` |
| 293 | `refused` | `x*y` |
| 297 | `refused` | `y + x` |
| 298 | `refused` | `y + x` |
| 299 | `refused` | `(y^2 + 1)/y` |
| 300 | `refused` | `1` |
| 301 | `refused` | `1/y^2` |
| 302 | `refused` | `y^2` |
| 306 | `refused` | `x + z` |
| 307 | `refused` | `x + z` |
| 308 | `refused` | `(z*y + 1)/y` |
| 309 | `refused` | `z/y` |
| 310 | `refused` | `1/(z*y)` |
| 311 | `refused` | `z*y` |
| 360 | `refused` | `y + x` |
| 361 | `refused` | `y + x` |
| 362 | `refused` | `(y^2 + 1.00000000000000)/y` |
| 363 | `refused` | `y/y` |
| 364 | `refused` | `1.00000000000000/y^2` |
| 365 | `refused` | `y^2` |
| 367 | `False` | `True` |
| 368 | `False` | `True` |
| 369 | `refused` | `2.00000000000000*x` |
| 370 | `refused` | `2.00000000000000*x` |
| 371 | `refused` | `(y*x + 1.00000000000000)/y` |
| 372 | `refused` | `x/y` |
| 373 | `refused` | `1.00000000000000/(y*x)` |
| 374 | `refused` | `y*x` |
| 380 | `(y^2 + 1.00000000000000)/y` | `(y^2 + 1)/y` |
| 381 | `y/y` | `1` |
| 382 | `1.00000000000000/y/y` | `1/y^2` |
| 389 | `z + 1.00000000000000/y` | `refused` |
| 390 | `1.00000000000000/y*z` | `refused` |
| 391 | `1.00000000000000/y/z` | `refused` |
| 392 | `y*z` | `refused` |
| 441 | `refused` | `y + x` |
| 442 | `refused` | `y + x` |
| 443 | `refused` | `(y^2 + 1.0)/y` |
| 444 | `refused` | `y/y` |
| 445 | `refused` | `1.0/y^2` |
| 446 | `refused` | `y^2` |
| 448 | `False` | `True` |
| 449 | `False` | `True` |
| 450 | `refused` | `2.0*x` |
| 451 | `refused` | `2.0*x` |
| 452 | `refused` | `(y*x + 1.0)/y` |
| 453 | `refused` | `x/y` |
| 454 | `refused` | `1.0/(y*x)` |
| 455 | `refused` | `y*x` |
| 461 | `(y^2 + 1.0)/y` | `(y^2 + 1)/y` |
| 462 | `y/y` | `1` |
| 463 | `1.0/y/y` | `1/y^2` |
| 468 | `z + x` | `refused` |
| 469 | `z + x` | `refused` |
| 470 | `z + 1.0/y` | `refused` |
| 471 | `1.0/y*z` | `refused` |
| 472 | `1.0/y/z` | `refused` |
| 473 | `y*z` | `refused` |
| 513 | `x + y` | `y + x` |
| 514 | `x + y` | `y + x` |
| 522 | `refused` | `y + x` |
| 523 | `refused` | `y + x` |
| 524 | `refused` | `(y^2 + 1)/y` |
| 525 | `refused` | `1` |
| 526 | `refused` | `1/y^2` |
| 527 | `refused` | `y^2` |
| 529 | `False` | `True` |
| 530 | `False` | `True` |
| 531 | `refused` | `2*x` |
| 532 | `refused` | `2*x` |
| 533 | `refused` | `(y*x + 1)/y` |
| 534 | `refused` | `x/y` |
| 535 | `refused` | `1/(y*x)` |
| 536 | `refused` | `y*x` |
| 540 | `y + x` | `x + y` |
| 541 | `y + x` | `x + y` |
| 603 | `refused` | `y + x` |
| 604 | `refused` | `y + x` |
| 605 | `refused` | `(y^2 + 1)/y` |
| 606 | `refused` | `1` |
| 607 | `refused` | `1/y^2` |
| 608 | `refused` | `y^2` |
| 610 | `False` | `True` |
| 611 | `False` | `True` |
| 612 | `refused` | `2*x` |
| 613 | `refused` | `2*x` |
| 614 | `refused` | `(y*x + 1)/y` |
| 615 | `refused` | `x/y` |
| 616 | `refused` | `1/(y*x)` |
| 617 | `refused` | `y*x` |
| 621 | `y + x` | `x + y` |
| 622 | `y + x` | `x + y` |
