# Connections without touching the file system (R-80 family #9, files & connections): read-mode textConnection(),
# readLines(), writeLines() to the console, close(), stdout()/stderr() and scan() of text = or a text connection.

#-- textconnection-read
tc <- textConnection(c("a b", "c", "", "d e f"))
class(tc)
readLines(tc, n = 2)
readLines(tc, n = 1)
readLines(tc)
readLines(tc)
close(tc)
readLines(textConnection("x\ny\nz"))
readLines(textConnection("a\n"))
readLines(textConnection(c("a\nb", "c")))
readLines(textConnection(character(0)))
readLines(textConnection(c(NA, "q")))
z <- textConnection("z")
readLines(z, n = 0)
readLines(z, n = 5)

#-- textconnection-close
e <- function(expr) tryCatch(expr, error = function(e) conditionMessage(e))
tc <- textConnection("k")
is.null(close(tc))
e(readLines(tc))
e(close(tc))
e(close(stdout()))
e(readLines(1))
e(textConnection(1))
class(stdout())
class(stderr())

#-- writelines
writeLines(c("one", "two"))
writeLines("a", sep = "|")
writeLines("")
writeLines(character(0))
writeLines(c("x", NA))
writeLines(c("e1", "e2"), con = stderr())
writeLines("o", con = stdout())
e <- function(expr) tryCatch(expr, error = function(e) conditionMessage(e))
e(writeLines(1))
e(writeLines("x", con = 5))

#-- scan-text
x <- scan(text = "1 2 3")
x
scan(text = "7")
scan(text = "a,b,,c", what = "", sep = ",")
scan(text = "1 2\n3", quiet = TRUE)
scan(text = c("4 5", "6"), what = integer(), quiet = TRUE)
scan(text = "TRUE FALSE T F true", what = logical(), quiet = TRUE)
scan(text = "", quiet = TRUE)
scan(text = "'a b' c", what = "", quiet = TRUE)
scan(text = "1 NA 3", quiet = TRUE)
scan(text = "a NA", what = "", quiet = TRUE)
scan(text = "1,,3", sep = ",", quiet = TRUE)
scan(text = "  1   2  ", quiet = TRUE)
scan(text = "1e3 -2 .5 Inf -Inf NaN", quiet = TRUE)
scan(text = "\"a,b\",c", what = "", sep = ",", quiet = TRUE)

#-- scan-errors
e <- function(expr) tryCatch(expr, error = function(e) conditionMessage(e))
e(scan(text = "1 x", quiet = TRUE))
e(scan(text = "1 2.5", what = integer(), quiet = TRUE))
e(scan(text = "maybe", what = logical(), quiet = TRUE))
e(scan(text = 1, quiet = TRUE))
e(scan(text = "1 2", what = list(), quiet = TRUE))

#-- scan-connection
tc <- textConnection(c("1 2", "3 4", "5"))
scan(tc, quiet = TRUE)
readLines(tc)
close(tc)
tc <- textConnection(c("1 2", "3 4"))
readLines(tc, n = 1)
scan(tc)
close(tc)
