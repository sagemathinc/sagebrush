# Rill corpus: `[`'s drop = argument on vectors and factors. drop = is never a subscript: on a plain vector it
# changes nothing, and on a factor drop = TRUE keeps only the levels the selected elements use, in level order.
#-- drop-factor-positions
ff <- factor(c("a", "b", "c"))
ff[1:2, drop = TRUE]
ff[1:2, drop = FALSE]
#-- drop-factor-empty-subscript
ff <- factor(c("a", "b", "c"))
ff[, drop = TRUE]
ff[, drop = FALSE]
ff[drop = TRUE]
#-- drop-factor-negative-logical
ff <- factor(c("a", "b", "c"))
ff[-1, drop = TRUE]
ff[c(TRUE, FALSE, TRUE), drop = TRUE]
levels(ff[3, drop = TRUE])
#-- drop-factor-na-and-order
ff <- factor(c("b", "a", "b", NA))
ff[c(1, 3, 4), drop = TRUE]
ff[drop = TRUE, 2:3]
#-- drop-factor-ordered
ff <- factor(c("lo", "hi", "lo"), levels = c("lo", "mid", "hi"), ordered = TRUE)
ff[, drop = TRUE]
ff[c(1, 3), drop = TRUE]
#-- drop-factor-names
ff <- factor(c(x = "a", y = "b", z = "c"))
ff[2:3, drop = TRUE]
ff[drop = TRUE]
#-- drop-factor-chained
ff <- factor(c("a", "b", "c", "d"))
nlevels(ff[, drop = TRUE][2:3, drop = TRUE])
#-- drop-vector-ignored
x <- c(10, 20, 30)
x[, drop = TRUE]
x[2, drop = TRUE]
x[2, drop = FALSE]
y <- c(a = 1, b = 2)
y[, drop = FALSE]
letters[1:4][-2, drop = TRUE]
#-- drop-list
l <- list(1, "a")
l[2, drop = TRUE]
#-- drop-missing-and-numbers
f <- factor("b", levels = c("a", "b"))
f[drop = ]
c(10, 20)[drop = ]
c(20)[drop = 1]
g <- factor(c("a", "b"))
g[2, drop = 1]
g[2, drop = 0]
g[2, drop = 0.5]
list(10, 20)[2, drop = 1]
g[drop = c(flag = TRUE)]
g[2, drop = c(flag = TRUE)]
#-- drop-second-is-a-subscript
tryCatch(c(10, 20)[2, drop = FALSE, drop = TRUE], error = function(e) conditionMessage(e))
c(10, 20)[drop = FALSE, drop = TRUE]
99L
#-- drop-malformed-factor
x <- factor("a")
y <- ordered("b")
z <- x + y
tryCatch(nlevels(z[, drop = TRUE]), error = function(e) conditionMessage(e))
99L
#-- drop-float-backed-factor
x <- factor("b", levels = c("a", "b"))
y <- ordered("a", levels = c("a", "b"))
z <- x / y
tryCatch(nlevels(z[, drop = TRUE]), error = function(e) conditionMessage(e))
tryCatch(z[1], error = function(e) conditionMessage(e))
tryCatch(z[], error = function(e) conditionMessage(e))
u <- factor("c", levels = c("a", "b", "c")) / ordered("b", levels = c("a", "b", "c"))
tryCatch(u[, drop = TRUE], error = function(e) conditionMessage(e))
99L
#-- drop-factor-condition-values
f <- factor(c("a", "b"))
f[2, drop = "TRUE"]
f[2, drop = 1i]
f[2, drop = matrix(TRUE, 1)]
f[2, drop = factor("yes")]
f[2, drop = 0i]
f[2, drop = "F"]
f[i = 2]
#-- drop-factor-condition-errors-caught
f <- factor(c("a", "b"))
tryCatch(f[2, drop = NA], error = function(e) conditionMessage(e))
tryCatch(f[2, drop = c(TRUE, FALSE)], error = function(e) conditionMessage(e))
tryCatch(f[2, drop = logical(0)], error = function(e) conditionMessage(e))
tryCatch(f[2, drop = "yes"], error = function(e) conditionMessage(e))
tryCatch(f[drop = FALSE, drop = FALSE], error = function(e) conditionMessage(e))
99L
#-- drop-factor-error-na
f <- factor(c("a", "b"))
f[2, drop = NA]
#-- drop-factor-error-duplicate
f <- factor(c("a", "b"))
f[2, drop = TRUE, drop = FALSE]
#-- drop-factor-error-negative-first
f <- factor(c("a", "b"))
f[c(-1, 2), drop = NA]
#-- drop-factor-error-extra-subscript
f <- factor(c("a", "b", "c"))
f[1:2, ]
#-- drop-factor-error-invalid-object
z <- factor("a") / ordered("b")
z[1]
#-- drop-factor-error-malformed
z <- factor("a") + ordered("b")
z[, drop = TRUE]
#-- drop-factor-duplicate-unforced-error
f <- factor(c("a", "b"))
tryCatch(f[drop = stop("drop"), drop = FALSE], error = function(e) conditionMessage(e))
#-- drop-factor-duplicate-unforced-effect
f <- factor("a")
touched <- 0L
invisible(tryCatch(f[drop = {touched <<- 1L; FALSE}, drop = FALSE], error = function(e) conditionMessage(e)))
touched
