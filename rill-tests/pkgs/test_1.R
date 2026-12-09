# Rill corpus: library() and require() of R's default packages (attached from the start), of a package R doesn't
# have, and search(): what each writes and returns.
#-- library-default-silent
library(stats); cat("ok\n")
#-- library-default-string
library("utils"); cat("ok\n")
#-- library-every-default
library(base); library(methods); library(datasets); library(utils); library(grDevices); library(graphics)
#-- library-value
print(library(stats))
#-- library-value-assigned
x <- library(graphics); print(x)
#-- library-character-only
p <- "stats"; library(p, character.only = TRUE); cat("ok\n")
#-- library-character-only-unbound
library(stats, character.only = TRUE)
#-- library-symbol-not-its-value
p <- "stats"; library(p)
#-- library-missing
library(nopkg)
#-- library-missing-string
library("nopkg"); cat("not reached\n")
#-- library-missing-quietly
library(nopkg, quietly = TRUE)
#-- library-missing-in-function
f <- function() library(nopkg); f()
#-- library-missing-logical-return
library(nopkg, logical.return = TRUE)
#-- library-missing-logical-return-assigned
ok <- library(nopkg, logical.return = TRUE); print(ok)
#-- library-default-logical-return
print(library(stats, logical.return = TRUE))
#-- library-missing-caught
tryCatch(library(nopkg), error = function(e) cat("caught:", conditionMessage(e), "\n"))
#-- library-na
library(NA)
#-- library-empty
library("")
#-- library-empty-in-function
f <- function() library(""); f()
#-- library-unused-argument
library(pkg = "stats")
#-- library-partial-argument
library(stats, quiet = TRUE); cat("ok\n")
#-- require-default
print(require(stats))
#-- require-default-invisible
require(utils)
#-- require-missing
require(nopkg)
#-- require-missing-value
x <- require(nopkg); print(x)
#-- require-missing-quietly
x <- require(nopkg, quietly = TRUE); print(x)
#-- require-missing-in-function
f <- function() require(nopkg); f()
#-- require-missing-named
require(package = nopkg)
#-- require-empty
x <- require(""); print(x)
#-- require-in-if
if (!require(nopkg)) cat("fallback\n")
#-- require-character-only
p <- "nopkg"; x <- require(p, character.only = TRUE); print(x)
#-- search-default
print(search())
#-- search-length
length(search())
