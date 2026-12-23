# Rill corpus: regexpr, gregexpr, regmatches and strsplit with fixed = TRUE, and with patterns that have no special
# character (R 4.5.3): attributes, UTF-8 positions, NA, names, invert. index.type and useBytes are there only when the
# pattern and every text are ASCII. Each case runs in a fresh R session; its recorded output is test_18.out.json
# (run.py --regen).
#-- regexpr-ascii
regexpr("a", c("banana", NA, "", "xyz")); regexpr("an", "banana"); regexpr(".", "a.b", fixed = TRUE); regexpr("a", "b", perl = TRUE)
regexpr("a", character(0)); regexpr("a", NA); regexpr("a", c(x = "a", y = "b")); regexpr("1", 21); regexpr("a", factor("ba"))
#-- regexpr-utf8
regexpr("t", c("été", "x")); regexpr("é", "t"); regexpr("本", "日本", fixed = TRUE); regexpr("a", c("é", NA), perl = TRUE)
#-- regexpr-vector-pattern
regexpr(c("a", "b"), "b")
#-- regexpr-empty-pattern-vector
regexpr(character(0), "b")
#-- regexpr-missing-text
regexpr("a")
#-- gregexpr-ascii
gregexpr("a", c("banana", NA, "", "xyz")); gregexpr("aa", "aaaaa", fixed = TRUE); gregexpr("a", c(x = "a")); gregexpr("a", character(0))
#-- gregexpr-utf8
gregexpr("t", c("été", "tt")); gregexpr("é", c("aéé日é", NA), fixed = TRUE)
#-- match-vector-operations
m <- regexpr("@", c("ann@x.org", "bob", "c@d"), fixed = TRUE)
m > 0; m[m > 0]; m[1]; m[[3]]; m - 1L; 1 + m; -m; m / 2; !m; m > 0 & TRUE; m + 1:6; m == -1
attr(m, "match.length"); as.integer(m); as.vector(m); c(m); paste(m); which(m > 0); sum(m > 0); max(m); length(m)
substr(c("ann@x.org", "bob", "c@d"), 1, m - 1); ifelse(m > 0, m, NA)
#-- match-lists
g <- gregexpr("a", c("banana", "b", "aa"))
sapply(g, function(m) sum(m > 0)); lengths(g); unlist(g); g[[1]][2]; sapply(c("ab", "ba"), function(w) regexpr("b", w))
list(a = regexpr("b", "ab"), 2)
#-- regmatches-regexpr
x <- c(p = "banana", q = NA, r = "", s = "xyan")
regmatches(x, regexpr("an", x)); regmatches(x, regexpr("q", x)); regmatches("abc", regexpr("q", "abc"))
regmatches(x, regexpr("an", x), invert = TRUE); regmatches(121, regexpr("2", 121)); regmatches(character(0), regexpr("b", character(0)))
#-- regmatches-gregexpr
x <- c(p = "banana", q = NA, r = "", s = "xyan")
regmatches(x, gregexpr("an", x)); regmatches(x, gregexpr("an", x), invert = TRUE); regmatches(x, gregexpr("an", x), invert = NA)
regmatches(factor("banana"), gregexpr("an", "banana")); lengths(regmatches(x, gregexpr("a", x)))
#-- regmatches-utf8
x <- c("été", "t"); regmatches(x, gregexpr("t", x)); regmatches(x, gregexpr("t", x), invert = TRUE); regmatches(x, regexpr("t", x))
#-- regmatches-other-text
regmatches(c("ab", NA), gregexpr("b", c("ab", "bb")), invert = TRUE); regmatches(c("ab", "b"), gregexpr("b", c(NA, "b")))
regmatches(c(NA, "b"), regexpr("b", c("ab", "b"))); regmatches("ab", gregexpr("b", "abab"))
#-- regmatches-lengths
regmatches(c("abc", "b"), regexpr("b", "abc"))
#-- strsplit-basic
strsplit("a,b,c", ","); strsplit(c("a,b", "", ",", "a,", ",a", "a,,b", ",,"), ","); strsplit("a.b.c", ".", fixed = TRUE)
strsplit(c(x = "a b", y = "c"), " "); strsplit("aaa", "aa", fixed = TRUE); strsplit("été", "t"); strsplit("a1b", 1)
strsplit("a, b, c", ", "); strsplit("2024-01-05", "-", perl = TRUE)
#-- strsplit-vector-split
strsplit(c("a,b;c", "a,b;c", "a,b;c"), c(",", ";")); strsplit(c("a,b", "a,b", "a,b"), c(",", "", NA)); strsplit("a,b", c(",", ";"))
#-- strsplit-empty
strsplit(character(0), ","); strsplit("a b", NULL); strsplit("a b", character(0)); strsplit(matrix(c("a b", "c d"), 1), " ")
#-- strsplit-factor
strsplit(factor("a,b"), ",")
#-- strsplit-number-in-a-function
f <- function(x) strsplit(x, ",")
f(1)
#-- strsplit-null
strsplit(NULL, ",")
#-- strsplit-missing-split
strsplit("a b")
#-- strsplit-fixed-perl
strsplit("a b", " ", perl = TRUE, fixed = TRUE)
#-- strsplit-applied
words <- strsplit(c("the quick fox", "jumps over"), " ")
sapply(words, length); lapply(words, toupper); sapply(words, "[", 1); unlist(words); sapply(words, paste, collapse = "-")
do.call(rbind, strsplit(c("a:1", "b:2"), ":")); table(strsplit("mississippi", "")[[1]])
paste(rev(strsplit("stressed", "")[[1]]), collapse = "")
