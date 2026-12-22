# Rill corpus: dplyr's verbs with arguments that come through a caller's `...`, lapply() or a parameter: each is
# evaluated in every group and every call, the data's columns first, then the variables where it was written.
#-- lapply-verbs
library(dplyr, warn.conflicts = FALSE)
l <- list(a = data.frame(v = 1:2, g = c("x", "y")), b = data.frame(v = 3:4, g = c("y", "x")))
lapply(l, filter, v > 1)[[2]]$v; lapply(l, mutate, w = v * 2)[[2]]$w; lapply(l, summarise, s = sum(v))[[2]]$s
lapply(l, arrange, g)[[2]]$v; lapply(l, arrange, desc(v))[[1]]$v; lapply(l, count, g)[[2]]; lapply(l, filter, v > 1, g == "x")[[2]]$v
Map(mutate, l, w = 5:6)[[2]]$w; x <- 5; lapply(l, mutate, w = v * x)[[2]]$w
#-- lapply-names
library(dplyr, warn.conflicts = FALSE)
l <- list(data.frame(v = 1:2, g = c("x", "y")), data.frame(v = 3:4, g = c("y", "x")))
names(lapply(l, mutate, v * 2)[[2]]); names(lapply(l, summarise, sum(v))[[2]]); names(lapply(l, select, k = v)[[2]])
lapply(l, group_by, g)[[2]] |> summarise(s = sum(v)); nm <- "v"; lapply(l, mutate, w = .data[[nm]] * 2)[[2]]$w
#-- dots-in-groups
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:4, g = c("x", "y", "x", "y")); f <- function(d, ...) summarise(d, ...); f(group_by(d, g), s = sum(v))$s
f <- function(d, ...) mutate(d, ...); f(group_by(d, g), s = sum(v))$s; f(group_by(d, g), w = n(), k = v / w)$k
f <- function(d, ...) filter(d, ...); f(group_by(d, g), v == max(v))$v; k <- 0
f <- function(d, ...) mutate(d, ...); f(group_by(d, g), w = {k <<- k + 1; k})$w; k
#-- dots-twice
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:2); f <- function(d, ...) { a <- mutate(d, ...); b <- mutate(data.frame(v = 10:11), ...); c(a$w, b$w) }; f(d, w = v * 2)
v <- 3; f <- function(d, ...) { r <- mutate(d, ...); c(r$w, list(...)$w) }; f(d, w = v * 2)
f <- function(d, ...) { z <- list(...); mutate(d, ...) }; f(d, w = v * 2)$w
#-- dots-through-functions
library(dplyr, warn.conflicts = FALSE)
l <- list(data.frame(v = 1:2), data.frame(v = 3:4)); h <- function(d, ...) mutate(d, ...)
f <- function(l, ...) lapply(l, h, ...); f(l, w = v * 2)[[2]]$w; f <- function(l) { k <- 2; lapply(l, mutate, w = v * k)[[2]]$w }; f(l)
f <- function(l, ...) lapply(l, function(z) summarise(z, ...)); f(l, s = sum(v))[[2]]$s
sapply(l, function(z, ...) nrow(filter(z, ...)), v > 1); f <- function(d, ...) h(d, ..., k = 1); f(l[[2]], w = v)
#-- dots-environment
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:2); q <- 3; f <- function(d, ...) { q <- 50; v <- 9; mutate(d, ...) }; f(d, z = q + v)$z
f <- function(d, ...) { g1 <- 5; mutate(d, ..., q = g1) }; f(d, w = v)
#-- dots-names-and-groups
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:4, g = c("x", "y", "x", "y")); f <- function(d, ...) mutate(d, ...); names(f(d, sum(v), k = v, v * 2))
f <- function(d, ...) group_by(d, ...) |> summarise(s = sum(v)); f(d, g); f <- function(d, ...) count(d, ..., sort = TRUE); f(d, g)
f <- function(d, ...) select(d, ...); names(f(d, -g)); names(f(d, k = g, v)); f <- function(d, ...) arrange(d, ...); f(d, g, desc(v))$v
f <- function(d, ...) d %>% group_by(g) %>% summarise(...); f(d, z = sum(v), m = max(v), .groups = "drop")
#-- dots-by-number
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:4, g = c("x", "y", "x", "y")); f <- function(d, ...) filter(d, ..1); f(d, v > 2)$v
f <- function(d, ...) mutate(d, z = ..1); f(d, v + 1)$z; f <- function(d, ...) mutate(d, z = ..1 + 1); v <- 5; f(d, v)$z
f <- function(d, ...) select(d, ..2); names(f(d, v, g))
#-- dots-tibble
library(dplyr, warn.conflicts = FALSE)
x <- 1:2; f <- function(...) tibble(...); f(x, y = x * 2, z = y + 1); lapply(1:2, tibble, b = 2)[[2]]$b
#-- parameter
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:4, g = c("x", "y", "x", "y")); v <- 100; f <- function(d, e) mutate(d, z = e); f(d, v * 2)$z
v <- 1; f <- function(d, k) d |> filter(v > k) |> mutate(z = k); f(d, v + 1); f <- function(d, k = v) mutate(d, z = k); f(d)$z
delayedAssign("p", v * 2); mutate(d, w = p)$w; f <- function(d, h) mutate(d, w = h(v)); f(d, sqrt)$w
#-- error-messages
library(dplyr, warn.conflicts = FALSE)
m <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n")); d <- data.frame(v = 1:2, g = c("x", "y"))
f <- function(d, e) mutate(d, z = e); m(f(d, v * 2)); f <- function(d, ...) mutate(d, ...); m(f(d, w = nosuch + 1))
f <- function(d, ...) filter(d, ...); m(f(group_by(d, g), v > nosuch))
#-- dots-refused-selection
library(dplyr, warn.conflicts = FALSE)
f <- function(d, ...) select(d, ...); names(f(data.frame(v = 1:2), starts_with("v")))
