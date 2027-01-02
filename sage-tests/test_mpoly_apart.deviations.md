# test_mpoly_apart: deviations from Sage 10.10

Lines of `test_mpoly_apart.out` that are Sagebrush's; every other line is Sage's:

- For `QQ['z,x']` and exact rings with `x,z,w` Sage has no common parent and refuses. Here a fraction whose variables are all in the other ring is read by their names.
- The rest is the order in which the terms are printed.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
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
