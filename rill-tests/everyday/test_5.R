#-- to-points-1
tryCatch({print(utf8ToInt("a"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-2
tryCatch({print(utf8ToInt("abc\u00e9\u4e2d\U1F600"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-3
tryCatch({print(utf8ToInt(""))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-4
tryCatch({print(utf8ToInt(NA_character_))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-5
tryCatch({print(utf8ToInt(NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-6
tryCatch({print(utf8ToInt(c("a", "b")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-7
tryCatch({print(utf8ToInt(character(0)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-8
tryCatch({print(utf8ToInt(1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-9
tryCatch({print(utf8ToInt(factor("a")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-10
tryCatch({print(utf8ToInt(c(n = "ab")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-11
tryCatch({print(utf8ToInt(NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-12
tryCatch({print(utf8ToInt(list("a")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-13
tryCatch({print(utf8ToInt())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-14
tryCatch({print(utf8ToInt("a", "b"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-15
tryCatch({print(utf8ToInt(y = "a"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-16
tryCatch({print(typeof(utf8ToInt("a")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-1
tryCatch({print(intToUtf8(c(72, 105)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-2
tryCatch({print(intToUtf8(c(72, 105), multiple = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-3
tryCatch({print(intToUtf8(c(72, 105), TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-4
tryCatch({print(intToUtf8(c(72L, NA, 105L)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-5
tryCatch({print(intToUtf8(c(72L, NA, 105L), multiple = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-6
tryCatch({print(intToUtf8(NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-7
tryCatch({print(intToUtf8(NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-8
tryCatch({print(intToUtf8(NULL, TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-9
tryCatch({print(intToUtf8(integer(0)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-10
tryCatch({print(intToUtf8(integer(0), multiple = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-11
tryCatch({print(intToUtf8(0))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-12
tryCatch({print(intToUtf8(c(72, 0, 105)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-13
tryCatch({print(intToUtf8(c(72, 0, 105), multiple = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-14
tryCatch({print(intToUtf8(1114111))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-15
tryCatch({print(intToUtf8(1114112))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-16
tryCatch({print(intToUtf8(55296))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-17
tryCatch({print(intToUtf8(c(55357, 56832)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-18
tryCatch({print(intToUtf8(c(55357, 56832), allow_surrogate_pairs = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-19
tryCatch({print(intToUtf8(c(55357, 56832), multiple = TRUE, allow_surrogate_pairs = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-20
tryCatch({print(intToUtf8(c(72, 55357, 56832), multiple = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-21
tryCatch({print(intToUtf8(c(56832, 55357), allow_surrogate_pairs = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-22
tryCatch({print(intToUtf8(72.9))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-23
tryCatch({print(intToUtf8("72"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-24
tryCatch({print(intToUtf8("a"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-25
tryCatch({print(intToUtf8(TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-26
tryCatch({print(intToUtf8(c(a = 72, b = 73), TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-27
tryCatch({print(intToUtf8(factor("a")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-28
tryCatch({print(intToUtf8(list(72, 73)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-29
tryCatch({print(intToUtf8(72, NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-30
tryCatch({print(intToUtf8(72, "a"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-31
tryCatch({print(intToUtf8(72, c(TRUE, FALSE)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-32
tryCatch({print(intToUtf8(72, multiple = NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-33
tryCatch({print(intToUtf8(1e10))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-34
tryCatch({print(intToUtf8(Inf))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-35
tryCatch({print(intToUtf8(NaN))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-36
tryCatch({print(intToUtf8(matrix(72:73), TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-37
tryCatch({print(intToUtf8())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-38
tryCatch({print(intToUtf8(c(8364, 128512)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-39
tryCatch({print(intToUtf8(utf8ToInt("h\u00e9") + 1L))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-1
tryCatch({print(casefold("AbC"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-2
tryCatch({print(casefold("AbC", upper = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-3
tryCatch({print(casefold(c(a = "AbC", b = NA), TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-4
tryCatch({print(casefold(factor("AbC")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-5
tryCatch({print(casefold(12))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-6
tryCatch({print(casefold("a", NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-7
tryCatch({print(casefold("a", upper = "TRUE"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-8
tryCatch({print(casefold("a", upper = c(TRUE, FALSE)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-9
tryCatch({print(casefold("a", upper = logical(0)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-10
tryCatch({print(casefold("a", 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-11
tryCatch({print(casefold("a", up = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-12
tryCatch({print(casefold(matrix(c("A", "B"), 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-13
tryCatch({print(casefold(NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-14
tryCatch({print(casefold(list("A", 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-15
tryCatch({print(casefold())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-16
tryCatch({print(casefold("\u00c9"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-1
tryCatch({print(make.unique(c("a", "a", "a")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-2
tryCatch({print(make.unique(c("a", "a", "a.1", "a")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-3
tryCatch({print(make.unique(c("a", "a.1", "a", "a")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-4
tryCatch({print(make.unique(c("a", "b", "a"), sep = "_"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-5
tryCatch({print(make.unique(c("a", "a"), sep = ""))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-6
tryCatch({print(make.unique(c("a", NA, "a", NA)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-7
tryCatch({print(make.unique(character(0)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-8
tryCatch({print(make.unique(c("", "", "")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-9
tryCatch({print(make.unique(c(x = "a", y = "a")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-10
tryCatch({print(make.unique(factor(c("a", "a"))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-11
tryCatch({print(make.unique(c(1, 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-12
tryCatch({print(make.unique(NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-13
tryCatch({print(make.unique(list("a", "a")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-14
tryCatch({print(make.unique("a", sep = 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-15
tryCatch({print(make.unique(c("a", "a"), sep = c("_", "-")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-16
tryCatch({print(make.unique(c("a", "a"), sep = NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-17
tryCatch({print(make.unique(c("a", "a"), sep = NA_character_))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-18
tryCatch({print(make.unique(c("a", "a"), sep = character(0)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-19
tryCatch({print(make.unique(c("a", "a"), sep = NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-20
tryCatch({print(make.unique())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-21
tryCatch({print(make.unique(matrix(c("a", "a"), 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-22
tryCatch({print(make.unique(c("a", "a"), "-"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-23
tryCatch({print(make.unique(names = c("a", "a"), s = "-"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-24
tryCatch({print(make.unique(c("NA", NA, "NA")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-25
tryCatch({print(make.unique(c("a", "a.2", "a", "a", "a.1", "a.1")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-26
tryCatch({print(make.unique(make.unique(c("a", "a")), sep = "."))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-1
tryCatch({print(strtrim("abcdef", 3))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-2
tryCatch({print(strtrim(c("ab", "cde"), c(1, 5)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-3
tryCatch({print(strtrim(c("ab", "cde", "fgh"), 1:2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-4
tryCatch({print(strtrim("abcdef", c(1, 5, 10)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-5
tryCatch({print(strtrim(c(a = "abc", b = "de"), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-6
tryCatch({print(strtrim(NA, 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-7
tryCatch({print(strtrim(c("abc", NA), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-8
tryCatch({print(strtrim("abc", NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-9
tryCatch({print(strtrim("abc", 0))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-10
tryCatch({print(strtrim("abc", -1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-11
tryCatch({print(strtrim("abc", 2.9))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-12
tryCatch({print(strtrim("abc", "2"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-13
tryCatch({print(strtrim("abc", "x"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-14
tryCatch({print(strtrim(123456, 3))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-15
tryCatch({print(strtrim(factor("abc"), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-16
tryCatch({print(strtrim("\u4e2d\u6587\u5b57", 3))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-17
tryCatch({print(strtrim("\u4e2d\u6587\u5b57", 4))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-18
tryCatch({print(strtrim("e\u0301e\u0301", 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-19
tryCatch({print(strtrim("a\u0301", 0))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-20
tryCatch({print(strtrim("\U1F600x", 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-21
tryCatch({print(strtrim("\U1F600x", 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-22
tryCatch({print(strtrim(character(0), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-23
tryCatch({print(strtrim(character(0), integer(0)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-24
tryCatch({print(strtrim("abc", integer(0)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-25
tryCatch({print(strtrim(NULL, 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-26
tryCatch({print(strtrim(matrix(c("abc", "def"), 1), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-27
tryCatch({print(strtrim(list("abc", "de"), 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-28
tryCatch({print(strtrim("abc"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-29
tryCatch({print(strtrim())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-30
tryCatch({print(strtrim("a\tbc", 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-31
tryCatch({print(strtrim("a\nbc", 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-32
tryCatch({print(strtrim("abc", TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-33
tryCatch({print(strtrim("abc", Inf))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-34
tryCatch({print(strtrim("abc", NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-35
tryCatch({print(strtrim(c("abc", "d"), list(1, 2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-36
tryCatch({print(strtrim("abc", 1e10))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-37
tryCatch({print(strtrim(TRUE, 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-38
tryCatch({print(strtrim("a\u200bb", 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-39
tryCatch({print(strtrim("a\u00adb", 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-1
tryCatch({print(capture.output(1 + 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-2
tryCatch({print(capture.output(print("a"), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-3
tryCatch({print(capture.output(x <- 3)); print(x)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-4
tryCatch({print(capture.output(invisible(3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-5
tryCatch({print(capture.output())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-6
tryCatch({print(capture.output(cat("a")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-7
tryCatch({print(capture.output(cat("a\nb")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-8
tryCatch({print(capture.output(cat("a\n\nb\n")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-9
tryCatch({print(capture.output(cat("")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-10
tryCatch({print(capture.output(cat("\n")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-11
tryCatch({print(capture.output(NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-12
tryCatch({print(capture.output(print(data.frame(a = 1:2, b = c("x", "y")))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-13
tryCatch({print(capture.output({1; 2}))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-14
tryCatch({print(capture.output(message("m")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-15
tryCatch({print(capture.output(for (i in 1:3) print(i)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-16
tryCatch({print(capture.output(cat("a"), cat("b"), 3))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-17
tryCatch({print(capture.output(stop("no"))); cat("after")}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-18
tryCatch({tryCatch(capture.output({cat("in"); stop("no")}), error = function(e) cat("E")); cat("after")}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-19
tryCatch({f <- function() {cat("side\n"); invisible(7)}; print(capture.output(y <- f())); print(y)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-20
tryCatch({print(capture.output(capture.output(1), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-21
tryCatch({print(capture.output(print(1), type = "output"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-22
tryCatch({print(capture.output(1, type = "message"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-23
tryCatch({print(capture.output(1, file = NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-24
tryCatch({print(capture.output(1, split = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-25
tryCatch({f <- function(...) capture.output(...); print(f(1, "a"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-26
tryCatch({f <- function(x) capture.output(print(x)); print(f(1:3))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-27
tryCatch({f <- function(x) capture.output(x); print(f(1:3))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-28
tryCatch({g <- function() {capture.output(return(5)); 6}; print(g())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-29
tryCatch({for (i in 1:2) {capture.output(break); cat("not")}; print(i)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-30
tryCatch({print(capture.output(a = 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-31
tryCatch({x <- capture.output(str(list(a = 1))); print(x)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-32
tryCatch({print(length(capture.output(summary(c(1, 2, 3)))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-33
tryCatch({print(paste(capture.output(print(1:3)), collapse = "\n"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-34
tryCatch({capture.output(1)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-35
tryCatch({invisible(capture.output(print(5))); cat("ok")}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-36
tryCatch({print(capture.output(1, 2, append = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-37
tryCatch({x <- 1; capture.output(x <- 2); print(x)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-38
tryCatch({f <- function() {y <- 1; capture.output(y <- 2); y}; print(f())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-39
tryCatch({print(capture.output(cat("\u00e9\n")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-40
tryCatch({print(capture.output(quote(a + b)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-41
tryCatch({print(capture.output(TRUE, NULL, NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-42
tryCatch({print(capture.output(print(letters)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-43
tryCatch({f <- function(...) capture.output(...); print(f(invisible(1), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-44
tryCatch({f <- function(x) capture.output(x); print(f(invisible(1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-45
tryCatch({print(capture.output((invisible(3))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-46
tryCatch({print(capture.output(message("m"), type = "message"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-47
tryCatch({print(capture.output({message("m"); cat("o\n")}, type = "message"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-48
tryCatch({print(capture.output(message("a", appendLF = FALSE), type = "message"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-49
tryCatch({print(capture.output(1, type = "x"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-50
tryCatch({print(capture.output(1, type = "out"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-51
tryCatch({print(capture.output(1, typ = "output"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-52
tryCatch({print(capture.output(1, split = NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-53
tryCatch({print(capture.output(1, append = NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-54
tryCatch({print(capture.output(cat("in"), type = {cat("type\n"); "output"}))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-55
tryCatch({print(capture.output({x <- 1; x}, {x <- 2; x}))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-56
tryCatch({print(capture.output(cat("a\n"), cat("b"), cat("c\n"), cat("d")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-57
tryCatch({print(capture.output(cat("a\r\nb\n")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-58
tryCatch({print(capture.output(cat("a\tb\\\n")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-59
tryCatch({print.foo <- function(x, ...) cat("<foo>\n"); print(capture.output(structure(1, class = "foo")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-60
tryCatch({print.foo <- function(x, ...) stop("bad"); print(capture.output(structure(1, class = "foo"))); cat("after")}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-61
tryCatch({print(sapply(1:3, function(i) capture.output(print(i))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-62
tryCatch({print(capture.output(sapply(1:3, function(i) print(i))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-63
tryCatch({print(capture.output(try(stop("x"), silent = TRUE)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-64
tryCatch({print(capture.output(invisible(capture.output(1))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-65
tryCatch({print(capture.output(print(capture.output(1))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-66
tryCatch({print(do.call(capture.output, list(1, "a")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-67
tryCatch({print(do.call("capture.output", list(quote(x), 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-68
tryCatch({print(lapply(1:2, capture.output))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-69
tryCatch({print(capture.output(nosuch)); cat("after")}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-70
tryCatch({print(class(capture.output(1))); print(names(capture.output(a = 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-71
tryCatch({print(capture.output(writeLines(c("x", "y"))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-72
tryCatch({print(capture.output(cat("x\n", file = stdout())))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-73
tryCatch({print(capture.output(cat("x\n", file = stderr())))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-74
tryCatch({print(capture.output(print(1), print(2), print(3))[2])}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-75
tryCatch({print(capture.output(x <- y <- 2, x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-76
tryCatch({print(capture.output(if (FALSE) 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-77
tryCatch({print(capture.output(NULL, invisible(NULL)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-78
tryCatch({f <- function(n) {if (n == 0) return("x"); capture.output(print(n), return(f(n - 1)))}; print(f(3))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-79
tryCatch({f <- function() {on.exit(cat("bye\n")); 3}; print(capture.output(f()))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-80
tryCatch({print(nchar(capture.output(print(c(a = 1, b = 2)))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-17
tryCatch({print(casefold(stop("a"), upper = stop("b")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-18
tryCatch({print(casefold(NULL, upper = stop("b")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-19
tryCatch({print(casefold(x = NULL, NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-20
tryCatch({print(casefold("a", "x"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-21
tryCatch({print(casefold("a", TRUE, 3))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-22
tryCatch({print(casefold(NA)); print(casefold(TRUE)); print(casefold(NULL, TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-23
tryCatch({print(casefold(c(a = 1), TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-24
tryCatch({print(casefold(as.Date(0), TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-27
tryCatch({print(make.unique(1, sep = stop("b")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-28
tryCatch({print(make.unique(stop("a"), sep = stop("b")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-29
tryCatch({print(make.unique(c("a", "a"), 1, 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-30
tryCatch({print(make.unique(c("b", "a", "b", "a", "b")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-31
tryCatch({print(make.unique(c("a", "a", "a.1", "a.1", "a.1.1")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-40
tryCatch({print(strtrim(stop("a"), stop("b")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-41
tryCatch({print(strtrim(1:3, -1)); cat("x")}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-42
tryCatch({print(strtrim(character(0), -1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-43
tryCatch({print(strtrim(character(0), NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-44
tryCatch({print(strtrim(c("abc", "def"), c(1, NA)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-45
tryCatch({print(strtrim("abc", c(1, NA)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-46
tryCatch({print(strtrim(c("abc", NA), c(2, 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-47
tryCatch({print(strtrim(noquote("abc"), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-48
tryCatch({print(strtrim(as.Date(0), 4))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-49
tryCatch({print(strtrim(c(1.5, 22.25), 3))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-50
tryCatch({print(strtrim(c(a = 123, b = 45), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-51
tryCatch({print(strtrim("abc", factor(2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-52
tryCatch({print(strtrim("abc", 2, 3))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-53
tryCatch({print(strtrim(w = 2, x = "abc"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-17
tryCatch({print(utf8ToInt(as.Date(0)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-18
tryCatch({print(utf8ToInt("\ufffe")); print(utf8ToInt("\U10FFFF"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-19
tryCatch({print(utf8ToInt(c("a", NA)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-20
tryCatch({print(utf8ToInt(c(NA, "a")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-21
tryCatch({print(utf8ToInt(x = "\u00e9") - 200L)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-40
tryCatch({print(intToUtf8(c(NA, 1114112)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-41
tryCatch({print(intToUtf8(c(65, 1114112)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-42
tryCatch({print(intToUtf8(c(65, 1114112), TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-43
tryCatch({print(intToUtf8(c(65, 55296, 66)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-44
tryCatch({print(intToUtf8(c(65, 55296, 66), allow_surrogate_pairs = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-45
tryCatch({print(intToUtf8(c(65, 55296), allow_surrogate_pairs = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-46
tryCatch({print(intToUtf8(c(65, 56832), allow_surrogate_pairs = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-47
tryCatch({print(intToUtf8(65, FALSE, NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-48
tryCatch({print(intToUtf8(65, FALSE, "a"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-49
tryCatch({print(intToUtf8(65, 1)); print(intToUtf8(65, "TRUE")); print(intToUtf8(65, 0)); print(intToUtf8(c(65, 66), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-50
tryCatch({print(intToUtf8(65, TRUE, FALSE, 4))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-51
tryCatch({print(intToUtf8(list(65, "66", TRUE)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-52
tryCatch({print(intToUtf8(list(65, 1:2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-53
tryCatch({print(intToUtf8(as.Date(65)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-54
tryCatch({print(intToUtf8(sum))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-55
tryCatch({print(intToUtf8(c(0, 0))); print(intToUtf8(c(0, NA), TRUE)); print(nchar(intToUtf8(c(0, 65))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-56
tryCatch({print(intToUtf8(65534)); print(utf8ToInt(intToUtf8(65535)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-57
tryCatch({print(intToUtf8(stop("a"), multiple = stop("b")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-58
tryCatch({print(intToUtf8(factor("a"), multiple = NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-59
tryCatch({print(intToUtf8(1:3)); print(intToUtf8(c(10, 9, 34, 92)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-81
tryCatch({print(capture.output(stop("d"), split = stop("s")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-82
tryCatch({print(capture.output(stop("d"), file = stop("f"), split = stop("s")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-83
tryCatch({print(capture.output(stop("d"), file = stop("f"), type = stop("t")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-84
tryCatch({print(capture.output(stop("d"), type = "x", split = stop("s")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-85
tryCatch({print(capture.output(stop("d"), append = stop("a")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-86
tryCatch({print(capture.output(1, split = "a"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-87
tryCatch({print(capture.output(1, split = c(TRUE, FALSE)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-88
tryCatch({print(capture.output(1, split = 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-89
tryCatch({print(capture.output(1, split = NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-90
tryCatch({print(capture.output(1, split = 0))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-91
tryCatch({print(capture.output(1, type = NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-92
tryCatch({print(capture.output(1, type = c("output", "message")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-93
tryCatch({print(capture.output(1, type = "message", split = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-94
tryCatch({print(capture.output(message("a"), type = "message", split = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-95
tryCatch({print(capture.output(1, type = c("message", "output")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-96
tryCatch({print(capture.output(1, type = 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-97
tryCatch({print(capture.output(1, type = NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-98
tryCatch({print(capture.output(1, type = "m"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-99
tryCatch({print(capture.output(1, type = ""))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-100
tryCatch({print(capture.output(1, type = character(0)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-54
tryCatch({print(strtrim(c("abc", "def"), c(1, 2, 3)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-55
tryCatch({print(strtrim(c("abc", "def"), c(1, 2, 3, 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-56
tryCatch({print(strtrim(c("abc", "def"), c(1, 2, NA)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-57
tryCatch({print(strtrim(c("abc", "def", "ghi", "jkl"), 1:2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-58
tryCatch({print(strtrim(character(0), "x"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-59
tryCatch({print(strtrim(character(0), NULL))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-60
tryCatch({print(strtrim("abc", c(2, 1e10)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-61
tryCatch({print(strtrim("abc", list(1:2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-62
tryCatch({print(strtrim("abc", sum))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-63
tryCatch({print(strtrim("abc", "2.7"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-64
tryCatch({print(strtrim("abc", " 2 "))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-65
tryCatch({print(strtrim("abc", NaN))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-66
tryCatch({print(strtrim("abc", FALSE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-67
tryCatch({print(strtrim(c("a\x01b"), 1)); print(nchar(strtrim("a\001b", 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-68
tryCatch({print(nchar(strtrim("\001\002b", 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-69
tryCatch({print(nchar(strtrim("a\u0300\u0301b", 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-70
tryCatch({print(nchar(strtrim("a\u200d\u200db", 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-71
tryCatch({print(nchar(strtrim("\u00ada", 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-72
tryCatch({print(nchar(strtrim("\u0600a", 1))); print(nchar(strtrim("a\ufeffb", 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-73
tryCatch({print(nchar(strtrim("\u1100\u1161a", 2))); print(nchar(strtrim("\u1161a", 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-74
tryCatch({print(nchar(strtrim("\u0378a", 1))); print(nchar(strtrim("\U1F468\u200d\U1F469x", 2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-75
tryCatch({print(nchar(strtrim("\U1F1E9\U1F1EAx", 2))); print(nchar(strtrim("\u2028a", 1))); print(nchar(strtrim("\u0085a", 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-101
tryCatch({print(capture.output(print(1), cat("x"), stop("d")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-102
tryCatch({x <- "k"; print(tryCatch(capture.output({x <- "in"; stop("e")}), error = function(e, ...) x))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-103
tryCatch({f <- function(x, ...) UseMethod("f"); f.default <- function(x, ...) capture.output(x, ...); print(f(1, 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-104
tryCatch({f <- function(x) capture.output(x); print(f())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-105
tryCatch({f <- function(x) capture.output(..1); print(f(1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-106
tryCatch({f <- function(...) capture.output(..2); print(f(1, 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-107
tryCatch({print(capture.output(sys.nframe()))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-108
tryCatch({f <- function() parent.frame(); g <- function() {capture.output(e <- f()); identical(e, environment())}; print(g())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-109
tryCatch({f <- function(...) {capture.output(cat(nargs(), "\n"))}; print(f(1, 2, 3))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-110
tryCatch({f <- function(a) {capture.output(print(match.call()))}; print(f(1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-111
tryCatch({f <- function(a) {capture.output(print(missing(a)))}; print(f())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-112
tryCatch({f <- function() {capture.output(assign("q", 5)); q}; print(f())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-113
tryCatch({f <- function() {capture.output(print(ls()), aa <- 1); ls()}; print(f())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-114
tryCatch({f <- function() {capture.output(on.exit(cat("E\n"))); cat("b\n"); 1}; print(f())}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-60
tryCatch({print(intToUtf8(c(55357, 0, 56832), allow_surrogate_pairs = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-61
tryCatch({print(intToUtf8(65, TRUE, TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-62
tryCatch({print(intToUtf8(integer(0), TRUE, TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-63
tryCatch({print(intToUtf8(NULL, multiple = NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-64
tryCatch({print(intToUtf8(c(65, 1e10)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-65
tryCatch({print(intToUtf8(c("65", " 66 ", "0x43")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-66
tryCatch({print(intToUtf8(c(65, NA, 55296), TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-67
tryCatch({print(intToUtf8(-0.5))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-68
tryCatch({print(intToUtf8(0.5))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-69
tryCatch({print(intToUtf8(NULL, allow_surrogate_pairs = NA))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-32
tryCatch({print(make.unique(c(NA, NA, NA)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-33
tryCatch({print(make.unique(c("NA", NA, "NA", NA)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-34
tryCatch({print(make.unique(c(NA_character_, NA_character_, NA_character_)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-35
tryCatch({print(make.unique(c(NA, "NA", "NA", NA, "NA.1")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-36
tryCatch({print(make.unique(c("a", "a"), sep = "%d"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-37
tryCatch({print(make.unique(c("a", "a"), sep = factor("x")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- unique-38
tryCatch({print(make.unique(c("a", "a"), sep = c(n = "_")))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-76
tryCatch({print(strtrim(character(0), sum))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-77
tryCatch({print(strtrim(character(0), list(1:2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-78
tryCatch({print(nchar(strtrim("\u4e2d\u0301", 1)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-79
tryCatch({print(strtrim("\u4e2da", 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-80
tryCatch({print(strtrim("a\u4e2db", 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-81
tryCatch({print(strtrim(NULL, "x"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-82
tryCatch({print(strtrim(sum, 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-83
tryCatch({print(strtrim(quote(abc), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-25
tryCatch({print(casefold(noquote("a"), TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-26
tryCatch({print(casefold(quote(a), TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-27
tryCatch({print(casefold(sum))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-28
tryCatch({print(casefold(factor(c(x = "A"))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-29
tryCatch({print(casefold("a", upper = NULL));}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-30
tryCatch({print(casefold("a", upper = list(TRUE)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-31
tryCatch({print(casefold(upper = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-32
tryCatch({x <- c(a = "Q"); x[["a"]] <- casefold(x[["a"]]); print(x)}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-33
tryCatch({print(sapply(c("aB", "Cd"), casefold, upper = TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-22
tryCatch({print(sapply(c("aB", "Cd"), utf8ToInt))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-70
tryCatch({print(vapply(list(72:74, 75L), intToUtf8, ""))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-84
tryCatch({print(Map(strtrim, c("abc", "def"), 1:2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-85
tryCatch({print(do.call(strtrim, list("abc", 2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-86
tryCatch({f <- strtrim; print(f("abc", 1))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-string-71
tryCatch({print(rev(utf8ToInt("abc"))); print(intToUtf8(rev(utf8ToInt("abc"))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-87
tryCatch({print(chartr("a", "b", strtrim("aaa", 2)))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- to-points-23
tryCatch({utf8ToInt <- function(x) "mine"; print(utf8ToInt("a"))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-34
tryCatch({print(casefold(noquote(c(a = "aB"))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-88
tryCatch({print(strtrim(noquote(c(a = "abc")), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-35
tryCatch({print(casefold(matrix(c("A", "B"), 1, dimnames = list("r", c("X", "Y")))))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- trim-89
tryCatch({print(strtrim(matrix(c("Abc", "Bcd"), 1, dimnames = list("r", c("X", "Y"))), 2))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-115
tryCatch({print(capture.output(a = 1, b = invisible(2), 3))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- case-36
tryCatch({print(casefold(list(a = "A", b = "B"), TRUE))}, error = function(e) cat(conditionMessage(e), "\n"))
#-- capture-116
print.foo <- function(x, ...) {cat("<foo>\n"); invisible(x)}; f <- function() {print.foo <- function(x, ...) cat("inner\n"); capture.output(structure(1, class = "foo"))}; print(f())
#-- capture-117
print.foo <- function(x, ...) stop("bad"); r <- tryCatch(capture.output({cat("x\n"); structure(1, class = "foo")}), error = function(e, ...) conditionMessage(e)); print(r)
#-- capture-118
format.foo <- function(x, ...) "FOO"; print.foo <- function(x, ...) cat(format(x), "\n"); a <- structure(list(1), class = "foo"); z <- capture.output(a, print(a)); print(z)
#-- capture-119
print.foo <- function(x, ...) cat("<foo>\n"); z <- capture.output(list(structure(1, class = "foo"))); print(z)
#-- capture-120
capture.output(1, "a")
#-- capture-121
capture.output(x <- 1)
#-- capture-122
x <- capture.output(cat("a\n"), type = "output"); x
#-- capture-123
f <- function() {capture.output(return(1)); 2}; f()
#-- capture-124
h <- function() sys.nframe(); print(h()); print(capture.output(h()))
#-- capture-125
h <- function() sys.nframe(); f <- function() capture.output(h()); print(f())
#-- capture-126
h <- function() sys.nframe(); f <- function(...) capture.output(...); print(f(h()))
#-- capture-127
h <- function() sys.nframe(); f <- function(x) capture.output(x); print(f(h()))
#-- capture-128
f <- function() capture.output(sys.nframe()); print(f())
#-- warns-1
print(utf8ToInt(c("a", "b")))
#-- warns-2
print(intToUtf8(c(55357, 56832), multiple = TRUE, allow_surrogate_pairs = TRUE))
#-- warns-3
print(intToUtf8("a"))
#-- warns-4
print(intToUtf8(1e10))
#-- warns-5
print(intToUtf8(Inf))
#-- warns-6
strtrim("abc", "x")
#-- warns-7
strtrim("abc", Inf)
#-- warns-8
strtrim("abc", 1e10)
#-- warns-9
print(utf8ToInt(c("a", NA)))
#-- warns-10
print(utf8ToInt(c(NA, "a")))
#-- warns-11
strtrim("abc", c(2, 1e10))
#-- use-1
print(capture.output(warning("w")))
#-- use-2
f <- function(x) {warning("low"); x}
print(capture.output(f(2)))
#-- use-3
f <- function(x) stop("none")
capture.output(f(2))
#-- use-4
capture.output({cat("lost\n"); stop("no")})
#-- use-5
x <- capture.output(print(summary(c(1.5, 2, 10))))
cat(x, sep = "\n")
#-- use-6
df <- data.frame(id = 1:3, name = c("x", "yy", "zzz"))
cat(paste0("# ", capture.output(df)), sep = "\n")
#-- use-7
log <- character(0)
for (i in 1:3) log <- c(log, capture.output(cat("step", i, "\n")))
print(log)
#-- use-8
caesar <- function(s, k) {p <- utf8ToInt(s); up <- p >= 65 & p <= 90; p[up] <- (p[up] - 65 + k) %% 26 + 65; intToUtf8(p)}
print(caesar("HELLO, WORLD", 3))
print(caesar(caesar("HELLO, WORLD", 3), -3))
#-- use-9
s <- "level"; print(s == intToUtf8(rev(utf8ToInt(s))))
#-- use-10
x <- c("apple", "fig", "banana")
cat(paste0(formatC(strtrim(x, 4), width = -6), "|"), sep = "\n")
#-- use-11
cat("after\n", capture.output(cat("kept")), "\n")
#-- use-12
g <- function() {capture.output({f <- function(x) strtrim(x, -1); f("a")}); 1}
g()
#-- use-13
g <- function() {capture.output(stop("deep")); 1}
g()
#-- use-14
x <- capture.output(f <- function() warning("late"), f())
#-- widths-1
p <- c(1:767, 4352, 4448, 8203, 12353, 57344, 64110, 65281, 128512, 173824, 196606, 196607, 262142, 917505, 1114111)
w <- sapply(0:2, function(k) nchar(strtrim(paste0(intToUtf8(p, TRUE), "a"), k)))
cat(colSums(w), "\n")
print(p[w[, 2] == 0])
#-- nested-1
f <- function(n) if (n == 0) 0 else {capture.output(r <- f(n - 1)); r + 1}
print(f(19))
cat(tryCatch(f(20), error = function(e) conditionMessage(e)), "\n")
print(f(19))
print(capture.output(cat("still\n")))
#-- nested-2
f <- function(n) if (n == 0) 0 else {capture.output(r <- f(n - 1), type = "message"); r + 1}
print(f(25))
#-- nested-3
f <- function(n) if (n == 0) 0 else {capture.output(r <- f(n - 1), split = TRUE); r + 1}
cat(tryCatch(f(20), error = function(e) conditionMessage(e)), "\n")
#-- header-1
casefold("a", NA)
#-- header-2
casefold(sum)
#-- header-3
strtrim(sum, 1)
