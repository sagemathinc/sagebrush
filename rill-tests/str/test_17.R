# Rill corpus: grepl, grep, sub and gsub with fixed = TRUE, and with patterns that have no special character
# (R 4.5.3): NA, names, factors, vector patterns, value and invert. Each case runs in a fresh R session; its recorded
# output is test_17.out.json (run.py --regen).
#-- first-hour-33
strsplit("a,b,c", ",")
grepl("an", c("banana", "apple"))
sub("a", "A", "banana")
gsub("a", "A", "banana")
#-- grepl-basic
grepl("an", c("banana", "apple")); grepl(".", c("a.b", "ab"), fixed = TRUE); grepl("a", c("é a", "A", "")); grepl("é", c("été", "ete"))
grepl("(", "f(x)", fixed = TRUE); grepl("a b", "a b", perl = TRUE); grepl("\n", "a\nb"); grepl("-", "a-b"); grepl("日", "本日")
#-- grepl-coerced
grepl("a", factor(c("a", "b", NA))); grepl("1", c(1.5, NA, 20)); grepl(1, 121); grepl(TRUE, "TRUE"); grepl(factor("u"), c("u", "1"))
grepl("2020", as.Date("2020-01-01")); grepl("a", c(x = "a", y = "b")); grepl("a", matrix(c("a", "b"), 1)); grepl("a", list("a", "b"))
grepl("a", character(0)); grepl("a", NULL)
#-- grepl-vector-pattern
grepl(c("a", "b"), "b")
#-- grepl-empty-pattern-vector
grepl(character(0), "b")
#-- grepl-no-x
grepl("a")
#-- grepl-no-arguments
grepl()
#-- grepl-unused
grepl("a", "a", value = TRUE)
#-- grepl-fixed-ignores
grepl(c("A", "b"), "a", ignore.case = TRUE, perl = TRUE, fixed = TRUE)
#-- grep-indices
x <- c("abc", NA, "", "xya")
grep("a", x); grep("a", x, invert = TRUE); grep("q", x); grep(".", x, fixed = TRUE); grep("a", character(0)); grep("a", NULL)
#-- grep-value
x <- c(p = "abc", q = NA, r = "", s = "xya")
grep("a", x); grep("a", x, value = TRUE); grep("a", x, value = TRUE, invert = TRUE); grep("q", x, value = TRUE)
grep("q", "abc", value = TRUE); grep("a", character(0), value = TRUE); grep("a", c("a", "b"), value = 1)
#-- grep-value-coerced
grep("a", factor(c(x = "abc", y = "b")), value = TRUE); grep("a", factor(c("abc", "b"))); grep("1", c(p = 1, q = 2, r = 11), value = TRUE)
grep("a", matrix(c("a", "b", "ab"), 1), value = TRUE)
#-- grep-vector-pattern
grep(c("a", "b"), c("a", "b"), value = TRUE)
#-- sub-gsub-basic
sub("a", "A", "banana"); gsub("a", "A", "banana"); gsub("a", "", "banana"); gsub("aa", "b", "aaaaa"); gsub("a", "aa", "aaa")
gsub(".", "-", "a.b.c", fixed = TRUE); gsub(",", "", "1,234,567"); sub(" ", "", " a b "); gsub("é", "日本", "été"); gsub("a", "é", "xax")
gsub("\\", "/", "a\\b\\c", fixed = TRUE); sub("$", "USD ", "$10", fixed = TRUE)
#-- sub-keeps-attributes
sub("a", "b", c(x = "a", y = NA)); gsub("a", "b", matrix(c("a", "c", "aa", "d"), 2)); sub("a", "b", factor(c(p = "a", q = "c")))
sub("1", "b", c(x = 1, y = 21)); sub("a", 2, "a"); sub("-", "/", as.Date("2020-01-02")); sub("a", TRUE, "a")
sub("a", "x", character(0)); gsub("a", "x", NULL); sub("a", "b", list("a", "c"))
#-- sub-vector-arguments
sub(c("a", "b"), c("x", "y"), "ab")
#-- gsub-vector-replacement-in-a-function
f <- function(x) gsub("a", c("x", "y"), x)
f("aba")
#-- sub-empty-pattern-vector
sub(character(0), "x", "ab")
#-- sub-empty-replacement-vector
sub("a", character(0), "ab")
#-- sub-missing-x
sub("a", "b")
#-- gsub-fixed-ignores
gsub("A", "b", "aA", ignore.case = TRUE, perl = TRUE, fixed = TRUE)
#-- long-text
s <- strrep("ab,", 100000)
nchar(gsub(",", "--", s)); nchar(gsub("ab", "", s)); nchar(sub(",", "", s)); grepl("ba", s); length(strsplit(s, ",")[[1]])
m <- gregexpr("b", s)[[1]]; length(m); m[100000]
