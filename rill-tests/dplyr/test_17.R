# Rill corpus: dplyr's smaller verbs and vector functions at their edges: repeated and reserved names, unusual positions
# and counts, the order arguments are evaluated in, and what the formulas of case_when() see.
#-- lookup-in-across
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c(2, 1, 2), x = 1:3, y = 4:6)
mutate(d, across(x, ~ exists("x", inherits = FALSE)))$x; mutate(d, across(x, ~ { z <- 1; exists("z", inherits = FALSE) }))$x
mutate(d, across(x, ~ { .x <- .x + 1; .x + get("y") }))$x; mutate(d, across(x, ~ rowSums(data.frame(.x + 1, y))))$x
f <- function(...) sum(cbind(...)); mutate(d, across(x, ~ f(.x)))$x
#-- lookup-of-an-assigned-column
library(dplyr, warn.conflicts = FALSE)
mutate(data.frame(x = 1:3), across(x, ~ { .x <- .x + 1; get("x") }))$x
#-- arrange-warning-then-error
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c(2, 1, 2), x = 1:3, y = 4:6)
tryCatch(arrange(d, as.numeric("a"), stop("bad")), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(mutate(d, z = as.numeric("a"), w = stop("bad")), error = function(e) cat("E:", conditionMessage(e), "\n"))
#-- arrange-by-group-of-the-caller
library(dplyr, warn.conflicts = FALSE)
h <- group_by(data.frame(g = c(2, 1, 2), x = 1:3), g)
k <- TRUE; f <- function(...) { k <- FALSE; arrange(h, ...)$x }; f(.by_group = k)
k <- FALSE; f <- function(...) { k <- TRUE; arrange(h, ...)$x }; f(.by_group = k)
#-- transmute-without-groups
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c(2, 1, 2), x = 1:3, y = 4:6); names(transmute(group_by(d[0, ], g), across(x:y)))
#-- pull-negative-column
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c(2, 1, 2), x = 1:3, y = 4:6)
g <- 2; pull(d, -g); pull(d, -x); w <- 1; pull(d, -w); pull(d, -3)
p <- function(z, ...) tryCatch(z, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
p(pull(d, -nope)); p(pull(d, -5)); p(pull(d, 4))
#-- distinct-order-of-columns
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c(2, 1, 2), x = 1:3, y = 4:6); h <- group_by(d, g)
names(distinct(h, x, .data$g)); names(distinct(h, x)); names(distinct(h, across(everything()))); names(distinct(h, z = x, g))
distinct(d, z = x, z); distinct(d, x, z = x + 1, z, y); p <- 5; distinct(d, z = x + 1, p)
#-- distinct-and-group-by-missing
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c(2, 1, 2), x = 1:3, y = 4:6); h <- group_by(d, g)
p <- function(z, ...) tryCatch(z, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
p(group_by(d, k, .data$q)); p(group_by(d, .data$q)); p(distinct(d, k, .data$q)); p(distinct(d, x, .data$q, k)); p(distinct(d, z = x + 1, k))
p(distinct(d, z = x + 1, .data$q)); p(distinct(h, g = NULL)); p(distinct(group_by(d, g, x), g = NULL, x = NULL)); p(distinct(d, x = NULL))
#-- slice-arguments-share
library(dplyr, warn.conflicts = FALSE)
a <- 3; slice(data.frame(x = 1:3), { a <- 2; 1 }, a)$x
#-- slice-large-counts
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c(2, 1, 2), x = 1:3, y = 4:6)
p <- function(z, ...) tryCatch(z, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
slice_head(d, prop = 1e308)$x; slice_min(d, x, prop = 1e308)$x; slice_tail(d, prop = Inf)$x; slice_head(d, prop = 0.5)$x; slice_head(d, n = 3e9)$x; slice_head(d, n = 4503599627370496)$x
p(slice_head(d, n = 1e20)); p(slice_tail(d, n = -1e20)); p(slice_min(d, x, n = 4503599627370497)); p(slice_head(d, n = 1.5)); p(slice_max(d, x, n = 1234.5)); slice_head(d, n = 1e20)
#-- case-when-own-scope
library(dplyr, warn.conflicts = FALSE)
a <- 3; z <- case_when(TRUE ~ { a <- 2; 1 }); a
#-- case-when-own-scope-in-a-verb
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c(2, 1, 2), x = 1:3); mutate(d, z = case_when(g == 1 ~ { x <- 2; 1 }, TRUE ~ x))$z
#-- case-when-return
library(dplyr, warn.conflicts = FALSE)
f <- function() { case_when(TRUE ~ return(1)); 2 }; tryCatch(f(), error = function(e) cat("E:", conditionMessage(e), "\n"))
#-- case-when-functions-inside
library(dplyr, warn.conflicts = FALSE)
case_when(TRUE ~ sapply(1:3, function(i) { a <- i; a })[1]); f <- function(b) { u <- 5; case_when(is.null(b) ~ get("u"), TRUE ~ 2) }; f(NULL)
#-- empty-logical-types
library(dplyr, warn.conflicts = FALSE)
p <- function(z, ...) tryCatch(z, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
p(coalesce(logical(0), "x")); p(if_else(TRUE, logical(0), "x")); p(between(logical(0), "a", "b")); p(case_when(logical(0) ~ logical(0), TRUE ~ "x")); p(na_if("a", logical(0)))
coalesce(NA, "x"); coalesce(c(NA, NA), c("x", "y")); coalesce(logical(0), 1L); if_else(c(TRUE, FALSE), NA, "x")
#-- logical-with-complex
library(dplyr, warn.conflicts = FALSE)
p <- function(z, ...) tryCatch(z, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
p(if_else(c(TRUE, FALSE), TRUE, 1i)); p(coalesce(TRUE, 1i)); p(coalesce(1i, TRUE)); p(case_when(c(TRUE, FALSE) ~ TRUE, TRUE ~ 1i)); p(coalesce(TRUE, 1i, 2L))
coalesce(TRUE, 1L, 1i); coalesce(NA, 1i); coalesce(2, 1i); if_else(c(TRUE, FALSE), 1L, 1i)
#-- order-of-arguments
library(dplyr, warn.conflicts = FALSE)
s <- function(k, v) { cat(k); v }
if_else(missing = s("m", 1), false = s("f", 1), true = s("t", 1), condition = s("c", TRUE))
between(right = s("r", 3), left = s("l", 1), x = s("x", 1:4)); na_if(s("x", 1:3), s("y", 1)); coalesce(b = s("b", NA), a = s("a", 1))
lag(order_by = s("o", NULL), default = s("d", 0), n = s("n", 1), x = s("x", c(1, 2))); lead(order_by = s("o", NULL), default = s("d", 0), n = s("n", 1), x = s("x", c(1, 2)))
case_when(.default = s("d", 3), s("a", TRUE) ~ s("b", 1), s("c", FALSE) ~ s("e", 2))
k <- 1; na_if({ k <- 2; 1:3 }, k); k <- 1; lead({ k <- 2; 1:3 }, k); f <- function(...) na_if(...); k <- 1; f({ k <- 2; 1:3 }, k)
p <- function(z, ...) tryCatch(z, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
p(na_if(stop("x"), stop("y"))); p(lead(stop("x"), stop("n"))); p(lag(stop("x"), stop("n"))); p(if_else(false = stop("f"), true = stop("t"), TRUE))
#-- order-of-slice-options
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c(2, 1, 2), x = 1:3, y = 4:6); s <- function(k, v) { cat(k); v }
slice_min(d, x, with_ties = s("w", TRUE), n = s("n", 1), na_rm = s("r", FALSE))$x
slice_max(d, { cat("o"); x }, na_rm = s("r", FALSE), with_ties = s("w", TRUE), prop = s("p", 1))$x
k <- 1; slice_min(d, x, n = k, with_ties = { k <- 2; TRUE })$x
#-- reserved-names
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c(2, 1, 2), x = 1:3, y = 4:6)
p <- function(z, ...) tryCatch(z, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
p(rename(d, ..1 = x)); p(rename(d, ... = x)); p(rename(d, ..12 = x, ..1 = y)); p(rename_with(d, ~ "..1", x)); p(rename_with(d, function(k) c("..1", "...", "a"))); names(rename(d, ..a = x)); rename(d, ..1 = x)
#-- repeated-options
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c(2, 1, 2), x = 1:3, y = 4:6); h <- group_by(d, g)
p <- function(z, ...) tryCatch(z, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
p(slice_head(d, n = 1, n = 2)); p(slice_max(d, order_by = x, order_by = y)); p(slice_tail(d, prop = 1, prop = 0.5)); p(case_when(FALSE ~ 1, .default = 2, .default = 3)); p(if_else(TRUE, true = 1, true = 2, 3))
p(distinct(d, x, .keep_all = TRUE, .keep_all = FALSE)); p(relocate(d, x, .before = g, .before = y)); p(rename_with(d, .fn = toupper, .fn = tolower)); p(rename_with(d, toupper, .cols = x, .cols = y))
p(arrange(d, x, .by_group = TRUE, .by_group = FALSE)); p(group_split(h, .keep = TRUE, .keep = FALSE)); p(count(d, g, sort = TRUE, sort = FALSE)); p(group_by(d, g, .add = TRUE, .add = FALSE)); p(summarise(h, z = 1, .groups = "drop", .groups = "keep"))
p(pull(d, var = x, var = y)); p(lag(1:3, n = 1, n = 2)); p(distinct(.data = d, .data = d))
#-- list-of-groups
library(dplyr, warn.conflicts = FALSE)
h <- group_by(data.frame(g = c(2, 1, 2), x = 1:3), g); s <- group_split(h); s[[1]]$x; s[[2]]$x; length(s)
p <- function(z, ...) tryCatch(z, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
p(s[[-1]]); p(s[[0]]); p(s[[3]]); p(s[["a"]]); p(s$x); s[[-1]]
#-- list-of-groups-by-name
library(dplyr, warn.conflicts = FALSE)
s <- group_split(group_by(data.frame(g = c(2, 1, 2), x = 1:3), g)); s$x
#-- names-of-the-first-argument
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c(2, 1, 2), x = 1:3); h <- group_by(d, g)
p <- function(z, ...) tryCatch(z, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
p(n_groups(foo = d)); p(group_size(foo = h)); n_groups(x = h); group_size(x = h); group_keys(.tbl = h)$g; group_indices(.data = h); length(group_split(.tbl = h)); n_groups(foo = d)
#-- group-keys-by-another-name
library(dplyr, warn.conflicts = FALSE)
tryCatch(group_keys(foo = group_by(data.frame(g = 1), g)), error = function(e) cat("E:", conditionMessage(e), "\n"))
#-- names-of-warnings
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3)
r <- mutate(d, z = first(as.numeric("a"))); r <- mutate(d, z = last(as.numeric("a"))); r <- mutate(d, z = nth(as.numeric("a"), 1)); r <- mutate(d, z = n_distinct(as.numeric("a")))
r <- mutate(d, z = case_when(TRUE ~ 1, .default = as.numeric("a"))); r <- mutate(d, z = case_when(TRUE ~ as.numeric("a"))); r <- mutate(d, z = between(x, as.numeric("a"), 2)); r <- mutate(d, z = lag(as.numeric("a")))
