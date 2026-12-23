# Rill corpus: regexpr() and gregexpr() results: their attributes in print, str, arithmetic, subscripts and S3. Each case runs in a fresh R session; its
# recorded output is test_3.out.json (run.py --regen).
#-- match-1
x <- c("abc", "xbzb", "q", NA)
m <- regexpr("b", x[1:3])
m
str(m)
attributes(m)
#-- match-2
x <- c("abc", "xbzb", "q", NA)
m <- regexpr("b", x[1:3])
m[1]
m > 0
m + 1
class(m)
length(m)
is.vector(m)
sum(m > 0)
print(m)
#-- match-3
x <- c("abc", "xbzb", "q", NA)
g <- gregexpr("b", x[1:3])
g[[2]]
g
str(g[[1]])
sapply(g, length)
lengths(g)
sapply(g, function(m) sum(m > 0))
#-- match-4
x <- c("abc", "xbzb", "q", NA)
m <- regexpr("b", x[1:3])
attr(m, "mine") <- 1L
attr(m, "mine")
names(attributes(m))
#-- match-5
x <- c("abc", "xbzb", "q", NA)
s <- structure(list(w = "a", at = regexpr("b", "ab")), class = "hit")
print.hit <- function(x, ...) { cat("hit at", x$at, "\n"); invisible(x) }
s
s$at
#-- match-6
x <- c("abc", "xbzb", "q", NA)
f <- function(x) UseMethod("f")
f.default <- function(x) "default"
f.integer <- function(x) c("integer", length(x))
f(regexpr("b", "ab"))
#-- match-7
x <- c("abc", "xbzb", "q", NA)
m <- regexpr("b", x[1:3])
m[m > 0]
ifelse(m > 0, "yes", "no")
m == 2
rev(m)
m[[2]]
c(m)
which(m > 0)
max(m)
paste(m)
identical(m, m)
#-- match-8
x <- c("abc", "xbzb", "q", NA)
regmatches(x[1:3], regexpr("b", x[1:3]))
attr(regexpr("b", x), "match.length")
regexpr("b", x)
str(gregexpr("b", x[1:3]))
attr(gregexpr("b", "abb")[[1]], "useBytes")
