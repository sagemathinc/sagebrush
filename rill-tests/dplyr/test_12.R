# Rill corpus: conditions of a dplyr verb's argument: the call an error names where the argument came by {{ }} or the
# verb by eval(), and the one warning a verb gives for all of its arguments' warnings.  Recorded on R 4.5.3 with
# dplyr 1.2.1.
#-- embrace-error-plus
library(dplyr, warn.conflicts = FALSE)
H <- function(e) cat(conditionMessage(e), "\n")
d <- data.frame(g = c("a", "b"), v = 1:2)
f <- function(x) tryCatch(mutate(d, z = {{ x }} + 1), error = H)
f(sum(stop("boo")))
f((stop("boo")))
f(stop("boo") + 2)
f(nope)
f(sqrt("a"))
#-- embrace-error-mean
library(dplyr, warn.conflicts = FALSE)
H <- function(e) cat(conditionMessage(e), "\n")
d <- data.frame(g = c("a", "b"), v = 1:2)
f <- function(x) tryCatch(mutate(d, z = mean({{ x }})), error = H)
f(mean(stop("boo")))
f(stop("a", "b"))
f(sum(nope))
#-- embrace-error-whole
library(dplyr, warn.conflicts = FALSE)
H <- function(e) cat(conditionMessage(e), "\n")
d <- data.frame(g = c("a", "b"), v = 1:2)
f <- function(x) tryCatch(mutate(d, z = {{ x }}), error = H)
f(identity(stop("boo")))
f(stop("boo"))
f(nope)
#-- embrace-error-filter
library(dplyr, warn.conflicts = FALSE)
H <- function(e) cat(conditionMessage(e), "\n")
d <- data.frame(g = c("a", "b"), v = 1:2)
f <- function(x) tryCatch(filter(d, sum(v, {{ x }}) > 1), error = H)
f(sum(stop("boo")))
f(nope)
#-- embrace-error-dots
library(dplyr, warn.conflicts = FALSE)
H <- function(e) cat(conditionMessage(e), "\n")
d <- data.frame(g = c("a", "b"), v = 1:2)
f <- function(...) tryCatch(mutate(d, z = sum(...)), error = H)
f(stop("boo"))
#-- embrace-error-two
library(dplyr, warn.conflicts = FALSE)
H <- function(e) cat(conditionMessage(e), "\n")
d <- data.frame(g = c("a", "b"), v = 1:2)
g <- function(y) f({{ y }})
f <- function(x) tryCatch(mutate(d, z = {{ x }} + 1), error = H)
g(stop("boo"))
h <- function() f(stop("boo"))
h()
#-- eval-verb-mutate
library(dplyr, warn.conflicts = FALSE)
H <- function(e) cat(conditionMessage(e), "\n")
d <- data.frame(g = c("a", "b"), v = 1:2)
eval(quote(tryCatch(mutate(d, z = nope), error = H)))
#-- eval-verb-filter
library(dplyr, warn.conflicts = FALSE)
H <- function(e) cat(conditionMessage(e), "\n")
d <- data.frame(g = c("a", "b"), v = 1:2)
eval(quote(tryCatch(filter(d, nope), error = H)))
#-- eval-verb-arrange
library(dplyr, warn.conflicts = FALSE)
H <- function(e) cat(conditionMessage(e), "\n")
d <- data.frame(g = c("a", "b"), v = 1:2)
eval(quote(tryCatch(arrange(d, nope), error = H)))
#-- eval-verb-summarise
library(dplyr, warn.conflicts = FALSE)
H <- function(e) cat(conditionMessage(e), "\n")
d <- data.frame(g = c("a", "b"), v = 1:2)
eval(quote(tryCatch(summarise(d, z = nope), error = H)))
#-- eval-verb-stop
library(dplyr, warn.conflicts = FALSE)
H <- function(e) cat(conditionMessage(e), "\n")
d <- data.frame(g = c("a", "b"), v = 1:2)
eval(quote(tryCatch(mutate(d, z = stop("boo")), error = H)))
g <- function() eval(quote(mutate(d, z = stop("boo"))))
tryCatch(g(), error = H)
#-- warning-mutate
library(dplyr, warn.conflicts = FALSE)
W <- function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
d <- data.frame(g = c("a", "b", "c"), v = 1:3)
x <- withCallingHandlers(mutate(d, z = as.numeric(g)), warning = W)
dim(x)
#-- warning-mutate-two
library(dplyr, warn.conflicts = FALSE)
W <- function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
d <- data.frame(g = c("a", "b", "c"), v = 1:3)
x <- withCallingHandlers(mutate(d, z = as.numeric(g), w = as.integer(g)), warning = W)
dim(x)
#-- warning-filter
library(dplyr, warn.conflicts = FALSE)
W <- function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
d <- data.frame(g = c("a", "b", "c"), v = 1:3)
x <- withCallingHandlers(filter(d, is.na(as.numeric(g))), warning = W)
dim(x)
#-- warning-arrange
library(dplyr, warn.conflicts = FALSE)
W <- function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
d <- data.frame(g = c("a", "b", "c"), v = 1:3)
x <- withCallingHandlers(arrange(d, as.numeric(g)), warning = W)
dim(x)
#-- warning-summarise
library(dplyr, warn.conflicts = FALSE)
W <- function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
d <- data.frame(g = c("a", "b", "c"), v = 1:3)
x <- withCallingHandlers(summarise(d, a = max(v[v > 5]), b = mean(g), c = as.numeric("x")), warning = W)
dim(x)
#-- warning-groups
library(dplyr, warn.conflicts = FALSE)
W <- function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
d <- data.frame(g = c("a", "b", "c"), v = 1:3)
x <- withCallingHandlers(mutate(group_by(d, v), z = as.numeric("a")), warning = W)
dim(x)
#-- warning-own
library(dplyr, warn.conflicts = FALSE)
W <- function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
d <- data.frame(g = c("a", "b", "c"), v = 1:3)
x <- withCallingHandlers(mutate(d, z = { warning("own"); 1 }), warning = W)
x
#-- warning-embrace
library(dplyr, warn.conflicts = FALSE)
W <- function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
d <- data.frame(g = c("a", "b", "c"), v = 1:3)
f <- function(d, x) mutate(d, z = {{ x }} + 1)
x <- withCallingHandlers(f(d, as.numeric(g)), warning = W)
dim(x)
#-- warning-sqrt
library(dplyr, warn.conflicts = FALSE)
W <- function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
d <- data.frame(g = c("a", "b", "c"), v = 1:3)
x <- withCallingHandlers(mutate(d, z = sqrt(-v)), warning = W)
x
#-- warning-trycatch
library(dplyr, warn.conflicts = FALSE)
W <- function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
d <- data.frame(g = c("a", "b", "c"), v = 1:3)
x <- tryCatch(mutate(d, z = as.numeric(g)), warning = function(w) cat("caught:", conditionMessage(w), "\n"))
is.null(x)
#-- warning-suppress
library(dplyr, warn.conflicts = FALSE)
W <- function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
d <- data.frame(g = c("a", "b", "c"), v = 1:3)
x <- suppressWarnings(mutate(d, z = as.numeric(g)))
x
#-- warning-class
library(dplyr, warn.conflicts = FALSE)
W <- function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
d <- data.frame(g = c("a", "b", "c"), v = 1:3)
x <- withCallingHandlers(mutate(d, z = as.numeric(g)), rlang_warning = function(w) { cat("rlang\n"); invokeRestart("muffleWarning") })
y <- tryCatch(mutate(d, z = as.numeric(g)), simpleWarning = function(w) "simple")
dim(y)
#-- warning-after
library(dplyr, warn.conflicts = FALSE)
W <- function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
d <- data.frame(g = c("a", "b", "c"), v = 1:3)
x <- withCallingHandlers(mutate(d, z = { warning("w"); cat("here\n"); 1 }, y = { cat("next\n"); 1 }), warning = W)
cat("end\n")
#-- warning-tibble
library(dplyr, warn.conflicts = FALSE)
W <- function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
d <- data.frame(g = c("a", "b", "c"), v = 1:3)
x <- withCallingHandlers(tibble(z = as.numeric("a")), warning = W)
x
#-- warning-uncaught
library(dplyr, warn.conflicts = FALSE)
W <- function(w) { cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") }
d <- data.frame(g = c("a", "b", "c"), v = 1:3)
x <- mutate(d, z = as.numeric(g))
cat("end\n")
#-- handler-error-once
library(dplyr, warn.conflicts = FALSE)
H <- function(e) cat(conditionMessage(e), "\n")
d <- data.frame(g = c("a", "b"), v = 1:2)
x <- tryCatch(withCallingHandlers(mutate(d, z = nope), error = H), error = function(e) 1)
x
#-- exists-later
library(dplyr, warn.conflicts = FALSE)
exists("pull")
exists("case_when")
exists("pullx")
