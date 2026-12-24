# Rill corpus: the .data pronoun given to a function, .env where it isn't read, what rm() and exists() see in a dplyr
# verb's argument, selection helpers outside a selection, and conditions whose text isn't read.
# Recorded on R 4.5.3 with dplyr 1.2.1.
#-- data-pronoun-argument
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, g = c("a", "b", "a"))
f <- function(data, n) sum(data[[n]])
h <- function(p) p$x * 2
summarise(d, s = f(.data, "x"))
mutate(d, s = f(.data, "x"))
mutate(d, s = h(.data))
filter(d, h(.data) > 2)
arrange(d, -h(.data))
as.data.frame(d %>% group_by(g) %>% summarise(s = f(.data, "x")))
#-- data-pronoun-value
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3, g = c("a", "b", "a"))
mutate(d, s = identity(.data)$x)
mutate(d, s = { q <- .data; x <- 9; q$x })
mutate(d, s = list(.data)[[1]][["x"]])
mutate(d, s = with(.data, x + 1L))
mutate(d, s = class(.data), t = is.list(.data), u = is.null(names(.data)))
f <- function(p) p$nope
tryCatch(mutate(d, s = f(.data)), error = function(e) cat(conditionMessage(e), "\n"))
#-- env-pronoun-not-read
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3)
f <- function(p) 1
n <- "x"
mutate(d, z = f(.env))
mutate(d, z = if (FALSE) .env else 2)
select(d, all_of(.env$n))
#-- mask-rm-exists
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3)
h <- function() { x <- 5; mutate(d, z = { x <- 9; rm(x); x }) }
h()
tryCatch(mutate(d, z = { rm(x); 1 }), warning = function(w) cat(conditionMessage(w), "\n"))
mutate(d, a = exists("x", inherits = FALSE), b = { q <- 1; exists("q", inherits = FALSE) })
mutate(d, a = { q <- 1; rm(q); exists("q", inherits = FALSE) }, b = exists(".data", inherits = FALSE))
#-- mask-match-arg
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3)
f <- function(type = c("aa", "bb")) tryCatch(mutate(d, z = match.arg(type)), error = function(e) cat(conditionMessage(e), "\n"))
f()
f("aa")
#-- helper-outside-selection
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(x = 1:3)
tryCatch(starts_with("a"), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(mutate(d, z = contains("x")), error = function(e) cat(conditionMessage(e), "\n"))
tryCatch(everything(), error = function(e) class(e))
inherits(try(matches("a"), silent = TRUE), "try-error")
#-- callback-warnings-unread
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g = c("a", "b"))
suppressWarnings(mutate(d, z = mapply(function(v) as.numeric(v), g)))
suppressWarnings(mutate(d, z = unlist(Map(function(v) as.numeric(v), g))))
suppressWarnings(mutate(d, z = Reduce(function(a, b) as.numeric(b), g, 1)))
suppressWarnings(mutate(d, z = nrow(mutate(d, q = as.numeric(g)))))
tryCatch(mutate(d, z = mapply(function(v) as.numeric(v), g)), warning = function(w) inherits(w, "warning"))
#-- embraced-block-error-unread
library(dplyr, warn.conflicts = FALSE)
h <- function(d, e) mutate(d, z = {{ e }} + 1)
tryCatch(h(data.frame(x = 1:3), { stop("b") }), error = function(e) "caught")
