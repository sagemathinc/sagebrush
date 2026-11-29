# test_random_seed: recorded deviations from Sage 10.10

Every line of test_random_seed.out is Sage's output: the oracle run of this file (SageMath 10.10) on Nov 29 2026.

Not tested, a known difference: the numbers a seed gives. Sagebrush's set_random_seed seeds Python's generator, and every random function draws from it, so the same seed gives the same numbers in every Sagebrush session. Sage seeds its own generators (a GMP Mersenne Twister, and Python generators seeded from it), and their streams differ from Sagebrush's. After `set_random_seed(107)`, `random()` is 0.13958728196063108 in Sage and 0.24648195966935815 in Sagebrush; the Sagebrush value is pinned by a doctest of random() in lib/sage_all.py. Matching Sage's streams was considered and left as this difference: it needs Sage's draw order in every random function.
