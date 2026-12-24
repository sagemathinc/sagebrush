# How many warnings warnings() keeps, where print() of them breaks a line, and the frames and classes a handler sees.
#-- warnings-kept-49
h <- function(i) warning(i)
for (i in 1:49) h(i)
length(warnings())
#-- warnings-kept-50
h <- function(i) warning(i)
for (i in 1:51) h(i)
length(warnings())
#-- warnings-printed-81-columns
g <- function(x) warning(x); m <- function(n) strrep("m", n)
g(m(67))
print(warnings())
#-- warnings-printed-82-columns
g <- function(x) warning(x); m <- function(n) strrep("m", n)
g(m(68))
print(warnings())
#-- warnings-printed-short-call
g <- function(...) as.integer("z")
g(a, b)
print(warnings())
#-- frames-of-stop-of-a-condition
tryCatch(withCallingHandlers(stop(simpleError("a")), error = function(e) cat(sys.nframe(), "\n")), error = function(e) 1)
#-- frames-of-warning-of-a-condition
withCallingHandlers(warning(simpleWarning("a")), warning = function(w) cat(sys.nframe(), "\n"))
#-- signalled-text-class
withCallingHandlers(signalCondition("a"), simpleCondition = function(e) cat("seen", class(e), "\n"))
#-- package-not-found-class
class(tryCatch(library(notthere), error = function(e) e))
