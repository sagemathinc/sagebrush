# Rill corpus: what across(), pick(), if_any(), if_all() and where() take from the caller and what from the columns, when
# they select, the lengths and names of what they give, and the errors of the functions they call.
#-- a-function-is-no-column
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
z <- function(x) x; tryCatch(select(d, z), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(mutate(d, across(z, sum)), error = function(e) cat(conditionMessage(e), "\n")); sum <- 3; tryCatch(select(d, mean), error = function(e) cat(conditionMessage(e), "\n"))
#-- if-any-lengths
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
mutate(select(d, -everything()), z = if_any(everything(), is.na)); mutate(select(d, -everything()), z = if_all(everything(), is.na))
summarise(d, k = sum(if_any(x:y, ~ any(.x > 2)))); summarise(d, k = sum(if_all(x:y, ~ all(.x > 0)))); summarise(gd, k = length(if_any(x:y, ~ any(.x > 2))))
summarise(d, k = if_any(x:y, ~ any(.x > 2)), l = if_all(x:y, ~ c(TRUE, NA, FALSE)[2])); summarise(d, k = length(if_any(starts_with("zz"), is.na)), l = length(if_all(starts_with("zz"))))
mutate(d, k = if_any(x:y, ~ if (.x[1] == 1L) FALSE else .x > 5)); summarise(d, k = length(if_any(x:y, ~ logical(0)))); filter(gd, if_all(x:y, ~ any(.x > 2)))
#-- empty-selections
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
summarise(d, k = nrow(pick(starts_with("zz"))), l = nrow(across(starts_with("zz")))); mutate(d, k = nrow(pick(starts_with("zz"))), l = nrow(across(starts_with("zz"))))
summarise(gd, k = nrow(pick(starts_with("zz"))), l = ncol(pick(starts_with("zz")))); dim(summarise(d, across(starts_with("zz"), mean))); arrange(d, pick(starts_with("zz")))
#-- empty-list-of-functions
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
nrow(count(d, across(x, list()))); count(d, across(x, list()), g); summarise(d, across(x, list())); names(mutate(d, across(x, list(), .names = "{.col}_z")))
filter(d, if_any(x, list())); filter(d, if_all(x, list())); group_vars(group_by(d, across(x:y, list())))
#-- selections-are-the-callers
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
cols <- "y"; e <- mutate(d, cols = "x"); mutate(e, z = pick(all_of(cols))[[1]]); mutate(e, z = across(all_of(cols))[[1]]); mutate(e, across(all_of(cols), ~ .x * 10))
mutate(e, z = if_any(all_of(cols), ~ .x > 5)); filter(e, if_any(all_of(cols), ~ .x > 5)); names(summarise(group_by(e, g), across(all_of(cols), sum))); arrange(mutate(e, x = 3:1), across(all_of(cols)))
group_vars(group_by(e, across(all_of(cols)))); names(count(e, pick(all_of(cols)))); with(list(cols = "x"), mutate(d, z = pick(all_of(cols))[[1]]))$z
mutate(e, z = lapply(1, function(i) pick(all_of(cols)))[[1]][[1]])$z; mutate(d, cols = "x", across(all_of(cols), sum), w = 1)
#-- selections-in-nested-verbs
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
cols <- "a"; e <- data.frame(a = 1:2, b = 3:4); u <- data.frame(cols = "b", w = 1)
mutate(u, z = sum(select(e, all_of(cols)))); mutate(u, z = sum(mutate(e, across(all_of(cols), ~ .x * 10)))); mutate(u, z = sum(mutate(e, k = across(all_of(cols), ~ .x * 10)[[1]])))
mutate(u, z = sum((function() mutate(e, across(all_of(cols), ~ .x * 10)))())); mutate(u, z = nrow(filter(e, if_any(all_of(cols), ~ .x > 1))))
#-- predicates-and-functions-are-the-callers
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
k <- 10; mutate(d, k = 0, across(where(function(v) is.numeric(v) && max(v) < k[1]), ~ 100)); mutate(d, k = 0, across(where(~ is.numeric(.x) && max(.x) < k[1]), ~ 100))
k <- 2; fs <- list(min, max); mutate(d, k = 1, across(x, fs[[k[1]]])); mutate(d, k = 1, z = across(x, fs[[k[1]]])[[1]]); mutate(d, k = 1, across(x, function(v) fs[[k[1]]](v)))
mutate(d, mean = x, across(y, mean)); f <- max; mutate(d, f = 0, across(x:y, list(a = f, b = ~ .x + f)))
#-- order-in-groups-through-dots
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
i <- 0; f <- function(v) { i <<- i + 1; i }; h <- function(...) mutate(gd, ...); h(across(x:y, f)); i <- 0; h <- function(e) summarise(gd, {{ e }}); h(across(x:y, f))
#-- selected-once
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
w <- function(v) { i <<- i + 1; i <= 2 }; i <- 0; summarise(gd, k = ncol(pick(where(w)))); i; i <- 0; mutate(gd, k = ncol(pick(where(w))), l = ncol(pick(where(w)))); i
i <- 0; filter(gd, ncol(pick(where(w))) == 2); i; i <- 0; mutate(gd, k = ncol(across(where(w)))); i; i <- 0; summarise(gd, k = lapply(1, function(j) ncol(pick(where(w))))[[1]]); i
#-- selected-before
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
tryCatch({ mutate(d, k = if (FALSE) ncol(pick(all_of("nope"))) else 1); "ok" }, error = function(e) "error")
tryCatch({ mutate(d, k = if (FALSE) ncol(across(all_of("nope"))) else 1); "ok" }, error = function(e) "error")
#-- functions-that-assign
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
mutate(d, across(x, function(v) { v <- v * 2; v })); mutate(d, across(c(x, y), function(v) { v[1] <- 0L; v }), k = x); mutate(d, across(x, ~ { .x <- .x * 2; .x }))
mutate(d, across(y, function(x) { x <- x * 2; x })); mutate(d, across(c(x, y), function(x) { x[1] <- 0L; x })); summarise(gd, across(x, list(a = function(v) { v <- v * 2; sum(v) }, b = sum)))
#-- element-names
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
mutate(d, across(x, ~ setNames(.x, g)), k = x["b"])$k; mutate(d, across(x, ~ setNames(.x, g)))$x; r <- mutate(d, z = c(a = 1, b = 2, c = 3), w = z + 1, v = names(z)); r; r$z; r$w
filter(r, x > 1)$z; arrange(r, desc(x))$z; select(r, z)$z; as_tibble(r)$z; mutate(d, z = c(a = 1))$z; mutate(d[0, ], z = c(a = 1))$z; mutate(d, z = as.Date(c(a = "2024-01-01", b = "2024-01-02", c = NA)))$z
mutate(d, z = factor(c(a = "u", b = "v", c = "u")))$z; tibble(z = c(a = 1, b = 2))$z; filter(tibble(z = c(a = 1, b = 2)), z > 1)$z; group_by(d, k = c(a = 1, b = 2, c = 1))$k; count(d, k = c(a = 1, b = 2, c = 1))$k
#-- element-names-in-groups
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
mutate(gd, z = c(k = 1))$z; mutate(gd, z = if (g[1] == "a") c(p = 1, q = 2) else 5)$z; mutate(gd, z = if (g[1] == "a") c(q = 5L) else 5.5)$z; mutate(gd, z = if (g[1] == "a") 5L else c(q = 5.5))$z
mutate(gd, z = factor(c(a = "u", b = "v", c = "u"))[x])$z; mutate(gd, z = as.Date(c(a = "2024-01-01", b = "2024-01-02", c = NA))[x])$z; mutate(gd[0, ], z = c(k = 1))$z
summarise(gd, z = c(k = 1), v = names(z)); summarise(gd, z = c(k = 1))$z; summarise(d, z = c(k = 1))$z; summarise(as_tibble(d), z = c(k = 1))$z; summarise(gd[0, ], z = c(k = 1))$z
summarise(gd, across(x:y, ~ c(k = sum(.x))))$x; summarise(d, across(x:y, ~ c(k = sum(.x))))$x; summarise(gd, z = quantile(x, 0.5))$z; group_modify(gd, ~ tibble(v = c(a = 1, b = 2)[seq_len(nrow(.x))]))$v
#-- names-that-cannot-be
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
P(mutate(d, across(x, ~ .x * 2, .names = "..1"))); P(mutate(d, across(x, ~ .x, .names = "..."))); P(summarise(gd, across(x, sum, .names = "..2")))
P(mutate(d, k = across(x, ~ .x, .names = "..1")[[1]])); P(mutate(d, across(x, ~ .x, .names = "...1"))); P(mutate(d, across(x:y, ~ .x, .names = "..{.col}")))
#-- grouping-by-a-made-column
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
group_vars(group_by(d, across(x, ~ .x * 2, .names = "z"), z)); group_vars(group_by(d, across(x:y, ~ .x > 1, .names = "{.col}_b"), x_b, g)); count(d, across(x, ~ .x > 1, .names = "z"), z)
#-- no-rows-in-groups
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
e <- group_by(d[0, ], g); P(filter(e, if_any(g, is.na))$x); P(mutate(e, across(g, toupper))); P(summarise(e, across(g, first))); P(filter(e, if_any(x, is.na))); P(names(mutate(e, z = ncol(pick(everything()))))); P(names(summarise(e, across(everything(), sum))))
#-- cur-column-in-a-condition
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
P(filter(d, if_any(x:y, ~ cur_column() == "x"))); P(filter(gd, if_all(x, function(v) cur_column() == "x"))); f <- function(v) cur_column() == "x"; P(filter(d, if_any(x:y, f)))
P(filter(d, !if_any(x:y, ~ cur_column() == "x"))); P(mutate(d, k = if_any(x:y, ~ cur_column() == "x"))); P(filter(d, FALSE | if_any(x:y, ~ cur_column() == "x")))
#-- data-pronoun-in-functions
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
nm <- "y"; e <- mutate(d, nm = "x"); mutate(e, k = sapply(x, function(i) .data[[nm[1]]][i])); mutate(e, across(x, ~ .data[[nm[1]]])); mutate(e, across(x, function(v) .data[[nm[1]]])); mutate(d, k = sapply("x", function(nm) sum(.data[[nm]])))
rm(nm); P(mutate(d, k = sapply(c("x", "y"), function(k) sum(.data[[k]]))[1])); P(mutate(e, k = sapply(x, function(i) .data[[nm[1]]][i]))); mutate(d, k = sapply(1, function(i) .data[["y"]][i] + .data$x[2]))
#-- the-callers-frame
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
f <- function(v) exists("x", parent.frame(), inherits = FALSE); mutate(d, k = f(x)); f <- function(v) get("x", parent.frame()); mutate(d, k = f(y)); f <- function(v) { assign("x", 9L, parent.frame()); 1 }; mutate(d, k = f(y) + x, l = x)
summarise(d, k = { x <- 5; f <- function() get("x", parent.frame()); f() }); x9 <- 1; mutate(d, z = sapply(x, function(i) { x9 <<- i; i })); x9
#-- group-modify-types
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
typeof(group_modify(gd, ~ if (.y$g == "a") data.frame(v = double()) else data.frame(v = 1L))$v); group_modify(gd, ~ .x[.x$x > 2, ]); group_modify(gd, ~ .x[0, ])
P(group_modify(gd, ~ if (.y$g == "a") 1 else stop("later"))); P(group_modify(gd, ~ if (.y$g == "a") .x else 1)); P(group_modify(gd, ~ NULL)); P(group_modify(gd, ~ list(1)))
#-- group-map-arguments
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
unlist(group_map(.data = gd, .f = ~ nrow(.x))); unlist(group_map(.f = ~ nrow(.x), .data = gd)); P(group_map(gd, function(x) 1)); P(group_modify(gd, function(x) x)); P(group_walk(gd, function() 1)); P(group_modify(d, function(x) x))
P(group_map(gd, nrow)); P(group_map(gd, length)); P(group_map(gd, list)); length(group_map(gd, function(...) 2)); length(group_map(gd, function(x, ...) 3))
#-- a-verbs-error-in-a-function
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
P(mutate(d, across(x, ~ nth(.x, 1.5)))); f <- function(v) nth(v, 1.5); P(mutate(gd, across(x, list(a = f)))); P(mutate(d, k = if_any(x, ~ nth(.x, 1.5) > 1))); P(filter(d, if_any(x, ~ nth(.x, 1.5) > 1)))
P(mutate(d, across(x, ~ select(d, nope)))); P(summarise(gd, across(x, ~ mutate(d, u = nope)$u))); P(summarise(gd, across(x, ~ mutate(gd, u = nope)$u))); P(mutate(d, across(x, ~ summarise(d, v = 1:2)$v))); P(filter(gd, if_any(x, ~ mutate(d, u = nope)$u > 1)))
#-- columns-the-data-lacks
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
P(select(d, all_of("nope"))); P(select(d, x, -all_of(c("nope", "u")))); P(select(d, all_of(c("a", "b", "c")))); P(mutate(d, across(all_of("nope")))); P(summarise(gd, across(all_of(c("x", "nope")), mean)))
P(mutate(d, k = ncol(pick(all_of("nope"))))); P(filter(d, if_any(all_of("nope"), is.na))); P(mutate(d, k = ncol(pick(nope)))); P(arrange(d, across(nope)))
#-- n-distinct-arguments
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
P(n_distinct(d, 1:2)); P(n_distinct(d, d, 1:2)); P(n_distinct(1:2, 1, d)); P(n_distinct(d[0, ], 1:2)); P(summarise(d, k = n_distinct(pick(x, y), 1:2))); P(n_distinct(d, 1)); P(n_distinct())
#-- condition-after-if-any-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
P(filter(d, if_any(y, ~ .x > 3), if_all(x, ~ .x < 3)))
#-- condition-after-if-any-grouped-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
P(filter(gd, x < 3, if_all(y, ~ .x > 3), x < 2))
#-- assigns-and-reads-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
mutate(d, across(x, function(v) { v <- v * 2; x }))
#-- assigns-and-reads-formula-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
mutate(d, across(x, ~ { .x <- .x * 2; x }))
#-- outer-assignment-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
tryCatch({ mutate(d, z = sapply(x, function(i) { x <<- 42; i })); "ok" }, error = function(e) "an error")
#-- outer-assignment-here-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
x <- 77; invisible(tryCatch(mutate(d, k = { x <<- 11; x }), error = function(e) NULL)); x
#-- group-modify-kinds-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
P(group_modify(gd, ~ if (.y$g == "a") data.frame(v = character()) else data.frame(v = 1L)))
#-- group-map-tbl-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
tryCatch(group_map(.tbl = gd, .f = ~ nrow(.x)), error = function(e) cat(conditionMessage(e), "\n"))
#-- where-alone-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
where(is.numeric)(1)
#-- names-from-a-column-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
pre <- "a"; names(mutate(d, pre = "b", k = across(x, mean, .names = paste0(pre[1], "_{.col}")))$k)
#-- nested-pick-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
cols <- "y"; mutate(d, cols = "x", z = mutate(d, w = pick(all_of(cols))[[1]])$w)
#-- empty-list-inside-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
P(mutate(d, k = if_any(x, list())))
#-- mask-listed-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
f <- function(v) length(ls(parent.frame())); mutate(d, k = f(y))
#-- env-pronoun-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
x <- 100; filter(d, x < .env$x)
#-- functions-see-the-data-around
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g); e <- data.frame(a = 1:2)
mutate(d, z = sum(mutate(e, across(a, ~ .x + max(x)))$a)); mutate(gd, z = sum(mutate(e, across(a, function(v) v + max(x)))$a)); mutate(d, z = nrow(filter(e, if_any(a, ~ .x > min(x))))); mutate(gd, z = nrow(filter(e, if_any(a, ~ .x >= min(x)))))
mutate(d, z = sum(summarise(e, across(a, list(m = ~ sum(.x) + x[1])))$a_m)); with(d, mutate(e, across(a, ~ .x + max(x)))); with(d, filter(e, if_any(a, ~ .x > min(x)))); with(list(k = 9), mutate(e, across(a, ~ .x + k)))
with(list(k = 9), unlist(group_map(gd, ~ nrow(.x) + k))); with(list(k = 9), group_modify(gd, ~ data.frame(m = sum(.x$x) + k))); with(list(k = 2), summarise(gd, across(x:y, ~ sum(.x) * k)))
f <- function(k) mutate(d, z = sum(mutate(e, across(a, ~ .x + max(x) + k))$a)); f(100)
#-- predicates-see-the-data-around
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g); e <- data.frame(a = 1:2)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
with(list(k = 5), mutate(d, across(where(~ is.numeric(.x) && max(.x) > k), ~ 0))); mutate(d, z = sum(select(e, where(~ max(.x) < max(y)))$a)); P(mutate(d, z = sum(mutate(e, across(where(~ max(.x) < max(y)), ~ 1))$a)))
#-- errors-before-the-groups
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
P(summarise(gd, across(x, nope))); P(mutate(gd, across(x, list(nope)))); P(mutate(gd, across(x, 3))); P(mutate(gd, across(x, nope()))); P(filter(gd, if_any(x, nope))); P(filter(gd, if_any(x, 3))); P(mutate(gd, across(x, sum, .names = nope)))
P(mutate(gd, across(where(~ nope), sum))); P(mutate(gd, across(where(~ stop("w")), sum))); P(mutate(gd, across(nope, sum))); P(mutate(gd, z = across(nope, sum))); P(mutate(gd, z = across(x, nope)))
#-- errors-of-a-primitive
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
P(mutate(d, across(g, sum))); P(mutate(d, across(g, log))); P(mutate(d, across(g, list(a = sqrt)))); P(filter(d, if_any(g, sum))); P(filter(d, !if_all(g, sum))); P(mutate(d, across(where(sum), ~ 1))); P(mutate(d, across(g, ~ sqrt(.x))))
#-- where-of-nothing
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
P(select(d, where(is.nope))); P(mutate(d, across(where(is.nope), sum))); P(mutate(d, across(!where(is.nope), ~ 1))); P(mutate(d, across(where(nope()), ~ 1))); P(mutate(d, z = pick(where(is.nope)))); P(filter(d, if_any(where(is.nope), ~ 1))); P(summarise(gd, across(where(is.nope), ~ 1)))
#-- positions-past-the-columns
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
P(select(d, 9)); P(mutate(d, across(9, sum))); P(mutate(gd, across(9, sum))); P(filter(d, if_any(9, ~ .x > 1))); P(mutate(d, z = pick(9))); P(mutate(d, across(-9, ~ 1))); P(mutate(d, across(c(1, 9), ~ 1))); P(mutate(d, across(!9, ~ 1)))
#-- long-lines-of-a-message
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
P(mutate(d, averagevalue = paste(x + y, x, y, "some long string to pass the limit of", nope))); P(mutate(d, averagevalue = x + y + x + y + x + y + x + y + x + y + x + y + x + y + nope))
P(mutate(d, across(where(is.numeric), .fns = function(value) value + nope))); P(mutate(d, across(where(is.numeric), .fns = ~ .x + mean(.x) + max(.x) + nope))); P(group_by(d, k = paste(x + y, x, y, "some long string to pass the limit of", nope)))
P(mutate(d, z1 = c(nope, "aaaaaaaaaa", "bbbbbbbbbb", "ccccccccc"))); P(mutate(d, z12 = c(nope, "aaaaaaaaaa", "bbbbbbbbbb", "ccccccccc"))); P(mutate(d, z123 = c(nope, "aaaaaaaaaa", "bbbbbbbbbb", "ccccccccc")))
fg <- group_by(data.frame(f = strrep("long", 30), x = 1:2), f); P(mutate(fg, s = nope)); P(select(d, all_of(c("averyveryverylongcolumnname1", "averyveryverylongcolumnname2"))))
P(mutate(d, z = ifelse(x > 1, "a long string constant here", "another long string constant") + 1))
#-- a-groups-key-in-a-message
library(dplyr, warn.conflicts = FALSE)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
f <- function(k) P(mutate(group_by(data.frame(f = k, x = 1:2), f), s = nope)); f(factor("u")); f(as.Date("2024-01-01")); f(NA_character_); f(1 / 3); f(1e10); f(1L); f(TRUE); f(123456.789); f(1.5); f("it's \"q\""); f(NA); f(NA_real_); f(1e5); f(100000L)
#-- calls-an-error-names
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
P(mutate(gd, across(x, ~ nrow(group_modify(gd, ~ stop("gm")))))); P(mutate(d, z = local({ x + nope }))); f <- function(v) stop(); P(mutate(d, z = f(x))); P(mutate(d, across(x, f)))
f <- function(v) stop("no"); L <- list(f = f); P(mutate(d, z = L$f(x))); P(mutate(d, z = L[["f"]](x))); P(mutate(d, z = L[[1]](x))); P(mutate(d, z = (f)(x)))
#-- functions-out-of-lists
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
L <- list(a = function(v) exists("x", parent.frame(), inherits = FALSE), b = function(v) get("y", parent.frame())); mutate(d, k = L$a(x), l = L[["b"]](x)); mutate(gd, l = sum(L$b(x)))
#-- as-data-frame-of-a-tibble-with-names
library(dplyr, warn.conflicts = FALSE)
r <- tibble(a = c(u = 1, v = 2), b = factor(c(p = "k", q = "l")), c = as.Date(c(s = "2024-01-01", t = "2024-01-02"))); r$a; e <- as.data.frame(r); e; e$a; e$b; e$c; str(e); as.data.frame(mutate(data.frame(x = 1:2), z = c(a = 1, b = 2)))$z
#-- sizes-after-every-function
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
i <- 0; f <- function(v) { i <<- i + 1; v + i }; P(summarise(gd, across(x:y, list(f, f)))); i; i <- 0; h <- function(v) { i <<- i + 1; if (i == 1) 1 else 1:2 }; P(summarise(gd, across(x:y, h))); i
#-- an-argument-inside-a-function-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6)
tryCatch(mutate(d, across(x:y, function(v) sapply(v, function(i) sum(v <= i)))), error = function(e) cat(conditionMessage(e), "\n"))
#-- a-function-after-its-verb-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6)
fs <- NULL; e <- mutate(d, z = { fs <<- function(v) v + x; 1 }); tryCatch(fs(0), error = function(e) cat(conditionMessage(e), "\n"))
#-- where-of-dots-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6)
f <- function(...) select(d, where(...)); f(is.numeric)
#-- stopifnot-in-a-function-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6)
tryCatch(mutate(d, across(g, function(v) { stopifnot(is.numeric(v)); v })), error = function(e) cat(conditionMessage(e), "\n"))
#-- a-broken-position-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6)
tryCatch(mutate(d, across(1.5, ~ 1)), error = function(e) cat(conditionMessage(e), "\n"))
#-- a-range-past-the-columns
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6)
tryCatch(select(d, 2:5), error = function(e) cat(conditionMessage(e), "\n"))
#-- several-positions-past-the-columns
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
P(select(d, c(9, 10))); P(select(d, 10, x, 9)); P(select(d, c(9, 9))); P(select(d, c(9, 10, 11, 12, 13))); P(select(d, c(9, 10, 11, 12, 13, 14))); P(select(d, x:9)); P(select(d, -c(9, 10))); P(select(d, 9 | 10))
P(select(d, c(x, 9, -10))); P(select(d, c(9, nope))); P(select(d, 9 & 10)); P(select(d, x, 9:8))
#-- positions-past-the-columns-in-across
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
P(mutate(d, across(9, ~ 1))); P(mutate(d, across(c(9), ~ 1))); P(mutate(d, across((9), ~ 1))); P(mutate(d, across(x | 9, ~ 1))); P(mutate(d, across(8:9, ~ 1))); P(mutate(gd, across(c(3, 4), ~ 1))); P(filter(d, if_any(9, ~ 1)))
#-- group-line-lengths
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
for (k in 44:48) { fg <- group_by(data.frame(a = strrep("b", k), cc = 1, x = 1), a, cc); P(mutate(fg, s = nope)) }
for (k in 28:31) { fg <- group_by(data.frame(a = "one two three four five six", cc = paste(strrep("b", k - 10), "zz yy"), x = 1), a, cc); P(mutate(fg, s = nope)) }
#-- argument-line-lengths
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
f <- function(v) stop("bad")
P(mutate(d, z = f(abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrst + 1))); P(mutate(d, z = f(abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstu + 1))); P(mutate(d, z = f(abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuv + 1))); P(mutate(d, z = f(abcdefghijklmnopqrstuvwxyzabcdefghijklmnopqrstuvw + 1)))
#-- spaces-in-a-message
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
f <- function(v) stop("q  r"); P(mutate(d, z = f("a  b"))); P(mutate(d, `a  b` = f(1)))
fg <- group_by(data.frame(f = "a b  c", x = 1), f); P(mutate(fg, s = nope)); fg <- group_by(data.frame(f = "a\nb", x = 1), f); P(mutate(fg, s = nope))
#-- an-error-without-a-message
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
f <- function(...) stop(); P(mutate(d, z = f())); P(mutate(d, z = stop())); P(mutate(gd, z = stop(""))); P(summarise(gd, across(x, ~ stop()))); P(filter(d, stop()))
#-- a-missing-argument
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
P(mutate(d, across(x, rep_len))); P(mutate(d, across(g, list(a = strsplit)))); P(mutate(d, z = across(x, rep_len))); f <- function(a, b) b; P(mutate(d, across(x, f)))
#-- sizes-after-every-argument
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
i <- 0; f <- function(v) { i <<- i + 1; v }; P(summarise(gd, z = f(x))); i; i <- 0; P(summarise(gd, z = f(1), across(x, f), w = f(2))); i; i <- 0; P(summarise(gd, z = f(x), w = nope)); i
P(summarise(d, z = x, w = nope)); P(summarise(gd, z = x, w = max(z))); P(summarise(gd, z = x, across(z, sum))); P(summarise(gd, across(x:y, ~ .x), w = nope)); f <- function(n) rep(1, n); P(summarise(gd, z = f(3 - length(x)), w = f(length(x))))
#-- long-failing-calls
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6); gd <- group_by(d, g)
P <- function(e) tryCatch(print(e), error = function(e) cat("ERR", conditionMessage(e), "\n"))
P(mutate(d, z = ifelse(x > 1, "a long string constant here", "another long string constant") + 1)); P(mutate(d, z = ifelse(x > 1, "a long string constant here", "another long string constant.") + 1))
P(mutate(d, across(x, ~ "a" + 1111111111 * (1111111111 + 1111111111 + 1111111111 + 1111111111 + 1111111111)))); P(mutate(d, z = "a" + sum(x, y, x, y, x, y, x, y, x, y, x, y, x, y, x, y, x, y, x, y, x, y, x, y, x, y, x, y, x)))
P(mutate(d, z = -c("aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "bbbbbbbbbbbb", "ccccccccccccccc"))); P(mutate(d, z = "aaaaaaa, aaaa aaaaaaaaaaaaa + aaaaaaaaaaaaaaaaaaaaa aaaaaaaaaaaaaaaaaaaaa aaaaaaaaaaaa" * 2222))
#-- a-failing-call-of-three-lines-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6)
tryCatch(mutate(d, z = ifelse(x > 1, "a long string constant here", "another long string constant!!") + ifelse(x > 1, "a long string constant here", "another long string constant!!")), error = function(e) cat(conditionMessage(e), "\n"))
#-- across-function-from-a-call-sees-the-global-variables
library(dplyr, warn.conflicts = FALSE)
h <- function(k) function(v) v + k
h1 <- function(k) { k; function(v) v + k }
h2 <- function(k) function(v) v > k
two <- function(f) function(v) f(v) * 2
d <- data.frame(g = c("a", "a", "b", "b"), x = c(1, 5, 3, 4))
k <- 100
(function(d, k) mutate(d, across(x, h(k))))(d, 1)$x
(function(d, k) mutate(d, across(x, h1(k))))(d, 1)$x
(function(d, k) mutate(d, across(x, ~ .x + k)))(d, 1)$x
(function(d, k) mutate(d, across(x, two(function(v) v + k))))(d, 1)$x
(function(d, k) summarise(d, across(x, list(function(v) sum(v) + k, b = h(k)))))(d[2, ], 1)
(function(d, k) mutate(d, z = across(x, h(k))$x))(d, 1)$z
(function(d, k) mutate(group_by(d, g), across(x, h(k))))(d, 1)$x
nrow((function(d, k) filter(d, if_any(x, h2(k))))(d, 1))
ncol((function(d, k) select(d, where(function(v) is.numeric(v) && k < 50)))(d, 1))
(function(d) { k <- 1; mutate(d, across(x, h(k + 1))) })(d)$x
#-- across-function-from-a-call-names-a-local-variable
library(dplyr, warn.conflicts = FALSE)
h <- function(k) function(v) v + k
g <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n"))
d <- data.frame(x = c(1, 5, 3, 4))
g((function(d, j) mutate(d, across(x, h(j))))(d, 1))
g((function(d, j) mutate(d, z = across(x, h(j))$x))(d, 1))
g(mutate(d, across(x, h(x))))
#-- summarise-of-no-groups-then-a-selection
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "a", "b"), x = 1:3)
e <- group_by(filter(d, x > 5), g)
as.data.frame(summarise(e, n = n(), across(where(is.numeric), sum)))
r <- summarise(e, across(x, mean), n = n(), k = n * 2, across(where(is.numeric), sum))
dim(r)
sapply(r, class)
r <- mutate(e, m = "a", across(where(is.character), toupper), across(where(is.numeric), sum))
sapply(r, class)
#-- select-past-the-end-then-excluded
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6)
p <- function(e) cat(tryCatch(paste(names(e), collapse = " "), error = function(e) conditionMessage(e)), "\n")
p(select(d, 1:4, -g))
p(select(d, c(1:4, -g)))
p(select(d, x, 5:6, -g, -y))
p(select(d, !c(1:4, -g)))
p(mutate(d, across(c(1:4, -g), sum)))
p(select(d, 1:3, -g))
#-- selection-in-an-across-function
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6, ref = "x")
ref <- "y"
mutate(d, across(x, ~ .x - rowMeans(pick(all_of(ref)))))$x
mutate(d, across(x, function(v) v + sum(across(all_of(ref)))))$x
filter(d, if_any(x, ~ .x < pick(all_of(ref))[[1]]))$x
mutate(group_by(d, g), across(x, ~ sum(pick(all_of(ref)))))$x
mutate(d, z = across(x, ~ .x + sum(pick(all_of(ref))))$x)$z
mutate(d, across(x, ~ sum(sapply(1, function(i) sum(pick(all_of(ref)))))))$x
w <- function(ref) mutate(d, across(x, ~ sum(pick(all_of(ref)))))
ref <- "x"
w("y")$x
#-- across-function-from-a-condition
suppressPackageStartupMessages(library(dplyr))
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = 4:6)
k <- 10
f <- function(k, adjust) mutate(d, across(x:y, if (adjust) function(v) v + k else identity))
f(1, TRUE)$x
f(1, FALSE)$x
f <- function(k) mutate(d, across(x, list(a = switch("b", a = 1, b = function(v) v + k + y), b = identity(function(v) v + k))))
f(1)
f <- function(k) { h <- function(k) function(v) v + k; mutate(d, across(x, h(k)))$x }
f(1)
f <- function(k) { h <- function(k) { k; function(v) v + k }; mutate(d, across(x, h(k)))$x }
f(1)
f <- function(k) summarise(group_by(d, g), across(x, if (TRUE) function(v) sum(v) + sum(y) + k))$x
f(1)
#-- selection-in-a-function-of-two-parameters
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = 4:6)
ref <- "y"
u <- "x"
mutate(d, ref = "x") |> mutate(across(x, function(v, ...) sum(pick(all_of(ref)))))
mutate(d, across(x, function(v, u = "y") v / sum(pick(all_of(u)))))
mutate(d, across(x, function(v, m = 1) { u <- "y"; sum(pick(all_of(u))) }))
mutate(d, across(x, function(...) sum(pick(all_of(ref)))))
#-- selection-in-local-in-an-across-function
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = 4:6)
r <- "x"
mutate(d, across(x, ~ local({ r <- "y"; sum(pick(all_of(r))) })))
mutate(d, across(x, ~ sum(pick(all_of(r)))))
#-- selection-in-a-function-with-return
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = 4:6)
cols <- c("x", "y")
mutate(d, across(all_of(cols), function(v) { cols <- setdiff(cols, cur_column()); return(v - rowMeans(pick(all_of(cols)))) }))
u <- "x"
mutate(d, across(x, function(v) { u <- "y"; return(sum(pick(all_of(u)))) }))$x
mutate(d, across(x, function(v) { u <- "y"; sum(pick(all_of(u))) }))$x
mutate(d, across(x, function(v) { u <- "y"; if (v[1] > 0) { return(sum(pick(all_of(u)))) } else return(0) }))$x
mutate(d, across(x, function(v) { u <- "y"; if (FALSE) return(0); sum(pick(all_of(u))) }))$x
mutate(d, across(x, function(v) { u <- "y"; { return(sum(pick(all_of(u)))) } }))$x
mutate(d, across(x, function(v) { u <- "y"; for (i in 1:2) return(sum(pick(all_of(u)))) }))$x
mutate(d, across(x, ~ { u <- "y"; return(sum(pick(all_of(u)))) }))$x
mutate(d, across(x, list(a = \(v) { u <- "y"; return(sum(pick(all_of(u)))) }, b = \(v) { u <- "y"; sum(pick(all_of(u))) })))
summarise(group_by(d, g = c(1, 1, 2)), across(x, function(v) { u <- "y"; return(sum(pick(all_of(u)))) }))$x
filter(d, if_any(c(x, y), function(v) { u <- "y"; return(v > min(pick(all_of(u)))) }))
mutate(d, u = "y", across(x, function(v) return(sum(pick(all_of(u))))))$x
mutate(d, across(y, function(x) return(sum(pick(x)))))$y
#-- the-name-return-anywhere-in-an-across-function
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = 4:6)
u <- "x"
mutate(d, across(x, function(v) { u <- "y"; k <- sapply(1, function(i) return(i)); k * sum(pick(all_of(u))) }))$x
mutate(d, across(x, function(v) { u <- "y"; k <- local({ return(1) }); k * sum(pick(all_of(u))) }))$x
mutate(d, across(x, function(v) { u <- "y"; k <- quote(return(1)); sum(pick(all_of(u))) }))$x
mutate(d, across(x, function(v) { u <- "y"; k <- ~ return(1); sum(pick(all_of(u))) }))$x
mutate(d, across(x, function(v) { u <- "y"; return <- 1; sum(pick(all_of(u))) }))$x
mutate(d, across(x, function(v) { u <- "y"; k <- "return"; sum(pick(all_of(u))) }))$x
#-- errors-of-a-function-dplyr-calls-as-it-stands
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = 4:6)
t <- function(e) cat(tryCatch({ e; "" }, error = function(e) conditionMessage(e)), "\n")
t(mutate(d, across(x, function(v) v + "a")))
t(mutate(d, across(x, function(v) return(v + "a"))))
t(mutate(d, across(x, function(v, w) v + "a")))
t(mutate(d, across(x, ~ return(.x + "a"))))
t(mutate(d, across(x, function(v) return(stop("a")))))
t(filter(d, if_any(x, function(v) v + "a")))
t(filter(d, if_any(x, function(v) return(v + "a"))))
t(filter(d, if_any(x, function(v) stop("a"))))
t(filter(d, if_any(x, function(v) return(stop("a")))))
t(filter(d, if_any(x, function(v, w) stop("a"))))
t(filter(d, if_any(x, function(v) return(stopifnot(v > 5)))))
