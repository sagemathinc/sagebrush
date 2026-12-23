#-- searchpaths
searchpaths()[1]; length(searchpaths()); basename(searchpaths())
attach(data.frame(u = 1), name = "D"); searchpaths()[1:2]; length(searchpaths())
#-- pos-to-env-positions
pos.to.env(1); pos.to.env(9); pos.to.env(10); pos.to.env(1.7); pos.to.env(TRUE)
for (i in 1:9) print(environmentName(pos.to.env(i)))
#-- pos-to-env-invalid
p <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
p(pos.to.env(0)); p(pos.to.env(-2)); p(pos.to.env(11)); p(pos.to.env(NA)); p(pos.to.env(integer(0)))
f <- function() pos.to.env(0)
f()
#-- pos-to-env-attached
d <- data.frame(u = 1:3); attach(d); e <- pos.to.env(2)
environmentName(e); e$u; ls(e); identical(e, as.environment("d")); assign("w", 9, envir = e); w; ls(2)
get("u", pos = 2); exists("u", where = 2, inherits = FALSE); exists("mean", where = 2)
rm("u", pos = 2); exists("u")
#-- attach-returns-its-environment
e <- attach(list(k = 1), name = "K"); identical(e, pos.to.env(2)); e$k <- 5; k
environmentName(detach("K")); exists("k")
#-- environment-name-attribute
attach(list(k = 1), name = "K"); attr(pos.to.env(2), "name"); attr(pos.to.env(3), "name"); attr(globalenv(), "name")
attr(pos.to.env(2), "nosuch"); attr(pos.to.env(3), "nosuch")
#-- attached-order
attach(list(b = 1, a = 2, ccc = 3, d = 4)); names(pos.to.env(2)); assign("ab", 1, pos = 2); names(pos.to.env(2))
#-- position-errors-get
tryCatch(get("b", pos = 0), error = function(e) cat(conditionMessage(e), "\n"))
#-- position-errors-ls
f <- function() ls("package:nope")
tryCatch(f(), error = function(e) cat(conditionMessage(e), "\n"))
#-- position-errors-exists
tryCatch(exists("b", where = "nope"), error = function(e) cat(conditionMessage(e), "\n"))
#-- parents-and-topenv
attach(list(b = 1), name = "A")
environmentName(parent.env(globalenv())); environmentName(parent.env(pos.to.env(2)))
environmentName(parent.env(as.environment("Autoloads")))
topenv(); f <- function() topenv(); f(); environmentName(topenv(pos.to.env(2))); environmentName(topenv(pos.to.env(4)))
#-- eapply-attached
attach(list(b = 1, a = 2, .h = 3), name = "A"); e <- pos.to.env(2)
r <- eapply(e, function(v) v * 2); r[order(names(r))]
length(eapply(e, function(v) v, all.names = TRUE)); names(eapply(e, function(v) v, USE.NAMES = FALSE))
#-- as-environment-minus-one-as-an-argument
f <- function() environmentName(as.environment(-1)); f(); environmentName(as.environment(-1))
x <- "g"; f <- function() { x <- "f"; e <- as.environment(-1); c(environmentName(e), as.environment(-1)$x) }; f()
g <- function() { x <- "gg"; f() }; g()
#-- minus-one-forced-in-the-functions-own-frame
f <- function() { assign("y", 4, envir = as.environment(-1)); y }; f(); exists("y")
x <- 1; f <- function() { x <- 2; c(get("x", envir = as.environment(-1)), as.environment(-1)$x) }; f()
f <- function() { x <- 2; print(as.environment(-1)$x); paste(as.environment(-1)$x) }; f()
f <- function() { list2env(list(z = 3), envir = as.environment(-1)); delayedAssign("w", 5, assign.env = as.environment(-1)); z + w }; f()
f <- function() { x <- 2; ls(envir = as.environment(-1)) }; f(); sum(as.environment(-1)$x)
#-- minus-one-in-local-own-frame
f <- function() { x <- 2; local({ x <- 3; get("x", envir = as.environment(-1)) }) }; f()
#-- minus-one-forwarded
x <- 1; f <- function(...) { x <- 4; paste(...) }; g <- function() { x <- 2; f(as.environment(-1)$x) }; g()
f <- function(a) { x <- 4; a }; g <- function() { x <- 2; f(as.environment(-1)$x) }; g()
f <- function(...) environmentName(...); f(as.environment(-1))
#-- attached-environment-local
e <- attach(list(k = 1), name = "K"); local(k + 1, e); local({ z <- k; z }, e); z
f <- local(function(a) a + k, e); f(2); k <- 9; f(2); local(sum(k, pi), e)
#-- attached-environment-parent
e <- attach(list(k = 1), name = "K"); e2 <- new.env(parent = e); local({ z <- k; z }, envir = e2)
local({ k <<- 8; k }, envir = e2); k; get("k", envir = e2); exists("zz", envir = e2)
#-- attached-environment-skips-global
zz <- 3; pi <- 3; e <- attach(list(k = 1), name = "K"); local(pi, e); exists("zz", envir = e)
local(zz <<- 4, e); zz
tryCatch(local(k + zz, e), error = function(e) cat(conditionMessage(e), "\n"))
#-- detached-environment
e <- attach(list(k = 1), name = "K"); detach("K"); exists("zz", envir = e); get("sum", envir = e)(1, 2)
zz <- 1; exists("zz", envir = e); local(k + 1, e); environmentName(parent.env(e)); environmentName(topenv(e))
#-- attached-environment-binds
e <- attach(list(k = 1), name = "K"); delayedAssign("w", 3, assign.env = e); w; delayedAssign("v", k + 1, eval.env = e); v
assign("u", 3, envir = e, inherits = TRUE); u; assign("sum", function(...) 99, pos = 2); sum(1)
