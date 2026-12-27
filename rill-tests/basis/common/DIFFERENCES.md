# What the evaluator refuses or does otherwise than R 4.5.3

This file belongs to no single function. It names what a user can meet in any program, or in any function that is written as a part (`lib/_rill/parts/`). "Observed" means that R 4.5.3 answered the program as a black box.

## Refused, where R gives an answer
| Input | What R does | What Rill says, and why |
|---|---|---|
| `break` or `next` in an argument that `get()`, `get0()` or `e$a` evaluates: `g <- function(f) { get("f"); cat("lost") }; for (i in 1:3) { cat(i, ""); g(break) }; i` | The loop ends: `1 [1] 1`; with `next` it goes on to `3` (observed) | "doesn't support break in this argument yet". The loop is outside the evaluation that meets the `break`, and isn't looked for there. With `mget("f")` it works |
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
| An error in exit code that another error runs, where exit code ends the inner one: `f <- function() { on.exit(return(4)); stop("a") }; g <- function() { on.exit({ f(); return(6) }); stop("z") }; g()` | `[1] 6`; the messages are written in the order of the errors, `z` and then `a` (observed) | `[1] 6`; an error's message is written when exit code ends it, so `a` comes first, and a warning in between may stand under another of the messages |
| An error that exit code ends inside a function that is written as a part: `f <- function() { on.exit(return(4)); stop("a") }`, called by such a function | Not asked. Outside `tryCatch()` and `try()` R writes the message, `Error in f() : a`, and goes on | The value is the same, but no message is written: Rill can't tell whether the part would have caught the error |
| `tryCatch(g(), error = function(e) conditionMessage(e))` with `f` as above and `g <- function() { on.exit(f()); stop("z") }` | `[1] "a"` (observed) | `[1] "z"` |
| `on.exit()` called inside exit code, where an error ends the function: `f <- function() { on.exit({ on.exit(return(5)); stop("b") }); stop("a") }; f(); 1`, or `f <- function() { on.exit({ on.exit(cat("later "), add = TRUE); 2 }); stop("a") }; f()` | The new exit code runs too: `[1] 5` and `[1] 1`; `later `, then the error `a`. The same where the exit code itself ends with `return()` or an error, or `break` leaves the function. It doesn't run where the function ends with its value (all observed) | It never runs: the first program ends with the error `b`, the second prints nothing before the error `a` |
| `aggregate()` with a formula, where `data` is an expression that changes something: `set.seed(1); aggregate(y ~ g, data.frame(y = rnorm(4), g = c(1, 1, 2, 2)), mean)` | `data` is evaluated twice, and the second value counts: `-0.2454803` and `0.6128769` (observed). `f <- function() { cat("data "); mtcars }; aggregate(mpg ~ cyl, f(), mean)` prints `data data ` | `data` is evaluated once: `-0.2214052` and `0.3798261`, which R gives too if the data frame is made before, `d <- data.frame(...); aggregate(y ~ g, d, mean)`. Messages and output of `data` come once |
| `return()` that arrives in a `local()` around another: `d <- function(v) function() v; local({ h <- d(return(1)); local({ h(); 3 }); 2 })` | It ends the inner `local()` only: `[1] 2` (observed) | It ends the one it was written in: `[1] 1` |
| A method for `v` in `f(x = , v)`, where `x` is the first formal of the generic `f` and `f` is written as a part | The next value takes the empty argument's name, but the method for its class isn't found: with `gives <- function(x, ...) UseMethod("gives")`, `gives(x = , coin(1), 3)` runs `gives.default` with `x` a coin; `format(x = , as.Date("2020-01-01"))` is `"18262"`, `mean(x = , as.Date(c("2020-01-01", "2020-01-03")))` is `NA` with a warning (all observed) | The method is found, as in `f(v)`: by R's own manual (`?UseMethod`) the class of the first formal's value decides |
| An error in a function the user gave, if the part names it | Not asked | Only the argument's name: `Error in f : boom` |

"Sagebrush's R made a mistake: return() was lost in the call of f()" is no difference but a fault of the part `f`: its code has caught a `return()`, `break`, `next` or jump and hasn't let it go on.
