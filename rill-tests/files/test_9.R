# readLines() and writeLines(): lengths, flags, the order of arguments, connections that can't be written to.

#-- readlines-n-1
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
new <- function() textConnection(c("a", "b", "c"))
q(readLines(new(), n = "2")); q(readLines(new(), n = "x")); q(readLines(new(), n = integer(0)))
q(readLines(new(), n = NULL))

#-- readlines-n-2
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
new <- function() textConnection(c("a", "b", "c"))
q(readLines(new(), n = NA_integer_)); q(readLines(new(), n = NA_real_)); q(readLines(new(), n = NaN))
q(readLines(new(), n = -Inf))

#-- readlines-n-3
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
new <- function() textConnection(c("a", "b", "c"))
q(readLines(new(), n = c(1, 3))); q(readLines(new(), n = -1.5)); q(readLines(new(), n = -0.5))
q(readLines(new(), n = 1.9)); q(readLines(new(), n = 0.9))

#-- readlines-n-4
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
new <- function() textConnection(c("a", "b", "c"))
q(readLines(new(), n = NA_character_)); q(readLines(new(), n = list(1))); q(readLines(new(), n = 1+0i))

#-- readlines-n-5
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
new <- function() textConnection(c("a", "b", "c"))
q(readLines(new(), n = factor("2"))); q(readLines(new(), n = 2L))

#-- readlines-flags-1
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
new <- function() textConnection(c("a", "b", "c"))
q(readLines(new(), ok = NA)); q(readLines(new(), warn = NA)); q(readLines(new(), ok = NA, warn = NA))
q(readLines(new(), ok = NULL)); q(readLines(new(), ok = logical(0)))

#-- readlines-flags-2
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
new <- function() textConnection(c("a", "b", "c"))
q(readLines(new(), 5, ok = "FALSE")); q(readLines(new(), 5, ok = "F")); q(readLines(new(), 5, ok = "maybe"))
q(readLines(new(), 5, ok = "true")); q(readLines(new(), 5, ok = 0)); q(readLines(new(), 5, ok = 2))

#-- readlines-flags-3
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
new <- function() textConnection(c("a", "b", "c"))
q(readLines(new(), 5, ok = c(TRUE, FALSE))); q(readLines(new(), 5, ok = c(FALSE, TRUE)))
q(readLines(new(), 5, ok = c(TRUE, NA))); q(readLines(new(), warn = c(TRUE, NA)))
q(readLines(new(), warn = NULL)); q(readLines(new(), warn = "maybe"))

#-- readlines-flags-4
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
new <- function() textConnection(c("a", "b", "c"))
q(readLines(new(), ok = FALSE)); q(readLines(new(), 3, ok = FALSE)); q(readLines(new(), 0, ok = FALSE))
q(readLines(new(), 2, ok = FALSE))

#-- readlines-flags-5
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
new <- function() textConnection(c("a", "b", "c"))
k <- new(); q(readLines(k, 5, ok = FALSE)); q(readLines(k)); k <- new(); q(readLines(k, ok = FALSE))
q(readLines(k)); k <- new(); q(readLines(k, 1, ok = NA)); q(readLines(k))

#-- readlines-flags-6
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
new <- function() textConnection(c("a", "b", "c"))
q(readLines(new(), NA, ok = NA)); q(readLines(new(), "x", ok = NA)); q(readLines(new(), Inf, warn = NA))
q(readLines(5, NA))

#-- readlines-order-1
p <- tempfile(); writeLines("a", p); k <- textConnection("a"); close(k)
L <- function(n, v) { cat(n, ""); v }
q <- function(e) { tryCatch({ e; cat("done\n") }, error = function(e, ...) cat("ERR", conditionMessage(e), "\n")) }
q(readLines(encoding = L("enc", "unknown"), warn = L("warn", TRUE), ok = L("ok", TRUE),
  n = L("n", 1), con = L("con", p)))

#-- readlines-order-2
p <- tempfile(); writeLines("a", p); k <- textConnection("a"); close(k)
L <- function(n, v) { cat(n, ""); v }
q <- function(e) { tryCatch({ e; cat("done\n") }, error = function(e, ...) cat("ERR", conditionMessage(e), "\n")) }
q(readLines(encoding = L("enc", "unknown"), warn = L("warn", TRUE), ok = L("ok", TRUE),
  n = L("n", NA_real_), con = L("con", p)))

#-- readlines-order-3
p <- tempfile(); writeLines("a", p); k <- textConnection("a"); close(k)
L <- function(n, v) { cat(n, ""); v }
q <- function(e) { tryCatch({ e; cat("done\n") }, error = function(e, ...) cat("ERR", conditionMessage(e), "\n")) }
q(readLines(encoding = L("enc", "unknown"), warn = L("warn", TRUE), ok = L("ok", NA),
  n = L("n", 1), con = L("con", p)))

#-- readlines-order-4
p <- tempfile(); writeLines("a", p); k <- textConnection("a"); close(k)
L <- function(n, v) { cat(n, ""); v }
q <- function(e) { tryCatch({ e; cat("done\n") }, error = function(e, ...) cat("ERR", conditionMessage(e), "\n")) }
q(readLines(encoding = L("enc", "unknown"), warn = L("warn", TRUE), ok = L("ok", TRUE),
  n = L("n", 1), con = L("con", 5)))

#-- readlines-order-5
p <- tempfile(); writeLines("a", p); k <- textConnection("a"); close(k)
L <- function(n, v) { cat(n, ""); v }
q <- function(e) { tryCatch({ e; cat("done\n") }, error = function(e, ...) cat("ERR", conditionMessage(e), "\n")) }
q(readLines(encoding = L("enc", "unknown"), warn = L("warn", TRUE), ok = L("ok", TRUE),
  n = L("n", 1), con = L("con", k)))

#-- writes-text-1
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
q(writeLines(NULL)); q(writeLines(list("a"))); q(writeLines(factor("a"))); q(writeLines(NA))
q(writeLines(NA_character_)); q(writeLines(quote(a)))

#-- writes-text-2
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
q(writeLines(c("a", "b"), sep = "|")); q(writeLines(character(0), sep = "|")); q(writeLines(c(x = "a")))
writeLines("vis"); q(writeLines())

#-- writes-con-1
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
k <- textConnection("a"); q(writeLines("x", k)); q(cat("x", file = k)); close(k); q(writeLines("x", k))
q(cat("x", file = k))

#-- writes-con-2
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
r <- function() print(readLines(p, warn = FALSE))
p <- tempfile()
writeLines("old", p); f <- file(p, "r"); q(writeLines("x", f)); q(cat("x", file = f)); close(f); r()

#-- writes-con-3
r <- function() print(readLines(p, warn = FALSE))
p <- tempfile()
f <- file(p); cat("1\n", file = f); r(); cat("2\n", file = f, append = TRUE); r(); writeLines("3", f); r()
close(f)

#-- writes-con-4
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
r <- function() print(readLines(p, warn = FALSE))
p <- tempfile()
writeLines("b", p); f <- file(p); x <- readLines(f)
q(cat("c\n", file = f)); r(); q(writeLines("w", f)); r(); q(cat("d\n", file = f)); r()
close(f)

#-- writes-con-5
r <- function() print(readLines(p, warn = FALSE))
p <- tempfile()
cat("a\n", file = p); cat("b\n", file = p, append = TRUE); r(); writeLines("z", p); r()

#-- writes-con-6
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
f <- file("/nonexist/x"); q(writeLines("a", f)); q(cat("a", file = f)); close(f)

#-- writes-con-7
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
r <- function() print(readLines(p, warn = FALSE))
p <- tempfile()
f <- file(p, "w"); writeLines("1", f); q(writeLines(c("2", "3"), f, sep = "")); close(f); r()
q(writeLines("x", 1)); q(writeLines("x", NULL)); q(writeLines("x", TRUE))

#-- writes-con-8
q <- function(e) tryCatch(print(e), error = function(e, ...) cat("ERR", conditionMessage(e), "\n"))
p <- tempfile()
q(cat("x\n", file = stdout())); q(writeLines("\u00e9\u65e5", p))
