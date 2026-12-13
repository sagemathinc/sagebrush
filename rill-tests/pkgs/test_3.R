# Rill corpus: library() and require() through forwarded `...` and do.call(), deep in a recursion, with the flag
# values and package forms R accepts, quietly failures, useFancyQuotes, and suppressPackageStartupMessages().
#-- library-deep-recursion
f <- function(n) { if (n == 0L) return(FALSE); library(stats, character.only = f(n - 1L)); FALSE }; print(f(300L))
#-- require-deep-recursion
f <- function(n) { if (n == 0L) return(FALSE); require(stats, character.only = f(n - 1L)); FALSE }; print(f(300L))
#-- library-forwarded-dots
f <- function(...) library(...); f(stats); cat("after\n")
#-- require-forwarded-dots
f <- function(...) require(...); print(f(stats))
#-- library-forwarded-dots-missing
f <- function(...) library(...); f(nopkg)
#-- do-call-library-function-string
do.call(library, list("stats")); cat("after\n")
#-- library-logical-return-integer
print(library(stats, logical.return = 1L))
#-- require-named-character-only
p <- c(pkg = "stats"); print(require(p, character.only = TRUE))
#-- library-empty-quietly
library(stats, quietly = ); cat("after\n")
#-- library-missing-logical-return-quietly
print(library(nopkg, logical.return = TRUE, quietly = TRUE))
#-- require-empty-quietly-printed
print(require("", quietly = TRUE))
#-- require-character-0
x <- require(character(0), character.only = TRUE); print(x)
#-- require-character-0-quietly
print(require(character(0), character.only = TRUE, quietly = TRUE))
#-- library-call-as-package
library(f())
#-- library-call-with-arguments
library(f(1))
#-- library-true
tryCatch(library(TRUE), error = function(e) print(conditionMessage(e)))
#-- library-number
library(1)
#-- library-plain-quotes
options(useFancyQuotes = FALSE); library(nopkg)
#-- require-plain-quotes
options(useFancyQuotes = FALSE); require(nopkg)
#-- require-plain-quotes-invalid
options(useFancyQuotes = FALSE); require("")
#-- suppress-library-default
suppressPackageStartupMessages(library(stats)); cat("after\n")
#-- suppress-require-missing
x <- suppressPackageStartupMessages(require(nopkg)); print(x)
#-- suppress-value
x <- suppressPackageStartupMessages(1); print(x)
#-- suppress-visible
suppressPackageStartupMessages(1)
#-- suppress-invisible
suppressPackageStartupMessages(invisible(1))
#-- suppress-library-missing
suppressPackageStartupMessages(library(nopkg))
#-- suppress-stop
suppressPackageStartupMessages(stop("x"))
#-- suppress-warning
suppressPackageStartupMessages(as.integer("a"))
#-- suppress-missing-expr
suppressPackageStartupMessages()
#-- library-partial-match-warning
options(warnPartialMatchArgs = TRUE); library(stats, quiet = TRUE); cat("after\n")
#-- require-partial-match-warning
options(warnPartialMatchArgs = TRUE); x <- require(stats, char = FALSE); print(x)
#-- library-inf
library(Inf)
#-- library-inf-caught
tryCatch(library(Inf), error = function(e) cat("caught\n")); cat("continued\n")
#-- library-nan
library(NaN)
#-- library-minus-inf
library(-Inf)
#-- library-na-real
library(NA_real_)
#-- library-fraction
library(1.5)
#-- library-large
library(1e20)
#-- library-integer
library(1L)
#-- require-inf
x <- require(Inf); print(x)
#-- require-nan
x <- require(NaN); print(x)
