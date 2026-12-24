# Rill corpus: dplyr's smaller verbs: distinct(), transmute(), rename(), rename_with(), relocate(), pull(), slice() and
# its helpers, and group_keys(), group_size(), n_groups(), group_indices() and group_split().
#-- distinct
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("u", "v", "u", NA, "u"), x = c(1L, NA, 3L, 2L, 1L), y = c(2.5, 3.5, NA, 1, 2.5))
distinct(d); distinct(d, g); distinct(d, x, g); distinct(d, g, .keep_all = TRUE); distinct(d, x > 1); distinct(d, k = x * 2, .keep_all = TRUE); distinct(d, across(c(g, x))); distinct(d, .data$g)
distinct(data.frame(y = c(NaN, NA, NaN, 0, -0))); distinct(d[0, ], g); distinct(d, k = sum(x, na.rm = TRUE)); head(distinct(mtcars, cyl, .keep_all = TRUE)); f <- function(d, ...) distinct(d, ...); f(d, g)
#-- distinct-in-groups
library(dplyr, warn.conflicts = FALSE)
gd <- group_by(data.frame(g = c("u", "v", "u", NA, "u"), x = c(1L, NA, 3L, 2L, 1L), y = c(2.5, 3.5, NA, 1, 2.5)), g)
distinct(gd); distinct(gd, x); distinct(gd, x, .keep_all = TRUE); distinct(gd, g); distinct(gd, g = x); distinct(gd, k = sum(y)); distinct(gd, k = g)
#-- transmute
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("u", "v", "u"), x = c(1L, NA, 3L), y = c(2.5, 3.5, NA)); gd <- group_by(d, g)
transmute(d, k = x * 2, x); transmute(d, k = x, m = k + 1, k = NULL); transmute(d); transmute(d, across(c(x, y), ~ .x * 2)); transmute(d, x * 2); head(transmute(mtcars, mpg2 = mpg * 2), 2)
transmute(gd, k = x * 2); transmute(gd, k = sum(y), g); transmute(gd, y = y * 2, x); transmute(gd); transmute(gd, across(c(x, y), ~ sum(.x)))
#-- rename
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("u", "v"), x = 1:2, y = c(2.5, 3.5)); gd <- group_by(d, g)
rename(d, X = x, G = g); rename(d, X = "x"); rename(d, X = 2); rename(d, x2 = x, x = y); rename(d, `a b` = x); rename(gd, G = g); rename_with(d, toupper); rename_with(d, toupper, starts_with("x"))
rename_with(d, ~ paste0("n_", .x), where(is.numeric)); rename_with(gd, toupper); k <- "_s"; rename_with(d, ~ paste0(.x, k), c(x, y))
#-- relocate-pull
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("u", "v"), x = 1:2, y = c(2.5, 3.5)); gd <- group_by(d, g)
relocate(d, y); relocate(d, y, .before = x); relocate(d, g, .after = last_col()); relocate(d, where(is.numeric)); relocate(d, k = y); relocate(d, y, x); relocate(d, y, .before = c(x, g)); relocate(gd, y); relocate(d, y, .after = where(is.character))
pull(d, x); pull(d); pull(d, 1); pull(d, -1); pull(d, "y"); pull(d, y, name = g); v <- "x"; pull(d, v); d %>% pull(y) %>% sum()
#-- slice
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("u", "v", "u", NA), x = c(1L, NA, 3L, 2L), y = c(2.5, 3.5, NA, 1)); gd <- group_by(d, g)
slice(d, 1:2); slice(d, -1); slice(d, n()); slice(d, 9); slice(d, c(2, 1)); slice(d, c(1, 1)); slice(d, 1, 3); slice(gd, 1); slice(gd, n()); slice(gd, 2); slice(d, which.max(x)); slice(mtcars, 1:2)
slice_head(d, n = 2); slice_tail(d, n = 2); slice_head(gd, n = 1); slice_head(d, prop = 0.5); slice_head(d, n = -1); slice_tail(d, n = -1)
#-- slice-min-max
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("u", "v", "u", NA, "v"), x = c(1L, NA, 3L, 2L, 1L), y = c(2.5, 3.5, NA, 1, 0)); gd <- group_by(d, g)
slice_min(d, x); slice_max(d, x); slice_min(d, x, n = 2); slice_max(d, y, n = 1, with_ties = FALSE); slice_min(gd, x); slice_max(gd, x, n = 1); slice_min(d, x, n = 5); slice_max(d, x, n = 5); slice_min(d, x, na_rm = TRUE, n = 5); slice_min(d, desc(x))
#-- groups
library(dplyr, warn.conflicts = FALSE)
gd <- group_by(data.frame(g = c("u", "v", "u", NA), x = c(1L, NA, 3L, 2L)), g)
group_keys(gd); group_size(gd); n_groups(gd); group_indices(gd); group_keys(data.frame(a = 1)); n_groups(data.frame(a = 1)); for (z in group_split(gd)) print(z); for (z in group_split(gd, .keep = FALSE)) print(names(z)); length(group_split(gd))
#-- verb-errors
library(dplyr, warn.conflicts = FALSE)
m <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n")); d <- data.frame(g = c("u", "v"), x = 1:2, y = 3:4)
m(distinct(d, nosuch)); m(distinct(d, nosuch, other)); m(distinct(d, nosuch + 1)); m(transmute(d, k = nosuch)); m(transmute(d, .keep = "all")); m(rename(d, X = nosuch)); m(rename(d, y = x)); m(rename(d, x)); m(rename(d, X = 9))
m(rename_with(d, function(n) "z", c(x, y))); m(rename_with(d, ~ 1:2, c(x, y))); m(rename_with(d, toupper, c(k = x))); m(relocate(d, y, .before = g, .after = x)); m(relocate(d, nosuch)); m(pull(d, "nosuch")); m(pull(d, 9)); m(slice(d, nosuch))
