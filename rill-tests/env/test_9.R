#-- superassign-attached
attach(list(cnt = 1)); f <- function() { cnt <<- cnt + 1; cnt }; f()
exists("cnt", where = 1, inherits = FALSE); get("cnt", pos = 2)
cnt <<- 7; cnt; for (i in 1:3) cnt <<- cnt * 2; cnt; exists("cnt", where = 1, inherits = FALSE)
r <- tryCatch({ cnt <<- 2; "ok" }, error = function(e) "err"); r; cnt
x <- sapply(1:3, function(i) cnt <<- cnt + i); x; cnt
#-- superassign-attached-environment
e <- attach(list(cnt = 1), name = "A"); f <- function() cnt <<- 5; f(); e$cnt; cnt; detach("A"); exists("cnt")
#-- superassign-global-first
attach(list(cnt = 1)); cnt <- 4; f <- function() cnt <<- 6; f(); cnt; get("cnt", pos = 2)
cnt <<- 8; cnt; get("cnt", pos = 2)
#-- superassign-nearest-entry
attach(list(cnt = 1), name = "A"); attach(list(cnt = 2), name = "B", warn.conflicts = FALSE)
f <- function() cnt <<- 6; f(); get("cnt", pos = 2); get("cnt", pos = 3)
#-- superassign-attached-replacement
d <- data.frame(cnt = 1:2); attach(d); f <- function() { cnt[1] <<- 9L; cnt }; f(); d$cnt
exists("cnt", where = 1, inherits = FALSE); cnt[2] <<- 0L; cnt; names(cnt) <<- c("a", "b"); cnt
cnt <- 5; cnt[1] <<- 3L; cnt; get("cnt", pos = 2)
#-- superassign-attached-copy-of-data
attach(mtcars); mpg[1] <<- 0; mpg[1:2]; mtcars$mpg[1]; detach(); attach(mtcars); mpg[1]
attach(list(q = letters)); q[1] <<- "Z"; q[1]; letters[1]
#-- assign-inherits-attached
attach(list(cnt = 1)); assign("cnt", 3, inherits = TRUE); exists("cnt", where = 1, inherits = FALSE); cnt
f <- function() assign("cnt", 4, inherits = TRUE); f(); cnt; assign("nw", 3, inherits = TRUE); exists("nw", where = 1, inherits = FALSE)
#-- superassign-attached-in-with
attach(list(cnt = 1)); with(list(z = 2), cnt <<- z); cnt; with(list(cnt = 5), { cnt <<- 9; cnt }); cnt
with(list(z = 2), with(list(y = 3), cnt <<- z + y)); cnt; exists("cnt", where = 1, inherits = FALSE)
cnt <- 0; with(list(z = 2), cnt <<- z); cnt; get("cnt", pos = 2)
#-- superassign-attached-in-local
attach(list(cnt = 1)); local(cnt <<- 5); cnt; local({ cnt <- 2; local(cnt <<- 6); cnt }); cnt
#-- superassign-from-attached-environment
e <- attach(list(zz = 2), name = "B"); e2 <- attach(list(cnt = 1), name = "A"); local(zz <<- 7, e2)
get("zz", envir = e); exists("zz", where = 1, inherits = FALSE)
local(cnt <<- 8, e2); e2$cnt; exists("cnt", where = 1, inherits = FALSE)
e3 <- new.env(parent = e2); local(cnt <<- 9, e3); e2$cnt; assign("cnt", 10, envir = e3, inherits = TRUE); e2$cnt
#-- superassign-locked-base
f <- function() pi <<- 3; tryCatch(f(), error = function(e) conditionMessage(e)); pi; exists("pi", where = 1, inherits = FALSE)
f <- function() letters[1] <<- "z"
f()
#-- superassign-locked-top-level
letters[1] <<- "z"
#-- superassign-replacement-not-found
x <- 4; r <- tryCatch({ x[2] <<- 6; 1 }, error = function(e) conditionMessage(e)); r
f <- function() { g <- function() nope[1] <<- 3; g() }
f()
#-- superassign-replacement-not-found-top
f <- function() nope[1] <<- 3
f()
#-- attached-delayed-values
e <- attach(new.env()); delayedAssign("b", { cat("f\n"); 3 }, assign.env = e); b; b
delayedAssign("s", sum(1:3), assign.env = e); delayedAssign("m", mean(1:9), assign.env = e); s + m
delayedAssign("d", data.frame(a = 1:2), assign.env = e); d$a; delayedAssign("c", 5, assign.env = e); c; c(1, 2)
#-- attached-delayed-functions
e <- attach(list(a = 1)); delayedAssign("lz", sqrt, assign.env = e); lz(16); f <- function(g) g(25); f(lz)
delayedAssign("dbl", function(x) x * 2, assign.env = e); dbl(4); local(dbl(5)); with(list(q = 36), lz(q))
delayedAssign("v1", sqrt, assign.env = e); sapply(c(4, 9), "v1"); delayedAssign("v2", sqrt, assign.env = e); do.call("v2", list(4))
delayedAssign("sum", prod, assign.env = e); sum(3, 4)
#-- attached-delayed-not-a-function
attach(list(lz = function(x) "far"), name = "A"); e <- attach(list(b = 1), name = "B")
delayedAssign("lz", { cat("f\n"); 3 }, assign.env = e); lz(1); lz; delayedAssign("c", { cat("g\n"); 5 }, assign.env = e); c(1, 2); c
delayedAssign("bad", stop("no"), assign.env = e); tryCatch(bad(1), error = function(e) conditionMessage(e))
delayedAssign("num", 5, assign.env = e); num(16)
#-- attached-syntax-names
e <- attach(new.env()); assign("if", function(x) x + 1, envir = e); 3; assign("(", function(x) 99, envir = e); (1)
f <- function() (2); f(); detach(); (1)
e <- attach(new.env()); assign("if", function(...) 99, envir = e); if (TRUE) 1; assign("if", 5, envir = e); if (TRUE) 1
#-- assigned-syntax-names
assign("(", function(x) 99); (1); rm("("); (1)
e <- new.env(); assign("(", function(x) 98, envir = e); local((1), e); (1)
#-- attached-replacement-superassign-skips-global
attach(list(k = 1)); x <- 5; local(tryCatch(x[1] <<- 9, error = function(err) conditionMessage(err)), pos.to.env(2)); x
f <- local(function() names(x) <<- "a", pos.to.env(2)); tryCatch(f(), error = function(e) conditionMessage(e)); x
e <- new.env(parent = pos.to.env(2)); local({ x <- 2; tryCatch(x[1] <<- 9, error = function(e) conditionMessage(e)) }, e); x; e$x
#-- attached-replacement-superassign-own-name
attach(list(k = 1:2)); k <- 5:6; local(tryCatch(k[1] <<- 9L, error = function(e) conditionMessage(e)), pos.to.env(2)); k; get("k", 2)
#-- attached-replacement-superassign-uncaught
attach(list(k = 1)); x <- 5; f <- local(function() x[2] <<- 9, pos.to.env(2)); f()
#-- attached-exists-skips-global
attach(list(k = 1)); x <- 5; local(exists("x"), pos.to.env(2)); local(c(exists("k"), exists("sum"), exists("mtcars"), exists("nosuch")), pos.to.env(2))
f <- local(function() exists("x"), pos.to.env(2)); f(); g <- local(function(x) exists("x"), pos.to.env(2)); g(1); exists("x")
e <- attach(list(q = 1)); detach(); local(exists("x"), e)
#-- attached-function-lookup-skips-global
attach(list(k = 1)); f <- function(x) x * 2; sum <- function(...) "mine"; delayedAssign("max", min); e <- pos.to.env(2)
local(tryCatch(f(1), error = function(e) conditionMessage(e)), e); local(c(sum(1, 2), max(1:3)), e); sum(1, 2)
local(tryCatch(sapply(1:2, "f"), error = function(e) conditionMessage(e)), e); local(tryCatch(do.call("f", list(1)), error = function(e) conditionMessage(e)), e)
local(sapply(list(1:3), "sum"), e); `if` <- function(...) "g"; local(if (TRUE) 1 else 2, e)
#-- attached-lookup-starts-at-the-entry
attach(list(x = 1), name = "A"); attach(list(k = 2, mean = 5), name = "B"); x <- 9
exists("k", where = 3); get0("k", envir = as.environment("A"), ifnotfound = "no"); get("mean", pos = "A")(1:3)
get("mean", pos = "package:stats")(1:4); get("pi", pos = "package:base"); get("sum", envir = baseenv())(1, 2)
#-- promise-forced-without-with-data
attach(list(k = 1)); delayedAssign("z", k + 1, assign.env = pos.to.env(2)); with(list(k = 5), get("z", pos = 2)); z
delayedAssign("y", k + 1); with(list(k = 5), y + k); y; delayedAssign("w", { m <- 7; m }); with(list(m = 2), w + m); m
#-- promise-in-environment-without-with-data
k <- 1; e <- new.env(); for (n in c("a", "b", "c", "d", "g")) delayedAssign(n, k + 1, assign.env = e)
with(list(k = 5), c(e$a, e[["b"]], get("c", envir = e), get0("d", envir = e))); with(list(k = 5), mget("g", envir = e)); e$a
f <- function(a) environment(); h <- f(k + 1); with(list(k = 5), h$a); with(list(k = 5), get("a", pos = k - 4, envir = h))
#-- promise-without-data-in-subset-and-transform
k <- 1; delayedAssign("z", k + 1); subset(data.frame(k = 1:4), k > z); delayedAssign("y", k + 1); transform(data.frame(k = 1:4), w = k + y)
#-- promise-error-inside-with
delayedAssign("y", nope + 1); with(list(a = 1, nope = 2), y)
#-- promise-calls-a-closure-inside-with
f <- function(a) a + 1; delayedAssign("z", f(2)); with(list(f = 9), z)
#-- ls-of-a-name-inside-with
e <- new.env(); e$u <- 1; with(list(q = 1), ls(e)); q <- 3; with(list(q = 1), ls(q))
#-- attached-duplicate-names
attach(list(a = 1, a = 2)); ls(2); rm(a, pos = 2); get("a", pos = 2); ls(2); rm(a, pos = 2); exists("a")
attach(list(b = 1, a = 2, b = 3, .h = 4, .h = 5)); e <- pos.to.env(2); length(e); names(e); as.list(e); eapply(e, function(v) v * 10)
b <<- 7; b; rm(b, envir = e); b; rm(list = c("a", "b"), envir = e); ls(e)
#-- attached-duplicate-names-data-frame
d <- data.frame(a = 1:2, a = 3:4, check.names = FALSE); attach(d); a; local(rm(a), pos.to.env(2)); a; ls(2)
e <- detach(); attach(list(f = 1, f = function(x) x + 1)); f(3); rm(f, pos = 2); f
#-- attached-conflicts-messages
attach(list(b = 1, a = 2, a = 3), name = "A"); a <- 1; b <- function() 1; attach(list(b = 1, A = 1, a = 5), name = "B")
attach(list(a = 1, b = 2, letters = 1, mtcars = 2, sum = 3), name = "C"); attach(list(a = 1, a = 2, sum = function(...) 1), name = "D")
#-- attached-as-package-base
attach(list(a = 1), name = "package:base"); identical(as.environment("package:base"), baseenv()); exists("a", "package:base")
tryCatch(get("a", "package:base"), error = function(e) conditionMessage(e)); a; environmentName(as.environment(2))
#-- attached-as-a-package
e <- attach(list(a = 1), name = "package:xyz"); c(environmentName(topenv(e)), basename(searchpaths())[2])
length(searchpaths()); f <- local(function() environmentName(topenv()), e); f(); library(xyz); r <- require(xyz); r; print(library(stats))
detach("package:xyz"); environmentName(topenv(e))
#-- fractional-negative-position
f <- function() { x <- 2; c(get("x", pos = -1.2), exists("x", where = -1.9, inherits = FALSE)) }; f()
f <- function() { assign("x", 3, pos = -1.5); r <- ls(-1.5); rm(x, pos = -1.5); c(r, exists("x")) }; f()
f <- function() { x <- 2; g <- function(e) e$x; g(as.environment(-1.2)) }; f(); x <- 7; get("x", pos = -1.5)
tryCatch(as.environment(-2.5), error = function(e) conditionMessage(e))
#-- several-positions
x <- 1; m <- function(e) conditionMessage(e); tryCatch(get("x", pos = c(1, 2)), error = m); tryCatch(exists("x", where = c(1, 2)), error = m)
tryCatch(ls(c(1, 2)), error = m); tryCatch(rm(x, pos = 1:2), error = m); tryCatch(assign("x", 2, pos = c(-1, 2)), error = m); x
tryCatch(get("x", pos = c(1, NA)), error = m); tryCatch(get("x", pos = c(1, 99)), error = m)
r <- as.environment(c(1, 2)); length(r); environmentName(r[[2]]); environmentName(pos.to.env(1:3)[[3]])
#-- several-positions-uncaught
f <- function() get("x", pos = c(1, 2)); f()
#-- position-of-other-kinds
m <- function(e) conditionMessage(e); tryCatch(get("z", pos = TRUE), error = m); tryCatch(get("z", pos = NULL), error = m)
tryCatch(ls(numeric(0)), error = m); tryCatch(exists("z", where = character(0)), error = m); tryCatch(get("z", pos = NA_real_), error = m)
get("x", pos = list(x = 1)); ls(list(b = 1, a = 2)); exists("sum", where = list(y = 1)); get("a", data.frame(a = 1:2))
#-- named-or-several-names-as-position
attach(list(z = 3), name = "A"); get("z", pos = c(i = 2)); get("z", pos = c("A", "B")); exists("z", where = c(n = "A")); ls(c("A", "B"))
assign("z", 4, pos = c("A", "B")); z; rm(z, pos = c(q = 2)); exists("z"); environmentName(as.environment(c(q = "A")))
tryCatch(get("z", pos = c("nope", "A")), error = function(e) conditionMessage(e))
#-- locked-function-replacement-superassign
m <- function(e) conditionMessage(e); tryCatch(sum[1] <<- 2, error = m); tryCatch(mean[[1]] <<- 2, error = m); tryCatch(rep$a <<- 2, error = m)
tryCatch(names(sum) <<- "a", error = m); tryCatch(pi[1] <<- 2, error = m)
#-- promise-outlives-its-function
f <- function() { delayedAssign("x", nope, assign.env = globalenv()); 0 }; f(); x
#-- promise-of-an-unknown-name-by-get
e <- new.env(); delayedAssign("y", nope, assign.env = e); f <- function() get("y", envir = e); f()
