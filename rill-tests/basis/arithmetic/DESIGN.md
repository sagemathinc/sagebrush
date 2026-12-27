# Design (written 22:50 UTC, Dec 24, 2026, before the code)

File `vector_ops.py`. Three ideas, all our own choice:

1. **Census.** For each operand the set of Python types among its elements is taken once (`set(map(type, data))`, C speed). It tells
   whether NA (None) occurs, whether numbers stand in their right Python type (whole numbers in a "double" are turned into floats), and so
   which of two routes to go: a *plain* route (one `map()` of a C function over both columns) or a *careful* route (a comprehension that looks at missing values).
   Text, dates, lists never get that far.
2. **Meeting.** All that depends on the shapes of two operands is worked out before any number is touched and kept in one small object
   `Meeting`: length n, warnings due, whether the result is an array, whose dimnames or names it gets, which time axis. Arithmetic, comparison and logic
   all ask the same object; only the "keep other attributes" flag and the treatment of an array of length one differ.
3. **Tables, not branches.** An operator is a row in a table (kind of result, C function, which of two missing values wins).

## Order of the work
types that can't be used -> error; Meeting (shape errors and warnings); reserve() for the result; columns stretched to n; elements; one warning for all
overflows; attributes.

## Steps by family
- **Arithmetic.** Result type: complex if one is complex, else double if one is double or the operator is / or ^, else whole. NULL counts as whole numbers of length 0.
  Whole numbers: exact Python sums, then values beyond +-(2^31 - 1) become NA. Doubles: the IEEE operation of the machine, division by zero written out.
  `^`: math.pow, whose error is below one ulp here (compared), exact squares by x*x, special values by a table made from the observations.
- **Two missing values (NA beside NaN).** One table: operator and shapes -> first or second.
- **Comparison.** Both to text if one is text; order of text by the locale's key, each different text keyed once.
- **Logic.** Values become True, False, None; the three-valued tables follow from "NA is one of the two".
- **&& and ||.** The second operand comes unevaluated (`Delayed`) and is only asked for when needed.
- **any, all.** One loop over arguments for a "deciding" value (TRUE for any, FALSE for all), stops at the first.

## Round 2 (written down after the code; the rows of BASIS.md came before it)
- **Time axes first.** `on_common_times()` turns two series into two plain operands over the same times before anything else is looked at, so Meeting and the element loops need to know nothing about it.
- **Floats before `^`.** `Column.as_double()` hands out floats, whatever the operand's type; the element loops for doubles see nothing else.
- **What values can't tell** (rows 58, 63) is refused where the result is decided, with a way out in the text.

## Round 3
- **What is our own.** The sign of a zero that `^` makes from a base zero or infinite (none), and the last digits of a common time axis (the later start as it stands). Neither follows R; the comparisons leave both aside.

## Bounds
n = length of the result. Time O(n) for all; text order O(n + u log-free key costs), u different texts. Memory: the result (8 n bytes of pointers plus the numbers)
and at most two stretched operands of n pointers; shorter operands are stretched, an operand of length 1 is held by the loop itself. Asked for by reserve() first.

## What the rest of Rill must give
- Dispatch on class before these functions are called. Factors, dates, date-times, time differences, data frames and version numbers are refused here.
- For `&&`, `||`: arguments not evaluated beforehand. An argument may be an object with a method `force()` that gives the value (stand-in `Delayed` in rill_stub.py). A value that is ready works too.
- Operators match by place and ignore names (page groupGeneric), so their signature is `Closure("...")`.
- `to_strings()` for numbers with 15 significant digits, as `as.character()` does.
- A way to tell calls and symbols from functions and environments (`==` allows the first). Until then: refusal.
- Packed vectors: data are Python lists by TASK.md, so the elements are Python objects; no additional object per element is made by us where an operand can be used as it is.

## At the join
- `lib/_rill/operators.py` says how a call comes here: Dates and factors go to Rill's own functions, `%%`, `%/%` and the divisions and powers of row 74 to `edges.py`, one pair of plain numbers straight to its operation (row 72), two short plain vectors straight to its loop (row 77).
- `&&` and `||` are taken apart by the evaluator (`eval.py`), which works out the second operand only when it is needed; `side()` reads an operand and `both_sides()` joins the two (row 42).
- Packed vectors are read as lists, and a packed operand's result is packed again.
- **Memory.** `vector_ops.py` reserves the result. What stands beside it (a packed or shorter operand as a list, numbers of another type as the result's, whole numbers written a second time after an overflow, texts and their keys) is reserved by `lib/_rill/elementwise.py` before anything is built, for 4,096 elements and more. The keys of texts that are put in order are reserved for shorter vectors too; if a text is longer than 256 characters no keys are built, and the texts are compared in place, a piece at a time (`collate.compare`, the same order). `test/rill-parts/peaks_operators.py` measures 462 calls: each stays below its reservation, and one byte less is refused before it runs.
