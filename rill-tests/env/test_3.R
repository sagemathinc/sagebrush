# Rill corpus: environments (the best-80% plan's R item 1, part 1): new.env, local, assign, get, get0, mget, exists,
# ls and rm with envir, delayedAssign, list2env, as.environment, as.list and eapply of an environment, parent.env,
# parent.frame, environmentName, nargs, $ and [[ on an environment, the order of an environment's names, and the
# "Calls:" line of a long error.  Each case runs in a fresh R session; its recorded output is test_3.out.json
# (run.py --regen).
#-- env3-assign-get
assign("x", 1:3); x
assign("y", 5, envir = globalenv()); y
get("x")
r <- assign("z", 2)
r
#-- env3-assign-in-function
myf <- function(x) {
    innerf <- function(x) assign("Global.res", x^2, envir = .GlobalEnv)
    innerf(x + 1)
}
myf(3)
Global.res
#-- env3-assign-loop-ls-pattern
for (i in 1:6) {
    nam <- paste("r", i, sep = ".")
    assign(nam, 1:i)
}
ls(pattern = "^r..$")
r.4
#-- env3-assign-odd-name
a <- 1:4
assign("a[1]", 2)
a[1] == 2
get("a[1]") == 2
#-- env3-assign-two-names
assign(c("a", "b"), 1)
a
exists("b")
#-- env3-assign-not-a-name
assign(1, 2)
#-- env3-assign-empty-name
assign("", 2)
#-- env3-assign-bad-envir
assign("x", 1, envir = list())
#-- env3-assign-empty-env
assign("x", 1, envir = emptyenv())
#-- env3-assign-inherits
x <- 1
f <- function() { x <- 2; g <- function() { assign("x", 3, inherits = TRUE); x }; c(g(), x) }
f()
x
#-- env3-assign-inherits-global
f <- function() { assign("w", 3, inherits = TRUE); w }
f()
exists("w")
e <- new.env()
assign("u", 1, envir = e, inherits = TRUE)
ls(e)
u
#-- env3-get-missing
get("nosuch")
#-- env3-get-length
get(c("pi", "x"))
#-- env3-get-mode
get("pi", mode = "function")
#-- env3-get-mode-skips
sum <- 3
get("sum", mode = "function")(1:3)
get("sum")
exists("sum", mode = "numeric")
exists("sum", mode = "function")
exists("pi", mode = "numeric")
#-- env3-get-scope
f <- function() { y <- 2; g <- function() get("y"); g() }
f()
#-- env3-get-no-inherits
f <- function() { y <- 2; g <- function() get("y", inherits = FALSE); g() }
f()
#-- env3-get0
get0("nope", ifnotfound = "dflt")
get0(".foo.bar.")
get0("pi")
x <- 4
get0("x", inherits = FALSE)
#-- env3-mget
e1 <- new.env()
mget(letters[1:3], e1, ifnotfound = list("A", "B", "C"))
mget(letters[4:5], e1, ifnotfound = as.list(LETTERS[4:5]))
x <- 1; y <- "two"
mget(c("x", "y"))
mget("pi", inherits = TRUE)
mget(c("x", "nope", "y"), ifnotfound = list(NULL))
mget(character(0))
#-- env3-mget-missing
mget(c("a", "b"))
#-- env3-mget-ifnotfound-length
mget(c("a", "b", "c"), ifnotfound = list(1, 2))
#-- env3-mget-ifnotfound-length-vector
mget(c("a", "b", "c"), ifnotfound = 1:2)
#-- env3-mget-ifnotfound-empty
mget("a", ifnotfound = list())
#-- env3-mget-ifnotfound-in-function
f <- function() { a <- 1; mget(c("a", "b"), ifnotfound = list(1, 2, 3)) }
f()
#-- env3-mget-ifnotfound-fits
mget(character(0), ifnotfound = list())
mget(c("a", "b"), ifnotfound = list(1, 2))
mget(c("a", "b"), ifnotfound = list("same"))
#-- env3-mget-empty-name
mget("")
#-- env3-empty-names
get0("")
#-- env3-delayed-assign-empty-name
delayedAssign("", 1)
#-- env3-as-list-values
as.list(1:3)
as.list(c(a = 1, b = 2))
as.list(list(1, b = "x"))
as.list(NULL)
as.list(character(0))
#-- env3-new-env
e <- new.env()
assign("a", 10, envir = e)
get("a", envir = e)
get("a", e)
exists("a")
exists("a", envir = e)
exists("a", e)
exists("a", envir = e, inherits = FALSE)
ls(e)
is.environment(e)
is.environment(1)
class(e)
typeof(e)
length(e)
#-- env3-dollar-brackets
e <- new.env()
e$b <- 2
e[["c"]] <- 3
ls(e)
e$b
e[["c"]]
e$nope
e[["nope"]]
e[["c", exact = FALSE]]
e$b <- NULL
ls(e)
e$b
#-- env3-brackets-number
e <- new.env()
e[[1]]
#-- env3-brackets-two
e <- new.env()
e[[c("a", "b")]]
#-- env3-brackets-assign-number
e <- new.env()
e[[1]] <- 2
#-- env3-bracket-single
e <- new.env()
e[1]
#-- env3-env-parent-lookup
e1 <- new.env()
e2 <- new.env(parent = e1)
assign("a", 3, envir = e1)
ls(e1)
ls(e2)
exists("a", envir = e2)
exists("a", envir = e2, inherits = FALSE)
get("a", envir = e2)
x <- "global"
get("x", envir = e2)
#-- env3-env-empty-parent
e <- new.env(parent = emptyenv())
e$v <- 1
exists("v", envir = e)
exists("sum", envir = e)
get0("sum", envir = e, ifnotfound = "none")
#-- env3-env-empty-parent-get
e <- new.env(parent = emptyenv())
get("sum", envir = e)
#-- env3-new-env-parent-not-env
new.env(parent = 1)
#-- env3-ls-envir
e <- new.env()
e$.h <- 1
e$v <- 2
e$a <- 3
ls(e)
ls(envir = e)
ls(e, all.names = TRUE)
ls(e, sorted = FALSE)
ls(e, all.names = TRUE, sorted = FALSE)
ls(e, pattern = "^[av]")
#-- env3-ls-pattern
.Ob <- 1
ls(pattern = "O")
ls(pattern = "O", all.names = TRUE)
abc <- 1; abd <- 2; xyz <- 3
ls(pattern = "^ab")
ls(pattern = "[[:digit:]]")
ls(pattern = "z$")
#-- env3-ls-function
myfunc <- function() { ls() }
myfunc()
myfunc <- function() { y <- 1; ls() }
myfunc()
f <- function(a, b) { x <- 1; ls(sorted = FALSE) }
f(1, 2)
#-- env3-rm-envir
e <- new.env()
e$x <- 1
rm(x, envir = e)
ls(e)
rm(x, envir = e)
#-- env3-rm-envir-global-untouched
x <- 1
e <- new.env()
rm("x", envir = e)
x
#-- env3-rm-list-envir
e <- new.env()
e$x <- 1; e$y <- 2
rm(list = "x", envir = e)
exists("x", envir = e)
ls(e)
#-- env3-names-length
e <- new.env()
names(e)
length(e)
assign("b", 1, e); assign("a", 2, e)
names(e)
length(e)
e$.h <- 1
names(e)
length(e)
#-- env3-as-list
e <- new.env()
e$.h <- 1
e$v <- 2
as.list(e)
as.list(e, all.names = TRUE)
e$b <- "x"
as.list(e, sorted = TRUE)
#-- env3-order-hashed
e <- new.env()
for (k in c("q", "a", "zz", "b", "mm", "k1", "Ab")) assign(k, 1, envir = e)
names(e)
ls(e, sorted = FALSE)
#-- env3-order-grow
e <- new.env()
for (i in 1:60) assign(sprintf("v%d", i), i, envir = e)
names(e)
unlist(as.list(e))[1:10]
#-- env3-order-not-hashed
e <- new.env(hash = FALSE)
for (k in c("q", "a", "zz", "b")) assign(k, 1, envir = e)
names(e)
e$a <- 2
names(e)
rm("zz", envir = e)
names(e)
#-- env3-order-size
e <- new.env(size = 5L)
for (k in c("q", "a", "zz", "b", "mm", "k1", "Ab")) assign(k, 1, envir = e)
names(e)
#-- env3-order-utf8
e <- new.env()
for (k in c("é", "ß", "ab", "日本", "øx", "z")) assign(k, 1, envir = e)
names(e)
#-- env3-order-global
for (k in c("zz", "q", "a", "b", "mm")) assign(k, 1)
names(as.list(globalenv()))
ls(sorted = FALSE)
#-- env3-order-function
f <- function(a, b) { x <- 1; y <- 2; names(as.list(environment())) }
f(1, 2)
#-- env3-eapply
env <- new.env(hash = FALSE)
env$a <- 1:10
env$beta <- exp(-3:3)
env$logic <- c(TRUE, FALSE, FALSE, TRUE)
eapply(env, mean)
unlist(eapply(env, mean, USE.NAMES = FALSE))
eapply(env, quantile, probs = 1:3/4)
#-- env3-eapply-values-first
e <- new.env(hash = FALSE)
e$a <- 1
e$b <- 2
eapply(e, function(x) { e$a <- 10; x })
e$a
e2 <- new.env()
delayedAssign("p", { cat("P\n"); 1 }, assign.env = e2)
e2$q <- 2
eapply(e2, function(x) { cat("call\n"); x })
#-- env3-eapply-not-env
eapply(list(1), mean)
#-- env3-list2env
e <- list2env(list(a = 1, b = "x", c = 3, zz = 4, q = 5))
ls(e)
names(e)
e$b
environmentName(parent.env(e))
e2 <- new.env()
r <- list2env(list(z = 1), envir = e2)
ls(e2)
ls(r)
#-- env3-list2env-unnamed
list2env(list(1, 2))
#-- env3-as-environment
as.environment(1)
as.environment(".GlobalEnv")
ee <- as.environment(list(a = "A", b = pi, ch = letters[1:8]))
ls(ee)
ee$b
environmentName(parent.env(ee))
exists("sum", envir = ee)
as.environment(globalenv())
#-- env3-environment-names
environment()
environmentName(globalenv())
environmentName(baseenv())
environmentName(emptyenv())
environmentName(new.env())
environmentName(1)
emptyenv()
baseenv()
.GlobalEnv
topenv()
is.environment(.GlobalEnv)
#-- env3-parent-env
e <- new.env()
environmentName(parent.env(e))
f <- function() parent.env(environment())
environmentName(f())
g <- function() { h <- function() parent.env(environment()); identical(h(), environment()) }
#-- env3-parent-env-not-env
parent.env(1)
#-- env3-parent-env-empty
parent.env(emptyenv())
#-- env3-parent-frame
parent.frame()
f <- function() parent.frame()
f()
h <- function() { x <- "h"; k() }
k <- function() get("x", envir = parent.frame())
h()
f2 <- function() parent.frame(2)
f2()
g <- function() { f3 <- function() parent.frame(); e <- f3(); exists("e", envir = e, inherits = FALSE) }
g()
#-- env3-parent-frame-bad
f <- function() parent.frame(-1)
f()
#-- env3-parent-frame-nan
f <- function() parent.frame(NaN)
f()
#-- env3-parent-frame-na
f <- function() parent.frame(NA)
f()
#-- env3-local
local({ z <- 4; z * 2 })
exists("z")
local({ x <- 1; return(x + 1); 99 })
f <- function() { local(return(1)); 2 }
f()
f <- function(n) local(n * 2)
f(4)
local(invisible(3))
local({ a <- 1; a <<- 5 })
a
e <- new.env()
local(y <- 3, envir = e)
e$y
exists("y")
counter <- local({ i <- 0; function() { i <<- i + 1; i } })
counter(); counter()
#-- env3-local-error
local(stop("boom"))
#-- env3-local-error-envir
e <- new.env()
local(stop("s"), envir = e)
#-- env3-local-missing-object
local(zz)
#-- env3-local-error-in-function-call
f <- function() stop("in f")
local(f())
#-- env3-local-error-builtin
local(sqrt("a"))
#-- env3-local-warning
local(as.integer("a")); 1
#-- env3-local-nested-error
local(local(stop("deep")))
#-- env3-local-in-function-error
f <- function() local(stop("s"))
f()
#-- env3-local-block-error
local({ x <- 1; x + zz })
#-- env3-delayed-assign
msg <- "old"
delayedAssign("x", msg)
msg <- "new!"
x
delayedAssign("y", { for (i in 1:3) cat("yippee!\n"); 10 })
y^2
y^2
r <- delayedAssign("q", 1)
print(r)
#-- env3-delayed-assign-env
ne <- new.env()
delayedAssign("p", { cat("go\n"); 3 }, assign.env = ne)
ne$p
ne$p
get("p", ne)
f <- function() { delayedAssign("w", 5); w }
f()
#-- env3-delayed-assign-error
delayedAssign("v", stop("no"))
1
v
#-- env3-delayed-assign-bad-env
delayedAssign("q", 1, eval.env = 2)
#-- env3-nargs
tst <- function(a, b = 3, ...) { nargs() }
tst()
tst(clicketyclack)
tst(c1, a2, rr3)
foo <- function(x, y, z, w) nargs()
foo()
foo(, , 3)
foo(z = 3)
nargs()
#-- env3-calls-line-long
abcdefghijk1 <- function() abcdefghijk2()
abcdefghijk2 <- function() abcdefghijk3()
abcdefghijk3 <- function() abcdefghijk4()
abcdefghijk4 <- function() abcdefghijk5()
abcdefghijk5 <- function() stop("x")
abcdefghijk1()
#-- env3-calls-line-short-names
f1 <- function() f2()
f2 <- function() f3()
f3 <- function() f4()
f4 <- function() f5()
f5 <- function() f6()
f6 <- function() f7()
f7 <- function() f8()
f8 <- function() f9()
f9 <- function() f10()
f10 <- function() f11()
f11 <- function() f12()
f12 <- function() stop("deep")
f1()
#-- env3-calls-line-boundary
aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa <- function() b2()
b2 <- function() stop("x")
aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa()
#-- env3-codex-as-list-sorted-forcing
e <- new.env(hash = FALSE)
delayedAssign("a", { cat("a\n"); 1 }, assign.env = e)
delayedAssign("z", { cat("z\n"); 2 }, assign.env = e)
names(as.list(e, sorted = TRUE))
#-- env3-codex-recall-local
local(Recall())
#-- env3-codex-assign-inherits-locked
assign("pi", 2, inherits = TRUE)
#-- env3-codex-ignored-arguments
assign("x", 1, pos = stop("unused"), envir = globalenv()); x
assign("y", 1, immediate = stop("unused")); y
get("x", pos = stop("unused"), envir = globalenv())
exists("x", where = stop("u"), envir = globalenv())
get0("x", pos = stop("u"), envir = globalenv())
#-- env3-codex-ls-unbound-name
ls(frobnicate, envir = globalenv())
#-- env3-codex-as-environment-minus-one
f <- function() { x <- 23; g() }
g <- function() as.environment(-1)$x
f()
#-- env3-codex-as-environment-minus-one-top
as.environment(-1)
#-- env3-codex-topenv-match
e <- list2env(list(x = 17))
topenv(new.env(parent = e), matchThisEnv = e)$x
environmentName(parent.env(baseenv()))
environmentName(topenv(new.env(parent = emptyenv())))
environmentName(topenv(new.env(parent = baseenv())))
#-- env3-codex-list2env-empty
list2env(list(x = 1), envir = emptyenv())
#-- env3-codex-as-list-empty
as.list(new.env())
#-- env3-codex-modes
x <- 3L
get("x", mode = "double")
exists("x", mode = "integer")
y <- NULL
get("y", mode = "NULL")
#-- env3-codex-typed-missing-formal
x <- 1
f <- function(x) get("x", mode = "numeric")
f()
g <- function(x) exists("x", mode = "numeric")
g()
#-- env3-codex-empty-index-assign
e <- new.env()
e[[""]] <- 2
#-- env3-codex-empty-index
e <- new.env()
e[[""]]
#-- env3-codex-na-index
e <- new.env()
e[[NA_character_]] <- 2
e[[NA_character_]]
ls(e)
#-- env3-codex-promise-visible
e <- new.env()
delayedAssign("a", invisible(3), assign.env = e)
get("a", e)
delayedAssign("b", invisible(4), assign.env = e)
e$b
#-- env3-codex-multibyte-calls
日日日日日日日日0 <- function() 日日日日日日日日1()
日日日日日日日日1 <- function() 日日日日日日日日2()
日日日日日日日日2 <- function() stop("x")
日日日日日日日日0()
#-- env3-codex-mget-bare-error
f <- function() mget("nothere")
f()
#-- env3-codex-get-promise-error
e <- new.env()
delayedAssign("a", stop("boom"), assign.env = e)
get("a", e)
#-- env3-codex-get0-promise-error
e <- new.env()
delayedAssign("a", stop("boom"), assign.env = e)
get0("a", e)
#-- env3-codex-mget-promise-error
e <- new.env()
delayedAssign("a", stop("boom"), assign.env = e)
mget("a", e)
#-- env3-codex-dollar-promise-error
e <- new.env()
delayedAssign("a", stop("boom"), assign.env = e)
e$a
#-- env3-codex-as-list-promise-error
e <- new.env()
delayedAssign("a", stop("boom"), assign.env = e)
as.list(e)
#-- env3-codex-eapply-promise-error
e <- new.env()
delayedAssign("a", stop("failed"), assign.env = e)
eapply(e, function(x) x)
#-- env3-codex2-break-in-argument
for (i in 1:2) { exists({break; "x"}); cat("ran") }
i
#-- env3-codex2-next-in-argument
for (i in 1:2) { exists({next; "x"}); cat("ran") }
i
#-- env3-codex2-invisible-argument
x <- 1
exists(invisible("x"))
ls(all.names = invisible(TRUE))
get(invisible("x"))
#-- env3-codex2-as-environment-in-promise
g <- function(z) z
f <- function() { x <- 11; g(as.environment(-1)$x) }
x <- 22
f()
#-- env3-codex2-topenv-empty-match
environmentName(topenv(emptyenv(), matchThisEnv = emptyenv()))
environmentName(topenv(new.env(parent = emptyenv()), matchThisEnv = emptyenv()))
#-- env3-codex2-recursive-argument
x <- 1
f <- function(n) if (n == 0) "x" else { exists(f(n - 1)); "x" }
f(180)
#-- env3-tests-ls-name-error
ls(stop("bad"), envir = globalenv())
#-- env3-tests-ls-name-promise-error
f <- function(x) ls(x, envir = globalenv())
f(nope)
#-- env3-tests-ls-name-break
for (i in 1:2) { ls({break; 1}, envir = globalenv()); cat("ran") }
i
#-- env3-tests-ls-name-side-effect
ls({cat("side\n"); 1})
