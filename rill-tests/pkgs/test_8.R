# library() and require(): what a flag may be, when whether an argument was given is asked, empty arguments, and errors
# that require() catches.
#-- require-empty-condition-quietly
e <- structure(list(), class = c("error", "condition"))
print(require(tibble, quietly = TRUE, warn.conflicts = signalCondition(e))); search()[2]
#-- require-empty-condition-line
e <- structure(list(), class = c("error", "condition")); print(require(tibble, warn.conflicts = signalCondition(e))); search()[2]
#-- require-condition-empty-messages
cond <- function(m) structure(list(message = m, call = NULL), class = c("error", "condition"))
print(require(tibble, warn.conflicts = signalCondition(cond(character(0))))); print(require(tibble, warn.conflicts = signalCondition(cond(""))))
#-- require-condition-no-error
s <- structure(list(), class = "condition"); print(require(tibble, quietly = TRUE, warn.conflicts = {signalCondition(s); TRUE})); search()[2]
#-- library-empty-condition
e <- structure(list(), class = c("error", "condition"))
tryCatch(library(tibble, warn.conflicts = signalCondition(e)), error = function(c) "left"); search()[2]
#-- require-conflicts-set-in-quietly
f <- function(w) require(dplyr, quietly = {w <- FALSE; TRUE}, warn.conflicts = w); print(f()); search()[2]
#-- require-conflicts-delayed-in-quietly
f <- function(w) require(tibble, quietly = {delayedAssign("w", stop("x")); TRUE}, warn.conflicts = w); print(f()); search()[2]
#-- require-conflicts-set-in-character-only
f <- function(w) require(dplyr, character.only = {w <- FALSE; FALSE}, warn.conflicts = w); print(f()); search()[2]
#-- require-conflicts-set-in-quietly-two-functions
g <- function(v) f(v); f <- function(w) require(dplyr, quietly = {w <- FALSE; TRUE}, warn.conflicts = w); print(g())
#-- require-conflicts-set-in-quietly-through-a-default
f <- function(w = v, v) require(dplyr, quietly = {v <- FALSE; TRUE}, warn.conflicts = w); print(f())
#-- require-conflicts-never-given
f <- function(w) require(dplyr, quietly = TRUE, warn.conflicts = w); print(f())
#-- library-conflicts-set-in-logical-return
f <- function(w) library(dplyr, logical.return = {w <- FALSE; TRUE}, warn.conflicts = w); f(); search()[2]
#-- library-conflicts-set-in-character-only
f <- function(w) library(dplyr, character.only = {w <- FALSE; FALSE}, warn.conflicts = w); f(); search()[2]
#-- library-conflicts-default-set-in-character-only
f <- function(w = TRUE) library(dplyr, character.only = {w <- FALSE; FALSE}, warn.conflicts = w); f(); search()[2]
#-- library-conflicts-delayed-in-logical-return
f <- function(w) library(tibble, logical.return = {delayedAssign("w", stop("x")); TRUE}, warn.conflicts = w); f(); search()[2]
#-- library-conflicts-given-delayed-in-logical-return
f <- function(w) library(tibble, logical.return = {delayedAssign("w", stop("x")); TRUE}, warn.conflicts = w)
tryCatch(f(FALSE), error = function(e, ...) conditionMessage(e)); search()[2]
#-- require-quietly-set-in-character-only
f <- function(q) require(tibble, quietly = q, character.only = {q <- TRUE; FALSE}); print(f())
#-- flags-with-a-class
library(stats, logical.return = I(TRUE)); library(stats, logical.return = structure(FALSE, class = "foo"))
p <- "tibble"; library(p, character.only = I(TRUE)); search()[2]; print(require(p, quietly = I(FALSE), character.only = I(TRUE)))
#-- flags-with-a-class-quietly
print(require(dplyr, quietly = I(TRUE), warn.conflicts = I(FALSE))); search()[2]
#-- flags-with-a-class-quietly-off
print(require(tibble, quietly = structure(FALSE, class = "foo"))); suppressWarnings(library(nopkg, logical.return = I(1), quietly = noquote(TRUE)))
#-- library-conflicts-with-a-class
library(dplyr, warn.conflicts = I(0)); search()[2]
#-- library-conflicts-with-a-method-not-called
Ops.foo <- function(e1, e2) { cat("called\n"); FALSE }; library(tibble, logical.return = structure(TRUE, class = "foo"), warn.conflicts = structure(TRUE, class = "foo"))
#-- flags-character-only-errors
stats <- "nopkg"; g <- function(v) tryCatch(library(stats, character.only = v), error = function(e, ...) conditionMessage(e))
g(NA); g(NaN); g("TRUE"); g(NULL); g(c(TRUE, FALSE)); g(logical(0)); g(list(TRUE)); g(I(NA)); g(1i)
#-- flags-logical-return-errors-attached
g <- function(v) tryCatch(library(utils, logical.return = v), error = function(e, ...) conditionMessage(e))
g(NA); g(NaN); g("yes"); g(NULL); g(c(TRUE, FALSE)); g(logical(0)); g("TRUE"); g(1i)
#-- flags-logical-return-errors-missing
g <- function(v) tryCatch(library(nopkg, logical.return = v), error = function(e, ...) conditionMessage(e))
g(NA); g("TRUE"); g(NULL); g(c(TRUE, FALSE)); g(logical(0)); g(list()); g(0)
#-- flags-quietly-errors
g <- function(v) tryCatch(require(tibble, quietly = v), error = function(e, ...) conditionMessage(e))
g(NA); g("yes"); g(NULL); g(c(TRUE, FALSE)); g(logical(0)); search()[2]
#-- library-quietly-not-read
library(tibble, quietly = NA); search()[2]
#-- library-quietly-read-for-a-missing-package
tryCatch(library(nopkg, logical.return = TRUE, quietly = NA), error = function(e, ...) conditionMessage(e))
#-- library-logical-return-na-stays-attached
tryCatch(library(tibble, logical.return = NA), error = function(e, ...) conditionMessage(e)); search()[2]
#-- require-conflicts-na
print(require(tibble, warn.conflicts = NA)); search()[2]
#-- require-conflicts-null
print(require(tibble, warn.conflicts = NULL)); search()[2]
#-- require-conflicts-two
print(require(tibble, warn.conflicts = c(TRUE, FALSE))); search()[2]
#-- require-conflicts-none
print(require(tibble, warn.conflicts = logical(0))); print(require(tibble, warn.conflicts = "TRUE")); search()[2]
#-- require-conflicts-na-quietly
print(require(tibble, quietly = TRUE, warn.conflicts = NA)); search()[2]
#-- require-conflicts-na-not-seen-outside
print(withCallingHandlers(require(tibble, warn.conflicts = NA), error = function(e, ...) cat("seen\n")))
#-- library-conflicts-errors
g <- function(v) tryCatch(library(tibble, warn.conflicts = v), error = function(e, ...) conditionMessage(e))
g(NA); g(NULL); g(c(TRUE, FALSE)); g(logical(0)); g("TRUE"); g(list(TRUE)); search()[2]
#-- partial-match-empty-full-names
options(warnPartialMatchArgs = TRUE)
library(stats, quietly = , logical.return = TRUE); print(require(stats, quietly = , character.only = FALSE))
#-- partial-match-empty-partial-name
options(warnPartialMatchArgs = TRUE); m <- function(w, ...) { cat("W:", conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
withCallingHandlers(library(stats, quiet = , logical.return = TRUE), warning = m)
withCallingHandlers(library(stats, quietly = , logic = TRUE), warning = m); withCallingHandlers(print(require(stats, quiet = , char = FALSE)), warning = m)
#-- partial-match-empty-in-dots
options(warnPartialMatchArgs = TRUE); m <- function(w, ...) { cat("W:", conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
f <- function(...) library(stats, ...); withCallingHandlers({ f(quietly = , logic = TRUE); f(quiet = , logical.return = TRUE) }, warning = m)
#-- require-empty-package-quietly
print(require(, quietly = TRUE)); print(require(package = , quietly = TRUE))
#-- require-empty-package-line
print(require(, quietly = FALSE)); search()[2]
#-- require-empty-package-order
say <- function(x, v) { cat(x, ""); v }
print(require(, quietly = say("quietly", TRUE), warn.conflicts = say("conflicts", TRUE), character.only = say("only", FALSE)))
#-- flags-empty-with-a-new-package
print(require(tibble, quietly = , warn.conflicts = , character.only = )); search()[2]
#-- logical-return-new-package-wrong-type
g <- function(v, ...) { r <- tryCatch(library(tibble, logical.return = v), error = function(e, ...) conditionMessage(e)); print(r); search()[2] }
g("TRUE")
#-- logical-return-new-package-wrong-types
g <- function(v) tryCatch(library(p, character.only = TRUE, logical.return = v), error = function(e, ...) cat(conditionMessage(e), "|", search()[2], "\n"))
p <- "tibble"; g(factor("TRUE")); p <- "dplyr"; g(NULL)
#-- logical-return-new-package-false-as-a-string
tryCatch(library(dplyr, logical.return = "FALSE"), error = function(e, ...) conditionMessage(e)); search()[2]
#-- logical-return-new-package-list
tryCatch(library(tibble, logical.return = list(TRUE)), error = function(e, ...) conditionMessage(e)); search()[2]
#-- logical-return-new-package-nothing-of-a-type
tryCatch(library(tibble, logical.return = character(0)), error = function(e, ...) conditionMessage(e)); search()[2]
#-- logical-return-new-package-function
tryCatch(library(tibble, logical.return = function(x) x), error = function(e, ...) conditionMessage(e)); search()[2]
#-- logical-return-new-package-formula
tryCatch(library(tibble, logical.return = y ~ x), error = function(e, ...) conditionMessage(e)); search()[2]
#-- logical-return-new-package-two
tryCatch(library(dplyr, logical.return = c(TRUE, FALSE)), error = function(e, ...) conditionMessage(e)); search()[2]
#-- logical-return-new-package-matrix
tryCatch(library(tibble, logical.return = matrix(TRUE, 1, 2)), error = function(e, ...) conditionMessage(e)); search()[2]
#-- logical-return-new-package-wrong-type-before-conflicts
say <- function(x, v) { cat(x, ""); v }
tryCatch(library(dplyr, warn.conflicts = say("conflicts", stop("s")), logical.return = say("logical", "x")), error = function(e, ...) conditionMessage(e)); search()[2]
#-- logical-return-new-package-numbers
library(tibble, logical.return = 1); library(dplyr, logical.return = 0L, warn.conflicts = FALSE); search()[2:3]
#-- logical-return-new-package-date
library(tibble, logical.return = as.Date("2020-01-01"))
#-- logical-return-na-after-the-report
tryCatch(library(dplyr, logical.return = NA), error = function(e, ...) conditionMessage(e)); search()[2]
#-- logical-return-nan-after-the-report
tryCatch(library(dplyr, logical.return = NaN), error = function(e, ...) conditionMessage(e)); search()[2]
#-- logical-return-none-after-the-report
tryCatch(library(dplyr, logical.return = logical(0)), error = function(e, ...) conditionMessage(e)); search()[2]
#-- logical-return-na-order
say <- function(x, v) { cat(x, ""); v }
tryCatch(library(dplyr, warn.conflicts = say("conflicts", FALSE), logical.return = say("logical", NA)), error = function(e, ...) conditionMessage(e)); search()[2]
#-- logical-return-na-conflicts-error
tryCatch(library(dplyr, logical.return = NA, warn.conflicts = stop("s")), error = function(e, ...) conditionMessage(e)); search()[2]
#-- logical-return-na-conflicts-na
tryCatch(library(dplyr, logical.return = NA, warn.conflicts = NA), error = function(e, ...) conditionMessage(e)); search()[2]
#-- logical-return-na-conflicts-string
tryCatch(library(dplyr, logical.return = NA, warn.conflicts = "x"), error = function(e, ...) conditionMessage(e)); search()[2]
#-- logical-return-na-conflicts-return
f <- function() { library(dplyr, logical.return = NA, warn.conflicts = return("back")); 1 }; f(); search()[2]
#-- tidyverse-conflicts-zero
suppressPackageStartupMessages(library(tidyverse, warn.conflicts = 0)); "package:tibble" %in% search()
#-- tidyverse-conflicts-one
suppressPackageStartupMessages(library(tidyverse, warn.conflicts = 1L)); suppressPackageStartupMessages(print(require(tidyverse, warn.conflicts = 1)))
#-- tidyverse-conflicts-one-require
suppressPackageStartupMessages(print(require(tidyverse, warn.conflicts = 1))); "package:dplyr" %in% search()
#-- partial-match-order-and-full-names
options(warnPartialMatchArgs = TRUE); m <- function(w, ...) { cat("W:", conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
withCallingHandlers(library(quiet = TRUE, logic = TRUE, package = stats), warning = m)
withCallingHandlers(print(require(char = FALSE, quietly = TRUE, pack = stats)), warning = m); withCallingHandlers(suppressPackageStartupMessages(ex = 1), warning = m)
#-- partial-match-quoted-name
options(warnPartialMatchArgs = TRUE); m <- function(w, ...) { cat("W:", conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
withCallingHandlers(library(stats, "quiet" = TRUE, logical.return = TRUE), warning = m)
#-- require-empty-package-in-dots
f <- function(...) require(...); print(f(, quietly = TRUE)); print(f(package = , quietly = TRUE))
#-- library-quietly-two-for-a-missing-package
tryCatch(library(nopkg, logical.return = TRUE, quietly = c(TRUE, FALSE)), error = function(e, ...) conditionMessage(e))
#-- library-quietly-string-for-a-missing-package
tryCatch(library(nopkg, logical.return = TRUE, quietly = "TRUE"), error = function(e, ...) conditionMessage(e))
#-- library-conflicts-factor
tryCatch(library(tibble, warn.conflicts = factor("TRUE")), error = function(e, ...) conditionMessage(e)); search()[2]
#-- empty-named-package-replaced
print(require(package = , stats, quietly = TRUE)); library(package = , stats, logical.return = TRUE)
p <- "stats"; print(require(pack = , p, character.only = TRUE)); print(require(package = , nopkg, quietly = TRUE))
#-- empty-named-package-in-dots
f <- function(...) require(...); print(f(package = , stats, quietly = TRUE)); print(f(package = , , quietly = TRUE))
g <- function(...) library(..., logical.return = TRUE); g(package = , stats)
