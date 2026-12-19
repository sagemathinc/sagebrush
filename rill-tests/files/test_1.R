# Paths without touching the file system (R-80 family #9, files & connections): tempfile(), tempdir(), basename(),
# dirname() and path.expand(). The names tempfile() and tempdir() make are random, so these cases check their shape,
# never their text; ~ is checked against the session's own HOME.

#-- tempfile-shape
t <- tempfile()
d <- tempdir()
dirname(t) == d
startsWith(basename(t), "file")
startsWith(basename(d), "Rtmp")
nchar(basename(d))
t == tempfile()
tempdir() == d
tempdir(check = TRUE) == d

#-- tempfile-vectors
x <- tempfile(c("a", "bb", "c"), fileext = c(".txt", ".csv"))
length(x)
substr(basename(x), 1, 1)
endsWith(x, c(".txt", ".csv", ".txt"))
dirname(x) == tempdir()
dirname(tempfile("x", tmpdir = c("/a", "/b")))
dirname(tempfile(tmpdir = ""))
startsWith(basename(tempfile("")), "")
names(tempfile(c(a = "x")))
x[1] == x[3]

#-- tempfile-errors
e <- function(expr) tryCatch(expr, error = function(e) conditionMessage(e))
e(tempfile(character(0)))
e(tempfile(NA))
e(tempfile(1))
e(tempfile(tmpdir = character(0)))
e(tempfile(tmpdir = 1))
e(tempfile(fileext = character(0)))
e(tempfile(fileext = 1))

#-- basename-dirname
p <- c("/a/b/c.txt", "c.txt", "/a/b/", "/", "", NA, "a//b", "a/", "a//", "//", "///a", "./a", "a/b//c//", "/a",
       "//a//b", "a\\b")
basename(p)
dirname(p)
basename(character(0))
dirname(character(0))
names(basename(c(a = "/x/y")))
names(dirname(c(a = "/x/y")))

#-- basename-dirname-errors
e <- function(expr) tryCatch(expr, error = function(e) conditionMessage(e))
e(basename(1))
e(dirname(1))
e(basename(NULL))
e(dirname(NULL))
e(path.expand(1))

#-- path-expand
h <- Sys.getenv("HOME")
path.expand(c("~/x", "~", "~/", "a~b", "x/~", "~~", NA)) == c(paste0(h, "/x"), h, paste0(h, "/"), "a~b", "x/~", "~~", NA)
basename("~") == basename(h)
dirname("~") == dirname(h)
dirname("~/x") == h
path.expand(character(0))
names(path.expand(c(a = "~")))
