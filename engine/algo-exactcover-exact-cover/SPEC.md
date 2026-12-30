# Exact cover with secondary items

Given items and options (sets of items), find the sets of options that cover every primary item exactly once and every secondary item at most once: all of them in pages, or only their number. The method is Knuth's algorithm X with dancing links ("algorithm DLX", arXiv cs/0011047), written without recursion. Home later: `engine/comb::xcover`.

## 1. Definitions

- The items are `0..primary` (primary) and `primary..primary + secondary` (secondary). The options are numbered from 0 in the order given. The items of an option may come in any order.
- A **solution** is a set S of options such that every primary item is in exactly one option of S, every secondary item is in at most one, and **every option of S has at least one primary item**. Equivalently: S covers as required, and no proper subset of S does. (If an option has a primary item, S without it leaves that item open; if it has none, S without it still covers as required.)

The last condition is a decision. Without it an empty option would double the number of solutions, and options with secondary items only would multiply it by the ways to pack the leftovers. It is also what algorithm DLX of the paper gives, since that branches on primary items only.

| Case | Result |
|---|---|
| no primary item (with or without options) | one solution, the empty set |
| a primary item in no option | no solution |
| an empty option, or one with secondary items only | allowed, keeps its number, in no solution |
| equal options (the same set of items) | different options: each gives its own solutions, and they are counted separately |
| the same item twice in one option | error `RepeatedItem` (not merged silently: it is nearly always a mistake in the caller's encoding) |
| an item that does not exist | error `ItemOutOfRange` |
| a secondary item in no option | allowed, no effect |

If an option has several faults, the first in the order given is reported.

## 2. API

- `Problem::new(primary: u32, secondary: u32, options: &[R], memory_limit: u64, cancel) -> Result<Problem, Error>`, `R: AsRef<[u32]>`. Checks everything once. A `Problem` is immutable and can be shared between threads.
- `Problem::memory_words(primary, secondary, options, entries) -> Option<u64>`: the declared memory bound (section 6), None if the problem is too large to number.
- `problem.options()`, `problem.option(o)`: the number of options; option o, ascending.
- `problem.solutions(from: Option<&Cursor>, &PageLimits { solutions, nodes, words }, cancel) -> Result<SolutionPage, Error>` with `SolutionPage { solutions, nodes, stop, next }`.
- `problem.solutions_as_found(..)`: the same, with the options of each solution in the order in which the search chose them, from the root down.
- `problem.count(from: Option<&Cursor>, max_nodes: u64, cancel) -> Result<CountPage, Error>` with `CountPage { count, nodes, next }`. Nothing is listed or stored.
- `Solutions`: `len`, `is_empty`, `get(i)`, `iter()`; each solution is an ascending list of option numbers.
- `Count`: an exact nonnegative integer of any size: `limbs()` (base 2^64, least significant first, empty for 0), `to_u128()`, `to_decimal(cancel)`, `add(&other)`.
- `Cursor { kind, problem, path }`: section 4.
- `cancel: &mut dyn FnMut() -> bool`; true means stop, and gives `Error::Cancelled`.

Errors: `TooLarge`, `MemoryLimit { needed, limit }`, `Allocation`, `ItemOutOfRange { option, item }`, `RepeatedItem { option, item }`, `CursorProblem`, `CursorKind`, `CursorStep { level }`, `Cancelled`. A failed call returns no partial result and changes nothing.

## 3. The search tree and the order of the solutions

A **node** is a sequence of options chosen so far (its path); the root is the empty path. At a node, an item is *open* if it is in no chosen option, and an option is *left* if it has a primary item and shares no item with a chosen option.

- If no primary item is open, the node is a solution and has no children.
- Otherwise the node branches on the open primary item with the fewest options left, **the smallest item in a tie**. Its children add one option left that has this item, in ascending order of option numbers. With no such option the node is a dead end.

**Order.** Solutions come in preorder of this tree. This is a function of the problem alone: no hashing, no dependence on the platform, the page limits or earlier calls. It is *not* the lexicographic order of the sorted solutions. Renumbering the items can change it, since ties are broken by item number.

**Every solution comes exactly once.** Let S be a solution and P a node with P a subset of S that is not all of S. By the definition of a solution some primary item is still open, so the node branches on an open primary item b. Exactly one option s of S has b, and s is left, since the options of S share no item. So exactly one child of P is a subset of S. By induction exactly one path from the root leads to S. Conversely, a node with no open primary item satisfies the definition.

**The counting tree.** `count` keeps, of each class of equal options, only the one with the smallest number, and "fewest options left" counts classes. At a solution of this reduced problem it adds the product of the sizes of the chosen classes. This is right: two equal options with a primary item are never in one solution, so replacing each option by the first of its class maps the solutions onto the reduced ones, and the preimage of a reduced solution is the product of its classes. If no two usable options are equal, the two trees are the same.

## 4. Pages and cursors

A call visits nodes in preorder and stops *before* a node when `solutions` solutions are listed, `nodes` nodes were visited in this call, or the next solution does not fit in `words` (a solution takes its length plus one). `stop` says which; if several hold, the first in this order. `next` is the path of the node that was about to be visited. At the end `stop` is `Done` and `next` is None, also when a limit is reached with the last node of the tree.

So joining the pages gives exactly the uninterrupted run: the same solutions in the same order, and node numbers with the same sum, for any limits, which may differ from call to call. A limit of 0 (or `words` too small for the next solution, which `Stop::Words` with an empty page shows) returns the same place again: the caller must raise it. `words` is capped at 2^32 - 1.

**A cursor is checked, not trusted.** Its fields are public, so it can be stored or sent. On return:
1. `kind` must fit the call (the two trees can differ): `CursorKind`.
2. `problem` must be the problem's hash (64-bit FNV-1a over the numbers of items and options and the sorted options): `CursorProblem`. The same options with their items in another order are the same problem.
3. The path is walked from the root. At each level the option must be a child of the node reached: `CursorStep { level }` otherwise. Levels count from 0: `level` is the index in `path` of the first option that is wrong. A path that goes on below a solution or a dead end is wrong at the first option too many.

A path that passes step 3 is a node of this problem's tree, by definition, and the search goes on from there as an uninterrupted run would. The hash is not cryptographic. If two problems collide, or a caller forges it, step 3 still holds, so the worst outcome is a true tail of this problem's list, never an invalid solution or a broken state. A cursor does not say what was listed before it.

## 5. The links, and why undoing works

The nodes of an option are consecutive in memory, so its horizontal links are not needed; the vertical links and the circular list of open primary items are as in the paper. A secondary item's header is linked to itself. Covering an item removes its header, then each of its options, top to bottom, from the lists of their *other* items; uncovering does the reverse in exactly the reverse order. The paper's operation (2) restores a removed element if its neighbours are again what they were when it was removed, which the reverse order guarantees. Removing and restoring never reorders a list, so every list stays in ascending order of options: this is the order of children promised above.

There is no recursion: the path is an explicit stack of at most min(primary, options) nodes.

## 6. Limits, memory, cost

- items + entries <= 2^32 - 3 and options <= 2^32 - 2, otherwise `TooLarge`. (entries: the sum of the options' lengths.)
- Memory: `memory_words` = 5 entries + 4 options + 10 items + 64, in 32-bit words. It is compared with the caller's `memory_limit` after adding up the lengths and before the first allocation; too many options are refused before that. It bounds the `Problem` together with any one call on it: building needs at most 4 entries + 4 options + 2 items and a few words; a search holds the problem (entries + 2 options), the links (4 per entry, 7 per item), the path and a cursor (3 min(primary, options)) and two numbers of primary + 6 words; while a cursor is replayed there is a tree of 2 primary words instead of the cursor to return and the two numbers. Calls running at the same time each need their own share. The caller's cursor and options are not included.
- Not in the bound: the listed solutions, whose content is at most `words`; the vectors grow by doubling, so up to 2 times that is held, and 3 times while one is moved (and never less than 4 words in each of the two vectors that is in use). `Count::add` and `to_decimal` allocate in proportion to the number's length.
- Every allocation that depends on the input is made with `try_reserve` and gives `Error::Allocation` if refused. (The operating system may still promise memory that it does not have.)
- Time: O(entries + options + items) for `new` and to set up each call, then the replay of the cursor, then the search. A node costs a look at the open primary items (all of them, unless one has no option left), to choose the one with the fewest options, plus the links changed.
- Replaying a cursor: O(items + options + entries * (1 + log(primary))), whatever its depth. A replay only covers, so each option leaves the lists at most once and all changes of list sizes together are at most the number of entries. A tournament tree over the primary items (place k holds the better of places 2k and 2k + 1) follows them, with at most log2(primary) + 1 games for each change, and its root is the item the search would choose. After every step the games above each changed item are played again, in any order: the last game played at a place comes after the last ones at the two places below it, so the tree ends up right. The walk along the chosen item's list passes over options that the next cover step removes, so it is bounded in the same way. The search itself does not use the tree: it would have to be updated on every undo as well, which was not tried.
- Deciding whether a solution exists is NP-complete (Garey and Johnson, as cited in the paper), and the number of nodes can be exponential in the number of primary items; this is what the node limit is for.
- Cancel: asked once at the start of each call that takes the check, and then whenever 2^14 units of work are used up (a link or header gone through, an item looked at, an entry copied). Between two questions there are at most 2^14 units and **one** option's length. Reason: work is charged one unit at a time, except in the inner loops of covering, uncovering and hashing, which charge a whole option just before they go through it (and in the steps named at the end of this point, which are not part of the promise). These do not nest: `take` and `untake` go through one option and cover or uncover items inside that loop, and they charge their own option unit by unit. So when a question is asked, at most one option is paid for and still to be gone through; after it, less than 2^14 units can be charged before the next question; and one unit may be done before it is charged. Outside the promise: filling or copying a new vector, for which the check is asked before every block of 2^20 entries but the first. Outside it and not interrupted: freeing a vector, copying the path into a solution or a cursor, sorting one solution, one addition of large numbers, and one multiplication or division of a large number by a small one. Each is linear (sorting: n log n) in a size already bounded. Three of these are charged all the same, at once and before they are done: a solution by its length, a multiplication and a division by the number of 64-bit digits. So many of them in a row do not go on without a question.
- Counts are at most 2^(32 primary): a solution is fixed by the option that holds each primary item. They are added in a 128-bit accumulator and carried into a number of any length only when that is full.

## 7. What is proved, what is only tested

Proved above: the order and completeness of the list, the class formula for counts, the meaning of an accepted cursor, the memory formula. Tested: that the code does this, by the independent `check/` and by published solution counts and published *tree sizes*, and the bound between two questions of the cancel check, by counting the units gone through, also in problems where long options meet (RESULTS.md); that the replay's tree chooses as the search does; the memory bound, by measuring.

## 8. Other systems

Asked as a black box, Sage 10.9 (`dlx_solver`):
- No secondary items. Knuth's conversion (one more option for each secondary item) works, but the solutions then hold these extra rows.
- No rows at all: no solution. Here a problem with nothing to cover has one, the empty set.
- An empty row keeps its number and is in no solution; equal rows are counted separately: as here.
- A repeated item: `[[0, 0], [1]]` gave the same solution twice. Here it is an error.
- On the two small examples in `tests/contract.rs` (`order_of_the_solutions`) its order is the same as here; nothing more general is claimed.

Magma and networkx were not asked.

## 9. Left out

- Colours for secondary items (exact cover with colours) and multiplicities: this would add a colour per entry, a second kind of cover step and a new meaning of "equal options", so it did not stay small.
- Choosing another branching rule, random order, estimates of the tree size, dividing a search between threads. (A caller can give the items in a good order; for queens the paper's "organ pipe" order is in `tests/families.rs`.)
- Symmetry breaking, and listing only one of several equal options.
- The memory ledger: the queue entry names `f.ledger` as a dependency and there is no such pack. This pack takes a word limit from the caller instead; `memory_words` is the figure to reserve in a ledger before `new`.
