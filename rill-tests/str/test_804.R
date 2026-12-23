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
