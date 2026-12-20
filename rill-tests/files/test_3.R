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
