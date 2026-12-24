# Rill corpus: dplyr's vector functions of cases and ranks: case_when(), if_else(), coalesce(), na_if(), lag(), lead(),
# between(), row_number(), min_rank(), dense_rank(), percent_rank() and cume_dist().
#-- case-when
library(dplyr, warn.conflicts = FALSE)
x <- c(1:6, NA); case_when(x < 3 ~ "low", x < 5 ~ "mid", TRUE ~ "high"); case_when(x < 3 ~ "low", .default = "other"); case_when(x < 3 ~ "low", x >= 3 ~ "high")
case_when(is.na(x) ~ 0, .default = x); case_when(c(TRUE, FALSE, NA) ~ 1:3, TRUE ~ 4:6); case_when(c(TRUE, FALSE) ~ "a", c(FALSE, NA) ~ "b"); case_when(NULL, TRUE ~ 1)
case_when(1:15 %% 15 == 0 ~ "fizzbuzz", 1:15 %% 5 == 0 ~ "buzz", 1:15 %% 3 == 0 ~ "fizz", TRUE ~ as.character(1:15)); case_when(logical(0) ~ 1)
f <- function(v, lim) { z <- v * 2; case_when(z > lim ~ "a", .default = as.character(z)) }; f(1:4, 5); case_when((x > 3) ~ "a", !(x > 3) ~ "b")
#-- case-when-types
library(dplyr, warn.conflicts = FALSE)
case_when(c(TRUE, FALSE) ~ 1L, TRUE ~ 2.5); case_when(c(TRUE, FALSE) ~ 1L, TRUE ~ NA); case_when(c(TRUE, FALSE) ~ TRUE, TRUE ~ 5L); case_when(c(TRUE, FALSE) ~ NA, TRUE ~ "z")
class(case_when(FALSE ~ 1L, .default = 2.5)); case_when(c(TRUE, NA) ~ factor("a"), TRUE ~ factor("b")); case_when(c(TRUE, NA) ~ factor("a"), TRUE ~ "b"); case_when(FALSE ~ 1)
case_when(c(TRUE, NA) ~ as.Date("2024-01-01"), TRUE ~ as.Date("2025-01-01")); case_when(c(TRUE, FALSE) ~ 1+2i, TRUE ~ 1); case_when(c(TRUE, FALSE) ~ NA); case_when(c(a = TRUE, b = FALSE) ~ 1, TRUE ~ 2)
#-- case-when-in-verbs
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("u", "v", "u", NA), x = c(1L, NA, 3L, 2L), y = c(2.5, 3.5, NA, 1)); gd <- group_by(d, g)
mutate(d, k = case_when(x > 1 ~ "big", is.na(x) ~ "none", .default = "small")); mutate(d, k = case_when(x > 1 ~ y, .default = x)); mutate(gd, k = case_when(x == max(x) ~ "max", TRUE ~ "other"))
filter(d, case_when(x > 1 ~ TRUE, .default = FALSE)); summarise(gd, k = case_when(n() > 1 ~ "many", TRUE ~ "one")); mutate(d, across(c(x, y), ~ case_when(.x > 2 ~ "hi", is.na(.x) ~ "?", TRUE ~ "lo")))
#-- case-when-order
library(dplyr, warn.conflicts = FALSE)
case_when(c(TRUE, FALSE) ~ { cat("a\n"); 1 }, { cat("c\n"); TRUE } ~ { cat("b\n"); 2 }, .default = { cat("d\n"); 3 })
#-- case-when-errors
library(dplyr, warn.conflicts = FALSE)
m <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n")); d <- data.frame(x = 1:3)
m(case_when(c(TRUE, FALSE) ~ 1L, TRUE ~ "a")); m(case_when(c(TRUE, FALSE) ~ 1L, TRUE ~ 2.5, FALSE ~ "a")); m(case_when(c(TRUE, FALSE) ~ 1, TRUE ~ 2, .default = "a")); m(case_when())
m(case_when(c(TRUE, FALSE, NA) ~ 1:2, TRUE ~ 4:6)); m(case_when(c(TRUE, FALSE) ~ 1:3)); m(case_when(c(TRUE, FALSE) ~ 1, .default = 1:3)); m(case_when(c(TRUE, FALSE) ~ 1, c(TRUE, FALSE, TRUE) ~ 2))
m(case_when(c(1, 0) ~ 1)); m(case_when("a" ~ 1)); m(case_when(1.5 ~ 1)); m(case_when(NA_integer_ ~ 1)); m(case_when(NULL ~ 1)); m(case_when(matrix(TRUE, 1, 2) ~ 1)); m(case_when(TRUE)); m(case_when(~ 1))
m(case_when(TRUE ~ NULL)); m(case_when(stop("x") ~ 1)); m(case_when(TRUE ~ nosuch)); m(mutate(d, k = case_when(x > 1 ~ "a", TRUE ~ 1))); m(mutate(d, k = case_when(x > nosuch ~ "a")))
#-- if-else
library(dplyr, warn.conflicts = FALSE)
if_else(c(TRUE, FALSE, NA), 1, 2); if_else(c(TRUE, FALSE, NA), "a", "b", missing = "m"); if_else(c(TRUE, FALSE), 1L, 2.5); if_else(c(TRUE, FALSE), "a", NA); if_else(c(TRUE, FALSE, TRUE), 1:3, 4:6)
if_else(c(a = TRUE, b = FALSE), 1, 2); if_else(logical(0), 1, 2); if_else(c(TRUE, FALSE), factor("a"), factor("b")); if_else(c(TRUE, FALSE), "a", factor("b")); if_else(c(TRUE, FALSE), as.Date("2024-01-01"), as.Date(NA))
if_else(c(TRUE, NA), 1, 2, missing = 3L); if_else(false = "n", condition = c(TRUE, FALSE), true = "y"); d <- data.frame(x = c(1L, NA, 3L)); mutate(d, k = if_else(is.na(x), 0, x), l = if_else(x > 1, "a", "b", "none"))
#-- if-else-errors
library(dplyr, warn.conflicts = FALSE)
m <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n")); d <- data.frame(x = 1:3)
m(if_else(c(TRUE, FALSE), 1L, "a")); m(if_else(c(TRUE, FALSE, TRUE), 1:3, 4:5)); m(if_else(1, 2, 3)); m(if_else(TRUE, 1:2, 3)); m(if_else(c(TRUE, NA), 1L, 2.5, "a")); m(if_else(c(TRUE, FALSE), NULL, 0)); m(if_else(NULL, 1, 2))
m(if_else(TRUE, as.Date("2024-01-01"), 5)); m(if_else(c(TRUE, FALSE), 1)); m(if_else(c(TRUE, TRUE), 1, stop("no"))); m(mutate(d, k = if_else(x > 1, "a", 1)))
#-- coalesce-na-if
library(dplyr, warn.conflicts = FALSE)
m <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n"))
coalesce(c(1, NA, 3), 0); coalesce(c(1, NA, NA), c(NA, 2, NA), 9); coalesce(c(1L, NA), 2.5); coalesce(c("a", NA), "z"); coalesce(NaN, 1); coalesce(c(NA, NaN, 1), NaN); coalesce(NULL, 1); coalesce(factor(c("a", NA)), factor("b")); coalesce(numeric(0), 1)
m(coalesce(c(1L, NA), "a")); m(coalesce(c(1, NA, 3), 1:2)); m(coalesce()); m(coalesce(NULL)); m(coalesce(1L, 2.5, "a")); na_if(c(1, 2, NaN), 2); na_if(c("a", "", "b"), ""); na_if(1:3, 2); na_if(1:3, c(1L, 5L, 3L)); na_if(c(a = 1, b = 2), 2)
na_if(c(1, NaN, NA), NaN); m(na_if(1:3, "a")); m(na_if(1:4, 1:2)); m(na_if(1:3, 2.5)); d <- data.frame(s = c("p", NA), x = c(NA, 3L)); mutate(d, s = coalesce(s, "none"), across(x, ~ coalesce(.x, 0L)), k = na_if(x, 3L))
#-- lag-lead
library(dplyr, warn.conflicts = FALSE)
m <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n"))
lead(1:4); lead(1:4, 2); lead(c("a", "b"), default = "z"); lag(1:4, default = 0L); lag(1:3, 0); lead(1:3, 5); lag(1:3, default = 0); lag(c(a = 1, b = 2)); lead(factor(c("a", "b"))); lag(as.Date(c("2024-01-01", "2024-01-05")))
m(lead(1:4, -1)); m(lag(1:3, default = "a")); m(lead(1:3, 1.5)); m(lead(1:3, NA)); m(lead(1:3, default = 1:2)); gd <- group_by(data.frame(g = c("u", "v", "u"), x = 1:3), g); mutate(gd, l = lead(x), k = x - lag(x, default = 0))
#-- between-and-ranks
library(dplyr, warn.conflicts = FALSE)
between(c(1:5, NA), 2, 4); between(1:3, 2, NA); between(c("a", "b"), "a", "a"); between(1:3, 1:3, 2); v <- c(3, 1, 1, NA, 2, NaN); row_number(v); min_rank(v); dense_rank(v); percent_rank(v); cume_dist(v); percent_rank(5)
min_rank(c("b", "a", "B")); min_rank(desc(v)); gd <- group_by(data.frame(g = c("u", "v", "u"), x = 1:3), g); mutate(gd, id = row_number(), r = min_rank(desc(x))); filter(gd, row_number() == 1); filter(gd, row_number(desc(x)) == 1)
