# Design: reading with `[` (written 2026-12-25 21:08 UTC, before the code)

## The idea
A read is three independent questions, answered in this order:
1. **Which places?** Every subscript becomes a plain Python list of 0-based places, `None` for a missing one. After this step nothing in the program knows whether numbers, logical values or text were written.
2. **Which values?** One walk over the places (one subscript), or `array_part()` with subscripts that are already checked, positive whole numbers (three and more, also two).
3. **What stays?** `kept(x, result)`, one table of rules for all forms.

So `subset(sess, call, args)` only sorts the arguments, refuses what isn't ours, picks a road and ends in `kept`.

| Function | Task |
|---|---|
| `subset` | entry; splits object, `drop` and subscripts; the count of subscripts |
| `not_ours` | refusals by name, before any work |
| `wants_drop` | `drop` as a yes or no; never an error |
| `Extent` | n, the labels (or none), and the rule for a place beyond the end: "open" (one subscript: NA) or "closed" (one per extent: error) |
| `by_number`, `by_mask`, `by_label` | one per kind of subscript: values and an Extent give places |
| `pick` | values, and labels, at places |
| `line` | the result of one subscript: bare vector or one extent |
| `block` | the result of one subscript per extent, through `array_part` |
| `kept` | attributes of the final value |

Open and closed extents share the same three functions: the difference is one attribute, not a second set of code.

## Bounds (n values in x, k places, s = length of the subscript)
| Form | Time | Memory beyond the result |
|---|---|---|
| `x[]` | O(attributes) | none: the data list is shared |
| positive numbers | O(s) | O(s) |
| negative numbers | O(n + s) | n bytes and the places |
| logical | O(max(n, s)) | the places |
| text | O(s n) for up to 4 strings by list search, else O(n + s) | nothing, or one dict of the labels |
| `a[i, j, k]` | sum of the above for each extent + product of the counts | places of each extent |

One value of a million: O(1), or one search through the labels. The labels are never copied, only those at the places. `reserve()` is asked for the places when their number comes from x (negative, logical), then for the result, then for its names. The places stay reserved until the result is there, for `a[i, j, k]` with the lists `array_part()` makes of them, also if an extent of the part is 0.

## What Rill must give
- `args` holds the pairs as written, all under `...`: first the object, then subscripts and `drop`, each with the name the user wrote. An empty subscript is the value `MISSING`. Hence the signature `Closure("...")`: names of subscripts don't count (Extract, "Argument matching"), so Rill mustn't match `x =` or `dro =` to a formal.
- Methods of the program are found before this is called.
- `array_part(x, subscripts, drop)`: x plain with dim and perhaps dimnames; subscripts `MISSING` or integer RVectors with places from 1 to the extent, or NA (gives NA values, and NA as label); drop True or False. Dropping: an extent of length 1 goes; a component of dimnames for an extent of length 0 is NULL; if something was dropped and only NULL components remain, dimnames goes; one extent left gives a vector with names; none left gives names only if exactly one component isn't NULL (page drop, Value).
- `type_of(value)`: R's word for the type of any value ("closure", "environment", "list", ...), for the messages.
- Memory: `array_part()` reserves the places it makes, the offsets of its longest step and the values. `block()` first asks for the whole need, and holds beside `array_part()` only its own two lists of each extent, the offsets of the step before and the slots of the lists.
- `reserve`, `has_class`, `is_factor`, `is_df`, `sess.warn` as in TASK.md. Data lists are never changed in place while shared.
- Rill's own `array_part()` (`adapt.py`) does all this: `test/rill-parts/one-index/array_part_contract.py`.
- Not used: `places()`, `take()`: TASK.md doesn't say how they show NA, places beyond the end or lengths, and both extents rules here need that.

## Later rounds
- `everything(x, dim, drop)`: the result of `x[]`, with the order of its attributes. `kept` doesn't move `dimnames`.
- `kept(x, result)`: the one place that says what stays. One branch per class with a small rule: table, noquote, AsIs.
- `not_ours` refuses two of the classes ts, table, noquote, AsIs together, and names of subscripts where R's result depends on them.
- Time series (round 3): `subset` refuses them after the count of subscripts is checked, wherever the result would stay a series. So `kept` never sees such a one, and any other part of a series follows the general rule. `as_series()` is gone.

## Which calls come here
Rill keeps its older road for plain vectors and plain `m[i, j]` (ANSWERS.md, round 1, question 6). To `subset` come: one subscript on anything with extents, `m[1:3]`, `m[m > 2]`; three and more subscripts; one-way tables; vectors and matrices with an attribute of their own or a class; and `x[]` of these. It also answers the older calls, with the same results as R.

## In Rill
`access.index()` stays the function `[`. It answers plain vectors, one cell `m[i, j]`, lists, data frames, factors, dates and time differences itself, and `x[]` of a plain matrix. What it refused before it hands to `subset`: the above, `m[1, ]`, `m[, 2]`, `m[1:2, 2:3]` and `drop =`, R's errors for a function as `x` or a list as a subscript, and any number of subscripts on NULL, a function or a name. A subscript that is the calling function's own missing argument is an empty one by the time `[` runs (`eval.py`, `_empty_subscript`; BASIS.md, row 58). A step of an assignment, `m[1:3][2] <- 0`, isn't handed on, nor are the numbers under a factor or a date. The part has no name of its own among R's functions (`parts/names/one_index.py`); `access._by_part()` calls it with every argument as it was written; `joined.py` registers `[` with `empty=True`, without which `adapt.run()` leaves out an empty argument, and `m[1, ]` would be `m[1]`. An empty argument that comes through `...` is `MISSING` too (`eval.py`, `_enter_builtin`). A program's own `[.table` isn't called by Rill yet, so such a read is refused. Such a method for a factor, a date or a data frame never gets to that check and is passed over.
