#-- verb-arguments-through-dots
suppressPackageStartupMessages(library(dplyr)); d <- data.frame(x = 1:4, g = c("a", "b", "a", "b")); x <- 50
f <- function(d, ...) mutate(d, ...); f(d, y = x * 2); f(d, x * 2); f(d, y = x, z = y + 1)
f <- function(d, ...) filter(d, ...); f(d, x > 2); f(d, x > 1, g == "a")
f <- function(d, ...) summarise(d, ...); f(d, m = mean(x), k = m + 1); f(d, mean(x))
f <- function(d, ...) arrange(d, ...); f(d, -x); f(d, g, desc(x))
f <- function(d, ...) count(d, ...); f(d, g, sort = TRUE); f(d, x > 2)
f <- function(d, ...) mutate(d, z = x, ...); f(d, y = x + z)
f <- function(d, ...) g(d, ...); g <- function(d, ...) mutate(d, ...); f(d, y = x * 2)
lapply(list(d, d), summarise, s = sum(x))[[2]]
#-- verb-arguments-through-dots-no-variable
suppressPackageStartupMessages(library(dplyr)); d <- data.frame(x = 1:4)
f <- function(d, ...) mutate(d, ...); f(d, y = x * 2)
f <- function(d, ...) filter(d, ...); f(d, x > 2)
#-- verb-arguments-through-dots-grouped
suppressPackageStartupMessages(library(dplyr)); d <- data.frame(x = 1:4, g = c("a", "b", "a", "b"))
f <- function(d, ...) summarise(group_by(d, g), ...); f(d, m = mean(x), n = n())
f <- function(d, ...) mutate(group_by(d, g), ...); f(d, m = mean(x))
f <- function(d, ...) group_by(d, ...) %>% summarise(m = mean(x)); f(d, g)
#-- verb-arguments-embraced
suppressPackageStartupMessages(library(dplyr)); d <- data.frame(x = 1:4, g = c("a", "b", "a", "b")); x <- 50
g <- function(d, v) mutate(d, z = {{ v }} * 2); g(d, x); g(d, x + 1)
g <- function(d, v) mutate(d, {{ v }}, {{ v }} * 2); g(d, x + 1)
g <- function(d, a, b) summarise(group_by(d, {{ a }}), m = mean({{ b }})); g(d, g, x)
g <- function(d, v) arrange(d, desc({{ v }})); g(d, x)
f <- function(d, v) g(d, {{ v }}); g <- function(d, w) mutate(d, y = {{ w }} * 2); f(d, x)
f <- function(d, v) select(d, {{ v }}); f(d, g)
#-- verb-arguments-keep-their-caller
suppressPackageStartupMessages(library(dplyr)); d <- data.frame(x = 1:4)
h <- function() { k <- 10; f <- function(d, ...) { k <- 1; mutate(d, ...) }; f(d, y = x * k) }; h()
h <- function() { k <- 10; f <- function(d, v) { k <- 1; mutate(d, y = {{ v }} * k) }; f(d, x * k) }; h()
f <- function(d, ...) { i <- "g"; mutate(d, ...) }; i <- "x"; f(d, y = .data[[i]])
#-- verb-arguments-used-as-values
suppressPackageStartupMessages(library(dplyr)); d <- data.frame(x = 1:4); x <- 50
f <- function(d, ...) mutate(d, y = sum(...)); f(d, x)
f <- function(d, v) mutate(d, y = v); f(d, x)
f <- function(d, ...) mutate(d, y = ..1, z = ..1 * 2); f(d, x)
f <- function(d, ...) filter(d, ..1); f(d, x > 2)
#-- with-as-a-callback
a <- 100
sapply(list(list(a = 1)), with, a); vapply(list(list(a = 1), list(a = 2)), with, 1, a * 2)
sapply(list(data.frame(a = 1:3), data.frame(a = 4:6)), with, a)
lapply(list(data.frame(a = 1:3)), with, sum(a))
#-- with-promise-error-calls
delayedAssign("z", log("a")); with(list(k = 5), mean(z))
#-- verb-arguments-embraced-values
suppressPackageStartupMessages(library(dplyr)); d <- data.frame(x = 1:4, g = c("a", "b", "a", "b"))
f <- function(d, x = NULL) summarise(d, n = length({{ x }})); f(d); f(d, x)
f <- function(d, x) mutate(d, z = {{ x }}); f(d, NULL); f(d, 3)
f <- function(d, x) mutate(d, z = {{ x }}); tryCatch(f(d), error = function(e) cat("error\n"))
f <- function(d, x) { x <- x + 1; mutate(d, z = {{ x }}) }; f(d, 3)
f <- function(d, x) { x <- 2; filter(d, x > {{ x }}) }; f(d, 1)
sapply(1:2, function(x) mutate(d, z = {{ x }})$z)
f <- function(d, by = NULL) summarise(group_by(d, {{ by }}), m = mean(x)); f(d); f(d, g)
#-- verb-arguments-already-evaluated
suppressPackageStartupMessages(library(dplyr)); d <- data.frame(x = 1:4); x <- 50; k <- 5
f <- function(d, ...) { a <- c(...); mutate(d, ...) }; f(d, y = k * 2); f(d, y = x); f(d, x + 1); f(d, c(1, 2, 3, 4))
f <- function(d, v) { v; mutate(d, y = {{ v }}) }; f(d, x); f(d, 2)
#-- verb-arguments-embraced-labels
suppressPackageStartupMessages(library(dplyr)); d <- data.frame(x = 1:4)
g <- function(d, v) mutate(d, -{{ v }}); g(d, x + 1); g(d, x * 2); g(d, x^2); g(d, -x)
g <- function(d, v) mutate(d, 2^{{ v }}); g(d, x^2); g(d, x + 1); g(d, -x)
g <- function(d, v) mutate(d, {{ v }}[1], {{ v }}^2, 2 - {{ v }}); g(d, x + 1); g(d, x)
g <- function(d, v) mutate(d, {{ v }} > 2); g(d, x + 1)
