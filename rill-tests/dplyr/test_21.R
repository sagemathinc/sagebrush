# Rill corpus: warnings raised in the arguments of dplyr's verbs (one per verb, with the count, the first one's argument, group
# and function), and how the argument's and the group's lines are filled.
#-- one-warning
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("u", "v", "u"), x = 1:3, s = c("1", "a", "b"))
mutate(d, k = as.numeric(s))
filter(d, as.numeric(s) > 0)
arrange(d, x, desc(as.numeric(s)))
count(d, k = as.numeric(s))
group_by(d, as.numeric(s))
transmute(d, k = as.numeric(s)); distinct(d, k = as.numeric(s)); summarise(d, k = sum(as.numeric(s), na.rm = TRUE))
#-- several-warnings
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("u", "v", "u"), x = 1:3, s = c("1", "a", "b")); gd <- group_by(d, g)
mutate(d, k = as.integer(s), l = as.numeric(s))
mutate(gd, k = as.numeric(s))
summarise(gd, k = max(x[x > 2]), l = min(x[x > 2]))
filter(gd, x == max(x[x > 2]))
f <- function(v) { for (i in 1:60) warning("w", i); v }; r <- mutate(d, k = f(x))
r <- d |> mutate(k = as.numeric(s)) |> filter(as.numeric(s) > 0)
#-- warning-function
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("u", "v", "u"), x = 1:3, s = c("1", "a", "b")); f <- function(v) v; h <- function(v) { warning("hw"); v }
r <- mutate(d, k = h(x))
r <- mutate(d, k = f(as.numeric(s)))
r <- mutate(d, k = mean(as.numeric(s)))
r <- mutate(d, k = ifelse(as.numeric(s) > 0, 1, 0))
r <- mutate(d, k = paste("a", as.numeric(s)))
r <- mutate(d, k = round(as.numeric(s)))
r <- mutate(d, k = as.numeric(s) %in% 1:2)
r <- mutate(d, k = sqrt(-x)); r <- mutate(d, k = 1:3 + 1:2); r <- mutate(d, k = factor(g) + 1)
r <- mutate(d, k = { warning("top"); x }); r <- mutate(d, k = { warning(""); x }); r <- mutate(d, k = lag(as.numeric(s)))
r <- mutate(d, k = case_when(as.numeric(s) > 0 ~ 1, TRUE ~ 0))
#-- across-warnings
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("u", "v", "u"), x = 1:3, s = c("1", "a", "b")); gd <- group_by(d, g); h <- function(v) { warning("hw"); v }
summarise(gd, across(c(x, s), ~ sum(as.integer(paste0(.x, "q")))))
summarise(d, across(s, mean)); mutate(d, across(where(is.character), as.integer))
r <- summarise(gd, across(c(x, s), ~ h(1)))
#-- warnings-nested
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("u", "v", "u"), x = 1:3, s = c("1", "a", "b")); h <- function(v) { warning("hw"); v }
mutate(d, k = nrow(filter(d, as.numeric(s) > 0)))
suppressWarnings(mutate(d, k = as.numeric(s))); mutate(d, k = suppressWarnings(as.numeric(s)))
g <- function(d, ...) mutate(d, ...); r <- g(d, k = h(s)); r <- g(d, k = as.numeric(s))
r <- lapply(1:2, function(i) mutate(d, k = as.numeric(s)))
g <- function(d) { r <- mutate(d, k = h(x)); warning("after"); r }; r <- g(d)
m <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n")); m(mutate(d, k = as.numeric(s), l = stop("e")))
#-- filled-lines
library(dplyr, warn.conflicts = FALSE)
m <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n")); d <- data.frame(x = 1:3)
r <- mutate(d, k = as.numeric("aa bbb cc dddd e ffff gg hhh iiiii jj kkk lll mm nnn"))
r <- mutate(d, k = as.numeric(c("a", "b", "c", "a really long string", "another really long string")[x]))
m(mutate(d, k = stop("aa bbb cc dddd e ffff gg hhh iiiii jj kkk lll mm nnnnn ooo p")))
m(summarise(d, k = c("aa bbb cc dddd e ffff gg", "hhh iiiii jj kkk lll mm nnnnn ooo pp qqqq")))
gd <- group_by(d, k = c("a rather long group name here", "another rather long group name here", "and yet another name"), k2 = "a third long name")
r <- mutate(gd, z = as.numeric("q")); m(mutate(gd, z = stop("q")))
options(width = 60); r <- mutate(d, k = as.numeric("aa bbb cc dddd e ffff gg hhh iiiii jj kkk lll mm nnnnn ooo pp qqqq rrr"))
options(width = 120); m(mutate(d, k = stop("aa bbb cc dddd e ffff gg hhh iiiii jj kkk lll mm nnnnn ooo pp qqqq rrr ss tttt uuu vv www xxxx yyy zz aaa")))
