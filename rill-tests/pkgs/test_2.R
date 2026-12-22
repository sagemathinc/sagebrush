# Rill corpus: library() and require() force each argument only when R does (character.only, then logical.return;
# quietly and warn.conflicts only when a package is attached, and require()'s quietly when it isn't attached), an
# error or a warning in a forced argument is in their frame, and do.call() passes them a package as a value.
#-- library-attached-quietly-unforced
library(stats, quietly = {marker <- TRUE; TRUE}); exists("marker")
#-- library-attached-quietly-stop-unforced
library(stats, quietly = stop("boom")); cat("after\n")
#-- library-attached-warn-conflicts-unforced
library(stats, warn.conflicts = stop("w")); cat("after\n")
#-- library-missing-quietly-unforced
library(nopkg, quietly = stop("q"))
#-- library-missing-warn-conflicts-unforced
library(nopkg, warn.conflicts = stop("w"))
#-- library-logical-return-forced
library(stats, logical.return = stop("l"))
#-- library-logical-return-forced-missing
library(nopkg, logical.return = stop("l"))
#-- library-logical-return-forced-in-function
f <- function() library(stats, logical.return = stop("l")); f()
#-- library-character-only-forced-first
library(stats, logical.return = stop("l"), character.only = stop("c"))
#-- library-character-only-stop
library(stop("x"), character.only = TRUE)
#-- library-logical-return-unbound
library(stats, logical.return = undefined_var)
#-- library-logical-return-unbound-in-function
f <- function() library(stats, logical.return = undefined_var); f()
#-- library-logical-return-error-in-closure
g <- function() stop("in g"); library(stats, logical.return = g())
#-- library-logical-return-warning
library(stats, logical.return = log(-1:"a"))
#-- library-logical-return-caught
tryCatch(library(nopkg, logical.return = stop("l")), error = function(e) cat("caught:", conditionMessage(e), "\n"))
#-- require-attached-quietly-unforced
require(stats, quietly = {marker <- TRUE; TRUE}); exists("marker")
#-- require-attached-warn-conflicts-unforced
require(stats, warn.conflicts = stop("w")); cat("after\n")
#-- require-missing-quietly-forced
require(nopkg, quietly = stop("q"))
#-- require-missing-quietly-forced-in-function
f <- function() require(nopkg, quietly = stop("q")); f()
#-- require-missing-warn-conflicts-unforced
require(nopkg, warn.conflicts = stop("w"))
#-- require-empty-quietly
x <- require("", quietly = TRUE); print(x)
#-- require-na-quietly
x <- require(NA, quietly = TRUE); print(x)
#-- require-na
x <- require(NA); print(x)
#-- do-call-library-string
do.call("library", list("stats")); cat("after\n")
#-- do-call-library-symbol
do.call(library, list(quote(stats))); cat("after\n")
#-- do-call-require-missing
x <- do.call("require", list("nopkg")); print(x)
