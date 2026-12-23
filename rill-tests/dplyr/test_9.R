# Rill corpus: dplyr's across(), pick(), if_any(), if_all(), cur_column(), where(), and group_modify(), group_map() and
# group_walk(): the columns they select, the functions they take, the names they give, and what a function written in
# the call sees.
#-- across-functions
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = c(1, NA, 3), y = c(2.5, 3.5, 4.5))
summarise(d, across(c(x, y), mean)); summarise(d, across(c(x, y), ~ mean(.x, na.rm = TRUE)))
mutate(d, across(c(x, y), function(v) v * 2)); mutate(d, across(c(x, y), \(v) v / sum(v, na.rm = TRUE)))
half <- function(v) v / 2; mutate(d, across(y, half)); mutate(d, across(c(x, y), ~ . + ..1)); mutate(d, across(c(x, y)))
#-- across-lists-of-functions
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 3), y = c(2.5, 3.5, 4.5))
summarise(d, across(c(x, y), list(mean = mean, sd = sd))); summarise(d, across(c(x, y), list(min, max)))
summarise(d, across(c(x, y), list(lo = min, ~ max(.x)))); fs <- list(a = sum, b = length); summarise(d, across(c(x, y), fs))
mutate(d, across(c(x, y), list())); e <- data.frame(a = 1:2, a_1 = 3:4); mutate(e, across(a, list(~ .x * 10)))
#-- across-names
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 3), y = c(2.5, 3.5, 4.5))
mutate(d, across(c(x, y), ~ .x * 2, .names = "{.col}_twice")); mutate(d, across(c(x, y), ~ .x * 2, .names = "{.col}{.col}"))
summarise(d, across(c(x, y), list(min = min, max = max), .names = "{.fn}.{.col}")); names(mutate(d, across(x, ~ .x, .names = "y")))
names(mutate(d, across(c(x, y), ~ .x * 2, .names = "a b {.col}"))); names(mutate(d, across(c(n = x, y), ~ .x * 2)))
#-- across-selections
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = 1:3, y = c(2.5, 3.5, 4.5))
mutate(d, across(where(is.numeric), round)); mutate(d, across(where(is.character), toupper)); mutate(d, across(!g, sqrt))
mutate(d, across(-g, ~ .x / sum(.x))); mutate(d, across(x:y, ~ .x - 1)); mutate(d, across(all_of(c("x", "y")), ~ .x * 2))
mutate(d, across(any_of(c("x", "zz")), ~ .x * 2)); mutate(d, across(matches("^[xy]$"), ~ .x * 2)); mutate(d, across(starts_with("x"), ~ 0))
mutate(d, across(where(~ is.numeric(.x) && max(.x) > 3), ~ .x * 2)); names(select(d, where(is.numeric))); names(select(d, !where(is.numeric)))
#-- across-in-groups
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = c(1, NA, 3), y = c(2.5, 3.5, 4.5)); gd <- group_by(d, g)
summarise(gd, across(where(is.numeric), list(mean = ~ mean(.x, na.rm = TRUE), n = length)))
summarise(gd, across(everything(), ~ sum(is.na(.x)))); mutate(gd, across(c(x, y), ~ .x - mean(.x, na.rm = TRUE), .names = "{.col}_c"))
summarise(gd, n = n(), across(c(x, y), first), across(y, last, .names = "{.col}_l"))
summarise(gd, across(y, sum), z = y * 2); summarise(gd, across(x, class))
#-- across-everything-at-once
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, 3.5, 4.5))
mutate(d, across(c(x, y), ~ .x + x)); mutate(d, across(c(y, x), ~ .x - y)); mutate(d, across(c(x, y), ~ .x + y), t = y)
mutate(d, x = x * 10, across(c(x, y), ~ .x + 1)); mutate(d, across(x, ~ "k")); mutate(d, across(x, ~ 5))
mutate(d, total = rowSums(across(c(x, y)))); mutate(d, total = rowMeans(pick(x, y))); mutate(d, k = across(x)$x)
mutate(d, k = across(c(x, y), ~ .x * 2)[[1]]); mutate(d, m = rowSums(across(c(x, y), sqrt)))
#-- across-environments
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, 3.5, 4.5)); k <- 10; mutate(d, across(c(x, y), ~ .x * k))
f <- function(d, k) mutate(d, across(c(x, y), ~ .x * k)); f(d, 100); x <- 50; h <- function(v) v + x; mutate(d, across(y, h))
mutate(d, across(y, ~ .x + x)); .x <- 5; mutate(d, across(x, list(function(v) v + .x)))
mutate(d, across(c(x, y), ~ sapply(.x, function(i) i + x[1]))); mutate(d, across(c(x, y), ~ { v <- .x; v[1] <- 0; v }))
z <- 7; mutate(d, across(c(x, y), ~ { r <- z; z <- 1; .x + r })); z
#-- across-a-column-named-as-the-function
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, y = c(2.5, 3.5, 4.5))
mutate(d, mean = x, across(c(x, y), mean)); mutate(d, sum = 1, across(c(x, y), list(s = sum, t = ~ sum(.x))))
twice <- function(v) v * 2; mutate(d, twice = 1, across(c(x, y), twice)); mutate(d, sum = 1, m = rowSums(across(c(x, y), sum)))
#-- cur-column
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:2, y = 3:4)
mutate(d, across(c(x, y), ~ paste(cur_column(), .x))); mutate(d, across(c(n = x), ~ cur_column()))
mutate(d, across(c(x, y), ~ .x * c(x = 10, y = 100)[cur_column()])); f <- function(v) paste0(cur_column(), "!"); mutate(d, across(y, f))
#-- if-any-if-all
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a", NA), x = c(1, NA, 3, 2), y = c(2.5, 3.5, 4.5, 0))
filter(d, if_all(c(x, y), ~ .x > 1)); filter(d, if_any(where(is.numeric), ~ .x > 3)); filter(d, !if_any(everything(), is.na))
filter(d, if_all(everything(), ~ !is.na(.x))); filter(d, if_any(everything(), is.na)); mutate(d, k = if_any(c(x, y), ~ .x > 2))
mutate(d, k = if_all(c(x, y), ~ .x > 2)); filter(group_by(d, g), if_any(c(x, y), ~ .x == max(.x)))
#-- arrange-group-count
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "B", "a", "b", NA), x = c(1, NA, 3, 2, 2), y = c(2.5, 3.5, 4.5, 1, 0))
arrange(d, across(c(g, y), desc)); arrange(d, across(g, desc), y); arrange(d, pick(g, x)); arrange(d, pick(x), desc(g)); arrange(d, desc(g))
group_by(d, across(g)) |> summarise(n = n()); group_by(d, pick(g)) |> summarise(m = mean(y)); count(d, pick(g, x))
group_by(d, across(where(is.character), toupper)) |> summarise(n = n()); mutate(d, k = n_distinct(pick(g, x)))
#-- desc-of-strings
library(dplyr, warn.conflicts = FALSE)
desc(c("b", "a", NA, "b", "B")); desc(factor(c("b", "a", NA))); desc(factor(c("b", "a"), levels = c("b", "a"))); desc(character(0))
#-- group-modify
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b", "a"), x = c(1, 2, 3), y = c(2.5, 3.5, 4.5)); gd <- group_by(d, g)
group_modify(gd, ~ data.frame(m = mean(.x$y), n = nrow(.x))); group_modify(gd, ~ head(.x, 1)); group_modify(gd, ~ .x[.x$x > 1, ])
group_modify(gd, function(df, key) data.frame(k = paste0(key$g, "!"), s = sum(df$y)))
f <- function(gd, k) group_modify(gd, ~ data.frame(z = sum(.x$x) * k)); f(gd, 3)
#-- group-map-and-walk
library(dplyr, warn.conflicts = FALSE)
gd <- group_by(data.frame(g = c("a", "b", "a"), y = c(2.5, 3.5, 4.5)), g)
unlist(group_map(gd, ~ sum(.x$y))); unlist(group_map(gd, ~ names(.x), .keep = TRUE)); group_walk(gd, ~ cat(.y$g, nrow(.x), "\n"))
#-- errors
library(dplyr, warn.conflicts = FALSE)
m <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n")); d <- data.frame(g = c("a", "b"), x = 1:2, y = 3:4)
m(mutate(d, across(zz, mean))); m(mutate(d, across(x, 5))); m(mutate(d, across(x, ~ nosuch + 1))); m(mutate(d, across(x, NULL)))
m(mutate(d, across(c(x, y), list(k = ~ stop("no"))))); m(summarise(group_by(d, g), across(zz, sum))); m(mutate(d, pick(a = x)))
m(mutate(d, z = cur_column())); m(cur_column()); m(across(x)); m(if_any(x, is.na))
#-- the-callers-dots
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("u", "v", "u"), x = c(1L, NA, 3L), y = c(2.5, 3.5, 4.5))
f <- function(df, ...) summarise(df, across(c(x, y), ~ mean(.x, ...))); f(d, na.rm = TRUE); f(d)
f <- function(df, ...) summarise(df, across(y, ~ sum(.x, ...))); f(d, na.rm = TRUE); f(group_by(d, g), 100)
f <- function(df, ...) summarise(df, across(c(x, y), function(v) mean(v, ...))); f(d, na.rm = TRUE)
#-- order-in-groups
library(dplyr, warn.conflicts = FALSE)
gd <- group_by(data.frame(g = c("u", "v", "u"), x = 1:3, y = c(2.5, 3.5, 4.5)), g)
w <- function(v) { cat("w", length(v), "\n"); is.numeric(v) }; s <- function(v) { cat("s", v, "\n"); sum(v) }
summarise(gd, across(where(w), s), z = { cat("z\n"); 1 }); mutate(gd, across(c(x, y), list(s, ~ { cat("t\n"); 1 })))
filter(gd, if_all(where(w), ~ { cat("f", .x, "\n"); .x > 2 })); mutate(gd, k = rowSums(across(c(x, y), s)))
i <- 0; h <- function(v) { i <<- i + 1; i }; summarise(gd, across(c(x, y), h)); mutate(gd, across(c(x, y), h))
#-- whose-error
library(dplyr, warn.conflicts = FALSE)
m <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n")); d <- data.frame(g = c("u", "v", "u"), v = 1:3, w = 4:6)
f <- function(q) stop("bad"); h <- function(q) { f(q) }; m(mutate(d, across(v, f))); m(mutate(d, across(v, h))); m(mutate(d, across(v, ~ f(.x))))
m(mutate(d, k = across(v, f)[[1]])); m(mutate(d, k = across(v, ~ nosuch)[[1]])); m(mutate(d, across(v, ~ .x + "a"))); m(arrange(d, across(v, f)))
m(mutate(d, across(where(f), f))); m(summarise(group_by(d, g), across(v, ~ stop("x")))); m(group_by(d, across(v, f)))
#-- if-any-errors
library(dplyr, warn.conflicts = FALSE)
m <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n")); d <- data.frame(g = c("u", "v", "u"), v = 1:3, w = 4:6)
f <- function(q) stop("bad"); m(filter(d, if_any(v, f))); m(filter(d, if_any(v, ~ stop("x")))); m(filter(d, if_all(c(v, w), ~ nosuch)))
m(filter(d, !if_any(v, f))); m(mutate(d, k = if_any(v, f))); m(filter(group_by(d, g), if_any(v, f)))
#-- arrange-errors
library(dplyr, warn.conflicts = FALSE)
m <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n")); d <- data.frame(g = c("u", "v", "u"), v = 1:3, w = 4:6)
m(arrange(d, nosuch)); m(arrange(d, v, nosuch + 1)); m(arrange(d, desc(nosuch)))
#-- break-in-a-verb
library(dplyr, warn.conflicts = FALSE)
m <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n")); d <- data.frame(g = c("u", "v", "u"), v = 1:3, w = 4:6)
for (i in 1:3) { m(mutate(d, z = {if (i == 2) break; v})); cat(i, "\n") }; i; for (i in 1:3) m(filter(group_by(d, g), {if (i == 2) next; v > 9})); i
for (i in 1:2) m(mutate(d, across(v, ~ {if (i == 2) break; .x}))); f <- function() { m(mutate(d, z = return(5))); 9 }; f()
mutate(d, across(v, ~ { for (k in 1:3) if (k == 2) break; .x + k }))
#-- assigning-a-column-refused
library(dplyr, warn.conflicts = FALSE)
mutate(data.frame(x = 1:3, y = 4:6), across(c(x, y), ~ { x <- 100; .x + 1 }))
#-- inner-function-refused
library(dplyr, warn.conflicts = FALSE)
tryCatch(mutate(data.frame(x = 1:3), across(x, ~ sapply(1:3, function(i) .x[i]))), error = function(e) cat(conditionMessage(e), "\n"))
#-- more-arguments-refused
library(dplyr, warn.conflicts = FALSE)
summarise(data.frame(x = c(1, NA)), across(x, mean, na.rm = TRUE))
