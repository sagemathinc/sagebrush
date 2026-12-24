# Rill corpus: library() and require() of a package given as a factor, or as a string of a class, with
# character.only = TRUE, by name and through do.call().
#-- factor-not-attached
g <- function(e) tryCatch(e, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
say <- function(name, value) {cat(name, ""); value}
x <- factor("dplyr")
g(library(x, character.only = TRUE)); search()[2]
g(library(package = x, character.only = TRUE, logical.return = say("logical", TRUE), warn.conflicts = say("conflicts", TRUE)))
search()[2]
#-- factor-not-attached-require
say <- function(name, value) {cat(name, ""); value}
x <- factor("dplyr", levels = c("a", "dplyr"))
print(require(x, quietly = say("quietly", FALSE), warn.conflicts = say("conflicts", TRUE), character.only = TRUE)); search()[2]
#-- factor-not-attached-require-quietly
x <- factor("dplyr"); print(require(package = x, quietly = TRUE, character.only = TRUE)); search()[2]
#-- factor-attached-already
library(dplyr, warn.conflicts = FALSE); x <- factor("dplyr")
library(x, character.only = TRUE, logical.return = TRUE); print(require(x, character.only = TRUE))
#-- factor-other-values
g <- function(e) tryCatch(e, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
g(library(factor(c("dplyr", "tibble")), character.only = TRUE)); g(require(factor(c("dplyr", "tibble")), character.only = TRUE))
g(library(factor(NA), character.only = TRUE)); g(library(factor(""), character.only = TRUE)); g(library(factor(character(0)), character.only = TRUE))
g(library(factor("nopkg"), character.only = TRUE)); print(library(factor("nopkg"), character.only = TRUE, logical.return = TRUE, quietly = TRUE))
#-- factor-by-name
g <- function(e) tryCatch(e, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
x <- factor("dplyr"); g(library(x)); g(library(factor("dplyr"))); g(require(factor("dplyr"))); search()[2]
#-- factor-do-call
g <- function(e) tryCatch(e, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
g(do.call("library", list(factor("tibble"), character.only = TRUE))); search()[2]
do.call("library", list(factor("tibble"))); search()[2]
#-- factor-in-a-loop
for (p in factor("tibble")) print(library(p, character.only = TRUE, logical.return = TRUE)); search()[2]
#-- string-of-a-class
y <- structure("dplyr", class = "foo"); print(require(y, character.only = TRUE, warn.conflicts = FALSE)); search()[2]
library(structure("tibble", class = "foo"), character.only = TRUE); search()[2]
