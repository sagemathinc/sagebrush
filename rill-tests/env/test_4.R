# Rill corpus: the search path (the best-80% plan's R item 1, part 2): attach() and detach() of data frames, lists
# and environments, search(), find(), pos.to.env(), ls() and exists() of a position, <<- into an attached database,
# and the report of masked names.  Each case runs in a fresh R session; its recorded output is test_4.out.json
# (run.py --regen).
#-- env4-attach-women
summary(women$height)
attach(women)
summary(height)
height <- height*2.54
find("height")
summary(height)
rm(height)
summary(height)
height <<- height*25.4
find("height")
summary(height)
detach("women")
summary(women$height)
#-- env4-attach-list
x <- attach(list(a = 1, b = 2))
search()
a
environmentName(x)
ls(2)
exists("a", 2, inherits = FALSE)
exists("sum", 2)
exists("sum", 2, inherits = FALSE)
detach()
search()
#-- env4-attach-name
attach(women, name = "w2")
search()
detach("w2")
search()
#-- env4-detach-forms
attach(women); detach(women); search()
attach(women); detach(2); search()
attach(women); detach("women", character.only = TRUE); search()
attach(women); detach(pos = 2); search()
#-- env4-attach-environment
e <- new.env()
e$q <- 5
attach(e)
q
search()
e$q <- 6
q
#-- env4-attach-copies
d <- data.frame(u = 1:3)
attach(d)
d$u <- 0L
u
u[1] <- 9L
u
find("u")
#-- env4-masked-by-global
height <- 1
attach(women)
height
#-- env4-masked-twice
attach(women)
attach(women)
search()
#-- env4-masked-from-others
attach(list(a = 1))
attach(list(b = 2))
attach(list(a = 3, b = 4))
#-- env4-masked-sorted
attach(list(zeta = 1, alpha = 2, Mid = 3))
attach(list(zeta = 1, alpha = 2, Mid = 3))
#-- env4-masked-wrapped
L <- list(variable_name_1 = 1, variable_name_10 = 2, variable_name_11 = 3, variable_name_12 = 4,
          variable_name_13 = 5, variable_name_14 = 6, variable_name_15 = 7, variable_name_2 = 8)
attach(L, name = "A")
attach(L, name = "B")
#-- env4-masked-boundary
attach(list(aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa = 1, bb = 2, c = 3), name = "A")
attach(list(aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa = 1, bb = 2, c = 3), name = "B")
attach(list(aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa = 1, bb = 2, c = 3), name = "C")
attach(list(aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa = 1, bb = 2, c = 3), name = "D")
#-- env4-masked-quiet
attach(list(a = 1), warn.conflicts = FALSE)
a <- 2
attach(list(a = 1), warn.conflicts = FALSE)
a
#-- env4-masked-not-packages
attach(data.frame(sd = 1, mean = 2, c = 3))
sd
c
#-- env4-masked-in-function
zz <- 1
f <- function() attach(list(zz = 2))
f()
#-- env4-attach-then-function
attach(mtcars)
f <- function() mpg[1:3]
f()
detach(mtcars)
#-- env4-attach-factor-detach
attach(airquality)
Month <- factor(Month, labels = month.abb[5:9])
levels(Month)
detach()
exists("Month")
#-- env4-superassign-in-function
attach(list(k = 1))
f <- function() k <<- 5
f()
k
find("k")
#-- env4-pos-to-env
pos.to.env(1)
pos.to.env(length(search()))
attach(list(a = 1), name = "L")
environmentName(pos.to.env(2))
#-- env4-attach-bad
attach(1)
#-- env4-detach-bad-name
detach("nope")
#-- env4-detach-bad-pos
detach(pos = 20)
#-- env4-find
attach(women)
find("height")
find("weight", mode = "numeric")
find("weight", mode = "function")
find("nope")
#-- env4-pos-to-env-minus-one
f <- function() { x <- 23; g() }
g <- function() pos.to.env(-1)$x
f()
#-- env4-pos-to-env-minus-one-top
pos.to.env(-1)
#-- env4-detach-pos-inf
detach(pos = Inf)
#-- env4-detach-pos-nan
detach(pos = NaN)
#-- env4-detach-inf-name
detach(Inf)
#-- env4-mode-skips-database
attach(list(x = function() 2), name = "A", warn.conflicts = FALSE)
attach(list(x = 1), name = "B", warn.conflicts = FALSE)
get("x", mode = "function")()
exists("x", mode = "function")
get("x")
#-- env4-break-in-attach-argument
for (i in 1:2) { attach({break; list(a = 1)}); cat("ran") }
i
search()[2]
#-- env4-codex-detach-pos-after-forcing
attach(list(x = 1), name = "old")
detach(pos = { attach(list(y = 2), name = "new"); 2 })
search()[2]
#-- env4-codex-detach-pos-after-inner-detach
attach(list(x = 1), name = "old")
detach(pos = { detach(); attach(list(y = 2), name = "new"); 2 })
search()[2]
#-- env4-codex-assign-inherits-attached
attach(list(k = 1))
assign("k", 7, inherits = TRUE)
get("k", pos = 2)
exists("k", inherits = FALSE)
#-- env4-codex-assign-inherits-from-database
attach(list(k = 1), name = "A")
attach(list(j = 1), name = "B")
assign("k", 7, pos = 2, inherits = TRUE)
get("k", pos = 3)
exists("k", envir = pos.to.env(2), inherits = FALSE)
#-- env4-codex-attach-symbol-name
`a b` <- list(qq = 1)
attach(`a b`)
search()[2]
#-- env4-codex-attach-forcing-order
attach({ cat("what\n"); list(zz = 1) }, pos = { cat("pos\n"); 2 }, name = { cat("name\n"); "n1" },
       warn.conflicts = { cat("warn\n"); FALSE })
attach(list(x = 1), name = "db", warn.conflicts = { print(search()[2]); FALSE })
#-- env4-codex-conflicts-ok
x <- 0
attach(list(x = 1, .conflicts.OK = TRUE))
ls(2, all.names = TRUE)
#-- env4-codex-conflicts-same-kind
attach(list(k = function() 1), name = "A")
attach(list(k = 2), name = "B")
f <- function() 1
attach(list(f = 2))
#-- env4-codex-conflicts-globalenv-pos
k <- 0
attach(list(k = 1), name = ".GlobalEnv")
#-- env4-codex-conflicts-wrap-spaces
options(width = 24)
attach(list(abcdefghij = 1, "klmnop qrstuv wxyz" = 2), name = "P")
attach(list(abcdefghij = 1, "klmnop qrstuv wxyz" = 2), name = "Q")
#-- env4-codex-detach-call-name
attach(list(a = 1), name = "db")
detach(paste0("d", "b"))
#-- env4-codex-detach-globalenv-name
attach(list(a = 1), name = ".GlobalEnv")
detach(".GlobalEnv")
#-- env4-codex-detach-character-only
attach(list(a = 1), name = "db")
x <- "db"
detach(x, character.only = TRUE)
search()[2]
#-- env4-codex2-typed-lookup-promise-removes-itself
e <- attach(list(x = 1))
delayedAssign("k", { rm(k, envir = e); 42 }, assign.env = e)
get("k", mode = "numeric")
exists("k")
#-- env4-codex2-typed-lookup-promise-replaces-itself
e <- attach(list(x = 1))
delayedAssign("k", { assign("k", "new", envir = e); 42 }, assign.env = e)
get("k", mode = "numeric")
get("k")
#-- env4-codex3-assign-inherits-from-database-locked
pi <- 1
attach(list(x = 1), name = "db")
tryCatch(assign("pi", 2, pos = 2, inherits = TRUE), error = function(e) cat(conditionMessage(e), "\n", sep = ""))
pi
