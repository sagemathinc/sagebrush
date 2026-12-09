# Rill corpus: dplyr's groups (phase D2, design/rill.md §5.8): group_by() and its printing, ungroup(),
# group_vars(), summarise()/summarize() with n() and its .groups, the grouped filter(), mutate(), arrange() and
# select(), count() and tally(), n_distinct(), and glimpse().  Recorded on R 4.5.3 with dplyr 1.2.1, tidyr 1.3.2,
# tibble 3.3.1 and pillar 1.11.1.
#-- group-by-prints-groups
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(team = c("x", "y", "x", "z", "y"), score = c(3, 5, 4, 1, 2), turn = 1:5)
gd <- group_by(df, team)
print(gd); print(class(gd)); print(group_vars(gd))
print(group_by(df, team, turn > 2))
#-- group-by-key-order
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(k = c("b", NA, "a", "B", "a", "_"), v = c(1, 2, 3, 4, 5, 6))
print(summarise(group_by(df, k), total = sum(v), rows = n()))
df2 <- data.frame(p = c(2, NA, 1, 2), q = c(TRUE, FALSE, NA, TRUE))
print(summarise(group_by(df2, p, q), n = n(), .groups = "keep"))
#-- group-by-factor-keys
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(f = factor(c("lo", "hi", "lo", NA), levels = c("lo", "mid", "hi")), v = 1:4)
print(summarise(group_by(df, f), s = sum(v)))
#-- group-by-computed-and-add
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(a = c(1, 2, 3, 4), b = c("u", "v", "u", "v"))
print(group_by(df, big = a > 2))
print(group_vars(group_by(group_by(df, b), a, .add = TRUE)))
print(ungroup(group_by(df, b)))
#-- summarise-regroups
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(g = c("a", "a", "b", "b", "b"), h = c(1, 2, 1, 1, 2), v = c(10, 20, 30, 40, 50))
s <- summarise(group_by(df, g, h), m = mean(v))
print(s); print(group_vars(s))
print(summarise(group_by(df, g, h), m = mean(v), .groups = "drop"))
print(group_vars(summarise(group_by(df, g, h), m = mean(v), .groups = "keep")))
s3 <- summarise(group_by(df, g, h, v), n = n())
print(group_vars(s3))
#-- summarise-ungrouped-and-alias
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(v = c(2, 4, 9), w = c(1L, NA, 3L))
print(summarise(df, mean_v = mean(v), n = n(), top = max(w, na.rm = TRUE)))
print(summarize(as_tibble(df), total = sum(v)))
print(summarise(df, sum(v), sd(v)))
#-- summarise-sees-earlier-results
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(g = c("p", "q", "p", "q"), v = c(1, 2, 3, 6))
print(summarise(group_by(df, g), m = mean(v), twice = m * 2, share = m / sum(v)))
#-- summarise-size-error
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(g = c("p", "q", "p"), v = c(1, 2, 3))
tryCatch(summarise(group_by(df, g), r = range(v)), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(summarise(df, r = range(v)), error = function(e) cat(conditionMessage(e), "\n"))
#-- n-outside-verbs
library(dplyr, warn.conflicts = FALSE)
tryCatch(n(), error = function(e) cat(conditionMessage(e), "\n"))
print(mutate(data.frame(v = c(5, 6, 7)), rows = n(), id = seq_len(n())))
#-- grouped-mutate-and-filter
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(g = c("a", "b", "a", "b", "c"), v = c(1, 10, 3, 30, 7))
print(mutate(group_by(df, g), centred = v - mean(v), size = n()))
print(filter(group_by(df, g), v == max(v)))
print(filter(group_by(df, g), n() > 1))
#-- grouped-arrange-and-select
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(g = c("b", "a", "b", "a"), v = c(4, 3, 2, 1), w = 1:4)
print(arrange(group_by(df, g), v))
print(select(group_by(df, g), w))
print(select(group_by(df, g), g, v))
#-- count-and-tally
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(colour = c("red", "blue", "red", "red", NA), size = c("s", "l", "l", "s", "s"))
print(count(df, colour))
print(count(df, colour, size, sort = TRUE))
print(count(df, colour, name = "how_many"))
print(count(df))
print(count(as_tibble(df), size))
print(tally(group_by(df, size)))
print(count(group_by(df, size), colour))
#-- n-distinct
library(dplyr, warn.conflicts = FALSE)
print(n_distinct(c(1, 2, 2, NA))); print(n_distinct(c(1, 2, 2, NA), na.rm = TRUE))
print(n_distinct(c("a", "b", "a"), c(1, 1, 1)))
df <- data.frame(g = c("x", "x", "y"), v = c(1, 1, 2))
print(summarise(group_by(df, g), d = n_distinct(v)))
#-- pipe-group-summarise
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(dept = c("ops", "dev", "ops", "dev", "ops"), hours = c(5, 7, 6, 8, 4), tasks = c(2L, 3L, 2L, 5L, 1L))
df %>% group_by(dept) %>% summarise(hours = sum(hours), tasks = sum(tasks), rate = tasks / hours) %>% arrange(desc(rate))
df |> filter(hours > 4) |> group_by(dept) |> summarise(n = n())
#-- glimpse-columns
library(dplyr, warn.conflicts = FALSE)
glimpse(data.frame(n = c(1.5, 22.25, 3), i = 1:3, s = c("a", NA, "say \"hi\""), l = c(TRUE, FALSE, NA)))
glimpse(tibble(d = as.Date("2024-03-01") + 0:1, f = factor(c("a,b", "c")), g = factor(c("p", NA))))
#-- glimpse-long-and-width
library(dplyr, warn.conflicts = FALSE)
glimpse(data.frame(x = seq(0.5, 300, by = 0.5), label = rep(c("first", "second", "third"), 200)))
glimpse(data.frame(`a long column name` = 1:40, b = 40:1, check.names = FALSE), width = 40)
#-- glimpse-grouped-and-returns
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(g = c("a", "b", "a"), v = c(1, 2, 3))
out <- df %>% group_by(g) %>% glimpse()
print(group_vars(out))
#-- glimpse-mtcars
library(dplyr, warn.conflicts = FALSE)
glimpse(mtcars)
mtcars %>% group_by(cyl, gear) %>% summarise(mpg = mean(mpg), .groups = "drop")
#-- summarise-common-statistics
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(g = c("a", "b", "a", "b", "a"), v = c(3, 1, 4, 1, 5), w = c(2L, 7L, 1L, 8L, 2L))
df %>% group_by(g) %>% summarise(n = n(), mean = mean(v), sum = sum(w), min = min(v), max = max(v), sd = sd(v), med = median(v), f = first(v), l = last(w))
#-- first-last-nth
library(dplyr, warn.conflicts = FALSE)
str(first(integer())); str(last(character())); str(first(c(NA, 2))); str(first(c(NA, 2), na_rm = TRUE))
str(first(numeric(), default = 9)); str(nth(1:5, -1)); str(nth(1:5, 9)); str(last(factor(c("x", "y"))))
print(first(as.Date("2024-01-02") + 0:1)); str(first(c(a = 1, b = 2)))
tryCatch(nth(1:3, 1.5), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(first(1:3, default = 1:2), error = function(e) cat(conditionMessage(e), "\n"))
print(first(list(1, "a")))
#-- group-keys-na-nan-distinct
library(dplyr, warn.conflicts = FALSE)
print(n_distinct(c(NA_real_, NaN))); print(n_distinct(c(NA, NaN, 1), na.rm = TRUE))
df <- data.frame(g = c(NA_real_, NaN, 1, NaN), v = 1:4)
print(summarise(group_by(df, g), n = n()))
print(count(df, g))
#-- summarise-replaces-grouping-column
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(g = c("a", "b", "a"), h = c(1, 1, 2), v = 1:3)
print(summarise(group_by(df, g), g = "z", n = n()))
print(summarise(group_by(df, g, h), h = h * 10, s = sum(v), .groups = "drop"))
#-- empty-grouped-summarise-mutate
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(g = character(), v = integer())
print(summarise(group_by(df, g), s = sum(v)))
print(mutate(group_by(df, g), w = v + 1))
x <- filter(group_by(data.frame(g = c("a", "b"), v = 1:2), g), v > 10)
print(x); print(summarise(x, nn = n())); print(count(x)); print(tally(x))
#-- select-renames-grouping-column
library(dplyr, warn.conflicts = FALSE)
g <- group_by(data.frame(g = c("a", "b"), v = 1:2), g)
x <- select(g, h = g, v)
print(x); print(group_vars(x)); print(select(g, h = g))
#-- first-last-nth-default-cast
library(dplyr, warn.conflicts = FALSE)
str(first(integer(), default = 9)); str(nth(1:3, 9, default = 9.0)); str(nth(c(TRUE, FALSE), 5, default = 1L))
print(nth(c(1.5, 2), 5, default = TRUE))
tryCatch(first(integer(), default = 2.5), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(first(1:3, default = "x"), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(last(c("a", "b"), default = 1), error = function(e) cat(conditionMessage(e), "\n"))
#-- first-last-nth-default-list-and-class
library(dplyr, warn.conflicts = FALSE)
str(first(list(1L, "a"), default = 0L)); str(first(list(), default = 0L)); str(nth(list(1, 2), 5, default = "z"))
print(first(as.Date("2024-01-02"), default = as.Date("2024-01-01")))
print(nth(as.Date("2024-01-02"), 3, default = as.Date("2024-01-01")))
print(nth(as.Date("2024-01-02") + 0:1, 4, default = NA))
print(last(factor(c("a", "b")), default = factor("a", levels = c("a", "b"))))
