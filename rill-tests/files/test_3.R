# Read-only files, from the repository root. Inputs are committed under rill-tests/files/data.

#-- file-exists
p <- "rill-tests/files/data"
file.exists(c(p, paste0(p, "/lines.txt"), paste0(p, "/absent")), "", NA_character_)
file.exists(character(0))
file.exists(c(name = p))
file.exists()
file.exists(NULL)

#-- file-lines
p <- "rill-tests/files/data/lines.txt"
readLines(p)
readLines(p, n = 0)
readLines(p, n = 2)
readLines(p, n = 99)
readLines("rill-tests/files/data/empty.txt")

#-- file-scan
p <- "rill-tests/files/data/numbers.txt"
scan(file = p)
scan(p, what = integer(), quiet = TRUE)
scan("rill-tests/files/data/fields.csv", what = "", sep = ",", quiet = TRUE)
scan("rill-tests/files/data/empty.txt", quiet = TRUE)

#-- file-connection
p <- "rill-tests/files/data/numbers.txt"
f <- file(p, "r")
class(f)
readLines(f, 0)
readLines(f, 1)
scan(f, quiet = TRUE)
readLines(f)
is.null(close(f))
tryCatch(readLines(f), error = function(e) conditionMessage(e))
g <- file(p)
readLines(g)
close(g)

#-- file-incomplete
p <- "rill-tests/files/data/short.txt"
readLines(p, 1)
readLines(p)
readLines(p, warn = FALSE)
f <- file(p, "r")
readLines(f, 1)
readLines(f, 1)
readLines(f)
close(f)

#-- file-read-missing
readLines("rill-tests/files/data/absent")

#-- file-scan-missing
scan("rill-tests/files/data/absent")

#-- file-read-dir
readLines("rill-tests/files/data")

#-- file-scan-dir
scan("rill-tests/files/data")

#-- file-open-edges
e <- function(expr) tryCatch(expr, error = function(e) conditionMessage(e))
e(file("rill-tests/files/data/absent", "r"))
file.exists("rill-tests/files/data/lines.txt", NULL)
f <- file("rill-tests/files/data/lines.txt", "r")
close(f)
x <- close(file("rill-tests/files/data/lines.txt"))
is.null(x)

#-- scan-sep-quotes
scan(text = '"a ""large"" box",small', what = "", sep = ",", quiet = TRUE)
scan(text = "'x''y',z", what = "", sep = ",", quiet = TRUE)
scan(text = '"""",x', what = "", sep = ",", quiet = TRUE)
scan(text = 'ab"cd",x', what = "", sep = ",", quiet = TRUE)
scan(text = ' "a b" , c ', what = "", sep = ",", quiet = TRUE)
scan(text = 'x "a" y,z', what = "", sep = ",", quiet = TRUE)
scan(text = '"a ""b"" c" d', what = "", quiet = TRUE)

#-- readlines-n-logical
tc <- textConnection(c("one", "two", "three"))
readLines(tc, n = 1.5)
tryCatch(readLines(tc, n = TRUE), error = function(e) conditionMessage(e))
readLines(tc)

#-- file-implicit-reopen
p <- "rill-tests/files/data/numbers.txt"
f <- file(p)
readLines(f, 1)
readLines(f, 1)
scan(f, quiet = TRUE)
readLines(f, 1)
x <- close(f); is.integer(x); x
g <- file(p, "r")
y <- close(g); is.integer(y); y
file.exists(character(0))
tryCatch(file.exists(NULL), error = function(e) conditionMessage(e))

#-- scan-quotes-more
scan(text = c('"a""b",c', '"a', 'b",c'), what = "", sep = ",", quiet = TRUE)
scan(text = c('"a""b",c', '"a', 'b",c'), what = "", sep = "\n", quiet = TRUE)
scan(text = '"a\\"b" c', what = "", quiet = TRUE)
scan(text = c('"open', 'more" x'), what = "", quiet = TRUE)
scan(text = 'ab"cd" x', what = "", quiet = TRUE)
scan(text = '"ab"cd x', what = "", quiet = TRUE)
scan(text = '"a b"c d', what = "", quiet = TRUE)
scan(text = 'a"b c"d e', what = "", quiet = TRUE)
scan(text = "abc", what = "", sep = "\n", quiet = TRUE)

#-- file-review-round1
readLines("rill-tests/files/data/bzh.txt")
e <- function(expr) tryCatch(expr, error = function(e) conditionMessage(e))
f <- textConnection("a")
close(f)
e(readLines(f, TRUE))
e(scan(f, what = list()))
e(readLines("rill-tests/files/data/absent", TRUE))

#-- file-exists-tempdir
p <- tempfile(fileext = ".csv")
file.exists(c(dirname(p), p))
file.exists(tempdir(check = TRUE))
file.exists(tempdir())
file.exists(paste0(tempdir(), "/"))
file.exists(paste0(tempdir(), "/nothing"))
