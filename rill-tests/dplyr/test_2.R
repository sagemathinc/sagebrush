# Rill corpus: dplyr's verbs and tibble() at their edges (phase D, design/rill.md §5.8): verbs inside recursion,
# .data matched by name, the .data pronoun, tidyselect's renames and helper order, tibble()'s recycling and names,
# the pipe's laziness and placeholders, lag()'s n, printing at a given width and of subnormal numbers.  Recorded on
# R 4.5.3 with dplyr 1.2.1, tidyr 1.3.2, tibble 3.3.1 and pillar 1.11.1.
#-- verb-in-deep-recursion
library(dplyr, warn.conflicts = FALSE)
grow <- function(k) if (k == 0L) data.frame(v = 0) else mutate(grow(k - 1L), v = v + 1)
cat(grow(400L)$v, "\n")
#-- pipe-in-deep-recursion
library(dplyr, warn.conflicts = FALSE)
grow <- function(k) if (k == 0L) tibble(v = 0) else grow(k - 1L) %>% mutate(v = v + 1) %>% filter(v > 0)
cat(grow(300L)$v, "\n")
#-- data-argument-by-name
library(dplyr, warn.conflicts = FALSE)
print(filter(n > 2, .data = data.frame(n = 1:4)))
print(mutate(m = n * 10, .data = data.frame(n = 1:2)))
print(select(q, .data = data.frame(p = 1, q = 2)))
#-- pronoun-index-from-caller
library(dplyr, warn.conflicts = FALSE)
col <- "p"
df <- data.frame(p = 5:6, q = 7:8, col = c("q", "q"))
print(mutate(df, r = .data[[col]], s = .data$q))
#-- pronoun-missing-column
library(dplyr, warn.conflicts = FALSE)
tryCatch(filter(data.frame(p = 1:3), is.null(.data$absent)), error = function(e) cat(conditionMessage(e), "\n"))
key <- "absent"
tryCatch(mutate(data.frame(p = 1:3), r = .data[[key]]), error = function(e) cat(conditionMessage(e), "\n"))
#-- select-rename-combinations
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(p = 1, q = 2, r = 3)
print(names(select(df, s = p, t = p))); print(names(select(df, p, s = p))); print(names(select(df, s = p, p)))
print(names(select(df, q, p, s = p))); print(names(select(df, s = p, s = p))); print(names(select(df, s = p, t = p, u = q)))
tryCatch(select(df, s = p, s = q), error = function(e) cat(conditionMessage(e), "\n"))
#-- select-helper-pattern-order
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(pa = 1, qa = 2, pb = 3, qb = 4)
print(names(select(df, starts_with(c("q", "p"))))); print(names(select(df, ends_with(c("b", "a")))))
print(names(select(df, contains(c("b", "p"))))); print(names(select(df, matches(c("^q", "a$")))))
#-- select-bad-positions
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(p = 1, q = 2)
tryCatch(select(df, 2.5), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(select(df, Inf), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(select(df, 3), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(select(data.frame(p = 1), 2), error = function(e) cat(conditionMessage(e), "\n"))
#-- tibble-recycles-before-later-columns
library(tibble)
t <- tibble(a = 2, b = 1:4, c = length(a), d = a * b)
print(t)
print(tibble(a = 1, b = character())); print(tibble(a = 1:2, b = 0, c = a + b))
tryCatch(tibble(a = 1:2, b = 1:3), error = function(e) cat(conditionMessage(e), "\n"))
#-- tibble-duplicate-names
library(tibble)
tryCatch(tibble(a = 1, a = 2), error = function(e) cat(conditionMessage(e), "\n"))
#-- pipe-lazy-and-placeholders
library(dplyr, warn.conflicts = FALSE)
seven <- function(x) 7
print(stop("never evaluated") %>% seven)
print(c(2, 3) %>% c(., prod(.))); print(c(2, 3) %>% sum(length(.))); print(4:5 %>% list(max(.)))
data.frame(p = 1:2) %>% mutate(q = p + 1) %>% print()
#-- lag-n-checks
library(dplyr, warn.conflicts = FALSE)
print(lag(1:4, 2)); print(lag(c(1.5, 2.5), n = 5))
tryCatch(lag(1:3, n = Inf), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(lag(1:3, n = -2), error = function(e) cat(conditionMessage(e), "\n"))
#-- tibble-print-width
library(tibble)
t <- tibble(first_col = 1:2, second_col = 3:4, third_col = 5:6)
print(t, width = 20); print(t, width = 30); print(t, width = NULL)
#-- tibble-print-subnormal
library(tibble)
print(tibble(s = 4e-321)); print(tibble(s = c(2e-322, 10, NA)))
#-- pronoun-lookup-only-when-run
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(p = 1:2)
name <- "absent"
print(mutate(df, q = if (FALSE) .data$absent else p, r = if (FALSE) .data[[name]] else 1))
print(filter(df, if (TRUE) p > 1 else .data[["absent"]]))
#-- pipe-dot-promise-once-and-lazy
library(dplyr, warn.conflicts = FALSE)
k <- 0L
seven <- function(x, y) 7
print({k <- k + 1L; 1} %>% seven(sum(.))); cat(k, "\n")
print(stop("never evaluated") %>% seven(sum(.))); print(stop("never evaluated") %>% seven(., .))
k <- 0L
print({k <- k + 1L; 3} %>% c(., . * 2, sum(.))); cat(k, "\n")
#-- pronoun-index-taken-first
library(dplyr, warn.conflicts = FALSE)
mutate(data.frame(p = 1:2), r = if (FALSE) .data[[undefined_name]] else 1)
#-- pipe-dot-in-column-names
library(dplyr, warn.conflicts = FALSE)
data.frame(p = 1:2) %>% mutate(nrow(.))
data.frame(p = 1:2) %>% mutate(q = p + nrow(.), r = .$p * 2)
