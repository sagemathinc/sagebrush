# test_mpoly_apart: deviations from Sage 10.10

Lines of `test_mpoly_apart.out` that are Sagebrush's; every other line is Sage's:

- Beside a real or complex polynomial the fractions are exact here, `1` for `1.00000000000000` (`design/sage-deviations/real-nested-fractions.md`).
- The rest is the order in which the terms are printed.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 3 | `(z*y + 1.00000000000000)/y` | `(z*y + 1)/y` |
| 4 | `(z*y + 1.00000000000000)/y` | `(z*y + 1)/y` |
| 5 | `(-z*y + 1.00000000000000)/y` | `(-z*y + 1)/y` |
| 6 | `(z*y - 1.00000000000000)/y` | `(z*y - 1)/y` |
| 7 | `1.00000000000000/(z*y)` | `1/(z*y)` |
| 15 | `(y^2 - 1.00000000000000)/(y + x)` | `(y^2 - 1)/(y + x)` |
| 18 | `(x*y + 1.00000000000000)/y` | `(x*y + 1)/y` |
| 19 | `(x*y + 1.00000000000000)/y` | `(x*y + 1)/y` |
| 20 | `(-x*y + 1.00000000000000)/y` | `(-x*y + 1)/y` |
| 21 | `(x*y - 1.00000000000000)/y` | `(x*y - 1)/y` |
| 22 | `1.00000000000000/(x*y)` | `1/(x*y)` |
| 30 | `(y^2 - 1.00000000000000)/(y + x)` | `(y^2 - 1)/(y + x)` |
| 63 | `(z*y + 1.00000000000000)/y` | `(z*y + 1)/y` |
| 64 | `(z*y + 1.00000000000000)/y` | `(z*y + 1)/y` |
| 65 | `(-z*y + 1.00000000000000)/y` | `(-z*y + 1)/y` |
| 66 | `(z*y - 1.00000000000000)/y` | `(z*y - 1)/y` |
| 67 | `1.00000000000000/(z*y)` | `1/(z*y)` |
| 75 | `(y^2 - 1.00000000000000)/(y + x)` | `(y^2 - 1)/(y + x)` |
| 78 | `(x*y + 1.00000000000000)/y` | `(x*y + 1)/y` |
| 79 | `(x*y + 1.00000000000000)/y` | `(x*y + 1)/y` |
| 80 | `(-x*y + 1.00000000000000)/y` | `(-x*y + 1)/y` |
| 81 | `(x*y - 1.00000000000000)/y` | `(x*y - 1)/y` |
| 82 | `1.00000000000000/(x*y)` | `1/(x*y)` |
| 90 | `(y^2 - 1.00000000000000)/(y + x)` | `(y^2 - 1)/(y + x)` |
| 123 | `(z*y + 1.0)/y` | `(z*y + 1)/y` |
| 124 | `(z*y + 1.0)/y` | `(z*y + 1)/y` |
| 125 | `(-z*y + 1.0)/y` | `(-z*y + 1)/y` |
| 126 | `(z*y - 1.0)/y` | `(z*y - 1)/y` |
| 127 | `1.0/(z*y)` | `1/(z*y)` |
| 135 | `(y^2 - 1.0)/(y + x)` | `(y^2 - 1)/(y + x)` |
| 138 | `(x*y + 1.0)/y` | `(x*y + 1)/y` |
| 139 | `(x*y + 1.0)/y` | `(x*y + 1)/y` |
| 140 | `(-x*y + 1.0)/y` | `(-x*y + 1)/y` |
| 141 | `(x*y - 1.0)/y` | `(x*y - 1)/y` |
| 142 | `1.0/(x*y)` | `1/(x*y)` |
| 150 | `(y^2 - 1.0)/(y + x)` | `(y^2 - 1)/(y + x)` |
| 183 | `(z*y + 1.0)/y` | `(z*y + 1)/y` |
| 184 | `(z*y + 1.0)/y` | `(z*y + 1)/y` |
| 185 | `(-z*y + 1.0)/y` | `(-z*y + 1)/y` |
| 186 | `(z*y - 1.0)/y` | `(z*y - 1)/y` |
| 187 | `1.0/(z*y)` | `1/(z*y)` |
| 195 | `(y^2 - 1.0)/(y + x)` | `(y^2 - 1)/(y + x)` |
| 198 | `(x*y + 1.0)/y` | `(x*y + 1)/y` |
| 199 | `(x*y + 1.0)/y` | `(x*y + 1)/y` |
| 200 | `(-x*y + 1.0)/y` | `(-x*y + 1)/y` |
| 201 | `(x*y - 1.0)/y` | `(x*y - 1)/y` |
| 202 | `1.0/(x*y)` | `1/(x*y)` |
| 210 | `(y^2 - 1.0)/(y + x)` | `(y^2 - 1)/(y + x)` |
| 254 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 255 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 269 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 270 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 314 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 315 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 329 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 330 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 344 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 345 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 374 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 375 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 389 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 390 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 434 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 435 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 449 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 450 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 511 | `refused` | `z/y` |
| 512 | `refused` | `z/y` |
| 513 | `refused` | `(z*y + 1.00000000000000)/y` |
| 514 | `refused` | `(z*y + 1.00000000000000)/y` |
| 515 | `refused` | `(-z*y + 1.00000000000000)/y` |
| 516 | `refused` | `(z*y - 1.00000000000000)/y` |
| 517 | `refused` | `1.00000000000000/(z*y)` |
| 518 | `refused` | `z*y` |
| 519 | `refused` | `True` |
| 520 | `refused` | `True` |
| 523 | `refused` | `True` |
| 524 | `refused` | `(x*y^2 + y)/(y + x)` |
| 525 | `refused` | `(y^2 - 1.00000000000000)/(y + x)` |
| 571 | `refused` | `z/y` |
| 572 | `refused` | `z/y` |
| 573 | `refused` | `(z*y + 1.00000000000000)/y` |
| 574 | `refused` | `(z*y + 1.00000000000000)/y` |
| 575 | `refused` | `(-z*y + 1.00000000000000)/y` |
| 576 | `refused` | `(z*y - 1.00000000000000)/y` |
| 577 | `refused` | `1.00000000000000/(z*y)` |
| 578 | `refused` | `z*y` |
| 579 | `refused` | `True` |
| 580 | `refused` | `True` |
| 583 | `refused` | `True` |
| 584 | `refused` | `(x*y^2 + y)/(y + x)` |
| 585 | `refused` | `(y^2 - 1.00000000000000)/(y + x)` |
| 631 | `refused` | `z/y` |
| 632 | `refused` | `z/y` |
| 633 | `refused` | `(z*y + 1.0)/y` |
| 634 | `refused` | `(z*y + 1.0)/y` |
| 635 | `refused` | `(-z*y + 1.0)/y` |
| 636 | `refused` | `(z*y - 1.0)/y` |
| 637 | `refused` | `1.0/(z*y)` |
| 638 | `refused` | `z*y` |
| 639 | `refused` | `True` |
| 640 | `refused` | `True` |
| 643 | `refused` | `True` |
| 644 | `refused` | `(x*y^2 + y)/(y + x)` |
| 645 | `refused` | `(y^2 - 1.0)/(y + x)` |
| 691 | `refused` | `z/y` |
| 692 | `refused` | `z/y` |
| 693 | `refused` | `(z*y + 1.0)/y` |
| 694 | `refused` | `(z*y + 1.0)/y` |
| 695 | `refused` | `(-z*y + 1.0)/y` |
| 696 | `refused` | `(z*y - 1.0)/y` |
| 697 | `refused` | `1.0/(z*y)` |
| 698 | `refused` | `z*y` |
| 699 | `refused` | `True` |
| 700 | `refused` | `True` |
| 703 | `refused` | `True` |
| 704 | `refused` | `(x*y^2 + y)/(y + x)` |
| 705 | `refused` | `(y^2 - 1.0)/(y + x)` |
| 751 | `refused` | `z/y` |
| 752 | `refused` | `z/y` |
| 753 | `refused` | `(z*y + 1)/y` |
| 754 | `refused` | `(z*y + 1)/y` |
| 755 | `refused` | `(-z*y + 1)/y` |
| 756 | `refused` | `(z*y - 1)/y` |
| 757 | `refused` | `1/(z*y)` |
| 758 | `refused` | `z*y` |
| 759 | `refused` | `True` |
| 760 | `refused` | `True` |
| 763 | `refused` | `True` |
| 764 | `refused` | `(x*y^2 + y)/(y + x)` |
| 765 | `refused` | `(y^2 - 1)/(y + x)` |
| 811 | `refused` | `z/y` |
| 812 | `refused` | `z/y` |
| 813 | `refused` | `(z*y + 1)/y` |
| 814 | `refused` | `(z*y + 1)/y` |
| 815 | `refused` | `(-z*y + 1)/y` |
| 816 | `refused` | `(z*y - 1)/y` |
| 817 | `refused` | `1/(z*y)` |
| 818 | `refused` | `z*y` |
| 819 | `refused` | `True` |
| 820 | `refused` | `True` |
| 823 | `refused` | `True` |
| 824 | `refused` | `(x*y^2 + y)/(y + x)` |
| 825 | `refused` | `(y^2 - 1)/(y + x)` |
| 871 | `refused` | `z/y` |
| 872 | `refused` | `z/y` |
| 873 | `refused` | `(z*y + 1)/y` |
| 874 | `refused` | `(z*y + 1)/y` |
| 875 | `refused` | `(-z*y + 1)/y` |
| 876 | `refused` | `(z*y - 1)/y` |
| 877 | `refused` | `1/(z*y)` |
| 878 | `refused` | `z*y` |
| 879 | `refused` | `True` |
| 880 | `refused` | `True` |
| 883 | `refused` | `True` |
| 884 | `refused` | `(x*y^2 + y)/(y + x)` |
| 885 | `refused` | `(y^2 - 1)/(y + x)` |
| 931 | `refused` | `z/y` |
| 932 | `refused` | `z/y` |
| 933 | `refused` | `(z*y + 1)/y` |
| 934 | `refused` | `(z*y + 1)/y` |
| 935 | `refused` | `(-z*y + 1)/y` |
| 936 | `refused` | `(z*y - 1)/y` |
| 937 | `refused` | `1/(z*y)` |
| 938 | `refused` | `z*y` |
| 939 | `refused` | `True` |
| 940 | `refused` | `True` |
| 943 | `refused` | `True` |
| 944 | `refused` | `(x*y^2 + y)/(y + x)` |
| 945 | `refused` | `(y^2 - 1)/(y + x)` |
