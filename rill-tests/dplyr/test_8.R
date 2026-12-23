# Rill corpus: a dplyr verb's argument is no function's code, though it stands in one: return(), Recall(), break,
# missing() and nargs() in it, and <<-, which reaches the function's variables.  Recorded on R 4.5.3 with dplyr 1.2.1.
#-- mask-return-mutate
library(dplyr, warn.conflicts = FALSE)
f <- function(d) { r <- tryCatch(mutate(d, z = { return("inner") }), error = function(e) cat(conditionMessage(e), "\n")); cat("after\n"); is.null(r) }
f(data.frame(v = 1:3))
#-- mask-return-filter
library(dplyr, warn.conflicts = FALSE)
f <- function(d) { r <- tryCatch(filter(d, { return(v > 1) }), error = function(e) cat(conditionMessage(e), "\n")); cat("after\n"); is.null(r) }
f(data.frame(v = 1:3))
#-- mask-return-summarise-group
library(dplyr, warn.conflicts = FALSE)
f <- function(d) { r <- tryCatch(summarise(group_by(d, g), z = { return(1) }), error = function(e) cat(conditionMessage(e), "\n")); 5 }
f(data.frame(v = 1:3, g = c("a", "b", "a")))
#-- mask-return-arrange
library(dplyr, warn.conflicts = FALSE)
f <- function(d) { r <- tryCatch(arrange(d, desc({ return(1) })), error = function(e) cat(conditionMessage(e), "\n")); 5 }
f(data.frame(v = 1:3))
#-- mask-return-group-by
library(dplyr, warn.conflicts = FALSE)
f <- function(d) { r <- tryCatch(group_by(d, h = { return(1) }), error = function(e) cat(conditionMessage(e), "\n")); 5 }
f(data.frame(v = 1:3))
#-- mask-return-count
library(dplyr, warn.conflicts = FALSE)
f <- function(d) { r <- tryCatch(count(d, h = { return(1) }), error = function(e) cat(conditionMessage(e), "\n")); 5 }
f(data.frame(v = 1:3))
#-- mask-return-tibble
library(dplyr, warn.conflicts = FALSE)
f <- function() { r <- tryCatch(tibble(z = { return(1) }), error = function(e) cat(class(e), conditionMessage(e), "\n")); 5 }
f()
#-- mask-return-all-of
library(dplyr, warn.conflicts = FALSE)
f <- function(d) { r <- tryCatch(select(d, all_of({ return("v") })), error = function(e) cat("error\n")); 5 }
f(data.frame(v = 1:3))
#-- mask-return-top-level
library(dplyr, warn.conflicts = FALSE)
x <- tryCatch(mutate(data.frame(v = 1), z = { return(1) }), error = function(e) cat(conditionMessage(e), "\n"))
cat("go\n")
#-- mask-return-embraced
library(dplyr, warn.conflicts = FALSE)
f <- function(d, x) { r <- tryCatch(mutate(d, z = {{ x }}), error = function(e) cat(conditionMessage(e), "\n")); 5 }
g <- function() { f(data.frame(v = 1), { return(1) }); 6 }
g()
#-- mask-return-dots
library(dplyr, warn.conflicts = FALSE)
f <- function(d, ...) { r <- tryCatch(filter(d, ...), error = function(e) cat(conditionMessage(e), "\n")); 5 }
g <- function() { f(data.frame(v = 1), { return(TRUE) }); 6 }
g()
#-- mask-return-argument-value
library(dplyr, warn.conflicts = FALSE)
f <- function(d, x) { mutate(d, z = x); 5 }
g <- function() { f(data.frame(v = 1), return("left g")); 6 }
g()
#-- mask-return-in-mean
library(dplyr, warn.conflicts = FALSE)
f <- function(d) mutate(d, z = mean({ return(1) }))
tryCatch(f(data.frame(v = 1)), error = function(e) cat(conditionMessage(e), "\n"))
#-- mask-return-in-sum
library(dplyr, warn.conflicts = FALSE)
f <- function(d) mutate(d, z = sum(v, { return(1) }))
tryCatch(f(data.frame(v = 1)), error = function(e) cat(conditionMessage(e), "\n"))
#-- mask-return-on-exit
library(dplyr, warn.conflicts = FALSE)
f <- function(d) { on.exit(cat("bye\n")); mutate(d, z = { return(1) }); 1 }
tryCatch(f(data.frame(v = 1)), error = function(e) cat(conditionMessage(e), "\n"))
#-- mask-recall-mutate
library(dplyr, warn.conflicts = FALSE)
f <- function(d, n) { cat("call", n, "\n"); if (n == 0) return(0); mutate(d, r = Recall(d, n - 1)) }
tryCatch(f(data.frame(v = 1), 2), error = function(e) cat(conditionMessage(e), "\n"))
#-- mask-recall-filter
library(dplyr, warn.conflicts = FALSE)
f <- function(d, n) { cat("call", n, "\n"); if (n == 0) return(TRUE); filter(d, Recall(d, n - 1)) }
tryCatch(f(data.frame(v = 1), 2), error = function(e) cat(conditionMessage(e), "\n"))
#-- mask-recall-summarise-group
library(dplyr, warn.conflicts = FALSE)
f <- function(d, n) { cat("call", n, "\n"); if (n == 0) return(0); summarise(group_by(d, v), r = Recall(d, n - 1)) }
tryCatch(f(data.frame(v = 1:2), 2), error = function(e) cat(conditionMessage(e), "\n"))
#-- mask-recall-arrange
library(dplyr, warn.conflicts = FALSE)
f <- function(d, n) { cat("call", n, "\n"); if (n == 0) return(0); arrange(d, Recall(d, n - 1)) }
tryCatch(f(data.frame(v = 1:2), 2), error = function(e) cat(conditionMessage(e), "\n"))
#-- mask-recall-all-of
library(dplyr, warn.conflicts = FALSE)
f <- function(d, n) { cat("call", n, "\n"); if (n == 0) return("v"); select(d, all_of(Recall(d, n - 1))) }
tryCatch(f(data.frame(v = 1:2), 2), error = function(e) cat(conditionMessage(e), "\n"))
#-- mask-recall-outside
library(dplyr, warn.conflicts = FALSE)
f <- function(d, n) { if (n == 0) return(0); r <- Recall(d, n - 1); mutate(d, r = r + 1) }
f(data.frame(v = 1), 1)
#-- mask-break-in-loop
library(dplyr, warn.conflicts = FALSE)
f <- function(d) { for (i in 1:2) { tryCatch(mutate(d, z = { break }), error = function(e) cat(conditionMessage(e), "\n")); cat(i, "\n") }; 8 }
f(data.frame(v = 1))
#-- mask-next-filter-top-level
library(dplyr, warn.conflicts = FALSE)
for (i in 1:2) { tryCatch(filter(data.frame(v = 1), { next }), error = function(e) cat(conditionMessage(e), "\n")); cat(i, "\n") }
#-- mask-next-in-mean
library(dplyr, warn.conflicts = FALSE)
for (i in 1:2) { tryCatch(mutate(data.frame(v = 1), z = mean({ next })), error = function(e) cat(conditionMessage(e), "\n")); cat(i, "\n") }
#-- mask-break-own-loop
library(dplyr, warn.conflicts = FALSE)
f <- function(d) mutate(d, z = { for (i in 1:5) if (i == 3) break; i })
f(data.frame(v = 1:2))
#-- mask-missing
library(dplyr, warn.conflicts = FALSE)
f <- function(d, x) mutate(d, z = missing(x))
tryCatch(f(data.frame(v = 1)), error = function(e) cat(conditionMessage(e), "\n"))
#-- mask-missing-column
library(dplyr, warn.conflicts = FALSE)
f <- function(d, x) filter(d, missing(v))
tryCatch(f(data.frame(v = 1)), error = function(e) cat(conditionMessage(e), "\n"))
#-- mask-missing-outside
library(dplyr, warn.conflicts = FALSE)
f <- function(d, x) { none <- missing(x); mutate(d, z = none) }
f(data.frame(v = 1)); f(data.frame(v = 1), 2)
#-- mask-nargs
library(dplyr, warn.conflicts = FALSE)
f <- function(d, x) mutate(d, z = nargs())
f(data.frame(v = 1), 2)
#-- mask-superassign-function
library(dplyr, warn.conflicts = FALSE)
f <- function(d) { k <- 0; r <- summarise(group_by(d, v), z = { k <<- k + 1; k }); print(k); as.data.frame(r) }
k <- 100
f(data.frame(v = 1:3)); k
#-- mask-superassign-argument
library(dplyr, warn.conflicts = FALSE)
f <- function(x, d) { mutate(d, z = { x <<- 5; 2 }); x }
f(1, data.frame(v = 1:3))
#-- mask-superassign-embraced
library(dplyr, warn.conflicts = FALSE)
f <- function(d, x) { k <- 1; r <- mutate(d, z = {{ x }}); print(k); r }
g <- function() { k <- 5; r <- f(data.frame(v = 1), { k <<- 9; 1 }); print(k) }
g()
#-- mask-superassign-new
library(dplyr, warn.conflicts = FALSE)
f <- function(d) { r <- mutate(d, z = { made <<- 5; 2 }); 0 }
f(data.frame(v = 1)); made
