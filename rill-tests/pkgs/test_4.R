# Rill corpus: library() and require(): what counts as one package name, which argument is evaluated when, errors
# inside an argument, and suppressPackageStartupMessages() around them.
#-- package-parts
g <- function(e) tryCatch(e, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
g(library(nopkg()))
g(library(nopkg(1)))
g(library(-1))
g(library(c("a", "b")))
g(library(c("a", "b"), character.only = TRUE))
g(library(character(0), character.only = TRUE))
g(library(NULL, character.only = TRUE))
g(library(3, character.only = TRUE))
#-- require-parts
g <- function(e) tryCatch(e, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
g(require(c("a", "b"), character.only = TRUE))
g(require(nopkg(1)))
g(require(character(0), character.only = TRUE))
#-- library-order
say <- function(name, value) {cat(name, ""); value}
library(nopkg, quietly = say("quietly", TRUE), logical.return = say("logical", TRUE), character.only = say("only", FALSE),
        warn.conflicts = say("conflicts", TRUE))
library(say("package", "nopkg"), logical.return = say("logical", TRUE), character.only = say("only", TRUE), quietly = TRUE)
library(stats, quietly = say("quietly", TRUE), logical.return = say("logical", TRUE), warn.conflicts = say("conflicts", 1))
#-- require-order
say <- function(name, value) {cat(name, ""); value}
print(require(nopkg, quietly = say("quietly", TRUE), warn.conflicts = say("conflicts", TRUE), character.only = say("only", FALSE)))
print(require(stats, quietly = say("quietly", TRUE), character.only = say("only", FALSE)))
#-- library-visible
library(nopkg, logical.return = TRUE, quietly = TRUE)
library(stats, logical.return = TRUE)
library(stats)
require(stats)
require(nopkg, quietly = TRUE)
library(nopkg, logical.return = FALSE + 1, quietly = 2)
#-- argument-errors
g <- function(e) tryCatch(e, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
g(library(nopkg, character.only = stop("only")))
g(library(stop("package"), character.only = TRUE))
g(library(nopkg, logical.return = stop("logical")))
g(library(nopkg, logical.return = TRUE, quietly = stop("quietly")))
g(require(nopkg, quietly = stop("quietly")))
#-- suppress-given-back
g <- function(e) tryCatch(e, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
g(suppressPackageStartupMessages(stop("in it")))
f <- function() suppressPackageStartupMessages(return("back"))
f()
for (i in 1:3) suppressPackageStartupMessages(break)
i
suppressPackageStartupMessages(suppressPackageStartupMessages(library(stats)))
require(nopkg)
