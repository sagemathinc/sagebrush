# Rill corpus: dplyr: a column removed and added again keeps its place, across() and if_any() read their function before the
# selection, functions made from a value of the caller, and dplyr's functions that Rill refuses by name.
#-- removed-then-added-keeps-its-place
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, 3.5, 4.5))
mutate(d, z = NULL, k = 1, z = x)
mutate(d, x = NULL, k = 1, x = 5)
mutate(d, x = NULL, x = 5)
mutate(d, x = NULL, x = 5, k = 2, y = NULL)
#-- removed-then-added-grouped
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, 3.5, 4.5))
gd <- group_by(data.frame(g = c("a", "a", "b"), x = 1:3), g)
mutate(gd, x = NULL, k = 1, x = 5)
mutate(gd, z = NULL, k = 1, z = n())
#-- removed-then-added-in-transmute
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, 3.5, 4.5))
transmute(d, x = NULL, k = 1, x = 5)
transmute(d, k = x, x = NULL, x = 5)
#-- removed-column-in-pick-order
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, 3.5, 4.5))
mutate(d, y = NULL, a = 1, y = 2, b = names(pick(everything()))[2])
#-- across-reads-its-function-first
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, 3.5, 4.5))
tryCatch(mutate(d, across(nosuch, 5)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(mutate(d, across(x, 5)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(summarise(d, across(5:9, "a")), error = function(e) cat(conditionMessage(e), "\n"))
#-- if-any-reads-its-function-first
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, 3.5, 4.5))
tryCatch(filter(d, if_any(nosuch, 5)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(filter(d, if_all(x, "a")), error = function(e) cat(conditionMessage(e), "\n"))
#-- a-function-made-from-a-masked-one
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, 3.5, 4.5))
mean <- function(v) 42
h <- function(g) function(v) g(v) + 1
mutate(d, across(x, h(mean)))
#-- a-function-made-from-the-callers-value
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, 3.5, 4.5))
myf <- function(v) 42
h <- function(g) function(v) g(v) + 1
mutate(d, across(x, h(myf)))
five <- 5
h <- function(k) function(v) v + k
mutate(d, across(x, h(five)))
#-- a-function-made-from-a-value-named-as-rs-function
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, 3.5, 4.5))
t <- 5
h <- function(k) function(v) v + k
mutate(d, across(x, h(t)))
#-- pull-of-an-embraced-missing-argument
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, 3.5, 4.5))
f <- function(d, c) pull(d, {{ c }})
f(d)
#-- group-split-one-bracket
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, 3.5, 4.5))
gd <- group_by(data.frame(g = c("a", "a", "b"), x = 1:3), g)
length(group_split(gd))
group_split(gd)[[1]]
group_split(gd)[1]
#-- transmute-nothing
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, 3.5, 4.5))
transmute()
#-- transmute-only-the-frame
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, 3.5, 4.5))
transmute(d)
#-- bind-rows-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, 3.5, 4.5))
bind_rows(d, d)
#-- left-join-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, 3.5, 4.5))
left_join(d, d, by = "x")
#-- a-function-assigns-a-column-refused
library(dplyr, warn.conflicts = FALSE)
g <- function(...) { assign("x", 5, envir = parent.env(parent.frame())); 1 }
print(tryCatch(mutate(data.frame(x = 1:2), y = g(), z = x), error = function(e) "an error"))
#-- a-function-assigns-a-new-name
library(dplyr, warn.conflicts = FALSE)
h <- function(...) { assign("nw", 5, envir = parent.frame()); 1 }
print(mutate(data.frame(x = 1:2), y = h(), z = x))
#-- a-selection-of-many-ranges
library(dplyr, warn.conflicts = FALSE)
x <- as.data.frame(matrix(0, 1, 3000))
print(ncol(select(x, c(1:3000, 3000:1, 1:3000, 3000:1, 1:3000, 3000:1, 1:3000, 3000:1, 1:3000, 3000:1))))
print(tryCatch(select(data.frame(a = 1, b = 2), c(1:9999, 9999:1, 1:9999)), error = function(e) cat(conditionMessage(e), "\n")))
#-- case-when-in-across
library(dplyr, warn.conflicts = FALSE)
m <- function(x) tryCatch(print(x), error = function(e) cat(conditionMessage(e), "\n"))
d <- data.frame(g = c("u", "v", "u"), x = c(1, NA, 3), y = 4:6); gd <- group_by(d, g)
m(mutate(gd, across(c(x, y), ~ case_when(.x == max(.x) ~ n(), .default = 0L)))); m(mutate(d, across(c(x, y), function(v) case_when(v > 2 ~ v * 2, TRUE ~ v))))
m(summarise(gd, across(c(x, y), ~ sum(case_when(is.na(.x) ~ 0, TRUE ~ .x))))); m(filter(d, if_any(c(x, y), ~ case_when(.x > 5 ~ TRUE, .default = FALSE))))
m(mutate(d, across(x, ~ case_when(.x > 2 ~ "a", TRUE ~ 1)))); m(mutate(d, across(x, ~ case_when(.x ~ "a")))); m(mutate(d, across(x, ~ case_when(.x > nope ~ "a"))))
m(mutate(d, across(x, list(l = lag, r = ~ row_number(.x), n = ~ row_number()))))
#-- arrange-by-group
library(dplyr, warn.conflicts = FALSE)
m <- function(x) tryCatch(print(x), error = function(e) cat(conditionMessage(e), "\n"))
d <- data.frame(g = c("v", "u", "v", NA), h = c(2, 1, 1, 1), x = c(3, 2, 1, 5)); gd <- group_by(d, g); g2 <- group_by(d, g, h)
m(arrange(gd, x, .by_group = TRUE)); m(arrange(gd, .by_group = TRUE)); m(arrange(g2, desc(x), .by_group = TRUE)); m(arrange(d, x, .by_group = TRUE)); m(arrange(gd, x, .by_group = FALSE))
m(arrange(g2, nope, .by_group = TRUE)); m(d %>% group_by(g) %>% arrange(desc(x), .by_group = TRUE) %>% slice(1)); m(arrange(group_by(d, w = h * 2), x, .by_group = TRUE))
#-- slice-without-groups
library(dplyr, warn.conflicts = FALSE)
m <- function(x) tryCatch(print(x), error = function(e) cat(conditionMessage(e), "\n"))
ge <- group_by(data.frame(g = character(0), x = numeric(0)), g)
m(slice(ge, nope)); m(slice_max(ge, nope)); m(slice_min(ge, nope, n = 2)); m(slice_max(ge, stop("z"))); m(slice(ge, { cat("run\n"); 1 })); m(slice_max(ge, { cat("run\n"); x })); m(slice(ge, n()))
#-- no-columns
library(dplyr, warn.conflicts = FALSE)
k <- as_tibble(data.frame(x = 1:3)[, 0, drop = FALSE])
mutate(k, a = n()); mutate(k, a = row_number()); summarise(k, a = n()); filter(k, row_number() > 1); arrange(k, n()); transmute(k, z = n()); mutate(data.frame(), a = n())
#-- columns-not-there
library(dplyr, warn.conflicts = FALSE)
m <- function(x) tryCatch(print(x), error = function(e) cat(conditionMessage(e), "\n")); d <- data.frame(x = 1:2)
m(group_by(d, p)); m(group_by(d, p, q)); m(group_by(d, p, q, x, r, p)); m(group_by(d, k = NULL, qq)); m(distinct(d, p, p)); m(distinct(d, p, x, q, p))
#-- across-looks-up-by-name
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = 4:6); nm <- "y"
mutate(d, across(x, ~ get(nm) + .x)); mutate(d, across(c(x, y), ~ get(cur_column()) * 2)); mutate(d, across(x, ~ get0(nm) + .x)); mutate(d, across(x, ~ if (exists(nm)) .x else 0L))
mutate(d, across(x, function(v) get(nm) + v)); mutate(d, across(x, ~ sapply(1:3, function(i) get(nm)[i]))); mutate(d, across(x, function(v, u) get("v"))); mutate(d, z = across(x, ~ get(nm) + .x)$x)
#-- across-looks-up-its-argument
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = 4:6); mutate(d, across(x, ~ get(".x")))
#-- across-assigns-then-looks-up
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = 4:6); mutate(d, across(x, ~ { .x <- .x * 2; get(cur_column()) }))
#-- across-argument-as-written
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = 4:6); label <- function(a) if (is.call(substitute(a))) "a call" else "a name"; mutate(d, across(x, ~ label(.x)))
#-- across-argument-names-a-column
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = 4:6); mutate(d, across(x, ~ names(data.frame(.x + 1))))
