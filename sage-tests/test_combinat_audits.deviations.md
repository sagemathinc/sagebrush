# test_combinat_audits: recorded deviations from Sage 10.10

Every line of test_combinat_audits.out is Sage 10.10's output. The inputs below are not in that file, because Sagebrush answers them differently.

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `[1,1] in Combinations([1,1],2)` | False | True | `Combinations([1,1],2).list()` is `[[1, 1]]`, in Sage too. |
| `StandardTableaux(2)[::2]`, `StandardTableaux(4)[2:9:3]` | every tableau from start to stop | every second, every third one | Sage passes over the step of the slice. |
| `IntegerVectors(0).cardinality()` | 1 | +Infinity | `[]`, `[0]`, `[0, 0]`, ... are all in it, in Sage too, and Sage lists them without end. `IntegerVectors(0)[0:3]` is `[[], [0], [0, 0]]` here; Sage leaves out `[]`, though `[] in IntegerVectors(0)` is True there. |
| `c = Composition([1,2]); c.fatter() == c.fatter()` | False | True | The same compositions in the same order. |
| `hash(Set(ZZ) + Set(QQ)) == hash(Set(QQ) + Set(ZZ))` | False | True | The two sets are equal, in Sage too. |
| `OrderedSetPartitions([129,97,65,33,1],[1,4]).first()` after the same of `[1,33,65,97,129]` | the order of the first call | the order of its own list | Sage keeps one family for each ground set. In a program of its own the line prints the same in both. |
| `Set(ZZ) + Set(ZZ) == Set(ZZ)`; the same of `Set(QQ)`, and of `(S\|T) \| (S\|T) == S\|T` | False; True only for one object, `S + S == S` | True | The union of two equal sets is that set. It prints as `Set of elements of Integer Ring`; Sage prints `Set-theoretic union of ...`. |
| `Combinations(3).unrank(2.0)`; `Subsets(3).list()` or the like, then `unrank(2.0)` | TypeError | the element of rank 2 | 2.0 is read as 2, as before a slice; after a slice it is a TypeError in both. |
| `P = SetPartitions(3); P.list(); P.unrank(-1)` | the last element | ValueError | Only a slice makes a list of this family here, not `list()`. |
| `SetPartitions([1,'a']).list()` | `[{{1, 'a'}}, {{'a'}, {1}}]` | `[{{1, 'a'}}, {{1}, {'a'}}]` | 1 and `'a'` have no order; here numbers come first. |
