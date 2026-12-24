# Rill corpus: callCC() and its exit function.
# Each case runs in a fresh R session; its recorded output is test_11.out.json (run.py --regen).
# (No case has an error or a warning that R reports under a call of its own code: Rill refuses to report those.)
#-- values
callCC(function(k) 1); callCC(function(k) k(1)); callCC(function(k) { k(1); 2 }); callCC(function(k) repeat k(1))
callCC(function(k) k(NULL)); callCC(function(k) k(list(1, "a"))); callCC(f = function(k) k(c(a = 1, b = 2)))
f <- function(k) k(3); callCC(f); callCC(function(k) return(5)); callCC(function(k) return(k(2)))
callCC(function(k) is.function(k)); callCC(is.function); callCC(function(k) k(function(x) x + 1))(3)
#-- visibility
callCC(function(k) invisible(1))
callCC(function(k) k(invisible(1)))
callCC(function(k) invisible(k(3)))
callCC(function(k) { x <- 5 })
callCC(function(k) k(y <- 3))
#-- from-nested-functions
callCC(function(k) { h <- function(x) { if (x > 2) k(x); h(x + 1) }; h(0) })
callCC(function(k) { h <- function(cont) cont("passed"); h(k); "no" })
callCC(function(k) { h <- function(x) { cat("in\n"); x }; h(k(5)); 6 })
callCC(function(k) { h <- function(a) "unused"; h(k("a")) })
callCC(function(k) { h <- function(a, b) { b; a }; h(k("a"), k("b")) })
callCC(function(k) { local({ k(3); 4 }); 5 })
f <- function(n) callCC(function(k) if (n == 0) k("end") else f(n - 1)); f(50)
#-- from-the-apply-functions
callCC(function(k) sapply(1:5, function(i) if (i == 3) k(i) else i))
callCC(function(k) { lapply(1:5, function(i) if (i == 3) k(i) else i); 99 })
callCC(function(k) sapply(1:3, k)); callCC(function(k) Map(function(a, b) if (b == 3) k("m") else TRUE, 1:3, 1:3))
callCC(function(k) vapply(1:3, function(b) if (b == 3) k("v") else TRUE, TRUE))
callCC(function(k) Reduce(function(a, b) if (b == 3) k(a) else a + b, 1:5))
callCC(function(k) Filter(function(b) if (b == 3) k("f") else TRUE, 1:5))
callCC(function(k) apply(matrix(1:4, 2), 1, function(r) k(sum(r)))); callCC(function(k) do.call("k", list(4)))
sapply(1:4, function(n) callCC(function(k) { if (n %% 2 == 0) k("even"); "odd" }))
#-- from-expressions
callCC(function(k) c(1, k(2), stop("no"))); callCC(function(k) { y <- k(1) + 2; 9 }); callCC(function(k) if (k(TRUE)) 1 else 2)
callCC(function(k) { while (k(4)) 1 }); callCC(function(k) { for (i in k(4)) 1 }); callCC(function(k) switch("a", a = k(1), b = 2))
callCC(function(k) { x <- 1:3; x[k(4)] }); callCC(function(k) { x <- 1:3; x[2] <- k(4); x }); callCC(function(k) FALSE && k(2))
callCC(function(k) { while (TRUE) { for (j in 1:5) if (j == 4) k(j) } })
callCC(function(k) paste("a", k("b"))); callCC(function(k) colSums(k(1))); callCC(function(k) identity(k(1)))
#-- nested-callcc
callCC(function(out) { callCC(function(inn) { out("o") }); "never" })
callCC(function(out) { r <- callCC(function(inn) { inn("i"); "x" }); paste0(r, "!") })
#-- exit-expressions
callCC(function(k) { on.exit(cat("bye\n")); k(7); 8 })
callCC(function(k) { h <- function() { on.exit(cat("h\n")); k(7) }; h2 <- function() { on.exit(cat("h2\n")); h() }; h2() })
callCC(function(k) { h <- function(z) { on.exit(cat("h\n")); rowSums(z) }; h(k(1)); 2 })
callCC(function(k) sapply(1:3, function(i) { on.exit(cat("i", i, "\n")); if (i == 2) k(i); i }))
h <- function() { on.exit(cat("h\n")); callCC(function(k) k(1)) }; h()
callCC(function(k) { f <- function() { on.exit({ on.exit(cat("n\n")); cat("a\n") }); k(1) }; f() })
#-- exit-expressions-that-jump
callCC(function(k) { on.exit(k(9)); 1 })
callCC(function(k) { h <- function() { on.exit(return(3)); k(1) }; h() + 1 })
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
g(callCC(function(k) { h <- function() { on.exit(stop("late")); k(1) }; h() }))
#-- trycatch
callCC(function(k) { tryCatch(k(1), error = function(e) 2); 3 })
callCC(function(k) { try(k(1)); 3 })
callCC(function(k) { tryCatch(stop("x"), error = function(e) k(4)); 3 })
callCC(function(k) { tryCatch(k(1), error = function(e) 2, finally = cat("fin\n")); 3 })
callCC(function(k) { tryCatch({ tryCatch(k(1), finally = cat("in\n")) }, finally = cat("out\n")); 9 })
callCC(function(k) { for (i in 1:3) tryCatch(if (i == 2) k(i), finally = cat("it", i, "\n")) })
callCC(function(k) { repeat { tryCatch(k("x"), finally = break) }; "after" })
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
g(callCC(function(k) stop("boom")))
#-- called-twice
callCC(function(k) { on.exit(k(9)); k(1) })
callCC(function(k) tryCatch(k(1), finally = k(2)))
#-- called-after-it-returned
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
kk <- callCC(function(k) k); class(kk); g(kk(1)); g(kk(1))
h <- function(k) { kk <<- k; 0 }; callCC(h); callCC(function(j) { print(g(kk(5))); "still here" })
#-- other-functions-warnings
callCC(function(k) { log(-1); h <- function() { warning("w1"); 3 }; h(); k(1) })
callCC(function(k) { suppressWarnings(k(1)); 2 }); as.integer("z")
