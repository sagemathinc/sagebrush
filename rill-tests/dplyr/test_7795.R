# Rill corpus: dplyr's exports that Rill doesn't have yet are there after library(dplyr), and the set functions on data
# frames; the program's own functions of these names come first.
#-- later-own-function-before
lead <- function(x, ...) "mine"; union <- function(...) "my union"
suppressPackageStartupMessages(library(dplyr))
lead(1:3); union(1, 2); sapply(1:2, lead)
#-- later-own-function-after
suppressPackageStartupMessages(library(dplyr))
if_else <- function(...) "later"; setdiff <- function(...) "my setdiff"
if_else(TRUE, 1, 2); setdiff(1, 1); setdiff(cars, cars)
#-- later-own-function-in-verb
suppressPackageStartupMessages(library(dplyr))
between <- function(x, a, b) x > a & x < b
filter(data.frame(x = 1:5), between(x, 1, 5)); mutate(data.frame(x = 1:2), y = between(x, 0, 2))
#-- later-own-value
suppressPackageStartupMessages(library(dplyr))
across <- 5; across; d <- data.frame(lead = 1:2, src = 3:4); mutate(d, z = lead + src)
f <- function(row_number, ...) row_number + 1; f(2)
#-- later-exists
exists("lead"); suppressPackageStartupMessages(library(dplyr)); exists("lead"); is.function(if_else); exists("nosuch")
exists("across", mode = "function"); if_else <- 1; is.function(if_else); rm(if_else); is.function(if_else)
#-- later-not-attached
tryCatch(lead(1:3), error = function(e, ...) cat(conditionMessage(e), "\n"))
union(1:2, 2:3)
#-- set-functions-vectors
suppressPackageStartupMessages(library(dplyr))
union(1:2, 2:3); intersect(1:2, 2:3); setdiff(1:2, 2:3); setequal(1:2, 2:1); union(c("a", "b"), "c")
#-- set-union-data-frames
suppressPackageStartupMessages(library(dplyr))
union(data.frame(x = c(1, 1, 2)), data.frame(x = c(2, 3)))
#-- set-intersect-data-frames
suppressPackageStartupMessages(library(dplyr))
intersect(data.frame(x = c(1, 1, 2)), data.frame(x = c(2, 3)))
#-- set-setdiff-data-frames
suppressPackageStartupMessages(library(dplyr))
setdiff(data.frame(x = c(1, 1, 2)), data.frame(x = c(2, 3)))
#-- set-setequal-data-frames
suppressPackageStartupMessages(library(dplyr))
setequal(data.frame(x = c(1, 1, 2)), data.frame(x = c(2, 1)))
#-- set-union-three
suppressPackageStartupMessages(library(dplyr))
tryCatch(union(1:2, 2:3, 4), error = function(e, ...) cat(conditionMessage(e), "\n"))
#-- set-intersect-three
suppressPackageStartupMessages(library(dplyr))
tryCatch(intersect(1:2, 2:3, 4), error = function(e, ...) cat(conditionMessage(e), "\n"))
#-- set-setdiff-three
suppressPackageStartupMessages(library(dplyr))
tryCatch(setdiff(1:2, 2:3, 4), error = function(e, ...) cat(conditionMessage(e), "\n"))
#-- set-setequal-three
suppressPackageStartupMessages(library(dplyr))
tryCatch(setequal(1:2, 2:3, 4), error = function(e, ...) cat(conditionMessage(e), "\n"))
#-- later-lead
suppressPackageStartupMessages(library(dplyr))
lead(1:3)
#-- later-if-else-in-try
suppressPackageStartupMessages(library(dplyr))
x <- try(if_else(c(TRUE, FALSE), 1, 2), silent = TRUE); x
#-- later-across-in-summarise
suppressPackageStartupMessages(library(dplyr))
summarise(data.frame(x = 1:3), across(x, mean))
#-- later-case-when-in-mutate
suppressPackageStartupMessages(library(dplyr))
mutate(data.frame(x = 1:3), y = case_when(x > 2 ~ "a", TRUE ~ "b"))
#-- later-left-join
suppressPackageStartupMessages(library(dplyr))
left_join(data.frame(k = 1:2, a = 3:4), data.frame(k = 2:3, b = 5:6), by = "k")
