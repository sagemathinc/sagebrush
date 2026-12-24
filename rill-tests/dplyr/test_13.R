# Rill corpus: the .env pronoun, and the errors of all_of(), of `&` between two columns and of stopifnot() in a dplyr
# verb's argument.  Recorded on R 4.5.3 with dplyr 1.2.1.
#-- env-pronoun
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), v = 1:3)
v <- 9
mutate(d, z = .env$v)
mutate(d, z = .env[["v"]] + v)
mutate(d, .env$v)
#-- env-pronoun-function
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), v = 1:3)
f <- function(v) filter(d, v == .env$v)
f(2)
h <- function(d, x) { v <- 100; mutate(d, z = {{ x }} + .env$v) }
v <- 5
h(d, .env$v)
h(d, v)
#-- env-pronoun-missing
library(dplyr, warn.conflicts = FALSE)
tryCatch(mutate(data.frame(v = 1:3), z = .env$nope), error = function(e) cat(conditionMessage(e), "\n"))
#-- all-of-lost
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), v = 1:3)
for (n in c(1, 2, 3, 5, 6)) tryCatch(select(d, all_of(letters[1:n])), error = function(e) cat(conditionMessage(e), "\n"))
x <- c("v", "q")
tryCatch(select(d, -all_of(x)), error = function(e) cat(conditionMessage(e), "\n"))
#-- select-and-columns
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), v = 1:3)
tryCatch(select(d, g & v), error = function(e) cat(conditionMessage(e), "\n"))
names(select(d, g & !v))
#-- mask-stopifnot
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), v = 1:3)
h <- function(d) tryCatch(mutate(d, z = stopifnot(v > 1)), error = function(e) cat(conditionMessage(e), "\n"))
h(d)
tryCatch(filter(d, sum(stopifnot("k" = FALSE)) > 1), error = function(e) cat(conditionMessage(e), "\n"))
