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
