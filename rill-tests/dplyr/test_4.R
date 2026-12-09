# Rill corpus: dplyr fixes from the landing's final review (#7763): named x and y in the set operations and
# setdiff()'s type, the duplicate-name refusal, nested exclusions in select()'s c(), matches() with POSIX classes,
# and .data$x beside a local x.  Recorded on R 4.5.3 with dplyr 1.2.1.
#-- sets-named-arguments
library(dplyr, warn.conflicts = FALSE)
print(setdiff(y = c(1, 2), x = c(2, 3))); print(union(y = c(3, 2), x = c(1, 2)))
print(intersect(y = 1:3, x = 2:5)); print(setequal(y = 1:2, x = 2:1))
print(setdiff(y = 2, 1:3)); print(union(1:2, x = 5L))
#-- setdiff-keeps-x-type
library(dplyr, warn.conflicts = FALSE)
print(typeof(setdiff(1:3, 2))); print(setdiff(1:3, 2)); print(typeof(setdiff(c(1, 2), 2L)))
print(typeof(setdiff(c(TRUE, FALSE), 1L))); print(setdiff(c(TRUE, FALSE), 1L)); print(setdiff(1:3, 2.5))
print(setdiff(c(a = 1L, b = 2L), 2)); print(setdiff(c(1, NaN, NaN, NA, 1), 3))
print(typeof(union(1:3, 2))); print(typeof(intersect(1:3, 2)))
#-- mutate-duplicate-names
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1, a = 2, b = 3, check.names = FALSE)
tryCatch(mutate(d, z = a), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(mutate(d, b = NULL), error = function(e) cat(conditionMessage(e), "\n"))
#-- duplicate-names-other-verbs
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1, a = 2, b = 3, check.names = FALSE)
f <- function(e) tryCatch(e, error = function(err) conditionMessage(err))
print(f(filter(d, b > 0))); print(f(arrange(d, b))); print(f(mutate(d))); print(names(select(d, b)))
#-- select-nested-exclusions
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1, b = 2, c = 3)
print(names(select(d, c(a, -a, -b)))); print(names(select(d, c(-a, b)))); print(names(select(d, c(a, c(-b)))))
print(names(select(d, c(b, -c(a, b), c)))); print(names(select(d, c(a, b, -b))))
#-- matches-posix-classes
library(dplyr, warn.conflicts = FALSE)
print(names(select(data.frame(a1 = 1, b = 2), matches("[[:digit:]]"))))
d <- data.frame(a1 = 1, B2 = 2, c = 3, x.y = 4)
print(names(select(d, matches("^[[:upper:]]")))); print(names(select(d, matches("^[[:upper:]]", ignore.case = FALSE))))
print(names(select(d, matches("[[:punct:]]")))); print(names(select(d, matches("^[^[:digit:]]+$"))))
print(names(select(d, matches("[[:alpha:]][[:digit:]]"))))
#-- data-pronoun-beside-local
library(dplyr, warn.conflicts = FALSE)
print(mutate(data.frame(x = 1:2), z = {x <- 9; .data$x})$z)
print(mutate(data.frame(x = 1:2), z = {x <- 9; x})$z)
print(mutate(data.frame(x = 1:2), z = {x <- 9; .data[["x"]]})$z)
print(mutate(data.frame(x = 1:2), z = .data$x * 10)$z)
