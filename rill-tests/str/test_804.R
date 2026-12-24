# Rill corpus: regular expressions in regexpr, gregexpr, regexec and regmatches, and regmatches<- (R 4.5.3): positions,
# lengths, what perl = TRUE says about groups, NA and empty matches. Each case runs in a fresh R session; its recorded
# output is test_804.out.json (run.py --regen).
#-- regexpr-regex
regexpr("a+", c("baa", NA, "x", "")); regexpr("a+", c("baa", "é")); regexpr("b*", ""); regexpr("a", "A", ignore.case = TRUE)
#-- regexpr-perl-groups
regexpr("(a)(b)?", c("ab", "xa", "q", NA), perl = TRUE); regexpr("(a)|(1)", c("a", "1"), perl = TRUE); regexpr("a+", "baa", perl = TRUE)
#-- gregexpr-regex
gregexpr("a+", c("abaa", NA, "")); gregexpr("[é]", c("été", "a")); gregexpr("^a|b$", "aabb")
#-- gregexpr-empty-matches
gregexpr("b*", "abc"); gregexpr("a?", "aab"); gregexpr("$", "ab"); gregexpr("x*", ""); gregexpr("x*", "", perl = TRUE)
#-- gregexpr-perl-groups
gregexpr("(a)(b)?", c("abxa", "q", NA), perl = TRUE)
#-- regexec-regex
regexec("(\\w)=(\\w)", c("k=v", "q", NA)); regexec("a", c("ba", "é")); regexec("b", "abc", fixed = TRUE)
#-- regmatches-regex
x <- c("a1b22", "x", NA, "3"); regmatches(x, gregexpr("[0-9]+", x)); regmatches(x, regexpr("[0-9]+", x))
regmatches("k=v; a=b", regexec("(\\w)=(\\w)", "k=v; a=b")); regmatches("a1b22c", gregexpr("[0-9]+", "a1b22c"), invert = TRUE)
#-- regmatches-emails
s <- "write to ann@x.org or bob@y.com"; unlist(regmatches(s, gregexpr("[a-z]+@[a-z]+\\.[a-z]+", s)))
#-- regmatches-assign-list
x <- c("a1b2", "z", "c3"); g <- gregexpr("[0-9]", x)
y <- x; regmatches(y, g) <- list(c("X", "Y"), character(), "Z"); y; y <- x; regmatches(y, g) <- "N"; y; y <- x; regmatches(y, g) <- c("P", "Q"); y
y <- x; regmatches(y, g) <- list(1, 2, 3); y; y <- "a1b2"; regmatches(y, gregexpr("[0-9]", y)) <- list(c("X", NA)); y
#-- regmatches-assign-vector
x <- c(n = "a1b2", m = NA, k = "c3"); regmatches(x, regexpr("[0-9]", x)) <- c("X", "Y"); x; y <- c("a", "b"); regmatches(y, regexpr("x", y)) <- "N"; y
#-- regmatches-assign-upper
z <- "Hello World"; regmatches(z, gregexpr("[a-z]+", z)) <- lapply(regmatches(z, gregexpr("[a-z]+", z)), toupper); z
#-- regexpr-invalid
regexpr("a**", "a")
#-- gregexpr-invalid-unicode
gregexpr("(", "é")
#-- regexec-invalid
f <- function() regexec("(", "a")
f()
#-- regmatches-assign-through
x <- c("ab", "b"); m <- regexpr("b", x); regmatches(x, m)[2] <- "2"; x; y <- "abc"; names(regmatches(y, gregexpr("b", y))) <- "k"; y
#-- regmatches-assign-matrix
x <- matrix(c("a1", "b2"), 1); y <- x; regmatches(x, gregexpr("[0-9]", x)) <- "v"; x; regmatches(y, regexpr("[0-9]", y)) <- "v"; y
#-- regmatches-assign-nothing-matches
x <- c(p = "a", q = NA); m <- regexpr("[0-9]", x); regmatches(x, m) <- toupper(regmatches(x, m)); x
#-- regmatches-assign-na-match
x <- c("a1", "b2"); regmatches(x, gregexpr("[0-9]", c("a1", NA))) <- "Z"; x
#-- regmatches-assign-list-kinds
x <- c("a1", "b2"); regmatches(x, gregexpr("[0-9]", x)) <- list(c("a", NA), 3L); x; z <- "k=v"; regmatches(z, regexec("\\w=\\w", z)) <- "N"; z
#-- regexec-group-not-used
x <- c("ab", "b", "cb")
regmatches(x, regexec("(a)?(b)", x))
#-- match-data-empty-headings
regexpr("(a)", character(0), perl = TRUE); regexpr("(a)(b)?", NULL, perl = TRUE); g <- function(v, nm) matrix(v, 0, length(nm), dimnames = list(NULL, nm)); for (nm in list("", c("a", ""), c("", "a"), c("", NA))) { print(g(integer(0), nm)); print(g(double(0), nm)); print(g(character(0), nm)); print(g(logical(0), nm)) }
#-- regexec-argument-order
L <- function(n, v) { cat(n, ""); v }
p <- "a"; as.vector(regexec(p, "a", perl = {p <- "b"; FALSE})[[1]])
r <- regexec(useBytes = L("useBytes", FALSE), fixed = L("fixed", FALSE), ignore.case = L("ignore.case", FALSE), perl = L("perl", FALSE), text = L("text", "ab"), pattern = L("pattern", "a")); cat("\n")
#-- regmatches-assign-argument-order
L <- function(n, v) { cat(n, ""); v }
x <- "abc"; m <- regexpr("a", x); regmatches(x, invert = {m <- regexpr("b", x); FALSE}, m = m) <- "X"; x
x <- "abc"; m <- regexpr("a", x); `regmatches<-`(value = {x <- "def"; "x"}, x = x, m = m)
x <- "abc"; regmatches(x, invert = L("invert", FALSE), L("m", gregexpr("[ab]", x))) <- L("value", "Z"); x
x <- "abc"; regmatches(x, invert = L("invert", FALSE), m = L("m", regexpr("a", x)))[L("i", 1)] <- L("value", "Z"); x
f <- function(y, ...) { regmatches(y, ...) <- L("value", "Z"); y }; f("abc", invert = L("invert", FALSE), m = L("m", regexpr("b", "abc")))
#-- regmatches-assign-empty-x
L <- function(n, v) { cat(n, ""); v }
x <- character(0); regmatches(x, L("m", stop("not read"))) <- L("value", "Z"); x
`regmatches<-`(L("x", c(a = "b")[0]), L("m", 3), value = L("value", "Z"))
`regmatches<-`(L("x", NULL)); y <- factor(x); regmatches(y, L("m", 1)) <- L("value", 5); y
#-- regmatches-assign-twice
x <- "abc"; regmatches(x, m = regexpr("a", x), m = regexpr("b", x)) <- "X"; x
#-- match-lengths-over-256
s <- strrep(paste0(strrep("a", 300), "b"), 2000); t <- gregexpr("a+", s); length(t[[1]]); t[[1]][2000]; attr(t[[1]], "match.length")[2000]
x <- strrep("\U1F600", 5000); regmatches(x, regexpr("^.", x)) <- "z"; c(nchar(x), substr(x, 1, 2))
#-- regmatches-assign-unused-argument
x <- "abc"; regmatches(x, regexpr("a", x), FALSE, 3) <- "X"
#-- regmatches-assign-twice-in-function
f <- function(y) { regmatches(y, m = regexpr("a", y), m = 2) <- c("X", "Y"); y }; f("abc")
#-- regmatches-element-assign-twice
x <- "abc"; regmatches(x, m = regexpr("a", x), m = 2)[1] <- "X"
#-- regmatches-lengths-differ-order
L <- function(n, v) { cat(n, ""); v }; q <- function(e) tryCatch({ e; cat("done\n") }, error = function(e) cat("|", conditionMessage(e), "\n"))
two <- regexpr("a", c("a", "a")); all <- gregexpr("a", c("a", "a")); x <- "a"
q(regmatches(L("x", x), invert = L("invert", FALSE), m = L("m", two))); q(regmatches(L("x", x), L("m", NULL), L("invert", FALSE)))
q(regmatches(x, L("m", two), L("invert", FALSE)) <- L("value", "Z")); q(regmatches(x, invert = L("invert", FALSE), m = L("m", all)) <- L("value", "Z"))
q(regmatches(x, L("m", two), L("invert", FALSE))[1] <- L("value", "Z")); q(regmatches(x, L("m", all), L("invert", FALSE))[[1]] <- L("value", "Z"))
q(`regmatches<-`(value = L("value", "Z"), x = L("x", x), m = L("m", two))); q(`regmatches<-`(value = L("value", "Z"), invert = L("invert", FALSE), x = L("x", x), m = L("m", two)))
q(`regmatches<-`(value = L("value", "Z"), invert = L("invert", FALSE), x = L("x", x), m = L("m", all))); q(`regmatches<-`(L("x", x), L("m", two)))
f <- function(x, ...) { regmatches(x, ...) <- L("value", "Z"); x }; q(f(x, invert = L("invert", FALSE), m = L("m", two))); q(f(x, L("m", all), L("invert", FALSE)))
#-- regmatches-assign-lengths-differ
x <- "a"; regmatches(x, regexpr("a", c("a", "a"))) <- "Z"
#-- regmatches-assign-lengths-differ-in-function
f <- function(x, ...) regmatches(x, ...) <- "Z"; f("a", gregexpr("a", c("a", "a")))
#-- regmatches-element-assign-lengths-differ
f <- function(x, ...) regmatches(x, ...)[1] <- "Z"; f("a", regexpr("a", c("a", "a")))
#-- regmatches-assign-twice-through-dots
q <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n")); f <- function(x, ...) regmatches(x, ...) <- "Z"; g <- function(x, ...) regmatches(x, ...)[1] <- "Z"
q(f("a", invert = 1, invert = 2)); q(f("a", 1, value = 2)); q(g("a", m = 1, m = 2)); q(g("a", 1, value = 2)); f("a", m = 1, m = 2)
#-- regmatches-element-assign-twice-through-dots
f <- function(x, ...) regmatches(x, ...)[1] <- "Z"; f("a", m = 1, m = 2)
#-- regmatches-assign-unused-through-dots
q <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n")); f <- function(x, ...) regmatches(x, ...) <- "Z"
q(f("a", 1, FALSE, 2L)); q(f("a", 1, FALSE, 1:3, k = c(b = 1.5))); q(f("a", 1, FALSE, c(1L, 3L), NA_integer_)); q(f("a", 1, FALSE, NULL, "s")); q(f("a", 1, FALSE, stop("inner")))
f("a", m = {cat("not read"); 1}, FALSE, {cat("read "); c("j", "k")})
#-- regmatches-element-assign-unused-through-dots
f <- function(x, ...) regmatches(x, ...)[1] <- "Z"; m <- regexpr("a", "a"); f("a", m, m = 1, invert = FALSE, k = 1 + 1)
#-- regmatches-assign-under-another-name
L <- function(n, v) { cat(n, ""); v }; q <- function(e) tryCatch({ v <- e; print(v) }, error = function(e) cat("|", conditionMessage(e), "\n"))
x <- "abc"; h <- regmatches; `h<-` <- `regmatches<-`; two <- c("b", "b"); q({h(x, L("m", gregexpr("b", two)), L("invert", FALSE)) <- L("value", "1"); x}); q({h(x, L("m", regexpr("b", two)), L("invert", FALSE))[1] <- L("value", "1"); x})
q({h(x, invert = L("invert", FALSE), m = L("m", regexpr("b", x)))[1] <- L("value", "1"); x}); f <- function(x, ...) { h(x, ...)[1] <- "Z"; x }; f("abc", regexpr("b", "abc")); h(x, m = 1, m = 2) <- "Z"
#-- regmatches-assign-unused-whole-numbers
q <- function(e) tryCatch(e, error = function(e) cat(conditionMessage(e), "\n")); f <- function(x, ...) regmatches(x, ...) <- "Z"
q(f("a", 1, FALSE, 3:1, k = 5:4)); q(f("a", 1, FALSE, integer(0))); q(f("a", 1, FALSE, 99999L, c(2L, 4L)))
#-- regexec-fixed-longest
p <- strrep("a", 1463); length(regexec(p, p, fixed = TRUE)[[1]])
