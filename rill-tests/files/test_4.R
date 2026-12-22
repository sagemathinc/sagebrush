# Regular output files, in the session's temporary directory (which Rill makes at the first write into it).

#-- write-lines-file
p <- tempfile()
writeLines(c("one", NA_character_, "é", "🍋"), con = p)
readLines(p)
writeLines(c("a", "b"), con = p, sep = "|")
readLines(p, warn = FALSE)
writeLines(character(0), p)
readLines(p)
file.remove(p)
file.exists(p)

#-- cat-file-append
p <- tempfile()
cat("old", file = p)
cat("new", file = p, append = FALSE)
cat(1:3, TRUE, NA, file = p, sep = "-", append = TRUE)
readLines(p, warn = FALSE)
print(unlink(p))
file.exists(p)

#-- write-file-connection
p <- tempfile()
writeLines("old", p)
f <- file(p, "w")
class(f)
writeLines("é", f)
cat("two", file = f)
writeLines("!", f)
z <- close(f)
is.integer(z)
z
readLines(p)
tryCatch(writeLines("closed", f), error = function(e) conditionMessage(e))
g <- file(p, "a")
cat("three", file = g)
writeLines("!", g)
close(g)
readLines(p)
unlink(p)

#-- remove-plain-files
p <- tempfile()
q <- tempfile()
writeLines("first", p)
writeLines("second", q)
file.remove(p, q)
file.exists(p, q)
writeLines("again", p)
writeLines("again", q)
print(unlink(c(p, q), recursive = FALSE))
print(unlink(c(p, q)))
file.exists(p, q)

#-- write-tempfile-roundtrip
f <- function(x) { p <- tempfile(fileext = ".txt"); writeLines(x, p); y <- readLines(p); unlink(p); y }
f(c("a", "b"))
for (i in 1:2) print(f(as.character(i)))
p <- tempfile("data", fileext = ".csv")
file.exists(c(tempdir(), p))
cat("x,y\n1,2\n3,4\n", file = p)
file.exists(c(tempdir(), p))
scan(p, what = "", sep = ",", quiet = TRUE)
sum(scan(textConnection(readLines(p)[-1]), sep = ",", quiet = TRUE))
e <- function(expr) tryCatch(expr, error = function(e) conditionMessage(e))
e(writeLines("a", "no-such-dir/x"))

#-- write-missing-dir
writeLines("a", "no-such-dir/x")

#-- cat-missing-dir
cat("a", file = "no-such-dir/x", append = TRUE)

#-- file-missing-dir
f <- file("no-such-dir/x", "w")

#-- inline-file-missing-dir
writeLines("a", file("no-such-dir/x", "w"))
