# Rill corpus: dplyr's first verbs (filter, select, mutate, arrange), the pipes, tibble() and as_tibble() and their
# printing, library()'s startup text, and dplyr's errors (phase D, design/rill.md §5.8).  Recorded on R 4.5.3 with
# dplyr 1.2.1, tidyr 1.3.2, tibble 3.3.1 and pillar 1.11.1.
#-- library-dplyr-startup
library(dplyr)
#-- library-tidyr-tibble-silent
library(tidyr); library(tibble); cat("ok\n")
#-- library-dplyr-masks-lag-and-sets
library(dplyr, warn.conflicts = FALSE)
print(lag(1:5)); print(union(c(1, 2, 2), c(3, 1))); print(intersect(c("a", "b", "c"), c("c", "a")))
print(setdiff(1:5, 2:3)); print(setequal(c(1, 2), c(2, 1, 1)))
#-- filter-data-frame
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(x = c(3, 1, 2, NA), y = c("b", "a", "c", "d"))
filter(df, x > 1)
#-- filter-several-conditions
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(x = 1:6, g = c("a", "b", "a", "b", "a", "b"))
filter(df, x > 2, g == "a")
#-- filter-in-and-or
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(x = 1:6, g = c("a", "b", "c", "a", "b", "c"))
filter(df, g %in% c("a", "c") | x == 2)
#-- filter-keeps-row-names
library(dplyr, warn.conflicts = FALSE)
filter(mtcars, cyl == 6, mpg > 20)
#-- filter-none
library(dplyr, warn.conflicts = FALSE)
filter(data.frame(x = 1:3), x > 5)
#-- filter-recycled-condition
library(dplyr, warn.conflicts = FALSE)
filter(data.frame(x = 1:3), TRUE)
#-- filter-uses-global
library(dplyr, warn.conflicts = FALSE)
limit <- 2
filter(data.frame(x = 1:4), x > limit)
#-- filter-column-hides-global
library(dplyr, warn.conflicts = FALSE)
x <- 100
filter(data.frame(x = 1:4), x > 2)
#-- filter-data-pronoun
library(dplyr, warn.conflicts = FALSE)
x <- 100
filter(data.frame(x = 1:4), .data$x < 3)
#-- select-names
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(a = 1, b = "u", c = TRUE, d = 2.5)
select(df, c, a)
#-- select-negative-and-range
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(a = 1, b = 2, c = 3, d = 4, e = 5)
print(select(df, -b)); print(select(df, b:d)); print(select(df, -(b:d)))
#-- select-helpers
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(sepal_len = 1, sepal_wid = 2, petal_len = 3, Petal_wid = 4, species = "s")
print(select(df, starts_with("sepal"))); print(select(df, ends_with("wid"))); print(select(df, contains("LEN")))
print(select(df, species, everything()))
#-- select-strings-positions-rename
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(a = 1, b = 2, c = 3)
print(select(df, "c", 1)); print(select(df, new = b, a))
#-- select-all-of
library(dplyr, warn.conflicts = FALSE)
keep <- c("b", "c")
select(data.frame(a = 1, b = 2, c = 3), all_of(keep))
#-- mutate-new-columns
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(x = c(3, 1, 2, NA), y = c("b", "a", "c", "d"))
mutate(df, z = x * 2, w = z + 1)
#-- mutate-replace-recycle-drop
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(x = 1:3, y = 4:6)
mutate(df, x = x * 10, k = 0, y = NULL)
#-- mutate-unnamed
library(dplyr, warn.conflicts = FALSE)
mutate(data.frame(x = 1:3), x + 1)
#-- mutate-mtcars
library(dplyr, warn.conflicts = FALSE)
head(mutate(mtcars, kpl = mpg * 0.425), 3)
#-- arrange-desc-na-last
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(x = c(3, 1, NA, 2), y = c("b", "a", "d", "c"))
print(arrange(df, x)); print(arrange(df, desc(x)))
#-- arrange-several-keys
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(g = c("b", "a", "b", "a"), v = c(1, 2, 3, 1))
arrange(df, g, desc(v))
#-- arrange-strings-c-locale
library(dplyr, warn.conflicts = FALSE)
arrange(data.frame(s = c("b", "B", "a", "A", "_z")), s)
#-- arrange-mtcars
library(dplyr, warn.conflicts = FALSE)
head(arrange(mtcars, cyl, desc(mpg)), 5)
#-- pipe-native
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(x = c(3, 1, 2, NA), y = c("b", "a", "c", "d"))
df |> filter(!is.na(x)) |> arrange(x) |> select(y)
#-- pipe-magrittr
library(dplyr, warn.conflicts = FALSE)
df <- data.frame(x = 1:5)
df %>% filter(x > 2) %>% mutate(y = x^2)
#-- pipe-magrittr-dot
library(dplyr, warn.conflicts = FALSE)
c(1, 4, 9) %>% sqrt
c(1, 4, 9) %>% sum(10, .)
#-- tibble-print-types
library(tibble)
tibble(d = c(1.5, NA), i = c(1L, NA), s = c("a", NA), l = c(TRUE, NA), f = factor(c("u", NA)), dt = as.Date(c("2024-01-02", NA)))
#-- tibble-columns-see-earlier
library(tibble)
tibble(x = 1:3, y = x * 2, z = "k")
#-- tibble-print-long
library(tibble)
tibble(x = 1:25, y = x * 1.5)
#-- tibble-print-twenty-rows
library(tibble)
tibble(x = 1:20)
#-- tibble-print-wide
library(tibble)
tibble(variable_1 = 1 * 1000.5, variable_2 = 2 * 1000.5, variable_3 = 3 * 1000.5, variable_4 = 4 * 1000.5, variable_5 = 5 * 1000.5, variable_6 = 6 * 1000.5, variable_7 = 7 * 1000.5, variable_8 = 8 * 1000.5, variable_9 = 9 * 1000.5, variable_10 = 10 * 1000.5, variable_11 = 11 * 1000.5, variable_12 = 12 * 1000.5, variable_13 = 13 * 1000.5, variable_14 = 14 * 1000.5, variable_15 = 15 * 1000.5, variable_16 = 16 * 1000.5, variable_17 = 17 * 1000.5, variable_18 = 18 * 1000.5, variable_19 = 19 * 1000.5, variable_20 = 20 * 1000.5, variable_21 = 21 * 1000.5, variable_22 = 22 * 1000.5, variable_23 = 23 * 1000.5, variable_24 = 24 * 1000.5, variable_25 = 25 * 1000.5, variable_26 = 26 * 1000.5, variable_27 = 27 * 1000.5, variable_28 = 28 * 1000.5, variable_29 = 29 * 1000.5, variable_30 = 30 * 1000.5)
#-- tibble-print-numbers
library(tibble)
tibble(a = c(0.001234, 123.456, -7), b = c(1e10, 2.5, 3), c = c(-0.000012345, 1e-10, 3), d = c(99.95, 99.949, 1))
#-- tibble-print-scientific-to-fit
library(tibble)
tibble(V1 = (1:25 + 0) * 1000.5, V2 = (1:25 + 25) * 1000.5, V3 = (1:25 + 50) * 1000.5, V4 = (1:25 + 75) * 1000.5, V5 = (1:25 + 100) * 1000.5, V6 = (1:25 + 125) * 1000.5, V7 = (1:25 + 150) * 1000.5, V8 = (1:25 + 175) * 1000.5, V9 = (1:25 + 200) * 1000.5, V10 = (1:25 + 225) * 1000.5, V11 = (1:25 + 250) * 1000.5, V12 = (1:25 + 275) * 1000.5)
#-- tibble-print-long-strings
library(tibble)
long <- paste(rep("abcdefghij", 10), collapse = "")
print(tibble(a = 1, s = long, t = "x"))
print(tibble(s1 = paste(rep("a", 60), collapse = ""), s2 = paste(rep("b", 60), collapse = "")))
#-- tibble-print-names
library(tibble)
tibble(`my col` = 1, `2x` = 2, ok = 3)
#-- tibble-zero-rows-and-empty
library(tibble)
print(tibble(x = numeric(), y = character())); print(tibble())
#-- as-tibble-mtcars
library(tibble)
as_tibble(mtcars)
#-- tibble-index
library(tibble)
t <- tibble(a = 1:3, b = c("x", "y", "z"))
print(t[1:2, ]); print(t["a"]); print(t[, "a"]); print(t$b); print(t[["a"]])
#-- tibble-verbs-keep-tibble
library(dplyr, warn.conflicts = FALSE)
t <- tibble(g = c("a", "b", "a"), v = 1:3)
t |> filter(g == "a") |> mutate(w = v * 2)
#-- error-filter-missing-column
library(dplyr, warn.conflicts = FALSE)
tryCatch(filter(data.frame(x = 1), nosuch > 1), error = function(e) cat(conditionMessage(e), "\n"))
#-- error-mutate-in-call
library(dplyr, warn.conflicts = FALSE)
tryCatch(mutate(data.frame(x = 1), z = x + "a"), error = function(e) cat(conditionMessage(e), "\n"))
#-- error-select-missing-column
library(dplyr, warn.conflicts = FALSE)
tryCatch(select(data.frame(x = 1), nosuch), error = function(e) cat(conditionMessage(e), "\n"))
#-- error-filter-top-level
library(dplyr, warn.conflicts = FALSE)
filter(data.frame(x = 1), nosuch > 1)
#-- library-tidyverse
library(tidyverse)
