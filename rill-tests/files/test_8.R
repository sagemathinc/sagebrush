# scan() and readLines(): separators of length 0, warnings a handler takes, long lines and fields, many columns (R 4.5.3).
#-- scan-empty-sep-not-character
g <- function(sep) {
  f <- textConnection("1 2")
  print(tryCatch(scan(f, sep = sep, quiet = TRUE), error = function(e, ...) conditionMessage(e)))
  print(readLines(f))
  close(f)
}
g(integer()); g(numeric()); g(logical()); g(list())
#-- scan-empty-sep-taken
g <- function(sep) {
  f <- textConnection("1 2")
  print(scan(f, sep = sep, quiet = TRUE))
  print(readLines(f))
  close(f)
}
g(character()); g(NULL); g("")
#-- scan-empty-sep-text-and-file
e <- function(x) tryCatch(x, error = function(e, ...) conditionMessage(e))
p <- tempfile(); cat("3 4\n", file = p)
e(scan(text = "1 2", sep = integer(), quiet = TRUE)); e(scan(p, sep = logical(), quiet = TRUE)); e(scan(text = "1 2", sep = numeric(), what = NULL))
#-- readlines-caught-warning
p <- tempfile()
for (n in c(-1, 1, 5)) for (first in 0:1) {
  cat("one two", file = p); f <- file(p, "r")
  if (first) print(scan(f, "", n = 1, quiet = TRUE))
  print(tryCatch(readLines(f, n), warning = function(w, ...) "caught"))
  print(readLines(f, warn = FALSE)); close(f)
}
#-- readlines-caught-last-of-several
p <- tempfile(); cat("a\nb c", file = p); f <- file(p, "r")
tryCatch(readLines(f, 1), warning = function(w, ...) "caught")
tryCatch(readLines(f, 5, ok = FALSE), warning = function(w, ...) "caught", error = function(e, ...) "error")
cat("d\n", file = p, append = TRUE); readLines(f); close(f)
#-- readlines-caught-not-open
p <- tempfile(); cat("one two", file = p); f <- file(p)
for (i in 1:2) print(tryCatch(readLines(f), warning = function(w, ...) "caught"))
readLines(f, warn = FALSE); close(f)
#-- scan-caught-warnings-after-reading
g <- function(t, what, ...) {
  p <- tempfile(); cat(t, file = p); f <- file(p, "r")
  print(tryCatch(scan(f, what, quiet = TRUE, ...), warning = function(w, ...) conditionMessage(w)))
  print(readLines(f, warn = FALSE)); close(f)
}
g("a 'b\nc", ""); g("a,'b\nc", "", sep = ","); g("a b c d", list("", "", "")); g("a b\nc", list("", "", ""), nmax = 1); g("a b\nc\n", list("", "", ""), nlines = 1)
#-- scan-caught-warnings-before-reading
g <- function(...) {
  f <- textConnection(c("1 2", "3"))
  print(tryCatch(scan(f, quiet = TRUE, ...), warning = function(w, ...) conditionMessage(w)))
  print(readLines(f)); close(f)
}
g(nmax = "x"); g(skip = "x"); g(nlines = "x")
#-- scan-skipped-blank-separators
s <- function(t, sep, what, ...) str(scan(text = t, sep = sep, what = what, quiet = TRUE, ...))
s(strrep("  ", 3), " ", list(NULL, "")); s(strrep("\t\t", 3), "\t", list(NULL, "")); s(" \t  \ta b ", " ", list(NULL, "")); s("\t \t  \ta\tb ", "\t", list(NULL, ""))
s("  1  2 ", " ", list(NULL, 0), nmax = 1); s(" ' ' 'a'  b", " ", list(NULL, ""))
#-- scan-skipped-blank-separators-long
length(scan(text = strrep("  ", 64000), sep = " ", what = list(NULL, ""), quiet = TRUE)[[2]])
#-- scan-long-number-bad-end
g <- function(t, what, ...) tryCatch(scan(text = t, what = what, quiet = TRUE, ...), error = function(e, ...) c(nchar(conditionMessage(e)), substring(conditionMessage(e), 1, 40)))
z <- strrep("0", 20000)
for (w in list(0L, 0)) for (t in c(paste0(z, "x"), paste0(z, "7x"), paste0("-", z, "x"), paste0(z, "7"), paste0("+", z), paste0("-", z, "12"))) print(g(t, w))
g(paste0(z, "x"), 0L, sep = ","); g(paste0(z, "x,1"), 0, sep = ","); g(paste0(z, ".", z, "x"), 0); g(paste0(z, "e5x"), 0); g(paste0(".", z, "x"), 0)
#-- scan-long-number-forms
g <- function(t) tryCatch(scan(text = t, quiet = TRUE), error = function(e, ...) nchar(conditionMessage(e)))
z <- strrep("0", 150)
g(paste0(z, "7.5e1")); g(paste0(z, "7.")); g(paste0("0.", z, "e", z, "1")); g(paste0("0x", z, "1F")); g(paste0(z, "x1F")); g(paste0("\f", z, "7\f")); g(paste0(z, "7\u3000")); g(paste0(z, "7e")); g(paste0(z, "7e+")); g(paste0(z, "7\f8"))
#-- readlines-rest-of-long-line
g <- function(f) { invisible(scan(f, "", n = 1, quiet = TRUE)); r <- readLines(f); close(f); r }
x <- paste0(strrep("a", 600000), " b")
g(textConnection(x))
g(textConnection(c(paste0(strrep("a", 600000), " \u00e9 "), "c")))
p <- tempfile(); writeLines(x, p); g(file(p, "r"))
nchar(g(textConnection(paste0("b ", strrep("a", 600000)))))
#-- scan-many-columns
r <- scan(text = "", what = rep(list(0), 2000), quiet = TRUE)
c(length(r), length(r[[1]]), length(r[[2000]]))
r <- scan(text = paste(1:2000, collapse = " "), what = rep(list(0L, NULL, ""), length.out = 2000), quiet = TRUE)
r[[1]]; r[[2]]; r[[1998]]
# The longest name tempfile() makes: R's own part of it has not always the same length, so no case is within 6 bytes of the limit.
#-- longest-name
f <- function(p, d = "/t", e = "") tryCatch({x <- tempfile(p, d, e); cat("ok\n")}, error = function(e) cat(conditionMessage(e), "\n"))
f(strrep("a", 4070)); f(strrep("a", 4090)); f("a", strrep("d", 4070)); f("a", strrep("d", 4090)); f(strrep("a", 4000), "/t", strrep("b", 70)); f(strrep("a", 4000), "/t", strrep("b", 90))
#-- longest-name-bytes
f <- function(p, d = "/t", e = "") tryCatch({x <- tempfile(p, d, e); cat("ok\n")}, error = function(e) cat(conditionMessage(e), "\n"))
f(strrep("\u00e9", 2035)); f(strrep("\u00e9", 2045)); f(strrep("\U1F600", 1017)); f(strrep("\U1F600", 1023))
#-- gl-long
gl(2, 3e9, 3); gl(2, 1000, 3)
