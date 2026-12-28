# test_mpoly_apart: deviations from Sage 10.10

Lines of `test_mpoly_apart.out` that are Sagebrush's; every other line is Sage's:

- Where the coefficient rings have a variable in common in another order (`QQ['z,x']` and `AA['z,w']`), Sage has no common parent and refuses, and `==` is `False`. Here the polynomial is read by the names of its variables. Beside a real or complex one the operations are refused as in Sage; only `1/y == 1/Y` is `True` here.
- The rest is the order in which the terms are printed.

| Line | Sage 10.10 | Sagebrush |
| --- | --- | --- |
| 57 | `False` | `True` |
| 117 | `False` | `True` |
| 177 | `False` | `True` |
| 237 | `False` | `True` |
| 254 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 255 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 269 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 270 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 297 | `False` | `True` |
| 299 | `refused` | `(x*y^2 + y)/(y + x)` |
| 300 | `refused` | `(y^2 - 1)/(y + x)` |
| 314 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 315 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 329 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 330 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 344 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 345 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 357 | `False` | `True` |
| 359 | `refused` | `(x*y^2 + y)/(y + x)` |
| 360 | `refused` | `(y^2 - 1)/(y + x)` |
| 374 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 375 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 389 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 390 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 417 | `False` | `True` |
| 419 | `refused` | `(x*y^2 + y)/(y + x)` |
| 420 | `refused` | `(y^2 - 1)/(y + x)` |
| 434 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 435 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 449 | `(x*y^2 + y)/(y + x)` | `(x*y^2 + y)/(x + y)` |
| 450 | `(y^2 - 1)/(y + x)` | `(y^2 - 1)/(x + y)` |
| 477 | `False` | `True` |
| 479 | `refused` | `(x*y^2 + y)/(y + x)` |
| 480 | `refused` | `(y^2 - 1)/(y + x)` |
| 492 | `False` | `True` |
| 507 | `False` | `True` |
| 537 | `False` | `True` |
| 552 | `False` | `True` |
| 567 | `False` | `True` |
| 597 | `False` | `True` |
| 612 | `False` | `True` |
| 627 | `False` | `True` |
| 657 | `False` | `True` |
| 672 | `False` | `True` |
| 687 | `False` | `True` |
| 717 | `False` | `True` |
| 721 | `refused` | `z/y` |
| 722 | `refused` | `z/y` |
| 723 | `refused` | `(z*y + 1)/y` |
| 724 | `refused` | `(z*y + 1)/y` |
| 725 | `refused` | `(-z*y + 1)/y` |
| 726 | `refused` | `(z*y - 1)/y` |
| 727 | `refused` | `1/(z*y)` |
| 728 | `refused` | `z*y` |
| 729 | `refused` | `True` |
| 730 | `refused` | `True` |
| 732 | `False` | `True` |
| 733 | `refused` | `True` |
| 734 | `refused` | `(x*y^2 + y)/(y + x)` |
| 735 | `refused` | `(y^2 - 1)/(y + x)` |
| 736 | `refused` | `x/y` |
| 737 | `refused` | `x/y` |
| 738 | `refused` | `(x*y + 1)/y` |
| 739 | `refused` | `(x*y + 1)/y` |
| 740 | `refused` | `(-x*y + 1)/y` |
| 741 | `refused` | `(x*y - 1)/y` |
| 742 | `refused` | `1/(x*y)` |
| 743 | `refused` | `x*y` |
| 744 | `refused` | `True` |
| 745 | `refused` | `True` |
| 747 | `False` | `True` |
| 748 | `refused` | `True` |
| 749 | `refused` | `(x*y^2 + y)/(y + x)` |
| 750 | `refused` | `(y^2 - 1)/(y + x)` |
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
| 777 | `False` | `True` |
| 779 | `refused` | `(x*y^2 + y)/(y + x)` |
| 780 | `refused` | `(y^2 - 1)/(y + x)` |
| 781 | `refused` | `z/y` |
| 782 | `refused` | `z/y` |
| 783 | `refused` | `(z*y + 1)/y` |
| 784 | `refused` | `(z*y + 1)/y` |
| 785 | `refused` | `(-z*y + 1)/y` |
| 786 | `refused` | `(z*y - 1)/y` |
| 787 | `refused` | `1/(z*y)` |
| 788 | `refused` | `z*y` |
| 789 | `refused` | `True` |
| 790 | `refused` | `True` |
| 792 | `False` | `True` |
| 793 | `refused` | `True` |
| 794 | `refused` | `(x*y^2 + y)/(y + x)` |
| 795 | `refused` | `(y^2 - 1)/(y + x)` |
| 796 | `refused` | `x/y` |
| 797 | `refused` | `x/y` |
| 798 | `refused` | `(x*y + 1)/y` |
| 799 | `refused` | `(x*y + 1)/y` |
| 800 | `refused` | `(-x*y + 1)/y` |
| 801 | `refused` | `(x*y - 1)/y` |
| 802 | `refused` | `1/(x*y)` |
| 803 | `refused` | `x*y` |
| 804 | `refused` | `True` |
| 805 | `refused` | `True` |
| 807 | `False` | `True` |
| 808 | `refused` | `True` |
| 809 | `refused` | `(x*y^2 + y)/(y + x)` |
| 810 | `refused` | `(y^2 - 1)/(y + x)` |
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
| 837 | `False` | `True` |
| 839 | `refused` | `(x*y^2 + y)/(y + x)` |
| 840 | `refused` | `(y^2 - 1)/(y + x)` |
| 841 | `refused` | `z/y` |
| 842 | `refused` | `z/y` |
| 843 | `refused` | `(z*y + 1)/y` |
| 844 | `refused` | `(z*y + 1)/y` |
| 845 | `refused` | `(-z*y + 1)/y` |
| 846 | `refused` | `(z*y - 1)/y` |
| 847 | `refused` | `1/(z*y)` |
| 848 | `refused` | `z*y` |
| 849 | `refused` | `True` |
| 850 | `refused` | `True` |
| 852 | `False` | `True` |
| 853 | `refused` | `True` |
| 854 | `refused` | `(x*y^2 + y)/(y + x)` |
| 855 | `refused` | `(y^2 - 1)/(y + x)` |
| 856 | `refused` | `x/y` |
| 857 | `refused` | `x/y` |
| 858 | `refused` | `(x*y + 1)/y` |
| 859 | `refused` | `(x*y + 1)/y` |
| 860 | `refused` | `(-x*y + 1)/y` |
| 861 | `refused` | `(x*y - 1)/y` |
| 862 | `refused` | `1/(x*y)` |
| 863 | `refused` | `x*y` |
| 864 | `refused` | `True` |
| 865 | `refused` | `True` |
| 867 | `False` | `True` |
| 868 | `refused` | `True` |
| 869 | `refused` | `(x*y^2 + y)/(y + x)` |
| 870 | `refused` | `(y^2 - 1)/(y + x)` |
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
| 897 | `False` | `True` |
| 899 | `refused` | `(x*y^2 + y)/(y + x)` |
| 900 | `refused` | `(y^2 - 1)/(y + x)` |
| 901 | `refused` | `z/y` |
| 902 | `refused` | `z/y` |
| 903 | `refused` | `(z*y + 1)/y` |
| 904 | `refused` | `(z*y + 1)/y` |
| 905 | `refused` | `(-z*y + 1)/y` |
| 906 | `refused` | `(z*y - 1)/y` |
| 907 | `refused` | `1/(z*y)` |
| 908 | `refused` | `z*y` |
| 909 | `refused` | `True` |
| 910 | `refused` | `True` |
| 912 | `False` | `True` |
| 913 | `refused` | `True` |
| 914 | `refused` | `(x*y^2 + y)/(y + x)` |
| 915 | `refused` | `(y^2 - 1)/(y + x)` |
| 916 | `refused` | `x/y` |
| 917 | `refused` | `x/y` |
| 918 | `refused` | `(x*y + 1)/y` |
| 919 | `refused` | `(x*y + 1)/y` |
| 920 | `refused` | `(-x*y + 1)/y` |
| 921 | `refused` | `(x*y - 1)/y` |
| 922 | `refused` | `1/(x*y)` |
| 923 | `refused` | `x*y` |
| 924 | `refused` | `True` |
| 925 | `refused` | `True` |
| 927 | `False` | `True` |
| 928 | `refused` | `True` |
| 929 | `refused` | `(x*y^2 + y)/(y + x)` |
| 930 | `refused` | `(y^2 - 1)/(y + x)` |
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
| 957 | `False` | `True` |
| 959 | `refused` | `(x*y^2 + y)/(y + x)` |
| 960 | `refused` | `(y^2 - 1)/(y + x)` |
