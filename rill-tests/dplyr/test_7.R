#-- verb-arguments-through-dots
suppressPackageStartupMessages(library(dplyr)); d <- data.frame(x = 1:4, g = c("a", "b", "a", "b")); x <- 50
f <- function(d, ...) mutate(d, ...); f(d, y = x * 2); f(d, x * 2); f(d, y = x, z = y + 1)
f <- function(d, ...) filter(d, ...); f(d, x > 2); f(d, x > 1, g == "a")
f <- function(d, ...) summarise(d, ...); f(d, m = mean(x), k = m + 1); f(d, mean(x))
f <- function(d, ...) arrange(d, ...); f(d, -x); f(d, g, desc(x))
f <- function(d, ...) count(d, ...); f(d, g, sort = TRUE); f(d, x > 2)
f <- function(d, ...) mutate(d, z = x, ...); f(d, y = x + z)
f <- function(d, ...) g(d, ...); g <- function(d, ...) mutate(d, ...); f(d, y = x * 2)
lapply(list(d, d), summarise, s = sum(x))[[2]]
#-- verb-arguments-through-dots-no-variable
suppressPackageStartupMessages(library(dplyr)); d <- data.frame(x = 1:4)
f <- function(d, ...) mutate(d, ...); f(d, y = x * 2)
f <- function(d, ...) filter(d, ...); f(d, x > 2)
#-- verb-arguments-through-dots-grouped
suppressPackageStartupMessages(library(dplyr)); d <- data.frame(x = 1:4, g = c("a", "b", "a", "b"))
f <- function(d, ...) summarise(group_by(d, g), ...); f(d, m = mean(x), n = n())
f <- function(d, ...) mutate(group_by(d, g), ...); f(d, m = mean(x))
f <- function(d, ...) group_by(d, ...) %>% summarise(m = mean(x)); f(d, g)
#-- verb-arguments-keep-their-caller
suppressPackageStartupMessages(library(dplyr)); d <- data.frame(x = 1:4)
h <- function() { k <- 10; f <- function(d, ...) { k <- 1; mutate(d, ...) }; f(d, y = x * k) }; h()
f <- function(d, ...) { i <- "g"; mutate(d, ...) }; i <- "x"; f(d, y = .data[[i]])
#-- verb-arguments-used-as-values
suppressPackageStartupMessages(library(dplyr)); d <- data.frame(x = 1:4); x <- 50
f <- function(d, ...) mutate(d, y = sum(...)); f(d, x)
f <- function(d, v) mutate(d, y = v); f(d, x)
f <- function(d, ...) mutate(d, y = ..1, z = ..1 * 2); f(d, x)
f <- function(d, ...) filter(d, ..1); f(d, x > 2)
#-- with-as-a-callback
a <- 100
sapply(list(list(a = 1)), with, a); vapply(list(list(a = 1), list(a = 2)), with, 1, a * 2)
sapply(list(data.frame(a = 1:3), data.frame(a = 4:6)), with, a)
lapply(list(data.frame(a = 1:3)), with, sum(a))
#-- with-promise-error-calls
delayedAssign("z", log("a")); with(list(k = 5), mean(z))
#-- verb-arguments-already-evaluated
suppressPackageStartupMessages(library(dplyr)); d <- data.frame(x = 1:4); x <- 50; k <- 5
f <- function(d, ...) { a <- c(...); mutate(d, ...) }; f(d, y = k * 2); f(d, y = x)
#-- select-helpers-through-dots
suppressPackageStartupMessages(library(dplyr)); d <- data.frame(x1 = 1:2, x2 = 3:4, g = 5:6)
f <- function(d, ...) select(d, ...); f(d, starts_with("x")); f(d, g, everything()); f(d, -ends_with(c("1", "g")))
f(d, all_of("g"))
#-- with-promise-warning-calls
delayedAssign("z", { warning("w"); 2 }); with(list(k = 5), paste(z))
delayedAssign("z", as.integer("a")); with(list(k = 5), rev(z))
with(list(k = 5), matrix(as.integer("a")))
#-- with-promise-error-caught
delayedAssign("z", stop("a")); tryCatch(with(list(k = 5), rev(z)), error = function(e) conditionMessage(e))
#-- with-promise-error-names-once
delayedAssign("z", stop("a")); with(list(k = 5), sum(mean(z)))
#-- with-nested-closure-error-calls
with(list(k = 5), rev(rev(stop("a"))))
#-- drop-tibble
suppressPackageStartupMessages(library(dplyr))
d <- tibble(x = 1:3, y = 4:6)
tryCatch(d[drop = TRUE, drop = FALSE], error = function(e) conditionMessage(e))
tryCatch(d[1, drop = TRUE, drop = FALSE], error = function(e) conditionMessage(e))
tryCatch(d[1, 1, drop = TRUE, drop = FALSE], error = function(e) conditionMessage(e))
tryCatch(d[drop = , drop = ], error = function(e) conditionMessage(e))
picks <- function(x, ...) x[...]
tryCatch(picks(d, 1, 1, drop = TRUE, drop = FALSE), error = function(e) conditionMessage(e))
tryCatch(picks(group_by(d, x), 1, 1, drop = TRUE, drop = FALSE), error = function(e) conditionMessage(e))
picks(d, , "x", drop = TRUE)
picks(d, , "x", drop = FALSE)
