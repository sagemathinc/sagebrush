#-- interaction-one-factor-reads-no-sep
m <- function(e) conditionMessage(e)
tryCatch(interaction(1:2, sep = stop("s"), lex.order = stop("l")), error = m)
#-- interaction-order-of-its-options
m <- function(e) conditionMessage(e)
tryCatch(interaction(1:2, 1:2, drop = stop("d"), sep = stop("s"), lex.order = stop("l")), error = m)
tryCatch(interaction(1:2, 1:2, sep = stop("s"), lex.order = stop("l")), error = m)
tryCatch(interaction(1:2, 1:2, sep = stop("s")), error = m)
#-- split-no-groups
s <- split(integer(0), integer(0)); length(s); is.null(names(s)); names(s)
#-- split-group-length-zero
tryCatch(split(1:3, integer(0)), error = function(e) conditionMessage(e))
#-- split-drop-read-for-a-factor-only
m <- function(e) conditionMessage(e)
tryCatch(split(1:3, c(1, 2, 1), drop = stop("d")), error = m)
tryCatch(split(1:3, factor(c(1, 2, 1)), drop = stop("d")), error = m)
#-- unsplit-list-of-groups-drop
g <- list(c("a", "b", "a"), c("u", "v", "v"))
unsplit(split(7:9, g, drop = TRUE), g, drop = TRUE)
#-- unsplit-drop-not-read
unsplit(list(1), 1, drop = stop("d"))
#-- unsplit-null-and-a-vector
unsplit(NULL, 1:3)
unsplit(c(5, 6), c("b", "a", "b"))
#-- unsplit-type-of-the-first-part
unsplit(list("a", TRUE), factor(c("v", "v"), levels = c("u", "v")))
#-- unsplit-fewer-parts-than-groups
unsplit(list(9), c("b", "a", "b"))
#-- unsplit-parts-recycled
g <- c("a", "a", "b", "a", "b")
suppressWarnings(unsplit(list(9, 1:3), g))
suppressWarnings(unsplit(list(1:2, 5), g))
suppressWarnings(ave(1:4, c(1, 1, 1, 2), FUN = function(v) 1:2))
#-- unsplit-part-of-length-zero
m <- function(e) conditionMessage(e)
tryCatch(ave(1:4, c(1, 1, 1, 2), FUN = function(v) NULL), error = m)
tryCatch(unsplit(list(9, integer(0)), c("a", "b")), error = m)
#-- unsplit-names
g <- c("u", "v", "u")
unsplit(split(c(a = 1, b = 2, c = 3), g), g)
#-- unsplit-data-frame-row-names
g <- c("u", "v", "u")
d <- data.frame(p = 1:3, q = c("k", "l", "m"), row.names = c("x", "y", "z"))
unsplit(split(d, g), g)
#-- by-unnamed-list
by(warpbreaks[, 1], list(warpbreaks$wool, warpbreaks$tension), mean)
#-- by-no-indices
tryCatch(by(1:3, FUN = sum), error = function(e) conditionMessage(e))
#-- by-indices-read-first
m <- function(e) conditionMessage(e)
tryCatch(by(1:2, stop("i"), stop("f")), error = m)
#-- by-names-of-a-vector
by(c(a = 1, b = 2, c = 3), c(1, 2, 1), function(v) is.null(names(v)))
#-- by-no-group-reads-no-function
r <- tryCatch(by(1:2, c(NA, NA), stop("f")), error = function(e) conditionMessage(e)); length(r)
#-- by-dashes-cut
for (w in c(43, 10, 11)) { options(width = w); print(by(1:2, 1:2, sum)) }
#-- by-print-digits
print(by(c(1.23456, 2.34567), 1:2, mean), digits = 3)
#-- ave-keeps-attributes
ave(matrix(1:4, 2), c(1, 1, 2, 2))
#-- ave-list-of-groups
ave(1:3, list(c("a", "b", "a"), c("u", "v", "u")), FUN = function(v) { cat(length(v), "\n"); v })
ave(1:3, factor(c("a", "b", "a"), levels = c("a", "z", "b")), FUN = function(v) { cat(length(v), "\n"); v })
#-- ave-order-of-arguments
m <- function(e) conditionMessage(e)
tryCatch(ave(stop("x"), stop("g"), FUN = stop("f")), error = m)
tryCatch(ave(stop("x"), 1:2, FUN = stop("f")), error = m)
tryCatch(ave(stop("x"), 1:2), error = m)
#-- ave-parts-keep-names
ave(c(a = 1, b = 2, c = 3), c(1, 2, 1), FUN = function(v) { cat(names(v), "\n"); v })
#-- ave-recycling-warnings
n <- 0
r <- withCallingHandlers(ave(1:5, c(1, 2)), warning = function(w) { n <<- n + 1; cat(conditionMessage(w), "\n"); invokeRestart("muffleWarning") })
r; n
