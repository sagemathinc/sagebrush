# Clean-room log

Rill is written from R's documentation and from R's observed behaviour. R, and the GPL packages, are run as black
boxes and their source is never read (`design/rill.md`, "clean room"). `PROVENANCE.json` records the oracle that made
the recorded outputs. This file records the times text of R's own code was seen anyway, and what was done.

An entry says how it was seen, how much, and whether anything was used. It never quotes the text.

| When | How it was seen | What was seen | What was done |
|---|---|---|---|
| Reviews of #2313, #2320, #2321 | Automated reviews cited R source files | Citations and links in the review text | Links not opened; each finding restated as observed behaviour before anyone fixed it; reviewers told to use documentation and the oracle only |
| Before #3549 | A scratch model of `pretty()` written from memory of R's internals | The model | Deleted, never committed; the function was given to another author, who worked from documentation and the oracle |
| Dec 22, 2026 | Three probes of list and Date code printed `conditionCall()`; a fourth converted a function to text | Lines of R's own code | Outputs deleted, not used; probes now run through a guard that withholds such output |
| Dec 22, 2026 | Five error probes of dplyr verbs printed rlang backtraces | Calls made by R's own code | Outputs deleted, not used; the probes print `conditionMessage()` only |
| Dec 22, 2026 | Error headers of failed `do.call(strsplit, ...)`, `do.call(gsub, ...)`, `Map(strtoi, ...)` and `mapply(strrep, ...)` | Argument lists or their start, four functions, no body | Not used; the recordings and case files of both branches were checked and hold no such text |
| Dec 22, 2026 | Error headers of two failed `regmatches<-` calls | The start of one argument list and one internal call, no body | Not used; Rill refuses both errors, no recording holds the headers, and that function's errors are not probed further |
| Dec 22, 2026 | Error headers of a failed `do.call(data.frame, ...)` and the same call through `mapply()`; one recorded case of #22470 held the header | The start of one argument list, which the help page also shows, no body | Not used; Rill refuses that error; the recorded case was removed before landing and a test of the refusal replaces it |
| Dec 22, 2026 | Two dplyr errors that reached top level, from probes of `group_modify()` and of `summarise()` with `across()` | An rlang backtrace, and an error header with its `Calls:` line, naming dplyr's internal functions | Not used; the saved output was deleted, the second program is not recorded, and the probe script now removes backtraces |
| Dec 23, 2026 | The first recording of the `across()` cases: three saved errors held rlang backtraces | Names of dplyr's internal calls | Not used; the file was deleted before any commit, and the cases were wrapped in `tryCatch()` or dropped |
| Dec 23, 2026 | A review of an unpublished `shapiro.test` found a constant in a branch no input reaches, so not learned from R's output | Possibly a model's memory of R's own source; nobody opened any source | The whole function was removed before any push, from every commit; its author's other constants are checked; another author who hasn't seen it writes it again from the published paper's formulas |
| Dec 23, 2026 | A reviewer's error header of `regmatches()` with altered match data | One line of that function's body | Not used; Rill refuses such match data by a check of its own on the values; the reviewer's script removes such headers now |
| Dec 23, 2026 | The same reviewer's error headers of `Map()`, `mapply()` and `do.call(grepl, ...)` | Argument lists, no body | Not used; the same change to the script |
| Dec 23, 2026 | An independent review of the statistics code found merged pieces of `lm.py` and `dist.py` (and, with less suspicion, some tolerances there and one constant in `specfn.py`) whose form or unreachable limits the papers and probes don't explain | Possibly a model's memory of R's own source; nobody opened any source | Rewritten by an author who hasn't seen them, from the published papers and recorded probes; every constant left gets its source in a comment; unpublished code with the same problem was removed |
| Dec 23, 2026 | The author of an unpublished `shapiro.test()` wrote its coefficients from memory, because Royston's papers weren't open to them, and recalled how a published listing writes 1 - W | Numeric constants, checked only against web text and a reader's comment; the author reports not using the recalled form | Not published; held until each constant is checked against the papers, and 1 - W is derived again from the definition of W by somebody else |
| Dec 23, 2026 | Two recorded cases of an unpublished `dmultinom()` (a missing value; text as counts): `--regen` ran R without the probe guard | One line of that function's body, in an error header; the author saw one of the two | The function, its registration and all its cases removed before publication, because its arrangement matched the line; somebody else writes it later. `--regen` now records nothing when a header's call isn't the case's own |
| Dec 23, 2026 | A scan of the recorded corpus for such headers (case ids only, no text shown) | A first count found 773 of 7,913 cases; most were the program's own call as R rewrites it. About 390 had a call of R's own code, about 60 of them with code such as an `if` or an assignment | The recorder takes such calls out of a header, the cases were recorded again, and Rill shows the message alone |
| Dec 23, 2026 | A recording of `dplyr/test_8.R` with an uncaught error | An rlang backtrace with dplyr's internal calls | Recording deleted unused, the case removed |
| Dec 23, 2026 | Error headers in 26 recorded graphics cases (`graphics/test_4.R` to `test_6.R`) and the strings copied from them into the follow-up graphics branch | Calls inside R's graphics functions; one header, from `legend()`, showed a number, 0.7 | The strings removed and the cases recorded again as messages before review. The number was measured again by somebody who hadn't seen it, from drawn legends only: 0.7 of a character's width, once per column |
| Dec 23, 2026 | Error headers in recorded cases of other branches: 4 of `str/test_801.R`, 4 of `files/test_4.R` and `test_5.R`, 14 of `closures/test_7.R`, `env/test_7.R` and `vec/test_82.R`, and `mat/test_6.R` of an abandoned branch | Single calls, one of them made by `outer()` | Recorded again as messages; the abandoned branch isn't used |

## Rules for probes

- Catch the error and print only `class(e)` and `conditionMessage(e)`.
- No `traceback()`, `sys.call()`, `conditionCall()`, printed condition objects, or printed functions of R's own. A function passed to `do.call()`, `Map()` or `mapply()` is named by a string or wrapped, because the error header shows it.
- If such text appears anyway: don't use it, delete the output, and add a row here.
