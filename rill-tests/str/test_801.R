# Rill corpus: strrep, chartr and strtoi (R 4.5.3): NA, zero-length and vector arguments, names, coercion, ranges,
# bases, overflow and errors. Each case runs in a fresh R session; its recorded output is test_801.out.json
# (run.py --regen).
#-- strrep-basic
strrep("ab", 3); strrep(c("a", "b", "c"), 1:3); strrep("-", 0:3); strrep(c("a", "b", "c"), 1:2)
strrep("", 5); strrep("é日", 2); strrep("a", 2.9); strrep(times = 2, x = "z")
#-- strrep-na-and-empty
strrep(c("a", NA), 2); strrep("a", c(1, NA)); strrep("a", NaN); strrep(NA, -1)
strrep(character(0), 2); strrep("a", integer(0)); strrep(NULL, 2); strrep("a", NULL)
#-- strrep-names
strrep(c(x = "a", y = "b"), 2); strrep(c(x = "a", y = "b"), 1:4); strrep(c(x = "a"), 1:2); strrep("a", c(p = 1, q = 2))
strrep(c(x = 1, y = 2), 2); strrep(matrix(c("a", "b"), 1), 2)
#-- strrep-coercion
strrep(1.5, 2); strrep(TRUE, 2); strrep(factor("u"), 2); strrep(as.Date("2020-01-02"), 2); strrep("a", "2"); strrep("a", TRUE)
#-- strrep-times-warnings
e <- function(expr) tryCatch(suppressWarnings(expr), error = function(e) conditionMessage(e))
e(strrep("a", c("1", "z"))); e(strrep("a", 3e9))
#-- strrep-negative
strrep("a", c(1, -1))
#-- strrep-too-long
e <- function(expr) tryCatch(suppressWarnings(expr), error = function(e) conditionMessage(e))
e(strrep("é", 1.1e9))
#-- strrep-missing-times
strrep("a")
#-- strrep-in-a-function
rule <- function(n) strrep("=", n)
cat(rule(20), "\n"); cat(paste0(strrep(" ", 3:1), strrep("*", c(1, 3, 5))), sep = "\n"); cat("\n"); rule(-1)
#-- chartr-basic
chartr("abc", "xyz", "aabbcc"); chartr("ab", "xyz", "aabbcc"); chartr("aa", "xy", "aba"); chartr("", "a", "abc")
chartr("é日", "e本", "été 日"); chartr("a", "é", c(x = "banana", y = NA)); chartr("a", "b", matrix(c("a", "c"), 1))
#-- chartr-ranges
chartr("a-c", "A-C", "abcd-"); chartr("a-zA-Z", "n-za-mN-ZA-M", "Hello, World"); chartr("a-", "xy", "a-b")
chartr("-a", "xy", "a-b"); chartr("a-c-e", "1-34-5", "abcde-"); chartr("abc", "d-f", "cab"); chartr("é-ü", "a-z", "éêë")
#-- chartr-empty-and-coerced
chartr("a", "b", character(0)); chartr("a", "b", NULL); chartr("a", "b", NA); chartr("a", "b", factor(c("a", "c")))
chartr("1", "2", 121); chartr("T", "t", TRUE)
#-- chartr-old-longer
chartr("abc", "xy", "aabbcc")
#-- chartr-old-longer-range
chartr("a-c", "A-", "abc")
#-- chartr-decreasing
chartr("c-a", "A-C", "abc")
#-- chartr-decreasing-dash
chartr("a--", "xyz", "a-b")
#-- chartr-na-old
chartr(NA, "a", "abc")
#-- chartr-na-new
chartr("a", NA_character_, "abc")
#-- chartr-number-new
chartr("a", 2, "a")
#-- chartr-vector-old-new
chartr(c("a", "b"), c("x", "y"), "abc")
#-- chartr-vector-old-empty-new
chartr(c("a", "b"), character(0), "abc")
#-- chartr-noncharacter
chartr("a", "b", c("a", "a\uffff"))
#-- strtoi-bases
strtoi("777", 8L); strtoi(c("ff", "0xFF", "0XfF"), 16L); strtoi(c("zz", "ZZ", "0x1"), 36L); strtoi("101", base = 2)
strtoi(c("08", "077", "0x1F", "12"), base = 10L); strtoi("a", 11)
#-- strtoi-automatic-base
strtoi(c("77", "077", "0x1F", "0", "00", "08", "-0x1F", "-077", "0b11", "0x", "0xg")); strtoi(c("077", "0x1F", "12"), 0L)
#-- strtoi-invalid-text
strtoi(c("", " ", "12 ", " 12", "\t\n12", "+12", "-12", "- 12", "+-12", "-", "1.5", "1e3", "1_0", "12é", "１２"), 10L)
strtoi(c("12", "0x", "x", "g"), 2); strtoi(c("0x", "g"), 16)
#-- strtoi-overflow
strtoi(c("2147483647", "2147483648", "-2147483647", "-2147483648", "99999999999999999999999"), 10L)
strtoi(c("7fffffff", "80000000", "ffffffff"), 16L); strtoi(strrep("9", 1000), 10L); strtoi(paste0(strrep("0", 1000), "7"), 10L)
#-- strtoi-na-empty-coerced
strtoi(c("a", "10", NA), 16); strtoi(character(0), 10); strtoi(NULL, 10); strtoi(12, 10); strtoi(1e5, 10); strtoi(factor("12"), 10)
strtoi(c(x = "1", y = "2"), 10); strtoi("10", c(8, 16)); strtoi("1", "10"); strtoi("1", 10.9)
#-- strtoi-base-1
strtoi("1", 1)
#-- strtoi-base-37
strtoi(character(0), 37L)
#-- strtoi-base-na
strtoi("1", NA)
#-- strtoi-base-text
strtoi("1", "x")
#-- strtoi-binary-digits
bits <- strsplit("10110", "")[[1]]
sum(strtoi(bits, 2) * 2^(4:0)); strtoi("10110", base = 2)
#-- text-order-missing
# the arguments before a missing one run, those after it don't
say <- function(n, v) { cat(n, ""); v }
missing_one <- function(e) if (inherits(try(e, silent = TRUE), "try-error")) cat("error\n")
missing_one(grep(x = say("x", "a")))
missing_one(grep(say("pattern", "a"), value = say("value", TRUE)))
missing_one(grepl(x = say("x", "a"), fixed = say("fixed", TRUE)))
missing_one(grepl(say("pattern", "a")))
missing_one(gsub(say("pattern", "a"), x = say("x", "a")))
missing_one(sub(replacement = say("replacement", "a"), x = say("x", "a")))
missing_one(gregexpr(say("pattern", "a")))
missing_one(strsplit(fixed = say("fixed", TRUE), say("x", "a")))
missing_one(regmatches(say("x", "a"), invert = say("invert", TRUE)))
missing_one(chartr(say("old", "a"), x = say("x", "a")))
missing_one(strrep(say("x", "a")))
missing_one(strtoi(base = say("base", 10L)))
#-- grep-missing-both
f <- function() grep()
f()
#-- grep-missing-x
f <- function() grep("a")
f()
#-- strsplit-x-before-missing-split
strsplit(stop("x first"))
#-- gsub-missing-replacement
f <- function() gsub("a", x = { cat("ran\n"); "a" })
f()
#-- regmatches-invert-invisible
regmatches("abc", regexpr("b", "abc"), invert = invisible(FALSE))
#-- outer-text-missing
e <- function(expr) tryCatch(suppressWarnings(expr), error = function(e) conditionMessage(e))
e(outer("a", "b", sub, fixed = { cat("not reached"); TRUE }))
#-- regmatches-invert-last
x <- c("hello", "world")
regmatches({ cat("x\n"); x }, invert = { cat("invert\n"); TRUE }, m = { cat("m\n"); regexpr("l", x) })
#-- strtoi-base-converts-every-element
e <- function(expr) tryCatch(suppressWarnings(expr), error = function(e) conditionMessage(e))
e(strtoi("10", c(2, 1e10)))
#-- gsub-wide-for-long
gsub(strrep("ab", 5000), "\u00e9\U0001F600", paste0(strrep("ab", 10000), "c"), fixed = TRUE)
