# scan(): quotes, empty fields and what is left on a connection, kinds of arguments, texts of numbers (R 4.5.3).
#-- scan-text-white
show <- function(t, what) {
  r <- tryCatch(suppressWarnings(scan(text = t, what = what, quiet = TRUE)), error = function(e, ...) paste("ERR", conditionMessage(e)))
  print(unlist(r))
}
for (t in c("a b", " a ", "\na\n\nb\n", "\"a\" b", "\"a\"b c", "a\"b c\"d", "''", "'' ''\n''", "'a", "'a\nb' c\nd", "\"a\\\"b\"",
            "\"a\\\\\"", "'a\\nb'", "'a''b'", "\"a'b\"", "\\'a b'")) {show(t, ""); show(t, list("", ""))}
#-- scan-text-sep
show <- function(t, what) {
  r <- tryCatch(suppressWarnings(scan(text = t, what = what, sep = ",", quiet = TRUE)), error = function(e, ...) paste("ERR", conditionMessage(e)))
  print(unlist(r))
}
for (t in c(",", "a,", "a,\n", ",a\n", "a,b\n\nc", " \na", "''\na", "'',\n", "'a,b'c,d", "'a''b',c", "''''", "'a' 'b',c", "'a", "'a,\nb',c\nd",
            "'a\\'b',c", " , \n", "'a'\n'b'")) {show(t, ""); show(t, list("", ""))}
#-- scan-skipped-column
for (t in c("a, ,b\n ,' ',c\n", " ' ' \n1,2,3", "' '\n1,2,3")) str(suppressWarnings(scan(text = t, what = list(NULL, "", ""), sep = ",", quiet = TRUE)))
#-- scan-filled-with-na-strings
str(suppressWarnings(scan(text = "a", what = list("", "", 0), na.strings = "", quiet = TRUE)))
str(suppressWarnings(scan(text = "a", what = list("", "", 0), quiet = TRUE)))
#-- scan-order-of-errors
g <- function(e) tryCatch(e, error = function(e, ...) cat("E:", conditionMessage(e), "\n"))
g(scan(text = "1", nmax = "x", sep = 1, what = NULL))
g(scan(text = "1", skip = "z", nlines = "y", sep = 1))
g(scan(text = "1", sep = 1, what = NULL))
g(scan(text = "1", sep = ",,", what = list()))
g(scan(text = "1", what = NULL))
g(scan(text = "1", what = list()))
#-- scan-count-kinds
s <- function(...) str(suppressWarnings(scan(text = "1 2 3 4 5\n6 7", quiet = TRUE, ...)))
s(what = c(1, 2, 3), n = 7)
s(n = 2.9)
s(n = 0.5)
s(n = -3)
s(n = NA)
s(n = TRUE)
s(n = Inf)
s(nmax = "2.5")
s(nlines = 1.9)
s(nlines = 0.9)
s(nlines = "1")
s(skip = 1, nmax = 1)
s(skip = -2, nlines = 1, nmax = 3)
s(what = list(0, 0), nmax = 1, nlines = 2)
s(what = list(0, 0), n = 3)
s(what = list(0, 0), n = 1)
s(what = list(a = 0, NULL))
#-- scan-na-kinds
s <- function(na) str(scan(text = "3 NA 4", what = "", na.strings = na, quiet = TRUE))
s("3"); s(3); s(3L); s(NULL); s(NA); s(character(0)); s(c("4", NA))
#-- scan-numbers
g <- function(t, what) cat(tryCatch(format(scan(text = t, what = what, quiet = TRUE), digits = 17), error = function(e, ...) conditionMessage(e)), "\n")
for (t in c("1e3", "0x1F", "1L", "+5", "-0", "007", "1.5", ".5", "5.", "1e", "Inf", "nan", "2147483647", "2147483648", "-2147483648", "99999999999", "1d2", "T", "true", "yes")) {
  g(t, 0); g(t, 0L); g(t, NA)
}
#-- scan-numbers-blanks
for (w in list(0, 0L, NA)) print(tryCatch(scan(text = "1 000, 2 , ,T RUE", what = w, sep = ",", nmax = 3, quiet = TRUE), error = function(e, ...) conditionMessage(e)))
scan(text = "T RUE, F ", what = NA, sep = ",", quiet = TRUE)
#-- scan-long-error
m <- function(n) nchar(tryCatch(scan(text = strrep("x", n), quiet = TRUE), error = function(e, ...) conditionMessage(e)))
c(m(200), m(960), m(969), m(970), m(2000))
#-- scan-left-after
for (sep in c("", ",")) for (t in c("1 x 23 45\n6", "1,x,23,45\n6", "1 2\n3 4", "1,2\n3,4")) {
  k <- textConnection(t)
  r <- tryCatch(scan(k, n = 2, sep = sep, quiet = TRUE), error = function(e, ...) conditionMessage(e))
  print(r)
  print(readLines(k))
  close(k)
}
#-- scan-left-after-file
p <- tempfile()
cat("1 2 'a b' x\n\n3 4", file = p)
k <- file(p, "r")
scan(k, n = 2, quiet = TRUE)
scan(k, "", n = 1, quiet = TRUE)
scan(k, "", nlines = 1, quiet = TRUE)
scan(k, n = 1, quiet = TRUE)
readLines(k, warn = FALSE)
close(k)
#-- scan-form-feed-in-word
scan(text = "a\fb c\td", what = "", quiet = TRUE)
#-- scan-vertical-tab-in-word
scan(text = "a\vb c\td", what = "", quiet = TRUE)
#-- scan-quote-in-number-of-record
e <- function(x) tryCatch(x, error = function(e, ...) conditionMessage(e))
for (s in c(",", " ")) {
  print(e(scan(text = paste("'a b'", "2", sep = s), what = list("", 0), sep = s, quiet = TRUE)))
  print(e(scan(text = paste("a", "'2'", sep = s), what = list("", 0), sep = s, quiet = TRUE)))
  print(e(scan(text = paste("a", "\"2\"", sep = s), what = list("", 0), sep = s, quiet = TRUE)))
}
#-- scan-logical-words
e <- function(x) tryCatch(x, error = function(e, ...) conditionMessage(e))
for (t in c("True", "False", "false", "true", "TRUE", "FALSE", "T", "F", "TRue", "FaLSE", "t", "f")) print(e(scan(text = t, what = NA, quiet = TRUE)))
#-- scan-integer-odd-blanks
e <- function(x) tryCatch(x, error = function(e, ...) conditionMessage(e))
for (t in c("\f7", "\v8", "\v\f-9", "7\f", "7\v")) print(e(scan(text = t, what = 0L, quiet = TRUE)))
#-- scan-integer-without-digits
e <- function(x) tryCatch(x, error = function(e, ...) conditionMessage(e))
for (t in c("+", "-", "\f", "\v", "0", "+0", "-0", "\f0")) print(e(scan(text = t, what = 0L, quiet = TRUE)))
#-- scan-filled-text-fields
s <- function(na) str(suppressWarnings(scan(text = "a", what = list("", "", ""), na.strings = na, quiet = TRUE)))
s(""); s("NA"); s(c("b", ""))
#-- scan-end-met-after-carriage-return
p <- tempfile()
for (sep in c("", ",")) for (add in c("\n2\n", "2\n")) {
  cat("1\r3\r", file = p)
  f <- file(p, "r")
  print(scan(f, sep = sep, quiet = TRUE))
  cat(add, file = p, append = TRUE)
  print(readLines(f))
  close(f)
}
#-- scan-changed-after-separator
p <- tempfile()
cat("2 ", file = p); f <- file(p, "r"); scan(f, "", nlines = 1, sep = ",", quiet = TRUE)
cat("11,, ", file = p, append = TRUE); scan(f, "", n = 1, sep = ",", quiet = TRUE)
cat("2\n", file = p, append = TRUE); scan(f, "", n = 1, quiet = TRUE)
cat("\n", file = p); scan(f, "", n = 1, quiet = TRUE); close(f)
#-- scan-long-line-in-pieces
p <- tempfile()
cat("1 'a b' 3 4 5 6 7\n8", file = p); f <- file(p, "r")
scan(f, n = 1, quiet = TRUE); scan(f, "", n = 1, quiet = TRUE); scan(f, n = 1, quiet = TRUE); cat("9\n", file = p, append = TRUE)
scan(f, n = 1, quiet = TRUE); readLines(f, 0); readLines(f, 1); readLines(f); close(f)
f <- textConnection(c("1,2,3,4", "5,6,7")); scan(f, n = 1, sep = ",", quiet = TRUE); scan(f, n = 2, sep = ",", quiet = TRUE)
readLines(f, 1); scan(f, n = 1, sep = ",", quiet = TRUE); scan(f, skip = 1, sep = ",", quiet = TRUE); readLines(f); close(f)
#-- scan-changed-before-carriage-return-ends
p <- tempfile()
cat("1\r", file = p); f <- file(p, "r"); scan(f, n = 1, quiet = TRUE)
cat("2\n", file = p, append = TRUE); readLines(f); close(f)
#-- scan-long-error-not-ascii
nchar(tryCatch(scan(text = strrep("\u00e9", 600), quiet = TRUE), error = function(e, ...) conditionMessage(e)))
#-- scan-newline-sep-attribute
scan(text = "a b\n'c", what = "", sep = c(x = "\n"), quiet = TRUE)
#-- scan-newline-sep-second-element
scan(text = "a b\n'c'", what = "", sep = c("\n", ","), quiet = TRUE)
#-- scan-error-before-non-ascii
f <- textConnection("1 x \u00e9 2")
tryCatch(scan(f, quiet = TRUE), error = function(e, ...) conditionMessage(e))
readLines(f)
#-- scan-skipped-blank-then-mark
s <- scan(text = "\t\ufeff\nT", sep = ",", what = list(NULL, ""), quiet = TRUE); s[[2]]
#-- scan-skipped-mark-then-blank
s <- scan(text = "\ufeff \nT", sep = ",", what = list(NULL, ""), quiet = TRUE); s[[2]]
#-- scan-skipped-mark-only-line
length(unlist(scan(text = "\t\ufeff", sep = ",", what = list(NULL, 0), quiet = TRUE)))
#-- scan-skipped-mark-quote-sep
scan(text = "\ufeff \n\ufeff1", sep = "'", what = list(NULL, 0), quiet = TRUE)
