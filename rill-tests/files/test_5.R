# scan()'s records, limits and missing values; readLines()' counts, short reads and line ends (R-80 family #9).

#-- scan-records
scan(text = "A 3\nB 7", what = list(name = "", score = 0))
d <- scan(text = "'New York',8.4\n'Los Angeles',3.9", what = list(city = "", pop = 0), sep = ",")
d$city
mean(d$pop)
scan(text = "A 3 B\n 4 C 5", what = list("", 0), quiet = TRUE)
scan(text = "a 1 junk\nb 2 junk", what = list(id = "", n = 0L, NULL))
scan(text = "TRUE 1\nNA 2", what = list(logical(), integer()))
scan(text = "", what = list(a = "", b = 0))
scan(text = "'a c' b", what = list(NULL, ""), quiet = TRUE)
scan(text = "x 1", what = list(NULL, NULL))

#-- scan-records-incomplete
scan(text = "1 2 3", what = list(0, 0))
scan(text = "1 2 3 4", what = list(0, 0, 0))
scan(text = "a b c", what = list("", ""), nlines = 1)
scan(text = "a b 'c", what = list("", "", "", ""))
scan(text = "a,b,", what = list("", "", "", ""), sep = ",")
scan(text = "a b c\n\nd", what = list("", ""), quiet = TRUE)

#-- scan-records-lines
f <- function(x, ...) print(unlist(scan(text = x, quiet = TRUE, ...)))
f("1,2,\n3,4", what = list(0, 0), sep = ",")
f("1,2,5,\n3,4", what = list(0, 0), sep = ",")
f("1,2\n\n3,4", what = list(0, 0), sep = ",")
f("a,1\n  \nb,2", what = list(NULL, 0), sep = ",")
f("1,2,,\n3,4", what = list("", ""), sep = ",")
f("a b \"\"\na b", what = list("", ""))
f("a \"\"\na b", what = list("", ""))

#-- scan-records-errors
e <- function(expr) tryCatch(expr, error = function(e) conditionMessage(e))
g <- function(x, ...) { tc <- textConnection(x); print(e(scan(tc, ...))); print(readLines(tc)); close(tc) }
g(c("1 2 x 4", "5 6"), what = list(0, 0))
g(c("'a b' x 3 4", "5 6"), what = list("", 0))
g(c("'a,b',x,3,4", "5,6"), what = list("", 0), sep = ",")
g(c("a x", "5 6"), what = list("", 0))
e(scan(text = "1", what = NULL))
scan(text = "a x", what = list(name = "", score = 0))

#-- scan-na-strings
scan(text = "1 -99 3", na.strings = "-99")
scan(text = "1 -99 3", na.strings = -99)
scan(text = "1 . NA", na.strings = c(".", "NA"), quiet = TRUE)
scan(text = "a NA -", na.strings = "-", what = "", quiet = TRUE)
scan(text = "a,,b", na.strings = "", what = "", sep = ",", quiet = TRUE)
scan(text = "a NA", na.strings = NULL, what = "", quiet = TRUE)
scan(text = "a NA", na.strings = NA, what = "", quiet = TRUE)
scan(text = "1 '2' '3'", na.strings = "2", what = "", quiet = TRUE)
scan(text = "1, 1 2,2 ", na.strings = "12", sep = ",", quiet = TRUE)
scan(text = "x - 2", na.strings = c("-", "x"), what = list("", 0), quiet = TRUE)
scan(text = "1 NA 3", na.strings = "-99")

#-- scan-limits
g <- function(x, ...) { tc <- textConnection(x); print(scan(tc, ...)); print(readLines(tc)); close(tc) }
g(c("1 2  34 4", "5 6"), nmax = 2)
g(c("1 2 ", "", "5 6"), n = 2)
g(c("1,2,", "5,6"), n = 2, sep = ",")
g(c("a 'b'cd", "e"), n = 2, what = "")
g(c("1 2", "3 4", "5 6"), nlines = 1)
g(c("", "1 2", "3 4"), nlines = 1)
g(c("a 'b", "c' d", "5 6"), nlines = 1, what = "")
g(c("1 2", "3 4", "5 6"), skip = 1, nlines = 1)
g(c("1 2", "3 4"), skip = 9)
g(c("1 2", "3 4"), nmax = 0, skip = -1, nlines = NA)
g(c("1 2", "3 4"), n = 9)

#-- scan-limits-records
g <- function(x, ...) { tc <- textConnection(x); print(unlist(scan(tc, ...))); print(readLines(tc)); close(tc) }
g(c("1 2", "3 4", "5 6"), nmax = 1, what = list(0, 0))
g(c("1 2 3 4", "5 6"), nmax = 1, what = list(0, 0))
g(c("1 2 3 4", "5 6"), n = 3, what = list(0, 0))
g(c("1 2 3 4", "5 6"), n = 1, what = list(0, 0))
g(c("1 2 3", "4 5 6"), nmax = 1, what = list(0, 0))
g(c("1 2 3", "4 5 6"), nlines = 1, what = list(0, 0))

#-- scan-header
tc <- textConnection(c("x y", "1 2", "3 4"))
h <- scan(tc, what = "", nlines = 1, quiet = TRUE)
m <- matrix(scan(tc), ncol = 2, byrow = TRUE)
colnames(m) <- h
m
close(tc)
p <- "rill-tests/files/data/numbers.txt"
scan(p, skip = 1, n = 1)
f <- file(p, "r")
scan(f, n = 1)
scan(f, nlines = 1)
readLines(f)
close(f)

#-- scan-argument-kinds
e <- function(expr) tryCatch(suppressWarnings(expr), error = function(e) conditionMessage(e))
e(scan(text = "1 2 3", nmax = "2"))
e(scan(text = "1 2 3", nmax = c(1, 2), quiet = "TRUE"))
e(scan(text = "1 2 3", nmax = 2.7, quiet = NA))
e(scan(text = "1 2 3", quiet = NULL, sep = NULL))
e(scan(text = "1 2 3", quiet = "yes", sep = character(0)))
e(scan(text = "1\n2\n3", skip = "1.9", nlines = TRUE))
e(scan(text = "1 2 3 4 5", what = c("a", "b"), n = 3))
e(scan(text = "1 2 3", nmax = Inf, skip = NULL))
e(scan(text = "1 2 3", nmax = "x"))
e(scan(text = "1 2", sep = NA))
e(scan(text = "1 2", sep = 2))
e(scan(text = "1 2", sep = ",,"))
e(scan(text = "1 2", n = 1, nmax = NULL))
e(scan(1))
k <- textConnection("a")
close(k)
e(scan(k, sep = ",,"))
e(scan(k, what = NULL))
e(scan(text = "1 2", n = "2"))

#-- scan-n-and-nmax
f <- function(x) scan(text = x, n = 1, nmax = 1)
f("1 2")

#-- readlines-ok
e <- function(expr) tryCatch(expr, error = function(e) conditionMessage(e))
g <- function(x, ...) { tc <- textConnection(x); print(e(readLines(tc, ...))); print(readLines(tc)); close(tc) }
g(c("a", "b"), n = 3, ok = FALSE)
g(c("a", "b"), n = 2, ok = FALSE)
g(c("a", "b"), ok = FALSE)
g(c("a", "b"), n = 0, ok = "F")
g(c("a", "b"), n = 3, ok = 0)
g(c("a", "b"), n = 3, ok = TRUE)
g(c("a", "b"), n = 3, ok = NA)
g(c("a", "b"), n = 3, ok = NULL)
readLines("rill-tests/files/data/short.txt", n = 5, ok = FALSE)

#-- readlines-n
e <- function(expr) tryCatch(expr, error = function(e) conditionMessage(e))
g <- function(x, ...) { tc <- textConnection(x); print(e(readLines(tc, ...))); print(readLines(tc)); close(tc) }
g(c("a", "b"), n = "1")
g(c("a", "b"), n = c(1, 2))
g(c("a", "b"), n = c("1", "x"))
g(c("a", "b"), n = NA_integer_)
g(c("a", "b"), n = NA_real_)
g(c("a", "b"), n = c(TRUE, FALSE))
g(c("a", "b"), n = NULL)
g(c("a", "b"), n = "", ok = NA)
g(c("a", "b"), n = "-1")
f <- function(x) readLines(textConnection(x), n = "one")
f("a")

#-- readlines-warn
p <- "rill-tests/files/data/short.txt"
readLines(p, warn = 0)
readLines(p, warn = "FALSE")
readLines(p, warn = 1)
tryCatch(readLines(p, warn = NA), error = function(e) conditionMessage(e))

#-- write-read-only
e <- function(expr) tryCatch(expr, error = function(e) conditionMessage(e))
tc <- textConnection(c("a", "b"))
e(writeLines("x", tc))
e(writeLines(character(0), tc))
e(cat("x", file = tc))
readLines(tc)
f <- file("rill-tests/files/data/numbers.txt", "r")
e(writeLines("x", f))
e(cat("x", file = f))
readLines(f, 1)
close(f)
f <- function(x) writeLines(x, textConnection("read only"))
f("x")

#-- carriage-returns
g <- function(x, ...) print(readLines(textConnection(x), ...))
g("a\r\r\n")
g(c("a\r", "b\r", "c"))
g(c("a\r\r", "b"))
g("a\r\r\r\nb")
g("a\r\n\r\nb")
g("a\n\r")
g(c("\r", "b"))
p <- tempfile()
f <- function(s) { cat(s, file = p); print(readLines(p)); unlink(p) }
f("a\r\r\n")
f("a\r")
f("\r\r\n\n\r")
scan(text = "a\r\r\r\nb c", what = "", nlines = 3)
scan(text = "'a\r\r\nb' c", what = "", quiet = TRUE)

#-- byte-order-marks
b <- "\ufeff"
g <- function(x, n) { tc <- textConnection(x); print(nchar(readLines(tc, n))); print(nchar(readLines(tc))); close(tc) }
g(c("a", paste0(b, "b"), paste0(b, "c")), 1)
g(c(paste0(b, "a"), paste0(b, "b")), 0)
g(paste0(b, b, "a"), 1)
tc <- textConnection(c("x", paste0(b, "1 2")))
readLines(tc, 1)
scan(tc)
s <- function(x, ...) nchar(scan(text = x, what = "", quiet = TRUE, ...))
s(paste0(b, "'a b' c"))
s(paste0(b, "'a b',c"), sep = ",")
s(paste0("'", b, "a' c"))
s(paste0(b, " a"))
s(c("a", paste0(b, "b")))
s(c("a", paste0(b, "b")), skip = 1)
scan(text = paste0(b, "NA 2"))
scan(text = c("1", paste0(b, "2")))

#-- scan-file-no-final-newline
p <- tempfile()
rd <- function(text, ...) { cat(text, file = p); r <- scan(p, ...); str <- paste(names(r), sapply(r, paste, collapse = "/")); print(str) }
rd("Ann,23\nBob", what = list(name = "", age = 0), sep = ",")
rd("Ann 23\nBob", what = list(name = "", age = 0))
rd("Ann,23\nBob\n", what = list(name = "", age = 0), sep = ",")
rd("1 2 3 4 5", what = list(0, 0, 0))
cat("a 'b c", file = p)
scan(p, what = "")
cat("a b\n'", file = p)
scan(p, what = "")
scan(p, what = list("", ""))
cat("a,'b c", file = p)
scan(p, what = "", sep = ",")

#-- scan-quoted-in-steps
p <- tempfile()
writeLines(c("\"a b\" 12", "don't 5", "'x", "y' 7", "", "\"\" 8", "z 9"), p)
f <- file(p, "r")
while (length(x <- scan(f, what = "", nlines = 1, quiet = TRUE)) > 0) print(x)
readLines(f)
close(f)
f <- file(p, "r")
for (i in 1:7) print(unlist(scan(f, what = list("", 0), nmax = 1, quiet = TRUE)))
close(f)
