# Rill corpus: exit expressions: sys.on.exit(), and what on.exit() registers while they run or a jump leaves.
# Each case runs in a fresh R session; its recorded output is test_8.out.json (run.py --regen).
#-- none
sys.on.exit()
f <- function() sys.on.exit(); f()
f <- function() { on.exit(cat("a\n")); on.exit(); sys.on.exit() }; f()
f <- function() { on.exit(NULL); sys.on.exit() }; f()
#-- one
f <- function() { on.exit(cat("a\n")); sys.on.exit() }; f()
f <- function() { on.exit(cat("a\n")); on.exit(cat("b\n")); sys.on.exit() }; f()
f <- function() { on.exit(cat("a\n"), add = TRUE); print(sys.on.exit()); invisible(3) }; f()
f <- function() { on.exit(x <- 1); x <- sys.on.exit(); class(x) }; f()
f <- function() { on.exit(5); sys.on.exit() }; f()
f <- function() { on.exit(y); sys.on.exit() }; y <- 3; f()
f <- function(...) { on.exit(cat(...)); sys.on.exit() }; f("u\n")
#-- several
f <- function() { on.exit(cat("a\n")); on.exit(cat("b\n"), add = TRUE); sys.on.exit() }; f()
f <- function() { on.exit(cat("a\n")); on.exit(cat("b\n"), add = TRUE, after = FALSE); sys.on.exit() }; f()
f <- function() { on.exit(cat("a\n")); on.exit(cat("b\n"), TRUE, FALSE); on.exit(cat("c\n"), TRUE); sys.on.exit() }; f()
f <- function() { on.exit(cat("a\n")); on.exit(cat("b\n"), TRUE); x <- sys.on.exit(); print(class(x)); print(length(x)); x[[3]] }; f()
#-- blocks
f <- function() { on.exit({cat("a\n"); cat("b\n")}); x <- sys.on.exit(); print(length(x)); x }; f()
f <- function() { on.exit({cat("a\n"); cat("b\n")}); on.exit(cat("c\n"), add = TRUE); sys.on.exit() }; f()
f <- function() { on.exit(cat("a\n")); on.exit({cat("b\n"); cat("c\n")}, add = TRUE); sys.on.exit() }; f()
#-- null-expressions
f <- function() { on.exit(cat("a\n")); on.exit(NULL, add = TRUE); sys.on.exit() }; f()
f <- function() { on.exit(cat("a\n")); on.exit(NULL, add = TRUE, after = FALSE); sys.on.exit() }; f()
f <- function() { on.exit(cat("a\n")); on.exit(add = TRUE); sys.on.exit() }; f()
f <- function() { on.exit(NULL); on.exit(cat("a\n"), add = TRUE); sys.on.exit() }; f()
f <- function() { on.exit(cat("a\n")); on.exit(NULL); sys.on.exit() }; f()
#-- whose
f <- function() { on.exit(cat("a\n")); h <- function() sys.on.exit(); h() }; f()
f <- function() { on.exit(cat("a\n")); h <- function(x) x; h(sys.on.exit()) }; f()
f <- function(x = sys.on.exit()) { on.exit(cat("a\n")); x }; f()
f <- function() { on.exit(cat("a\n")); local(sys.on.exit()) }; f()
f <- function() { on.exit(cat("a\n")); sapply(1:2, function(i) is.null(sys.on.exit())) }; f()
f <- function() { on.exit(cat("a\n")); do.call("sys.on.exit", list()) }; f()
f <- function(n) { on.exit(cat(n, "\n")); if (n > 0) f(n - 1); sys.on.exit() }; f(1)
#-- while-exits-run
f <- function() { on.exit(print(sys.on.exit())); on.exit(cat("z\n"), add = TRUE); on.exit(cat("y\n"), add = TRUE); 3 }; f()
f <- function() { on.exit(cat("a\n")); on.exit(print(sys.on.exit()), add = TRUE); 1 }; f()
f <- function() { on.exit({ on.exit(cat("n\n"), add = TRUE); print(sys.on.exit()) }); on.exit(cat("b\n"), add = TRUE); 1 }; f()
#-- argument
f <- function() { on.exit(cat("a\n")); sys.on.exit(2) }; f()
#-- null-added-first
f <- function() { on.exit(NULL, add = TRUE); on.exit(cat("a\n"), add = TRUE); sys.on.exit() }; f()
f <- function() { on.exit(NULL, add = TRUE); on.exit(NULL, add = TRUE); sys.on.exit() }; f()
f <- function() { on.exit(add = TRUE); on.exit(cat("a\n"), add = TRUE, after = FALSE); sys.on.exit() }; f()
f <- function() { on.exit(NULL, add = TRUE); sys.on.exit() }; f()
f <- function() { on.exit(NULL, add = TRUE); on.exit(NULL); on.exit(cat("a\n"), add = TRUE); sys.on.exit() }; f()
