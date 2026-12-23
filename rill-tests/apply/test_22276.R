# Rill corpus: MoreArgs and USE.NAMES through Map(), mapply() and do.call() (#22276).
#-- map-moreargs
print(Map(sum, 1:2, MoreArgs = list(3, 4)))
print(Map(function(x, k) x * k, 1:2, MoreArgs = list(k = 3)))
#-- map-moreargs-into-dots
print(Map(function(x, ...) length(list(...)), 1:2, MoreArgs = list(k = 3, j = 4)))
#-- map-use-names
print(Map(sum, c(a = 1, b = 2), USE.NAMES = FALSE))
print(names(Map(function(x) 1, c("p", "q"), USE.NAMES = FALSE)))
print(names(Map(function(x) 1, c("p", "q"))))
#-- map-moreargs-null
print(Map(function(x, y) x + y, 1:2, 3:4, MoreArgs = NULL))
#-- map-moreargs-longer-than-data
print(Map(function(x, k) sum(x, k), 1:2, MoreArgs = list(k = 1:10)))
#-- map-moreargs-clash
Map(function(x, k) x * k, 1:2, k = 5:6, MoreArgs = list(k = 3))
#-- mapply-moreargs-clash
mapply(function(x, k) x * k, 1:2, k = 5:6, MoreArgs = list(k = 3))
#-- mapply-moreargs-kinds
print(mapply(function(x, k) sum(x, k), 1:2, MoreArgs = list(k = 1:10)))
print(mapply(function(x, y) x + y, 1:2, 3:4, MoreArgs = NULL))
print(mapply(rep, 1:3, MoreArgs = list(times = 2)))
#-- docall-mapply-moreargs
print(do.call(mapply, list(function(x, k) x * k, 1:3, MoreArgs = list(k = 2))))
print(do.call("mapply", list(FUN = function(x, k) x * k, 1:3, MoreArgs = list(k = 2), SIMPLIFY = FALSE)))
#-- docall-map-moreargs
print(do.call(Map, list(f = function(x, k) x * k, 1:2, MoreArgs = list(k = 2))))
print(do.call("Map", list(sum, 1:2, MoreArgs = list(10))))
#-- map-simplify-error
Map(sum, 1:2, SIMPLIFY = TRUE)
#-- map-moreargs-vector
Map(sum, 1:2, MoreArgs = 3)
#-- map-moreargs-vector-named
Map(function(x, k) x * k, 1:2, MoreArgs = c(k = 3))
#-- map-partial-names
print(Map(function(x, More) x * More, 1:2, More = 3:4))
#-- map-fun-named
Map(function(x, FUN) x, 1:2, FUN = 3:4)
#-- map-lazy-moreargs
f <- function() { cat("forced\n"); list(k = 2) }
print(Map(function(x, k) x * k, 1:2, MoreArgs = f()))
#-- map-moreargs-names-kept
print(Map(function(n, k) paste(n, k), c(a = "x", b = "y"), MoreArgs = list(k = "z")))
#-- map-empty-moreargs
print(Map(sum, integer(0), MoreArgs = list(3)))
#-- map-error-call
Map(function(x, k) stop("boom"), 1, MoreArgs = list(k = 1))
#-- map-use-names-na
Map(sum, c(a = 1), USE.NAMES = NA)
#-- map-moreargs-twice
Map(sum, 1:2, MoreArgs = list(1), MoreArgs = list(2))
#-- map-stop-moreargs
Map(sum, 1:2, MoreArgs = stop("x"))
#-- map-stop-usenames
Map(sum, 1:2, USE.NAMES = stop("x"))
#-- mapply-stop-usenames
mapply(sum, 1:2, USE.NAMES = stop("x"))
#-- mapply-use-names-na
mapply(sum, c(a = 1), USE.NAMES = NA)
#-- mapply-moreargs-vector
mapply(sum, 1:2, MoreArgs = 3)
#-- map-recycle-warn
print(length(Map(sum, 1:3, 1:2, MoreArgs = list(1))))
#-- map-forward
g <- function(...) Map(function(x, k) x * k, ...)
print(g(1:2, MoreArgs = list(k = 5)))
#-- map-empty-usenames
print(Map(nchar, character(0), USE.NAMES = FALSE))
print(Map(nchar, character(0)))
#-- map-na-name
print(Map(function(...) names(list(...)), 1, MoreArgs = setNames(list(1), NA)))
#-- map-alias
m <- Map
print(m(function(x, k) x + k, 1:2, MoreArgs = list(k = 1)))
m(sum, 1, SIMPLIFY = TRUE)
#-- map-fun-and-simplify
Map(sum, 1, SIMPLIFY = TRUE, FUN = 2)
#-- map-bad-f-first
Map(3, 1, SIMPLIFY = TRUE)
#-- map-moreargs-fn-value
print(Map(function(x, g) g(x), 1:2, MoreArgs = list(g = function(z) z^2)))
#-- map-only-moreargs
print(Map(function(k) k, MoreArgs = list(k = 1)))
#-- map-moreargs-df
print(Map(function(x, a) sum(x, a), 1:2, MoreArgs = data.frame(a = 1:3)))
#-- map-usenames-string
Map(function(x) x, c(a = 1), USE.NAMES = "yes")
#-- map-usenames-len2
Map(function(x) x, c(a = 1), USE.NAMES = c(TRUE, FALSE))
#-- mapply-use-names-false
print(mapply(nchar, c("ab", "c"), USE.NAMES = FALSE))
print(mapply(nchar, c("ab", "c"), USE.NAMES = 0))
#-- map-use-names-na-no-data
print(Map(function(k) k, USE.NAMES = NA, MoreArgs = list(k = 1)))
#-- map-alias-moreargs
m <- Map; m(sum, 1, MoreArgs = 3)
#-- map-recycle-names
print(Map(function(x, y, k) x + y + k, c(a = 1, b = 2), 1:4, MoreArgs = list(k = 10)))
#-- map-null-data
print(Map(sum, NULL, MoreArgs = list(1)))
#-- map-pipe
c(a = 1, b = 4) |> Map(f = function(x, p) x^p, MoreArgs = list(p = 0.5)) |> print()
#-- mapply-moreargs-df
print(mapply(function(x, a) sum(x, a), 1:2, MoreArgs = data.frame(a = 1:3)))
#-- mapply-moreargs-factor
mapply(sum, 1:2, MoreArgs = factor("a"))
#-- mapply-use-names-complex
mapply(function(x) x, "a", USE.NAMES = 1i)
mapply(sum, c(a = 1), USE.NAMES = 0i)
Map(sum, c(a = 1), USE.NAMES = 1i)
#-- map-use-names-factor
Map(toupper, "a", USE.NAMES = factor("a"))
#-- mapply-use-names-factor
mapply(function(x) x, "a", USE.NAMES = factor("a"))
#-- map-use-names-empty
Map(function(x) x, c("a", "b"), USE.NAMES = logical(0))
#-- map-use-names-null
Map(sum, 1, USE.NAMES = NULL)
#-- map-coercion-warning
Map(as.integer, c("1", "b"), MoreArgs = list())
f <- function(x) Map(as.numeric, x, USE.NAMES = FALSE); f(c("1", "b"))
#-- map-base-warning
Map(log, -1, MoreArgs = list(2))
#-- mapply-moreargs-vector-inside
f <- function(m) mapply(sum, 1, MoreArgs = m); f(1)
#-- map-moreargs-function
Map(sum, 1:2, MoreArgs = sum)
#-- mapply-moreargs-formula
mapply(function(x, f) class(f), 1:2, MoreArgs = list(f = y ~ x))
