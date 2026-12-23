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
e <- function(expr) tryCatch(suppressWarnings(expr), error = function(e) conditionMessage(e))
e(writeLines("a", "no-such-dir/x"))

#-- write-missing-dir
e <- function(expr) tryCatch(suppressWarnings(expr), error = function(e) conditionMessage(e))
e(writeLines("a", "no-such-dir/x"))

#-- cat-missing-dir
e <- function(expr) tryCatch(suppressWarnings(expr), error = function(e) conditionMessage(e))
e(cat("a", file = "no-such-dir/x", append = TRUE))

#-- file-missing-dir
f <- file("no-such-dir/x", "w")

#-- inline-file-missing-dir
writeLines("a", file("no-such-dir/x", "w"))

#-- write-unopened-connection
con <- file(p <- tempfile())
writeLines(c("a", "b"), con)
readLines(p)
writeLines("c", con)
cat("d\n", file = con, append = TRUE)
readLines(p)
readLines(con)
z <- close(con)
z
for (m in c("wt", "at")) { f <- file(p, m); writeLines(m, f); close(f) }
f <- file(p, "rt")
readLines(f)
tryCatch(writeLines("q", f), error = function(e) conditionMessage(e))
close(f)

#-- write-remove-then-close
g <- function() {
  tmp <- tempfile()
  con <- file(tmp, "w")
  on.exit(unlink(tmp))
  on.exit(close(con), add = TRUE)
  writeLines("z", con)
  7
}
g()
con <- file(p <- tempfile(), "w")
writeLines("header", con)
print(unlink(p))
z <- close(con)
z
file.exists(p)

#-- write-two-connections
p <- tempfile()
a <- file(p, "a")
b <- file(p, "a")
writeLines("1", a)
writeLines("2", b)
close(a)
close(b)
cat("4\n", file = p, append = TRUE)
readLines(p)

#-- write-user-file-function
file <- function(name, dir) paste0(dir, "_", name)
p <- tempfile()
writeLines("a", file("x", dir = p))
readLines(paste0(p, "_x"))

#-- cat-file-order
p <- tempfile()
cat({ cat("T\n"); "a" }, file = { cat("F\n"); p })
readLines(p, warn = FALSE)

#-- remove-arguments
e <- function(x) tryCatch(x, error = function(e) conditionMessage(e))
print(unlink(NULL))
e(file.remove())
e(file.remove(1))
file.remove(character(0))

# (the next four are KNOWN, class file-safety: design/rill.md section 14's two deliberate deviations)
#-- cat-file-argument-fails
p <- tempfile()
writeLines("keep", p)
tryCatch(cat("a", stop("no"), file = p), error = function(e) conditionMessage(e))
readLines(p)

#-- cat-file-reads-itself
p <- tempfile()
writeLines(c("a", "b"), p)
cat(readLines(p), "c", file = p, sep = "\n")
readLines(p, warn = FALSE)

#-- write-read-before-close
p <- tempfile()
f <- file(p, "w")
writeLines("a", f)
readLines(p)
close(f)
readLines(p)

#-- write-interleaved-appends
p <- tempfile()
a <- file(p, "a")
b <- file(p, "a")
writeLines("1", a)
writeLines("2", b)
writeLines("3", a)
close(a)
close(b)
readLines(p)
