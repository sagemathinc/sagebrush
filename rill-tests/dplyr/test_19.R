# Rill corpus: functions of dplyr that Rill lacks inside across(), if_any() and if_all(), whose error no handler catches,
# and the warnings of functions given to an apply function in a dplyr verb's argument: Rill refuses where the text would name
# a function that the apply function calls inside itself.
# Recorded on R 4.5.3 with dplyr 1.2.1.
#-- lacking-in-across-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = c(1, NA))
tryCatch(mutate(d, across(x, ~ coalesce(.x, 0))), error = function(e) "no")
#-- lacking-in-if-any-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = c(1, NA))
tryCatch(filter(d, if_any(x, ~ coalesce(.x, 0) > 0)), error = function(e) "no")
#-- lacking-in-if-all-value-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = c(1, NA))
tryCatch(mutate(d, z = if_all(x, ~ coalesce(.x, 0) > 0)), error = function(e) "no")
#-- lacking-nested-in-function-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b"), x = c(1, NA))
f <- function(v) coalesce(v, 0)
tryCatch(as.data.frame(summarise(group_by(d, g), n = nrow(mutate(d, across(x, ~ f(.x)))))), error = function(e) "no")
#-- lacking-in-selection-refused
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:2, y = 3:4)
tryCatch(select(d, all_of(coalesce("x"))), error = function(e) "no")
#-- lacking-by-name-refused
library(dplyr, warn.conflicts = FALSE)
tryCatch(sapply(1:2, "coalesce"), error = function(e) "no")
#-- own-error-in-across-caught
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = c(1, NA))
tryCatch(mutate(d, across(x, ~ stop("own"))), error = function(e) "caught")
tryCatch(mutate(d, across(x, ~ nosuch(.x))), error = function(e) "caught")
#-- sapply-builtin-warning-refused
library(dplyr, warn.conflicts = FALSE)
tryCatch(mutate(data.frame(g = "a"), z = sapply(g, as.numeric)), warning = function(w) cat(conditionMessage(w), "\n"))
#-- filter-builtin-warning-refused
library(dplyr, warn.conflicts = FALSE)
tryCatch(mutate(data.frame(g = "a"), z = length(Filter(as.numeric, g))), warning = function(w) cat(conditionMessage(w), "\n"))
#-- apply-warnings-unread
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b"))
suppressWarnings(mutate(d, z = sapply(g, as.numeric)))
suppressWarnings(mutate(d, z = length(tapply(g, g, as.numeric))))
suppressWarnings(mutate(d, z = unlist(Map(as.numeric, g))))
tryCatch(mutate(d, z = sapply(g, as.numeric)), warning = function(w) "caught")
#-- lapply-vapply-warning
library(dplyr, warn.conflicts = FALSE)
W <- function(e) tryCatch(e, warning = function(w) cat(conditionMessage(w), "\n"))
d <- data.frame(g = "a")
W(mutate(d, z = unlist(lapply(g, as.numeric))))
W(mutate(d, z = vapply(g, as.numeric, 1)))
