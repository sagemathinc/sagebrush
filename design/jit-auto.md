# Compiling hot Python functions without a marker

*Status, Dec 25 2026: on master, behind a switch that is off for everyone (`SAGEBRUSH_AUTO_JIT=1`, or `_njit.auto(True)` in a session). Turning it on is William's decision. Until then `design/jit.md` §3.5 holds: only what is marked is compiled. That section left the question open to one thing: "the answer DEPENDS on the cost". This note measures the cost. The numbers of the summary and of section 2 are of Dec 25; those that say so are older.*

## In plain words

Today a loop over an array usually runs 10 to 80 times faster if you write `@njit` above the function. Most people will never write it. The proposal: Sagebrush notices such a function by itself, compiles it, and gives exactly the result it would have given anyway.

- **It works well for one kind of code:** functions with loops over NumPy arrays and numbers. Of 63 functions of that kind, with nothing marked, 56 were compiled, and 38 ran at least 10 times faster (the median of the 56 is 17 times). No result differed: every call was compared, and for each of the 56 there are results that compiled code gave. (An earlier version of this check did not really compare five functions, `fnv`, `lcg64`, `fibonacci`, `gcd_sum` and `few_rounds`: compiled code was not in use yet in the calls it compared. Codex's review found that.)
- **It does nothing for ordinary Python:** programs built from lists, dicts, strings and objects. In 17 standard benchmark files with 381 functions it compiles none.
- **Other programs pay little, once.** An empty program starts as fast as before. In 21 benchmark timings of ordinary Python the speed after warming up is the same (each within about 3%). When a function with a hot loop is called with arrays and numbers only, the compiler is made ready to look at it, also if it then can't compile it. That makes one call about 12 ms longer, once in a process: it showed in one of the 21 (`scimark_fft`).
- **Recommendation:** keep it behind a switch that is off, for functions with a loop whose arguments are arrays and numbers. In parallel, make floats with a whole value (`1.0`, `2.0`) cheap inside loops. That helps ordinary Python, which this does not.

## 1. What it would catch

(Counted on Dec 24, with 58 numeric functions. With today's 63, 56 are compiled without a mark.)

Two different questions, counted separately: what compiles if a person *marks* it, and what is compiled *without* a mark. The second needs the source filter of section 3 as well.

| code | functions | with a loop | pass the filter | compile when marked | compiled without a mark |
| --- | ---: | ---: | ---: | ---: | ---: |
| numeric functions (`bench/njit/coverage.py`) | 58 | 53 | 52 | 54 | 51 |
| ordinary programs (`bench/pyperformance`, 17 files) | 381 | 110 | 24 | 1 | 0 |

The numeric functions that differ between the last two columns: `rmse`, `gaussian` and `where_mask` compile when marked, but have no loop of their own, so the filter leaves them out. (They are whole-array expressions, which gain nothing.) `fib` calls itself. `mandel_complex` and `calls_unmarked` pass the filter and are refused when marked; without marks `calls_unmarked` compiles, because the function it calls is an ordinary function that may be compiled too.

Why the 24 ordinary ones do not compile: most are called with lists or objects, some call `list`, `Random` or a clock, and a few are never called. Hooking *every* function, as marking them all would, gains one: of the 317 functions that ran, 300 were called with arguments the compiler has no type for, 16 were refused, and one small helper compiled.

So this is a tool for numeric code. It will not make a typical script faster, and we should not say that it does.

**Loops outside functions are not caught.** Much notebook code is a loop at the top level of a cell. Its variables are globals, which anything may read or change. This proposal leaves them alone.

## 2. What it costs

### Programs that never get compiled

Measured on a 16-CPU Linux machine, Node 24.

| | switch off | switch on |
| --- | ---: | ---: |
| an empty program | 594.8 ms | 594.9 ms |
| a program with 66 functions that all pass the filter | 272.0 ms, 95.3 MB | 272.7 ms, 95.3 MB |
| the 21 benchmark timings after warming up, average speed | 1 | 1.007 |
| — the slowest and the fastest of them | | 0.991, 1.032 |
| their first calls, average speed (20 of them; one takes 0.2 ms) | 1 | 0.995 |
| — the only one clearly later: `scimark_fft` | 302 ms | 314 ms |

(The first row is the bundled command line program, the median of 40 starts each. With the separate files of a development build it is about 225 ms, and the memory was the same within 0.1 MB on Dec 24, as was the second row.)

**The first calls.** A hot function first has its arguments looked at. If one of them is something that compiled code does not take (text, a list, an object, a namedtuple, a 3-D array), the call goes on in the interpreter without the compiler. The compiler's own decision is asked (`src/jit/types.ts`), which is not part of the file that is fetched. Only when it takes every argument is the compiler made ready, which takes about 12 ms, once in a process. (Before this look was added, `hexiom` and `raytrace` paid that too: `hexiom`'s first call took 40 ms, not 28.) In the browser such a program does not fetch the compiler at all.

The library's own modules are never looked at. A user pays only for their own functions, about 2 µs each for the filter (measured with a prototype of it on NumPy's 1,548 functions: 3.3 ms). Single timings vary by about 3% from run to run, so the third line means: no cost that can be seen.

**The compiler itself** (244 kB of JavaScript) is needed when the first function is hot and called with arrays and numbers, not before. In the browser it is a separate file, fetched then. On a computer it is part of the program.

### Functions that are tried

| | first in the process | later |
| --- | ---: | ---: |
| compiled: median (90% below) | 2.9 ms (6.8 ms) | 0.6 ms (1.3 ms) |
| refused by the compiler: median | 0.3 ms | 0.1 ms |

(Measured on marked functions; it is the same compiler.) The very first one takes 21 ms, with loading. Of the 51 functions that become at least 10% faster, half have earned the compile time back within the first tenth of one call, 90% within 1.2 calls; the slowest needs 63 calls.

A refusal is kept for each combination of argument types. After eight calls with arguments that have no type (a list, an object) the function is left alone for good.

**What must not be done:** putting a wrapper around every function, as the decorator does. In a test of that, 15 of 21 benchmark timings became more than 5% slower, the worst by 20 times.

## 3. When a function is compiled

1. **The source filter**, once, when the function is compiled to JavaScript anyway. It must have a `for` or `while` loop. It must have at least one argument, no decorator, no `*args` or `**kwargs` and no keyword-only arguments, and must not call itself (section 4, deep recursion). It must not contain what the compiler always refuses: list, dict and set displays, comprehensions, f-strings, `try`, `with`, `yield`, `lambda`, inner functions and classes, `import`, `del`, `global` or `nonlocal`. (Inside a `raise` anything is allowed: the interpreter makes the exception.) Methods are not looked at. Everything else is never looked at again.
2. **The first calls run in the interpreter**, and their time is added up. After 2 ms in total the function is hot. If one of the arguments is an array of more than 1,000 elements, it is hot at once.
3. **The next call is compiled**, if all arguments are arrays and numbers.
4. **It must pay.** The rules that keep a marked function from being slower than an unmarked one already exist and are tested; they apply unchanged.

A function called once, with a loop that runs for minutes over plain ints, is not caught by step 2. Switching in the middle of a running loop is possible in principle. It is not part of this proposal.

## 4. What a person could notice

| | |
| --- | --- |
| **Results** | The same bits. See section 5 for how this is made sure. |
| **Deep recursion** | The interpreter raises its RecursionError. A function that calls itself is not compiled without a mark: the look in front of it needs stack of its own, and the depth would fall from 7,557 to 4,808 calls at the start of a program. With this rule the depth is the same as before. Functions that call *each other* and also have loops can still reach a little less depth. |
| **Error messages and tracebacks** | The same. When something would raise, the call is undone and the interpreter runs it from the start, so the error is the interpreter's own, with all its lines. The time until the error is the interpreter's time plus the compiled time: 146 ms became 151 ms for an error after 200,000 elements. The first such call also pays for compiling. For a short call that can be several times the old time (0.6 ms became 2.2 ms in one measurement). |
| **Ctrl-C** | Taken at every round of a loop, as now. What was stored into arrays until then stays, as now. The traceback names the function, but can name another line of the loop. |
| **A global changed in between** | Seen at the next call: every number, function and array the code uses from outside is checked at each call. During a call nothing else runs that could change it, because compiled code calls only compiled code. |
| **Monkeypatching** (`math.sqrt = my_sqrt`, `np.sum`, a helper) | The same check. The function is compiled again, at most 20 times, then stays with the interpreter. |
| **`is` and `id()` on numbers** | The same. A call whose result may hold an argument's number or tuple, or one object in two places, is undone, and the interpreter runs it (`src/jit/identity.ts`). |
| **Profilers and `sys.settrace`** | A compiled function shows as one call without lines. Nothing can look at them now: Sagebrush has no `sys.settrace`, `sys.setprofile`, `sys.monitoring`, `pdb` or `cProfile`, and `threading.settrace` only keeps its function. Whoever adds one of them must make `Hot.enter` leave every call to the interpreter while it is set. |
| **Memory** | The generated code: 2 kB for a typical function, 21 kB for the largest of the 58. A call that stores into its arguments keeps the old values until it can no longer fail: first a log of up to 65,536 single stores, and after that a copy of each array it stored into. The log is not given back when the copies are made, so the most is both together. The copies are counted against the memory limit as other work is; the log is bounded by its length. |
| **Timing** | The first calls are slower than later ones. `%timeit` shows it as an outlier. |

## 5. How we make sure the result is the same

**Before release.** The checks the marked functions already have: 10,000 generated programs, 6,000 programs with helpers, 7,480 edge cases, and 8,610 comparisons that include warnings and overlapping arrays. A marked function promises equal values. An unmarked one never agreed to any difference, so it runs in the **exact mode** (`_njit.exact(f, True)`, built, off): an `np.float64` NaN that could be found again as the same object rolls the call back.

A call can only be undone if *every* store was recorded. Marked functions skip the record for a store after which nothing can fail. In the exact mode that is wrong, because the NaN rule can undo a call at its very end: an update like `a[:] = y` would then happen twice. The review of this note found that. **So complete recording in the exact mode is a condition of this proposal.** The version on the branch has it, with a test. The generated programs run through this path too: 6,896 compiled calls and 1,925 undone ones, every call compared with the interpreter, no difference.

**In use: a check now and then.** Some calls are run both ways and compared.

- *Which code runs twice?* Only code whose effects can all be undone. This holds for everything that compiles: a compiled function can store into arrays and draw random numbers, and both are recorded and rolled back. It cannot print, write a file, or change a list or an object, because such code is refused. The checked call runs compiled first, with its result and stores kept aside. Then it is undone, and the interpreter runs it. **The interpreter's result is the one returned.**
- *What does it cost?* A checked call takes the interpreter's time plus the compiled time. Whether to check is decided *after* the compiled call has run, from the time that very call took and how much faster compiled calls of this function were at the last check (at first, 5 times is assumed). It is checked only if the cost expected from that is at most 1% of the time saved since the last check. So a call that happens to run 200 times longer than the earlier ones is not checked on the strength of the short ones. The check also measures whether compiling pays; where it does not, the function is left to the interpreter. After a call of 20 µs or more that was slower compiled, the next one of about that length (a quarter to four times) is checked too, beyond the 1% named above, and three such calls in a row decide: one alone may be of another kind, such as a search that ends at once. Calls much shorter than the average one don't count for this. One call of a microsecond says little about that, because the interpreter's comes cold after hundreds of compiled ones. So a call under 20 µs that uses no array from outside, returns none and draws no random numbers is timed eight times in a row each way, or more often where the clock is coarse, as in a browser; if it can't tell even then, nothing is decided. Nor is it decided by a call that is much shorter than the average one, or while calls about four times as long, or longer, took a quarter of the compiled time, as large calls may gain where small ones don't. (A call can also seem long because a busy machine did something else in between. So a call under 20 ms that used no array from outside and took much longer than the one timed last is run again, twice at most, and its shortest time counts; where such calls are long again, this is done for one in 2, 4, 8, ... of them.) Where little is gained, half the compiled time counts as saved, so that the next check comes there too. The 1% is kept as far as that ratio holds: if the function's speed-up depends strongly on its arguments, one check can cost more, and the next one uses the new ratio. A search that stops early at very different places, 300 calls: 35.8 s without, 1.08 s with, and the slowest call 112 ms, which was one check. For a function that became 20 times faster, one call in about 110 is checked. That one call is as slow as it was before. "In the background" therefore means now and then, not at the same time: there is one thread.
- *Over the 58 functions:* 469 calls were checked. With compiling, the first calls and the checks all counted in, the average call in a third of a second of use was still at least 10 times faster for 35 functions.
- *What if they differ?* The function goes back to the interpreter for good, in this session and for this version of its code. A plain report is kept on the person's machine: the function's source, the types of its arguments, and where the results differ. The report contains the two values that differ, and no other data. A line on the screen says that it exists and where. **Nothing is sent anywhere without the person's yes.** On a computer it is a file in the cache folder. In the browser it is in the browser's own storage (`web/jit-keep.ts`: the newest 20 by their time, from all tabs, each once), written when the cell has ended. No message to the page, no request and no Python can reach it there, because it holds the function's source, and a notebook from someone else must not read it. `_njit.report()` shows the reports of the running session. (A way for the person to see the kept ones in the browser is not built.)

**At worst.** `bench/njit/auto_cost.py` runs programs chosen to be bad for it, each call timed with the switch off and on:

| program | calls | off, ms | on, ms | checks | largest overrun of a call, ms | that call with the switch off, ms | calls more than 1.5 times as slow |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| a gain of 25 times, the same call again and again | 1000 | 964.2 | 44.1 | 10 | 0.372 | 1.352 | 0 |
| no gain (integers past 2**53) | 400 | 139.3 | 142.4 | 0 | 1.211 | 0.600 | 1 |
| small gain (1.0 to 1.5 times) | 600 | 19.4 | 16.1 | 5 | 1.281 | 0.228 | 4 |
| a search: most calls end at once, one in 50 reads everything | 300 | 551.1 | 18.0 | 6 | 1.035 | 0.099 | 5 |
| stores into a large array, short work for each | 200 | 997.2 | 632.8 | 1 | 2.154 | 5.003 | 0 |
| raises near the end, every time | 100 | 118.9 | 121.4 | 0 | 1.522 | 1.641 | 1 |
| a warning near the end, every time | 100 | 73.6 | 75.8 | 0 | 1.443 | 1.143 | 1 |
| many argument types, each compiled | 300 | 523.7 | 157.7 | 6 | 0.659 | 0.439 | 3 |
| never compiled: lists | 3000 | 2.9 | 3.5 | 0 | 0.013 | 0.003 | 3 |

(For each call the shortest of twelve runs, on a machine with nothing else to do.) Five things cost time: loading the compiler (about 20 ms, once in a process, not counted here), compiling (a few milliseconds for each combination of argument types), a checked call (the interpreter's time, the compiled time and the undoing), a call that is undone (the compiled time until then, on top of the interpreter's; after eight such calls in a row only one in 2, 4, up to 1024 is tried), and the look in front of a function that never compiles (0.1 µs a call until it is left alone). The largest overrun of one call here was 3 ms. The programs that gain nothing, or never keep a compiled result, took 2 to 3% longer in all over their first 100 to 400 calls; the one of tiny calls on lists took 0.6 ms longer over 3,000 calls (3.5 ms, not 2.9). The more often such a function is called, the less it is: the costs come at the start. A checked call can take twice as long as before only where compiled code gains nothing; for a gain of 25 times it is 4% more than before.

A check cannot find an error in calls that are not checked. It limits how long an error stays unseen. It also relies on the undoing: if a compiled call stored something and did not record it, the interpreter would run on the changed array, and the comparison could miss it. That part is protected only by the tests before release. The checks before release remain the main protection.

## 6. The cheaper relative: whole floats

A float with a whole value is an object here, so that `1.0` is not the int `1`; other floats are plain numbers. Loops that meet whole values pay for it. A million rounds, in milliseconds:

| | now | compiled | CPython 3.14 |
| --- | ---: | ---: | ---: |
| `x = x*0.5 + i*1.0` | 91 | 7.2 | 37 |
| `x = x*0.5 + i*1.1` | 20 | 5.0 | 37 |
| `x = x + 1.0` | 31 | 3.4 | 19 |

These are the loops where ordinary Python is slower here than in CPython. If the compiler can see that a local variable is always a float, it can keep it as a plain number inside the function and make the object only where the value leaves it. That needs no counting, no rollback and no check: it is the same program with fewer objects.

How much it could give in ordinary programs, from a count of these objects: 2.0 million in `scimark` (0.96 s of work), 266,000 in `chaos` (0.19 s), 236,000 in `raytrace` (0.56 s), and next to none in the other 14 files. At about 35 ns each that is at most 7%, 5% and 1%. The gain is large in small loops and small in whole programs.

## 7. Steps

1. The filter, the counter and the trigger, behind `SAGEBRUSH_AUTO_JIT=1`. Off by default. *(Done.)*
2. The check now and then, with a test that puts a wrong result into the compiled code on purpose and sees it caught, reported and switched off. *(Done.)*
3. The generated programs run through this path too. *(Done.)*
4. The benchmark table of this note as a test: nothing slower beyond the noise. *(Done: `bench/njit/auto_speed.py`, run by `test/njit-coverage.test.ts`. The 63 functions and six of ordinary Python, each with the switch off and on, in turn in one process. The result of every call is compared, and a function that should be compiled and has no result from compiled code fails the test. A second test makes every compiled call answer wrongly and wants all 57 functions found out. The times are taken so that a busy machine slows both; what looks more than 15% slower is measured up to six times longer, and four times over, before the test fails.)*
5. The browser. *(Done: `web/test-jit-auto.mjs` runs the worker in Chromium with the switch off and on, sees that the compiler is not fetched for calls with what compiled code does not take, puts a wrong result into the compiled code, and looks for the report in the browser's storage and in every message and request.)*
6. A setting for a notebook: `%config Sagebrush.compile_loops = True` or `False`; without a value it is shown. *(Done.)* `True` holds for the functions defined from its line on, in the same cell too. (Where a function that the cell calls makes the setting, it holds from the next cell on.) `False` holds at once, also for functions already compiled and for `@njit` functions that call them. In a program, `SAGEBRUSH_AUTO_JIT=0` or `1` does it.
   Not built: a page that shows the reports kept in the browser.
7. The numbers again *(this version of the note)*, and William's decision.

Independent of these: whole floats in local variables (section 6).

### If William says yes: our own use first

Nothing below is switched on yet, and no site or account has a switch of its own: there is only the setting of a session.

- **Who.** Only the CoCalc project where Sagebrush is developed, with the agents that work there: `SAGEBRUSH_AUTO_JIT=1` in that project's environment, so every `sagebrush` command run there has it. In the browser, a person of the team who wants it writes `%config Sagebrush.compile_loops = True` in the first cell of a notebook. No visitor of any site gets it, and the default in the code stays off.
- **How a difference is found out.** The session prints the line "... is no longer compiled: a check found a result that differs from Python's". On the command line the report is a file in `~/.cache/sagebrush/jit-reports/` (or under `XDG_CACHE_HOME`). The files are on that project's own disk, where the owner of the JIT looks into the folder every working day and before asking for the next step. In a browser the person who sees the line copies the text of `_njit.report()` and gives it to the owner. Nothing is sent by the program.
- **When for everyone.** After two weeks with no report, and only after a second yes. The numbers to show then: how many calls were compiled and checked. (The program doesn't add them up over sessions yet; that has to be built for the trial.) Each report becomes a test and a repair first, and the two weeks start again.

## 8. Questions for William

1. Is it worth it for numeric functions only, given that typical scripts gain nothing?
2. (Answered by the code: `is` and `id()` on numbers are as before, see section 4. A function marked with `@njit` promises equal numbers only.)
3. Should a notebook say when it has compiled something? The proposal: no message, but `_njit.report()` lists it.

## How this was measured

Master of Dec 25 (`7b77a588`), Node 24, 16 CPUs. Numeric functions and the table of worst cases: `bench/njit/auto_speed.py` and `auto_cost.py`, alone on the machine. The 21 timings: `bench/pyperformance`, the best of six runs with the switch off and six with it on, in turn, at most four at a time; for the first calls the medians of five runs each (`hexiom` and `raytrace` ten), at most six at a time. The rest is of Dec 24: Numeric functions: each called for 0.35 s in one process with the switch off and one with it on, the shortest call compared, the results compared by `repr`. They carry no decorator there. Ordinary programs: four processes each, the order of on and off alternating, the shortest time. Start times: the median of 15 processes. At most five programs at the same time on 16 CPUs. The table "Functions that are tried" and the count with every function hooked are from the earlier prototype, at `d48f28a54`.
