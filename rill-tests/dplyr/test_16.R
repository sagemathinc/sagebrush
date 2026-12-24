# Rill corpus: sample() in a verb of a function whose argument is missing, where()'s function without a group, and what
# across() and group_map() do with a function's argument (review of train 2)
#-- sample-size-a-column
library(dplyr)
d <- data.frame(z = 2)
h <- function(z) mutate(d, k = length(sample(5, z)))$k; h()
h <- function(size) mutate(data.frame(size = 2), k = length(sample(5, size = size)))$k; h()
h <- function(z) mutate(data.frame(z = 9), k = max(sample(z, 9)))$k; h()
h <- function(z) mutate(data.frame(z = TRUE), k = length(sample(2, 9, z)))$k; h()
h <- function(x) mutate(data.frame(x = 1:3), k = sort(sample(x)))$k; h()
h <- function(z) summarise(d, k = length(sample(5, z)))$k; h()
h <- function(z) filter(d, length(sample(5, z)) == 2)$z; h()
h <- function(z) length(sample(5, z)); h()
h <- function(z) mutate(data.frame(w = 1), k = length(sample(5, z)))$k
tryCatch(h(), error = function(e) cat("E:", conditionMessage(e), "\n"))
#-- sample-int-size-a-column
library(dplyr)
h <- function(z) mutate(data.frame(z = 2), k = length(sample.int(5, z)))$k; h()
h <- function(n) mutate(data.frame(n = 3), k = max(sample.int(n)))$k; h()
h <- function(replace) mutate(data.frame(replace = TRUE), k = length(sample.int(2, 9, replace)))$k; h()
#-- where-function-of-the-group
library(dplyr)
mutate(data.frame(x = 1:3), across(where(~ n() > 0), sum))$x
#-- where-function-of-the-group-in-pick
library(dplyr)
mutate(data.frame(x = 1:3), z = ncol(pick(where(~ length(.x) == n()))))$z
#-- formula-that-assigns-its-argument
library(dplyr)
mutate(data.frame(x = 1:3), across(x, ~ { .x <- .x * 2; .x }))$x
mutate(data.frame(x = 1:3), across(x, ~ { .x <- .x * 2; . }))$x
#-- formula-that-writes-its-argument
library(dplyr)
mutate(data.frame(x = 1:3), across(x, ~ deparse(substitute(.x))))$x
#-- formula-that-looks-its-argument-up
library(dplyr)
mutate(data.frame(x = 1:3, y = 4:6), across(x, ~ get("y")))$x
mutate(data.frame(x = 1:3), across(x, ~ exists(".x")))$x
#-- group-keep-after-the-function
library(dplyr)
d <- group_by(data.frame(g = 1:2, x = 3:4), g)
f <- function() { k <<- TRUE; function(a, b) ncol(a) }
k <- FALSE; group_map(d, f(), .keep = k)[[1]]
f <- function() { k <<- FALSE; function(a, b) data.frame(n = ncol(a)) }
k <- TRUE; group_modify(d, f(), .keep = k)$n
tryCatch(group_map(d, function(a) 1, .keep = stop("k")), error = function(e) cat("E:", conditionMessage(e), "\n"))
#-- group-walk-of-an-x
library(dplyr)
d <- group_by(data.frame(g = 1:2, x = 3:4), g)
tryCatch(group_walk(d, function(a, b) cat("ran"), .x = 3), error = function(e) cat("E:", conditionMessage(e), "\n"))
