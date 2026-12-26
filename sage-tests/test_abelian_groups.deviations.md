# test_abelian_groups: recorded deviations from Sage 10.10

Every line of test_abelian_groups.out is Sage 10.10's output and Sagebrush's. The inputs below are not in that file, because Sagebrush answers them differently. test/abelian-groups.test.ts pins Sagebrush's answers.

## Mathematics

| Input | Sage 10.10 | Sagebrush | Why |
|---|---|---|---|
| `AbelianGroup([2,3]).is_isomorphic(CyclicPermutationGroup(6))` | False | True | Z/2 x Z/3 is Z/6 by the Chinese remainder theorem. Sage compares only two AbelianGroups. |
| `"a" in AbelianGroup([4,6],names="ab")` | IndexError | False | A string is not an element of the group. Sage returns False for `"ab"`. |
| `AbelianGroup([4])([3.0])` | f^-1 | f^3 | The same element: f has order 4. |
| `AbelianGroup([4])([SR(3)])`, `AbelianGroup([4])([QQbar(3)])` | TypeError | f^3 | Both numbers are the integer 3. |

## Not here

- `AbelianGroup([2,3]).dual_group()` and `quotient` are not available.

## Limits

- `AbelianGroup([2,3]) is AbelianGroup([2,3])` holds for recently used groups. Sagebrush keeps at least the last 16000 or so small ones. A group made again after more than that is equal to the first one but not identical to it. In Sage it stays identical while the first one is in use.
- Keeping every element of a group that is too large, as in `list(AbelianGroup([10^9]))`, stops with a MemoryError when three quarters of the memory is in use. A loop that drops the elements needs no memory and runs on. It can be stopped too, with the same error, when the memory is nearly full for another reason: right after such a MemoryError, before the refused list has been collected, or when the loop itself keeps growing data.
