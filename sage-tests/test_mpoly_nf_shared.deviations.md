# test_mpoly_nf_shared: where Sagebrush differs from Sage 10.10

`f // p` for f in K[x], K a number field, and p in QQ[x, y] or ZZ[x, y] that is not constant is a `TypeError` in Sage,
which converts p to K. Sage has `f % p` and `p // f`, both in K[x, y]. Here `f // p` is in K[x, y] too:
`u // x` is 1, and `f == (f // p)*p + f % p`.
