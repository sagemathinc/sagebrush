# Rill corpus: library() and require(): when a new package is attached and when it is taken away again, arguments the
# caller itself wasn't given, arguments named in part, the frames of functions called in an argument, and texts.
#-- partial-names-order
options(warnPartialMatchArgs = TRUE); library(log = FALSE, char = FALSE, quiet = TRUE, pack = stats); cat("after\n")
#-- partial-names-before-evaluation
options(warnPartialMatchArgs = TRUE); library(stats, char = {warning("in it"); FALSE}); cat("after\n")
#-- partial-names-dots
options(warnPartialMatchArgs = TRUE); f <- function(...) library(...); f(stats, quiet = TRUE); cat("after\n")
#-- partial-names-none
options(warnPartialMatchArgs = TRUE); library(stats, quietly = TRUE); suppressPackageStartupMessages(expr = 2)
#-- partial-names-suppress
options(warnPartialMatchArgs = TRUE); suppressPackageStartupMessages(ex = 1)
#-- numbers-as-flags
print(is.logical(library(stats, logical.return = 0)))
print(library(stats, logical.return = 2))
suppressWarnings(print(require(nopkg, quietly = 0)))
print(require(nopkg, quietly = 2))
#-- package-factor-and-string-call
g <- function(e) tryCatch(e, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
p <- factor("nopkg", levels = c("a", "nopkg"))
g(library(p, character.only = TRUE))
print(library(factor("stats"), character.only = TRUE, logical.return = TRUE))
g(library("nopkg"()))
#-- frames-library
g <- function(value = TRUE) {print(sys.nframe()); value}
library(stats, character.only = !g(), logical.return = g())
library(g("stats"), character.only = TRUE)
library(tibble, logical.return = g(FALSE), warn.conflicts = g())
#-- frames-require
g <- function(value = TRUE) {print(sys.nframe()); value}
require(g("nopkg"), character.only = g(), quietly = g())
require(tibble, quietly = g(), warn.conflicts = g())
#-- frames-suppress
g <- function() {print(sys.nframe()); TRUE}
x <- suppressPackageStartupMessages(g())
x <- suppressPackageStartupMessages(suppressPackageStartupMessages(g()))
#-- name-error-first
g <- function(e) tryCatch(e, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
g(library(c("a", "b"), logical.return = stop("logical")))
g(library("", logical.return = stop("logical")))
g(require(c("a", "b"), character.only = TRUE, quietly = stop("quietly")))
g(require(c("stats", "utils"), character.only = TRUE))
#-- require-character-0-line
x <- require(character(0), character.only = TRUE); x
suppressPackageStartupMessages(require(NULL))
#-- new-package-order
say <- function(name, value) {message(name, " ", search()[2]); value}
library(tibble, quietly = say("quietly", TRUE), warn.conflicts = say("conflicts", TRUE), logical.return = say("logical", TRUE))
#-- new-package-order-require
say <- function(name, value) {message(name, " ", search()[2]); value}
require(say("package", "tibble"), warn.conflicts = say("conflicts", TRUE), quietly = say("quietly", FALSE), character.only = TRUE)
#-- new-package-usable
library(dplyr, logical.return = {x <- tibble(a = 1:2); TRUE})
print(x$a)
#-- new-package-usable-conflicts
library(dplyr, warn.conflicts = {x <- tibble(a = 1); TRUE})
print(x$a)
#-- logical-return-error-attached
r <- try(library(dplyr, logical.return = stop("l")), silent = TRUE); search()[2:3]
library(dplyr)
#-- logical-return-jumps-attached
f <- function() {library(dplyr, logical.return = return("back")); "end"}; f(); search()[2:3]
for (i in 1:3) library(tibble, logical.return = {if (i == 1) break; TRUE}); i; search()[2:4]
#-- conflicts-error-not-attached
g <- function(e) tryCatch(e, error = function(e, ...) cat("E:", conditionMessage(e), search()[2], "\n"))
g(library(tibble, warn.conflicts = stop("conflicts"))); search()[2]
g(library(tibble, warn.conflicts = no_such_flag)); search()[2]
library(tibble); search()[2]
#-- conflicts-jumps-not-attached
f <- function() {library(dplyr, warn.conflicts = return("back")); "end"}; f(); search()[2]
f <- function() {require(dplyr, warn.conflicts = return("back")); "end"}; f(); search()[2]
for (i in 1:3) library(tibble, warn.conflicts = {if (i == 1) break; TRUE}); i; search()[2]
#-- conflicts-error-require
print(require(tibble, warn.conflicts = stop("conflicts"))); search()[2]
print(require(tibble)); search()[2]
#-- conflicts-error-require-quietly
print(require(tibble, warn.conflicts = stop("conflicts"), quietly = TRUE)); search()[2]
#-- conflicts-error-takes-position-2
r <- try(library(tibble, warn.conflicts = {library(dplyr, warn.conflicts = FALSE); stop("w")}), silent = TRUE); search()[2:3]
exists("mutate"); exists("as_tibble")
#-- conflicts-error-takes-list
r <- try(library(tibble, warn.conflicts = {attach(list(a = 1), name = "mine"); stop("w")}), silent = TRUE); search()[2:3]
exists("a")
#-- library-inside-library
library(dplyr, warn.conflicts = library(tibble, logical.return = TRUE)); search()[2:4]
#-- library-inside-logical-return
library(tibble, logical.return = library(dplyr, logical.return = TRUE)); search()[2:4]
#-- require-inside-require
require(dplyr, warn.conflicts = require(tibble)); search()[2:4]
#-- quietly-keeps-the-text
library(dplyr, quietly = TRUE)
#-- quietly-keeps-the-text-require
print(require(dplyr, quietly = TRUE)); print(require(dplyr))
#-- require-new-package
require(dplyr)
#-- require-new-package-no-conflicts
x <- require(dplyr, warn.conflicts = FALSE); x
#-- not-given-conflicts
f <- function(w) library(dplyr, warn.conflicts = w); f()
#-- not-given-conflicts-require
f <- function(w) require(dplyr, warn.conflicts = w); h <- function(v) f(v); h()
#-- not-given-conflicts-dots
f <- function(...) library(dplyr, ...); h <- function(w) f(warn.conflicts = w); h()
#-- not-given-own-default
f <- function(w = FALSE) library(dplyr, warn.conflicts = w); f(); search()[2]
#-- not-given-default-of-the-caller
f <- function(w = FALSE) library(dplyr, warn.conflicts = w); h <- function(v) f(v); h()
#-- not-given-errors
g <- function(e) tryCatch(e, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
f <- function(a) library(dplyr, warn.conflicts = (a)); g(f()); search()[2]
f <- function(a) library(tibble, logical.return = a); g(f()); search()[2]
f <- function(a) library(stats, character.only = a); g(f())
f <- function(a) library(nopkg, logical.return = TRUE, quietly = a); g(f())
f <- function(a) require(nopkg, quietly = a); g(f())
f <- function(a) require(a, character.only = TRUE); g(f())
#-- attached-under-the-name-na
g <- function(e) tryCatch(e, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
attach(list(a = 1), name = "package:NA")
print(require(NA)); print(require(NA_character_)); g(library(NA)); print(library("NA", logical.return = TRUE))
#-- suppress-nested
suppressPackageStartupMessages({suppressPackageStartupMessages(1); x <- suppressWarnings(require(nopkg))}); x
suppressPackageStartupMessages(library(dplyr)); search()[2]
#-- suppress-error-inside
g <- function(e) tryCatch(e, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
g(suppressPackageStartupMessages(library(dplyr, warn.conflicts = stop("w"))))
g(suppressPackageStartupMessages())
library(dplyr)
#-- quietly-attaches-the-package
require(tibble, quietly = {library(tibble); TRUE}); search()[2:3]
#-- quietly-attaches-the-package-recursion
f <- function(n) require(tibble, quietly = if (n > 0) f(n - 1) else FALSE); f(3); search()[2:4]
#-- quietly-attaches-conflicts-unforced
print(require(tibble, warn.conflicts = stop("a"), quietly = {library(tibble); TRUE})); search()[2:3]
#-- quietly-attaches-conflicts-unforced-line
require(tibble, quietly = {library(tibble); FALSE}, warn.conflicts = stop("w")); search()[2:3]
#-- quietly-attaches-text-once
require(dplyr, quietly = {library(dplyr); FALSE}); search()[2:3]
#-- quietly-attaches-under-the-name
one <- function(name, value) {attach(list(a = 1), name = name); value}
print(require(nopkg, quietly = one("package:nopkg", FALSE))); search()[2:3]
print(require(NA, quietly = one("package:NA", TRUE), character.only = TRUE)); search()[2:3]
#-- logical-return-attaches-under-the-name
g <- function(e) tryCatch(e, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
g(library(nopkg, logical.return = {attach(list(a = 1), name = "package:nopkg"); FALSE})); search()[2:3]
#-- not-given-default-chain
f <- function(w, v = w) library(dplyr, warn.conflicts = v); f(); search()[2]
#-- not-given-default-chain-given
f <- function(w, v = w) library(dplyr, warn.conflicts = v); f(FALSE); search()[2]
#-- not-given-default-chain-value
f <- function(w = FALSE, v = w) library(dplyr, warn.conflicts = v); f(); search()[2]
#-- not-given-default-chain-require
f <- function(w, v = w) print(require(dplyr, warn.conflicts = v)); f(); search()[2]
#-- not-given-default-chain-three
f <- function(a, b = a, cc = b) library(tibble, warn.conflicts = cc); f(); search()[2]
#-- not-given-default-chain-passed-on
g <- function(x) library(dplyr, warn.conflicts = x); f <- function(a, b = a) g(b); f(); search()[2]
#-- not-given-default-of-itself
f <- function(v = v) library(dplyr, warn.conflicts = v); f(); search()[2]
#-- not-given-default-expression
g <- function(e) tryCatch(e, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
f <- function(w, v = (w)) library(dplyr, warn.conflicts = v); g(f()); search()[2]
f <- function(p, q = p) require(q, character.only = TRUE); g(f())
#-- not-given-assigned
f <- function(w, v = w) {w <- FALSE; library(dplyr, warn.conflicts = v)}; f(); search()[2]
#-- not-given-evaluated
f <- function(w, v = w) {w <- FALSE; v; rm(w); library(dplyr, warn.conflicts = v)}; f(); search()[2]
#-- not-given-dots-evaluated
f <- function(...) {list(...); library(dplyr, ...)}; h <- function(w) f(warn.conflicts = w); h(FALSE); search()[2]
#-- not-given-dots-element
f <- function(..., v = ..1) library(dplyr, warn.conflicts = v); f(); search()[2]
#-- not-given-dots-element-given
f <- function(..., v = ..1) library(dplyr, warn.conflicts = v); f(FALSE); search()[2]
#-- given-by-with
with(list(w = FALSE), library(dplyr, warn.conflicts = w)); search()[2]
#-- conflicts-error-takes-list-keeps-functions
library(tibble)
r <- try(library(dplyr, warn.conflicts = {attach(list(a = 1), name = "mine"); stop("w")}), silent = TRUE); search()[2:4]
tibble(a = 1)$a
nrow(mutate(data.frame(x = 1:3), y = x))
#-- conflicts-error-keeps-a-saved-function
r <- try(library(dplyr, warn.conflicts = {f <- mutate; stop("w")}), silent = TRUE); search()[2]; exists("mutate")
nrow(f(data.frame(x = 1:3), y = x))
#-- failed-line-between-warnings
f <- function() {warning("a"); x <- require(""); warning("b"); x}; f()
#-- failed-quietly-keeps-the-warning
f <- function() {warning("a"); require("", quietly = TRUE); 1}; f()
#-- not-given-dots-element-without-dots
f <- function() library(tibble, warn.conflicts = ..1); r <- try(f(), silent = TRUE); class(r); search()[2]
#-- conflicts-error-full-name
r <- try(library(dplyr, warn.conflicts = stop("w")), silent = TRUE); exists("mutate"); exists("dplyr::mutate")
#-- conflicts-error-saved-function-in-sapply
r <- try(library(dplyr, warn.conflicts = {f <- n_distinct; stop("w")}), silent = TRUE); search()[2]
f(c(1, 1, 2)); sapply(list(1, 1:2), f)
library(dplyr, warn.conflicts = FALSE); f(c(1, 1)); n_distinct(1:4)
#-- argument-evaluated-in-local
g <- function(v) {v; library(dplyr, warn.conflicts = v)}
local({w <- FALSE; g(w)}); search()[2]
#-- package-evaluated-in-local
g <- function(v) {v; library(v, character.only = TRUE)}
local({w <- "tibble"; g(w)}); search()[2]
#-- do-call-not-given
f <- function(w) do.call("library", list("dplyr", warn.conflicts = quote(w))); f(); search()[2]
#-- do-call-given
f <- function(w) do.call("library", list("dplyr", warn.conflicts = w)); f(FALSE); search()[2]
#-- conflicts-error-saved-function-then-another-package
r <- try(library(dplyr, warn.conflicts = {f <- n_distinct; stop("w")}), silent = TRUE); library(tibble); f(1:3)
#-- conflicts-error-saved-functions-of-two-packages
r <- try(library(dplyr, warn.conflicts = {f <- n_distinct; stop("w")}), silent = TRUE)
r <- try(library(tibble, warn.conflicts = {g <- tibble; stop("w")}), silent = TRUE); f(1:3); g(a = 1)$a; search()[2]
