# Collections: where Sagebrush differs from Magma 2.18-5 on purpose

Each was run in Magma 2.18-5; test/magma/collections.ts pins Sagebrush's side.

| Input | Magma 2.18-5 | Sagebrush | Why |
|---|---|---|---|
| `#{* 1, 1.0, 2 *}`, `#{* 3, GF(2)!1, 4 *}` | 2 | 3 | A multiset literal has as many elements as are written. Magma agrees when the wider element comes first (`#{* GF(2)!1, 3, 4 *}` is 3) and loses one when an integer does. |
| `#{* X, XX *}`, one matrix over GF(4) and over GF(16) | 1 | 2 | The same, with matrices. |
| `{1, 4, 5} subset {GF(3)!2, 1}` | `false` | `true` | Over the common universe GF(3) the first set is {1, 2}, which is the second. |
| `{1, 6} eq {GF(5)!1, GF(5)!2}` | `true` | `false` | Over GF(5) the first set is {1}. |
| `{* 1, 6 *} join {* GF(5)!1 *}` | `{* 1^^2 *}` | refused | 1 and 6 are one element of GF(5), so the join has three; Magma's count drops one. |
| `Rationals()![1..3 by 2]` | `148` | `1/3` | The range is the sequence [1, 3], and `Rationals()![1, 3]` is 1/3 in both. |
| `Image(pmap< {1, 2} -> Integers() \| [<1, 5>] >)` | error, "Image is not computable or representable" | `{ 5 }` | The pairs give the whole image; Magma computes it only when they cover the domain. |
