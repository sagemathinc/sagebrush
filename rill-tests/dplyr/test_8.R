# Rill corpus: the program's own functions inside dplyr's verbs, called, passed on or written there, what they see of
# the data, and whose error a verb names.
#-- functions-called
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("u", "v", "u"), x = 1:3, y = c(2.5, NA, 1)); gd <- group_by(d, g)
f <- function(v) { w <- v * 2; w + 1 }; mutate(d, k = f(x)); mutate(gd, k = f(x), m = f(k)); b <- function(v) v > 1; filter(d, b(x)); filter(gd, b(x), b(y))
a <- function(v, ...) mean(v, ...); summarise(gd, m = a(y, na.rm = TRUE), n = n()); summarise(d, a(x)); arrange(d, f(-x)); count(d, k = b(x)); group_by(d, k = b(x)) |> summarise(n = n())
g1 <- function(v) f1(v) + 1; f1 <- function(v) v * 2; mutate(d, k = g1(x)); f <- function(n) if (n <= 1) 1 else n * f(n - 1); mutate(d, k = sapply(x, f))
#-- functions-written-there
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("u", "v", "u"), x = 1:3, y = c(2.5, NA, 1)); gd <- group_by(d, g)
mutate(d, k = sapply(x, function(i) i + sum(x))); mutate(gd, k = sapply(x, function(i) i + sum(x))); mutate(d, k = (\(v) v + y)(x))
mutate(d, k = Reduce(function(a, b) a + b, x, accumulate = TRUE)); mutate(d, k = mapply(function(a, b) a + b, x, y)); mutate(d, k = sapply(1:3, function(i) x[i] * y[i]))
mutate(d, k = {h <- function(v) v + 1; h(x)}); exists("h"); mutate(d, k = sapply(x, function(i) nrow(filter(d, x > i)))); mutate(d, r = local({ a <- 2; x * a }))
#-- what-functions-see
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, NA, 1)); f <- function(v) v * k; k <- 10; mutate(d, k = 5, m = f(x)); f <- function(v) v * x; x <- 10; mutate(d, k = f(y))
f <- function(v) { v <- v + 1; v }; mutate(d, k = f(x), l = x); f <- function(v) { x <<- 100; v }; mutate(d, k = f(y)); x; f <- function() n(); mutate(d, k = f())
f <- function(v) exists("y"); mutate(d, k = f(x)); f <- function(v) get("x"); x <- 7; mutate(d, k = f(y)); f <- function(v) v[1]; mutate(d, k = f(.data$x), m = f(.data[["y"]]))
f <- function(v) { cat("n", length(v), "\n"); v }; mutate(group_by(d, x), k = f(y)); f <- function(v) v * 2; mutate(d, f = 5, k = f(x))
#-- functions-in-functions
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, NA, 1)); f <- function(d, m) { h <- function(v) v * m; mutate(d, k = h(x), l = sapply(x, function(i) i * m)) }; f(d, 4)
f <- function(d, h) mutate(d, k = h(x)); f(d, function(v) v * 3); h <- function(v) v * 2; f <- function(d, ...) mutate(d, ...); f(d, k = h(x))
lapply(list(d, d[1:2, ]), function(z) mutate(z, k = h(x))$k); lapply(list(d, d[1:2, ]), mutate, k = h(x))[[2]]$k; d %>% mutate(k = h(x)) %>% filter(h(k) > 4)
f <- function() { a <- 5; tibble(b = a, c = sapply(1:2, function(i) i * b)) }; f(); tibble(a = 1:2, b = h(a))
#-- errors-inside
library(dplyr, warn.conflicts = FALSE)
m <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n")); d <- data.frame(g = c("u", "v", "u"), x = 1:3); gd <- group_by(d, g)
f <- function(v) stop("bad"); m(mutate(d, k = f(x))); m(mutate(gd, k = f(x))); f <- function(v) log(-"a"); m(mutate(d, k = f(x))); f <- function(v) nosuch; m(mutate(d, k = f(x)))
f <- function(v) v; m(mutate(d, k = f(nosuch))); m(mutate(d, k = f())); m(mutate(d, k = f(1, 2))); m(mutate(d, k = nrow(filter(d, nosuch)))); m(mutate(gd, k = nrow(filter(d, nosuch))))
m(mutate(d, k = first(x, default = "a"))); m(mutate(gd, k = nth(x, 1.5))); m(summarise(d, k = lag(x, -1)))
