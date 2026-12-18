# Rill corpus: the frames lapply(), sapply(), vapply(), Map(), mapply() and do.call() add to an error's "Calls:" line, and the call R names a function they apply by (#15925).
#-- lapply-anonymous
lapply(1, function(i) stop("x"))
#-- lapply-named
g <- function(i) stop("x"); lapply(1, g)
#-- lapply-by-name
g <- function(i) stop("x"); lapply(1, "g")
#-- lapply-in-closure
g <- function(i) stop("x"); f <- function() lapply(1:2, g); f()
#-- lapply-deeper
h <- function() stop("x"); g <- function(i) h(); lapply(1, g)
#-- lapply-second-element
g <- function(i) if (i == 2) stop("x") else i; lapply(1:3, g)
#-- lapply-recursive
g <- function(i) if (i > 0) lapply(i - 1, g) else stop("x"); g(2)
#-- lapply-on-exit
lapply(1, function(i) { on.exit(cat("bye\n")); stop("x") })
#-- lapply-builtin
lapply(1, "log", "a")
#-- lapply-builtin-in-closure
f <- function() lapply(1, log, "a"); f()
#-- lapply-argument-error
g <- function(i) i; lapply(stop("x"), g)
#-- lapply-argument-error-in-closure
g <- function(i) i; f <- function() lapply(stop("x"), g); f()
#-- lapply-alias
l <- lapply; g <- function(i) stop("x"); l(1, g)
#-- sapply-anonymous
sapply(1, function(i) stop("x"))
#-- sapply-named
g <- function(i) stop("x"); f <- function() sapply(1, g); f()
#-- sapply-alias
s <- sapply; g <- function(i) stop("x"); s(1, g)
#-- vapply-named
g <- function(i) stop("x"); f <- function() vapply(1, g, 0); f()
#-- vapply-own-error
f <- function() vapply(1, function(i) 1:2, 0); f()
#-- map-named
g <- function(i) stop("x"); f <- function() Map(g, 1); f()
#-- map-anonymous
Map(function(a, b) stop("x"), 1, 2)
#-- mapply-named
g <- function(i) stop("x"); f <- function() mapply(g, 1); f()
#-- mapply-names
mapply(function(x) stop("x"), c(a = 1))
#-- do-call-string
f <- function() stop("x"); do.call("f", list())
#-- do-call-function
f <- function() stop("x"); do.call(f, list())
#-- do-call-in-closure
g <- function(a) stop("x"); f <- function() do.call("g", list(1)); f()
#-- do-call-values
g <- function(a, b) stop("x"); do.call("g", list("a", b = TRUE))
#-- do-call-deeper
h <- function() stop("x"); g <- function() h(); do.call("g", list())
#-- do-call-builtin
f <- function() do.call("log", list(-1, "a")); f()
#-- do-call-stop
do.call("stop", list("x"))
#-- do-call-stop-in-closure
f <- function() do.call("stop", list("x")); f()
#-- do-call-alias
d <- do.call; g <- function() stop("x"); d("g", list())
#-- do-call-recall
g <- function(n) if (n > 0) Recall(n - 1) else stop("x"); do.call("g", list(1))
#-- do-call-own-error
f <- function() do.call("g", 1); f()
#-- do-call-mapply
g <- function(i) stop("x"); do.call("mapply", list(g, 1))
#-- mixed-do-call-lapply
g <- function() lapply(1, function(i) stop("x")); f <- function() do.call("g", list()); f()
#-- mixed-lapply-do-call
g <- function() stop("x"); f <- function(i) do.call("g", list()); lapply(1, f)
#-- mixed-long
h <- function() stop("x"); g <- function(i) h(); f <- function() do.call("lapply", list(1, g)); k <- function() f(); k()
#-- mixed-sapply-map-do-call
h <- function(a) stop("x"); g <- function(i) do.call("h", list(i)); f <- function(j) Map(g, j); sapply(1, f)
#-- long-names-do-call
aaaaaaaaaaaaaaaaaaaa <- function() stop("x"); bbbbbbbbbbbbbbbbbbbb <- function() do.call("aaaaaaaaaaaaaaaaaaaa", list()); cccccccccccccccccccc <- function() bbbbbbbbbbbbbbbbbbbb(); cccccccccccccccccccc()
#-- long-names-lapply
aaaaaaaaaaaaaaaaaaaa <- function(i) stop("x"); bbbbbbbbbbbbbbbbbbbb <- function() lapply(1, aaaaaaaaaaaaaaaaaaaa); cccccccccccccccccccc <- function() bbbbbbbbbbbbbbbbbbbb(); dddddddddddddddddddd <- function() cccccccccccccccccccc(); dddddddddddddddddddd()
#-- long-chain-sapply
g <- function(i) stop("x"); a <- function() sapply(1, g); b <- function() a(); c <- function() b(); d <- function() c(); e <- function() d(); k <- function() e(); m <- function() k(); m()
#-- non-ascii-do-call
fé <- function() stop("x"); beta_g <- function() do.call("fé", list()); éé <- function() beta_g(); éé()
#-- non-ascii-long
fé <- function() stop("x"); ééééééééééééééé <- function() do.call("fé", list()); ββββββββββββββββββββ <- function() ééééééééééééééé(); ββββββββββββββββββββ()
#-- non-ascii-past-cut
fé <- function(i) stop("x"); ééééééééééééééééééééé <- function() lapply(1, fé); ββββββββββββββββββββ <- function() ééééééééééééééééééééé(); ββββββββββββββββββββ()
#-- lapply-value
lapply(1:2, function(i) return(i * 2))
#-- do-call-value
f <- function(a, b) a + b; do.call("f", list(1, b = 2))
#-- lapply-as-lapply-fun
lapply(list(1), lapply, function(i) stop("x"))
#-- lapply-as-sapply-fun
sapply(list(1), lapply, function(i) stop("x"))
#-- sapply-as-lapply-fun
lapply(list(1), sapply, function(i) stop("x"))
#-- vapply-as-lapply-fun
lapply(list(1), vapply, function(i) stop("x"), 0)
#-- do-call-as-lapply-fun
g <- function(i) stop("x"); lapply(list("g"), do.call, list(1))
#-- do-call-as-lapply-fun-own-error
lapply(list(1), do.call, list(1))
#-- do-call-lapply-value
do.call(lapply, list(1, function(i) stop("x")))
#-- do-call-sapply-value
do.call(sapply, list(1, function(i) stop("x")))
#-- do-call-vapply-value
do.call(vapply, list(1, function(i) stop("x"), 0))
#-- map-lapply-value
Map(lapply, list(1), list(function(i) stop("x")))
#-- mapply-lapply-value
mapply(lapply, list(1), list(function(i) stop("x")))
#-- lapply-parenthesized
(lapply)(1, function(i) stop("x"))
#-- do-call-alias-own-error
d <- do.call; d("g", 1)
#-- do-call-alias-own-error-in-closure
d <- do.call; f <- function() d("g", 1); f()
#-- vapply-alias-own-error
v <- vapply; v(1, function(i) 1:2, 0)
#-- vapply-alias-own-error-in-closure
f <- function() { v <- vapply; v(1, function(i) 1:2, 0) }; f()
#-- lapply-alias-forwarded
l <- lapply; f <- function(...) l(...); f(1, function(i) stop("x"))
#-- sapply-use-names-error
sapply(1, function(i)i, USE.NAMES=stop("x"))
#-- sapply-use-names-error-in-closure
f <- function() sapply(1, function(i)i, USE.NAMES=stop("x")); f()
#-- sapply-simplify-error
sapply(1, function(i)i, simplify=stop("x"))
#-- sapply-alias-simplify-error
s <- sapply; s(1, function(i)i, simplify=stop("x"))
#-- mapply-simplify-error
mapply(function(i)i, 1, SIMPLIFY=stop("x"))
#-- mapply-simplify-error-empty
mapply(function(i)i, NULL, SIMPLIFY=stop("x"))
#-- mapply-use-names-error
mapply(function(i)i, 1, USE.NAMES=stop("x"))
