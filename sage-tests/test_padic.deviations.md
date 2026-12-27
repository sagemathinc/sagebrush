# test_padic: recorded deviations from Sage 10.10

| Input | Sage 10.10 | Sagebrush |
|---|---|---|
| `Zp(2, 20)(u, 3).sqrt()` for `u` in 1, 9, 17, 33, 57 | `1 + O(2)` | `1 + O(2^2)` |

These numbers are 1 modulo 8. A root is 1 or 3 modulo 4, so once the sign is chosen its second digit is certain too.
