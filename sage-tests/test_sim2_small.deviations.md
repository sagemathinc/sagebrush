# test_sim2_small

S11, S12 and S13 now match Sage 10.10 for two-step number fields. The other 18 outputs were checked against Sage 10.9.

Not tested: the oracle's S02, `(sqrt(2) + sqrt(3)).minimal_polynomial()` (an AttributeError in Sage too; its message names Sage's class path), and S09, `QQ(3/2).minpoly()` (x - 3/2 in Sage; Sagebrush's rationals have no minpoly yet).
