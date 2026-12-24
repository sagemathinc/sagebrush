# Rill corpus: conditions signalled in a dplyr verb's argument, the verb's one warning (which verb it names, how long lines
# are broken, a warning without text, what goes on where its text isn't known in full), .data and .env in a function that
# another verb's argument makes, and lm() with columns in weights and subset.
# Recorded on R 4.5.3 with dplyr 1.2.1.
#-- signalled-error-is-the-verbs
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "a", "b"), x = c(1, 2, 3))
E <- function(v) tryCatch(v, error = function(e) cat(conditionMessage(e), "\n"))
se <- simpleError("se")
E(mutate(d, z = {signalCondition(se); 1}))
E(mutate(d, z = {signalCondition(simpleError("se", quote(f(1)))); 1}))
E(filter(d, {signalCondition(se); TRUE}))
E(arrange(d, {signalCondition(se); x}))
E(summarise(group_by(d, g), z = {signalCondition(se); 1}))
E(mutate(d, z = sapply(x, function(i) {signalCondition(se); i})))
E(select(d, all_of({signalCondition(se); "x"})))
h <- function(v) { signalCondition(se); v }
tryCatch(mutate(d, z = h(x)), error = function(e) "E")
tryCatch(mutate(d, across(x, h)), error = function(e) "E")
mutate(d, z = tryCatch({signalCondition(se); 1}, error = function(e) 7))
mutate(d, z = {signalCondition(se); 1})
#-- signalled-warning-goes-on
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "a", "b"), x = c(1, 2, 3))
sw <- simpleWarning("se")
tryCatch(summarise(d, z = {signalCondition(sw); 1}), warning = function(w) conditionMessage(w))
tryCatch(filter(d, {signalCondition(sw); TRUE}), warning = function(w) conditionMessage(w))
tryCatch(select(d, all_of({signalCondition(sw); "x"})), warning = function(w) conditionMessage(w))
#-- signalled-warning-counted
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "a", "b"), x = c(1, 2, 3))
sw <- simpleWarning("se")
H <- function(v) withCallingHandlers(v, warning = function(w) {
  cat("W:", sub("\n[^\n]* Run .*", "", conditionMessage(w)), "\n")
  if (startsWith(conditionMessage(w), "There")) invokeRestart("muffleWarning")
})
H(mutate(d, z = {signalCondition(sw); 1}))
H(mutate(d, z = {signalCondition(sw); as.numeric("a")}))
H(as.data.frame(summarise(group_by(d, g), z = {signalCondition(sw); 1})))
H(select(d, all_of({signalCondition(sw); "x"})))
#-- warning-names-the-verb-called
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "a", "b"), x = c(1, 2, 3))
W <- function(v) tryCatch(v, warning = function(w) cat(conditionMessage(w), "\n"))
W(summarize(d, z = as.numeric(g[1])))
W(summarise(d, z = as.numeric(g[1])))
W(count(d, z = as.numeric(g)))
f <- mutate
W(f(d, z = as.numeric(g)))
W(do.call("mutate", list(d, z = quote(as.numeric(g)))))
W(lapply(list(d), mutate, z = as.numeric(g)))
#-- warning-long-lines-and-no-text
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "a", "b"), x = c(1, 2, 3))
W <- function(v) tryCatch(v, warning = function(w) cat(conditionMessage(w), "\n"))
W(mutate(d, amount_total = as.numeric(ifelse(g == "a", "not a number", "another text value"))))
W(mutate(d, z = as.numeric(c("aaaaaaaa bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"))))
W(mutate(d, z = as.numeric(c("aaaaaaaa bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"))))
W(mutate(group_by(data.frame(g = "aaaaaaaa bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"), g), z = as.numeric("a")))
W(mutate(d, z = {warning(""); 1}))
W(mutate(d, z = {warning(); 1}))
f <- function(a) { warning(""); a }
W(mutate(d, z = f(x)))
#-- data-pronoun-in-nested-verb
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "a", "b"), x = c(1, 2, 3), y = c(2.5, 3.5, 9))
mutate(d, z = sapply(x, function(i) nrow(filter(d, .data$x >= i))))
mutate(d, z = sapply(x, function(i) nrow(filter(d, .data[["x"]] >= i))))
mutate(d, z = sapply(x, function(i) d %>% filter(.data$x >= i) %>% nrow()))
mutate(d, z = sapply(x, function(i) sum(summarise(d, k = sum(.data$y[.data$x >= i]))$k)))
mutate(d, z = sapply(x, function(i) mutate(d, k = .data$x + i)$k[1]))
mutate(d, z = sapply(x, function(i) nrow(count(d, .data$x >= i))))
mutate(d, z = local(nrow(filter(d, .data$x >= 2))))
mutate(d, across(x, function(v) nrow(filter(d, .data$x >= 2))))
#-- env-pronoun-in-function
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "a", "b"), x = c(1, 2, 3))
x <- 10
k <- 5
mutate(d, z = sapply(x, function(i) i + .env$x))
mutate(d, z = (function(x) x + .env$k)(2))
f <- function(k) mutate(d, z = sapply(x, function(i) i + .env[["k"]]))
f(100)
tryCatch(mutate(d, z = as.numeric(g), w = (function(x) x + .env$x)(2)), warning = function(w) "W")
#-- environment-in-all-of
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "a", "b"), x = c(1, 2, 3))
f <- function(n) select(d, all_of({environment(); "x"}))
f()
f <- function(n) select(d, all_of({k <- "g"; get("k", envir = environment())}))
f()
#-- unread-warning-value-comes
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "a", "b"), x = c(1, 2, 3))
C <- function(v) tryCatch(v, warning = function(w) "W")
r <- mutate(d, z = tryCatch(as.numeric(g), error = function(e) 0)); r
r <- mutate(d, z = local(as.numeric(g))); r
r <- mutate(d, z = with(d, as.numeric(g))); r
r <- mutate(d, z = unlist(Map(as.numeric, g))); r
r <- mutate(d, z = Reduce(function(a, b) as.numeric(b), g)); r
r <- mutate(d, z = apply(cbind(g), 1, as.numeric)); r
r <- mutate(d, z = mutate(d, k = as.numeric(g))$k); r
C(mutate(d, z = tryCatch(as.numeric(g), error = function(e) 0)))
C(mutate(d, z = local(as.numeric(g))))
#-- error-under-all-of-names-no-inner-call
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:2)
tryCatch(select(d, all_of(break)), error = function(e) cat(conditionMessage(e), "\n"))
#-- lm-columns-through-dots
h <- function(...) lm(mpg ~ wt, mtcars, ...)
tryCatch(h(weights = hp), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(h(subset = cyl == 4), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(lm(mpg ~ wt, mtcars, weights = nosuch), error = function(e) cat(conditionMessage(e), "\n"))
#-- lm-weights-column-refused
tryCatch(lm(mpg ~ wt, mtcars, weights = hp), error = function(e) "no")
#-- lm-subset-column-refused
tryCatch(lm(data = mtcars, formula = mpg ~ wt, subset = cyl == 4), error = function(e) "no")
#-- lm-weights-do-call-refused
r <- tryCatch(do.call(lm, list(mpg ~ wt, mtcars, weights = quote(hp))), error = function(e) "no")
class(r)
