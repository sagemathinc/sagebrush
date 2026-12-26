# What the evaluator refuses or does otherwise than R 4.5.3

This file belongs to no single function. It names what a user can meet in any program, or in any function that is written as a part (`lib/_rill/parts/`). "Observed" means that R 4.5.3 answered the program as a black box.

## Refused, where R gives an answer
| Input | What R does | What Rill says, and why |
|---|---|---|
| `break` or `next` in an argument that `get()` or `get0()` evaluates: `g <- function(f) { get("f"); cat("lost") }; for (i in 1:3) { cat(i, ""); g(break) }; i` | The loop ends: `1 [1] 1`; with `next` it goes on to `3` (observed) | "doesn't support break in this argument yet". The loop is outside the evaluation that meets the `break`, and isn't looked for there. With `mget("f")` it works |
| `break` or `next` in an argument of `delayedAssign()`: `for (i in 1:2) { cat(i, ""); delayedAssign("x", 1, eval.env = break) }; i`, also `delayedAssign(break, 1)` | The loop ends: `1 [1] 1` (observed) | The same words and reason |
| A program too long for the memory there is, about 5 MB of source where 3.4 GB are free for one operation | Not asked | "this program, 6.0 MB of source, is too long to be read with the memory there is", before anything runs. Reading takes up to 700 bytes a character; without the check a long program ends the whole process |
| A program of more than 1,048,576 characters where the memory can't be measured (the browser's JavaScript heap) | Not asked | "this program, 1.1 MB of source, is too long to be read here". The limit there is fixed |
| A file, opened by a part's function (`files.open`) | Reads or writes it | "reading and writing files isn't available in R yet", before anything is opened |
| The session's user and system time (`sess.clock()`) | Three numbers | "Sagebrush's R can't measure the session's user and system time here": no host gives the two apart |
| Where a function was called (`parent.frame()`), if Rill's own `sapply()` or `do.call()` called it | An environment | Refused by the part that asks: Rill's functions have no frame |
| The number of a running call (`sys.nframe()`, `sys.call(1)`, `sys.call(-1)`) | A number, a call | Refused by the part that asks: Rill counts only the program's own functions |
| One of R's own packages taken off the search path, or asked for its names | Done | "taking one of R's own packages off the search path, or moving it"; "a variable of package:stats's environment". Rill keeps no list of which name is in which package |
| `<<-` to a variable of an attached list, inside `with()` | Not asked | "<<- to a variable on the search path here" |

## Other than in R
| Input | R | Rill |
|---|---|---|
| `return()` in an argument that is evaluated after its function has ended | An error that `tryCatch()` catches, `Error in h() : no function to return from, jumping to top level` (observed) | The same error, and `tryCatch()` catches it too, but no call is named: `Error: no function to return from, jumping to top level`. Exit code runs in both |
| An error in a function the user gave, if the part names it | Not asked | Only the argument's name: `Error in f : boom` |

"Sagebrush's R made a mistake: return() was lost in the call of f()" is no difference but a fault of the part `f`: its code has caught a `return()`, `break`, `next` or jump and hasn't let it go on.
