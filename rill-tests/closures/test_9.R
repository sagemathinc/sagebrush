# Rill corpus: exit expressions as an error, a return() or a break leaves functions.
# Each case runs in a fresh R session; its recorded output is test_9.out.json (run.py --regen).
#-- return-through-a-builtin
f <- function() { on.exit(cat("x\n")); colSums(return(1)); 2 }; f()
f <- function() { on.exit(cat("a\n")); h <- function(z) { on.exit(cat("h\n")); z }; colSums(h(return(1))); 2 }; f()
f <- function() { h2 <- function(z) { on.exit(cat("h2\n")); z }; h <- function(z) { on.exit(cat("h\n")); z }; colSums(h(rowSums(h2(return(1))))); 2 }; f()
f <- function() { h <- function(z) { on.exit(cat("h\n")); z }; attach(h(return(1))); 2 }; f()
#-- return-from-an-exit-in-a-builtin
f <- function() { h <- function(z) { on.exit(return(matrix(1:4, 2))); z }; colSums(h(return(1))) }; f()
#-- error-from-an-exit-in-a-builtin
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
f <- function() { h <- function(z) { on.exit(stop("q")); z }; colSums(h(return(1))) }; g(f())
#-- break-through-a-builtin
f <- function() { for (i in 1:2) { h <- function(z) { on.exit(cat("h\n")); z }; colSums(h(break)) }; i }; f()
f <- function() { for (i in 1:2) { h <- function(z) { on.exit(cat("h\n")); z }; colSums(h(next)) }; i }; f()
for (i in 1:3) { h <- function(z) { on.exit(cat("h\n")); z }; colSums(h(if (i == 2) break else matrix(1:4, 2))) }; i
#-- registered-while-an-error-leaves
g <- function(e) tryCatch(e, error = function(e) conditionMessage(e))
f <- function() { on.exit({ on.exit(cat("n\n"), add = TRUE); cat("a\n") }); stop("e") }; g(f())
f <- function() { on.exit({ on.exit(cat("n\n")); on.exit(cat("n2\n"), add = TRUE); cat("a\n") }); stop("e") }; g(f())
f <- function() { on.exit({ on.exit({ on.exit(cat("m\n")); cat("n\n") }); cat("a\n") }); stop("e") }; g(f())
f <- function() { on.exit({ on.exit(cat("n\n")); cat("a\n") }); on.exit(cat("b\n"), add = TRUE); stop("e") }; g(f())
f <- function() { on.exit(cat("a\n")); on.exit({ on.exit(cat("n\n")); cat("b\n") }, add = TRUE); stop("e") }; g(f())
for (i in 1:2) { f <- function(x) { on.exit({ on.exit(cat("n\n")); cat("a\n") }); x }; f(break) }
#-- registered-while-a-value-leaves
f <- function() { on.exit({ on.exit(cat("n\n"), add = TRUE); cat("a\n") }); 1 }; f()
f <- function() { on.exit({ on.exit(cat("n\n"), add = TRUE); cat("a\n") }); h <- function(x) x; h(return(1)); 2 }; f()
#-- error-left-by-return
f <- function() { on.exit(return(4)); stop("z") }
f()
h <- function() { x <- f(); x + 1 }
h()
try(f())
#-- error-left-by-return-with-a-warning
f <- function() { on.exit(return(4)); warning("ww"); stop("z") }
f()
cat("next\n")
#-- error-left-by-break
for (i in 1:2) { f <- function(x) { on.exit(x); stop("z") }; f(break) }; cat("after", i, "\n")
#-- error-left-by-an-error
f <- function() { on.exit({ cat("x\n"); stop("b") }); stop("a") }
f()
#-- error-left-by-return-in-colsums
f <- function() { on.exit(return(matrix(1:4, 2))); stop("e") }
try(colSums(f()))
h <- function() rowSums(f()); try(h())
#-- error-in-colsums
f <- function() stop("e")
h <- function() colSums(f())
try(h())
