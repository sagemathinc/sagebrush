#-- warnings-in-the-first-argument
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:2)
r <- mutate(d, z = first(as.numeric("a"))); r <- mutate(d, z = lead(as.numeric("a"))); r <- mutate(d, z = coalesce(as.numeric("a"), 1)); r <- mutate(d, z = if_else(as.numeric("a") > 1, 1, 2))
r <- mutate(d, z = na_if(as.numeric("a"), 1)); r <- mutate(d, z = row_number(as.numeric("a"))); r <- mutate(d, z = percent_rank(as.numeric("a"))); r <- mutate(d, z = desc(as.numeric("a")))
r <- mutate(d, z = mean(first(as.numeric("a")))); r <- mutate(d, z = first(mean(as.numeric("a")))); r <- mutate(d, z = first(round(as.numeric("a")))); r <- mutate(d, z = lag(sqrt(-x)))
#-- warnings-in-the-other-arguments
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:2)
r <- mutate(d, z = lag(x, default = as.integer("a"))); r <- mutate(d, z = lead(x, n = { warning("n"); 1L })); r <- mutate(d, z = nth(x, { warning("n"); 1L })); r <- mutate(d, z = first(x, default = as.integer("a")))
r <- mutate(d, z = n_distinct(x, na.rm = { warning("na.rm"); TRUE })); r <- mutate(d, z = if_else(NA, 1, 2, missing = as.numeric("a"))); r <- mutate(d, z = na_if(x, as.integer("a"))); r <- mutate(d, z = between(1, as.numeric("a"), 2))
r <- mutate(d, z = lag(x, 1, as.integer("a"))); r <- mutate(d, z = coalesce(lag(as.numeric("a")), 1)); r <- mutate(d, across(x, ~ first(as.numeric("a"))))
#-- warnings-read-by-a-handler
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:2); show <- function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
r <- withCallingHandlers(mutate(d, z = first(as.numeric("a"))), warning = show); r <- withCallingHandlers(filter(d, between(x, as.numeric("a"), 1)), warning = show)
f <- function(v) first(v); r <- withCallingHandlers(mutate(d, z = f(as.numeric("a"))), warning = show); r <- withCallingHandlers(mutate(d, z = coalesce({ warning("mine"); 1 }, 1)), warning = show)
#-- error-names-the-function
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:2); mutate(d, z = first(stop("u")))
#-- error-names-the-call
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:2); mutate(d, z = lag(stop("u")))
#-- error-in-a-default
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:2); mutate(d, z = lead(x, default = stop("u")))
#-- warnings-outside-a-verb
library(dplyr, warn.conflicts = FALSE)
r <- lag(as.numeric("a")); r <- between(1, as.numeric("a"), 2)
#-- slice-keeps-its-warnings
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3); slice(d, as.integer(c("1", "a"))); slice_head(d, n = 2)
withCallingHandlers(slice(d, as.integer(c("1", "a"))), warning = function(w) { cat("W:", conditionMessage(w), "\n"); invokeRestart("muffleWarning") })
#-- names-of-a-data-frame-in-across
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3); mutate(d, across(x, ~ names(data.frame(.x + 1, 1))[1]))
#-- sums-of-a-data-frame-in-across
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3); mutate(d, across(x, ~ rowSums(data.frame(.x + 1, .x)))); mutate(d, across(x, ~ nrow(data.frame(.x))))
#-- lacking-in-across
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3); r <- tryCatch(mutate(d, across(x, ~ ntile(.x, 2))), error = function(e) "caught"); r
#-- lacking-in-if-any
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3); r <- tryCatch(filter(d, if_any(x, ~ near(.x, 2))), error = function(e) "caught"); r
