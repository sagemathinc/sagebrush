# Regular output files. The recorder uses R's fresh temporary directory. The replay
# runs in an isolated temporary working directory (Rill does not create tempdir()).

#-- write-lines-file
p <- tempfile(tmpdir = if (file.exists(tempdir())) tempdir() else ".")
writeLines(c("one", NA_character_, "é", "🍋"), con = p)
readLines(p)
writeLines(c("a", "b"), con = p, sep = "|")
readLines(p, warn = FALSE)
writeLines(character(0), p)
readLines(p)
file.remove(p)
file.exists(p)

#-- cat-file-append
p <- tempfile(tmpdir = if (file.exists(tempdir())) tempdir() else ".")
cat("old", file = p)
cat("new", file = p, append = FALSE)
cat(1:3, TRUE, NA, file = p, sep = "-", append = TRUE)
readLines(p, warn = FALSE)
print(unlink(p))
file.exists(p)

#-- write-file-connection
p <- tempfile(tmpdir = if (file.exists(tempdir())) tempdir() else ".")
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
d <- if (file.exists(tempdir())) tempdir() else "."
p <- tempfile(tmpdir = d)
q <- tempfile(tmpdir = d)
writeLines("first", p)
writeLines("second", q)
file.remove(p, q)
file.exists(p, q)
writeLines("again", p)
writeLines("again", q)
print(unlink(c(p, q), recursive = FALSE))
print(unlink(c(p, q)))
file.exists(p, q)
