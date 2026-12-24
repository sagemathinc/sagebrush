#-- writetab-2
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.csv(df)
#-- writetab-6
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df, col.names = FALSE)
#-- writetab-10
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
tryCatch({ write.table(df, row.names = c("p","q")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-14
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df, qmethod = "double")
#-- writetab-18
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df, quote = c(1, 2))
#-- writetab-22
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
suppressWarnings({ write.csv(df, sep = ";") })
#-- writetab-26
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
suppressWarnings(write.csv(df, qmethod = "escape"))
#-- writetab-30
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.csv(df, eol = "\n\n")
#-- writetab-34
write.csv(c(a=1,b=2))
#-- writetab-38
write.table(matrix(c("a","b","c","d"), 2))
#-- writetab-42
write.table(NULL)
#-- writetab-46
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df[, 0])
#-- writetab-50
write.table(data.frame(x = c(-0.0, NaN, Inf, -Inf, NA)))
#-- writetab-54
write.csv(data.frame(`a b` = 1, `c"d` = 2, check.names = FALSE))
#-- writetab-58
write.csv(head(mtcars, 3))
#-- writetab-62
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df, sep = "")
#-- writetab-66
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
tryCatch({ write.table(df, dec = "") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-70
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df, row.names = 1:3)
#-- writetab-74
print(is.null(write.csv(1)))
#-- writetab-78
write.table(c(0.1, 100000, 1e-300))
#-- writetab-82
write.table(1:2, col.names = NA)
#-- writetab-86
write.csv(data.frame(a=1:2, b=c("s","t"), row.names=c("p","q\"r")), quote = 2)
#-- writetab-90
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, foo = 1) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-94
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
suppressWarnings(write.csv(df, col.names = TRUE))
#-- writetab-98
options(scipen = 100); write.table(data.frame(x = c(1e20, 1e-20)))
#-- writetab-102
write.table(data.frame(a = TRUE, b = 2L), quote = 1:2)
#-- writetab-106
tryCatch({ write.table(data.frame(a = "u"), quote = NULL) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-110
tryCatch({ write.table(data.frame(a = "u"), row.names = NULL) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-114
write.table(data.frame(a = "u"), col.names = "z")
#-- writetab-118
p <- tempfile()
write.table(data.frame(a = "u", b = 1), col.names = c("p", NA))
#-- writetab-122
write.table(data.frame(a = NA_character_), na = "\"")
#-- writetab-126
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df, sep = "\"")
#-- writetab-130
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
suppressWarnings(write.table(df, p, append = TRUE)); suppressWarnings(write.table(df, p, append = TRUE, col.names = FALSE)); rd()
#-- writetab-134
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
write.csv(df, file(p)); rd()
#-- writetab-138
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
writeLines("old", p); tryCatch(write.table(df, p, dec = "ab"), error = function(e) cat("no\n")); rd()
#-- writetab-142
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, file = NULL) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-146
write.table(1:2, "")
#-- writetab-150
write.table(matrix(c(TRUE, NA), 1))
#-- writetab-154
write.table(matrix("a\"b"), qmethod = "double")
#-- writetab-158
write.table(table(g = c("a", "b", "a")))
#-- writetab-162
write.csv(aggregate(mpg ~ cyl, data = mtcars, FUN = mean), row.names = FALSE)
#-- writetab-166
write.table(character(0))
#-- writetab-170
write.table(list(a = 1:2, b = 3))
#-- writetab-174
write.table(factor(c("a", NA)))
#-- writetab-178
write.table(data.frame(x = c(5e-324, 1.7976931348623157e308, 2^-1074 * 3)))
#-- writetab-182
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table({cat("x\n"); df}, {cat("file\n"); ""}, quote = {cat("quote\n"); FALSE}, sep = {cat("sep\n"); ","}, eol = {cat("eol\n"); "\n"}, na = {cat("na\n"); "NA"}, dec = {cat("dec\n"); "."}, row.names = {cat("rn\n"); TRUE}, col.names = {cat("cn\n"); TRUE}, qmethod = {cat("qm\n"); "escape"}, append = {cat("app\n"); FALSE}, fileEncoding = {cat("fe\n"); ""})
#-- writetab-186
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table({cat("x\n"); df}, {cat("file\n"); ""}, quote = {cat("quote\n"); FALSE}, sep = {cat("sep\n"); ","}, row.names = {cat("rn\n"); "a"}, col.names = {cat("cn\n"); "b"}) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-190
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df, qmethod = NULL)
#-- writetab-194
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, append = NULL) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-198
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.csv(df, row.names = 1) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-202
write.csv("a", row.names = FALSE)
#-- writetab-206
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
t <- function(n, v) { cat(n, ""); v }
suppressWarnings({ write.csv(df, sep = t("sep", ";"), dec = t("dec", ","), col.names = t("cn", FALSE), append = t("app", TRUE), qmethod = t("qm", "escape")) })
#-- writetab-210
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
writeLines("old", p); suppressWarnings(write.csv(df, p, TRUE)); rd()
#-- writetab-214
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
suppressWarnings(write.table(df, append = TRUE, col.names = NA))
#-- writetab-218
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
con <- file(p, "w"); suppressWarnings(write.table(df, con, append = TRUE)); suppressWarnings(write.table(df, con)); close(con); rd()
#-- writetab-222
t <- function(n, v) { cat(n, ""); v }
write.table(t("x", matrix(1:4, 2)), t("file", ""), append = t("app", FALSE), quote = t("q", TRUE), sep = t("sep", " "), eol = t("eol", "\n"), na = t("na", "NA"), dec = t("dec", "."), row.names = t("rn", TRUE), col.names = t("cn", TRUE), qmethod = t("qm", "double"), fileEncoding = t("fe", ""))
#-- writetab-226
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
t <- function(n, v) { cat(n, ""); v }
write.csv(t("x", df), t("file", p), quote = t("q", TRUE), eol = t("eol", "\n"), na = t("na", "NA"), row.names = t("rn", FALSE), fileEncoding = t("fe", ""))
#-- writetab-230
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df[, 0], quote = FALSE)
#-- writetab-234
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.csv(df[0, ], row.names = FALSE)
#-- writetab-238
write.table(matrix(1:2, 2)[, 0], row.names = FALSE)
#-- writetab-242
write.table(c(1, b = 2, 3))
#-- writetab-246
write.table(list(`a b` = 1))
#-- writetab-250
tryCatch({ write.table(list(a = 1, b = NULL)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-254
tryCatch({ write.table(data.frame(a = 2.5), dec = "·") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-258
write.table(matrix(c(NaN, 1)), na = "m")
#-- writetab-262
write.table(data.frame(a = factor(c("a", "b"))), quote = numeric(0))
#-- writetab-266
write.table(table(mtcars$cyl))
#-- writetab-270
write.table(array(1:3, 3, list(c("a", "b", "c"))))
#-- writetab-274
write.csv(rbind(1:2, 3:4))
#-- writetab-278
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.csv(df, na = "-", row.names = FALSE, quote = FALSE)
#-- writetab-282
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
suppressWarnings(write.csv2(df, sep = ","))
#-- writetab-286
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df, row.names = FALSE, col.names = c("z", "w"), quote = 2)
#-- writetab-290
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df, col.names = c(1.5, 2))
#-- writetab-294
write.table(matrix(c("a", "b"), 1), quote = numeric(0))
#-- writetab-298
write.csv(NULL, row.names = FALSE)
#-- writetab-302
write.table("x", quote = FALSE, row.names = FALSE, col.names = FALSE)
#-- writetab-306
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df$a)
#-- writetab-310
write.table(data.frame(x = c(TRUE, NA), y = c(NA, "z")), na = "")
#-- writetab-314
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
do.call(write.csv, list(df, row.names = FALSE))
#-- writetab-318
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
f <- function(rows) write.csv(df, row.names = rows); f(FALSE); f(TRUE)
#-- writetab-322
for (i in 1:2) write.table(i, col.names = FALSE, row.names = FALSE)
#-- writetab-326
write.csv(aggregate(len ~ supp + dose, data = ToothGrowth, FUN = mean), row.names = FALSE)
#-- writetab-330
write.csv(mtcars[order(mtcars$mpg), c("mpg", "cyl")][1:4, ])
#-- writetab-334
p <- tempfile()
write.csv(iris, p, row.names = FALSE); d <- read.csv(text = readLines(p)); print(dim(d)); print(all(d$Sepal.Length == iris$Sepal.Length))
#-- writetab-338
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
con <- file(p); write.csv(df, con); tryCatch(close(con), error = function(e) cat(conditionMessage(e), "\n")); rd()
#-- writetab-342
write.table(data.frame(x = numeric(0)))
#-- writetab-346
write.table(.Machine$integer.max); write.table(2^31)
#-- writetab-350
write.table(c(1e-4, 1e-5, 0.00012, 0.000123456), row.names = FALSE, col.names = FALSE)
#-- writetab-354
write.table(matrix(1:4, 2), "", FALSE, TRUE, ",", "\n", "NA", ".", FALSE, FALSE)
#-- writetab-358
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, col.names = {cat("cn\n"); "b"}, file = {cat("f\n"); ""}) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-362
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df, qmethod = "dou")
#-- writetab-366
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df[, 0], col.names = character(0))
#-- writetab-370
write.table(data.frame(a = "\"\""), qmethod = "double"); write.table(data.frame(a = "\"\""))
#-- writetab-374
write.csv(head(faithful, 2))
#-- writetab-378
write.csv(c(a = TRUE))
#-- writetab-382
write.csv(list(x = 1:2, y = c("a", "b")), row.names = FALSE)
#-- writetab-386
write.table(range(1:9), col.names = "range")
#-- writetab-390
write.table(cbind(1:2, c(1.5, NA)))
#-- writetab-394
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, row.names = {cat("rn\n"); c(TRUE, TRUE)}, col.names = {cat("cn\n"); TRUE}) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-398
write.csv("stdin")
#-- writetab-402
write.table(data.frame(a = c(NA, ".NAé..", "bb\t\n\t", ","), b = c(-893407746L, 1952098487L, 6180872L, -781890866L), check.names = FALSE), quote = c(1, 2), row.names = FALSE, sep = "", qmethod = "double")
#-- writetab-406
write.table(matrix(c(0.41130063597316635, -183366, 20000000.0, NA, -481885, 178.815, -8.801570836279993e-17, -345.0, 84e-15, NA, -253.9446, 266666666.66666666, 45806, 229.419476, 491868, 0.006385498954886715, -376.535, -8.18603850107734e-20, NA, 887.04862), 4), row.names = TRUE, na = "a\"b", dec = ",")
#-- writetab-410
write.table(matrix(c("日\\", NA, ",;\".", "\t\\\"", NA), 5, dimnames = list(c("m0", "m1", "m2", "m3", "m4"), NULL)), na = "a\"b", sep = "", qmethod = "double")
#-- writetab-414
write.table(data.frame(V = c("", "\n日日", "\""), `q r` = c(100.0, 0.9328343359149105, 2.0)), row.names = TRUE, na = "é")
#-- writetab-418
write.csv2({ options(scipen = -3); data.frame(`q r` = factor(c("'baa1", "'\"\";", "\n.")), a = c(";éé\n", ",bé", "\t1\"bb"), check.names = FALSE) }, row.names = TRUE)
#-- writetab-422
write.csv(c(NA, NA, "", "1a", "'\\\nNAé", "\\"), row.names = FALSE, na = "a\"b")
#-- writetab-426
write.csv(data.frame(b = factor(c("b \n'")), `q r` = c(0.36087467577216403), check.names = FALSE))
#-- writetab-430
write.csv2(data.frame(`q r` = c(-7.552767418130409e-16, 733060, NA, Inf, -542.949, 76e11), b = c(50e20, NA, 1.0, -460.59, 95e-11, 6097.571536337887), row.names = c("r0 ", "r1\"", "r2 ", "r3 ", "r4", "r5\""), check.names = FALSE), row.names = 3:8, na = "a\"b")
#-- writetab-434
write.table(data.frame(a = c("1\"\\"), V = factor(c("\t.")), V = c(TRUE), check.names = FALSE), quote = c(1, 2), row.names = 3:3, eol = "|\n", sep = "\t", qmethod = "double")
#-- writetab-438
write.table(data.frame(`q r` = c(-680705306L, -1197685060L, 945189923L), b = c(NA, "é\\é", "\\"), V = c(81e20, NA, 0.8672902642495036), check.names = FALSE), row.names = TRUE, col.names = FALSE)
#-- writetab-442
write.table({ options(scipen = -3); c(NA, TRUE, FALSE, TRUE, NA) }, sep = "")
#-- writetab-446
write.csv2(matrix(c("1", "\n;.a", "\t\"b "), 3, dimnames = list(NULL, c("c0"))), na = "-", eol = "|\n")
#-- writetab-450
write.csv(data.frame(x.y = c(FALSE), x.y = factor(c("a NA")), V = c(""), x.y = c(540139180L)), row.names = TRUE, na = "-")
#-- writetab-454
write.table(data.frame(a = c("é\\1", "日.a"), row.names = c("r0\"", "r1\""), check.names = FALSE), quote = numeric(0), sep = " | ", qmethod = "double")
#-- writetab-458
write.table(data.frame(`q r` = c(FALSE, TRUE, NA), `q r` = c(60e-14, 285.103629, 882215)), na = "", eol = "|\n", dec = "-")
#-- writetab-462
write.table({ options(scipen = 20); data.frame(a = c(NA), b = factor(c(",'")), row.names = c("r0"), check.names = FALSE) }, quote = numeric(0), na = "", sep = "", dec = ".", col.names = NA)
#-- writetab-466
write.csv(c(NA, "", " 日b\t ", "a\tNA日", NA), quote = numeric(0), row.names = FALSE)
#-- writetab-470
write.csv2(c(FALSE, TRUE), quote = FALSE, row.names = FALSE)
#-- writetab-474
write.csv2(data.frame(b = c(FALSE, TRUE, FALSE, TRUE), row.names = c("r0 ", "r1\"", "r2\"", "r3\"")))
#-- writetab-478
write.csv(data.frame(V = c("", "", "\\\\é '", ";\nbb,", "\t;,NA"), row.names = c("r0 ", "r1 ", "r2\"", "r3", "r4\"")), quote = 1, row.names = FALSE)
#-- writetab-482
write.csv2(data.frame(`q r` = c(NA, NA, TRUE, NA), V = c(40e-17, -217.566, NA, 329.686196), `q r` = c(86e-18, 0.4601567323203303, NA, -99136)))
#-- writetab-486
write.csv2(matrix(c(-653.0, 50000000000.0), 1, dimnames = list(c("m0"), NULL)), na = "é")
#-- writetab-490
write.table({ options(scipen = 1); data.frame(`q r` = c(TRUE), `q r` = c(FALSE), a = c(";\na"), b = c(TRUE)) }, na = "a\"b", col.names = FALSE)
#-- writetab-494
write.csv(matrix(c(0.31729464310788225, 44.658, -671488, -960382, 25e-9, 695.0, 49e-3, NA), 2), quote = c(1, 2), eol = ";")
#-- writetab-498
write.csv(data.frame(a = c(333333333333.3333), row.names = c("r0 ")), quote = 1, row.names = FALSE, eol = ";")
#-- writetab-502
write.table(data.frame(a = c(NA_integer_, 532695364L, -80659817L), V = c(FALSE, FALSE, TRUE), V = c(-Inf, -102.945, 285.5), a = c(1717102321L, -1939784986L, -889222293L), `q r` = factor(c("\n", ",", ",\t,"))), dec = "-", col.names = NA)
#-- writetab-506
write.table(data.frame(`q r` = c(FALSE, NA), a = c(154907975L, -1509938050L), x.y = c(-312591, 0.4058686856430962), x.y = c("1", "a\t;"), a = c(FALSE, FALSE)), na = "", sep = "\t")
#-- writetab-510
write.table(data.frame(x.y = c("é.\t a", "", "aéNA", "\ta"), x.y = c(-1677292535L, 1606534820L, 12330074L, -508846727L), `q r` = c(904004072L, -143888867L, -397113666L, -409118050L), x.y = c(TRUE, NA, NA, NA), V = c(TRUE, NA, TRUE, FALSE)), row.names = 3:6, na = "-", eol = "|\n", sep = " | ", dec = ".", col.names = FALSE)
#-- writetab-514
write.table(matrix(c(NA, " ;", NA, "\"\t", "NA''", ".", NA, NA, "a", "\n\t\\1'", "1", NA, " ", "1,1\tNA", "b1a,NA", "\\' \n", ",", NA), 6, dimnames = list(c("m0", "m1", "m2", "m3", "m4", "m5"), NULL)), eol = ";", col.names = FALSE)
#-- writetab-518
write.csv2(data.frame(V = c(";é日", ".", "é", "NA", ""), x.y = c("\"1\t\\NA", "\t'", "\nb", "NANA ", "1 NAa\\"), `q r` = c(304498, NA, NA, 2857142857142857.0, 8.88964433140193e-11), `q r` = c(897.72, 0.16201001472214482, -257.0, 54943633.59194496, 0.3368545533525844), `q r` = c("1\n'", " .a a", "é", NA, "'.;;\t"), row.names = c("r0", "r1", "r2 ", "r3 ", "r4")), quote = numeric(0))
#-- writetab-522
write.csv2(data.frame(V = c("日 ;é"), x.y = c("")), row.names = FALSE)
#-- writetab-526
write.table(data.frame(a = c(TRUE, FALSE, FALSE, NA, FALSE), b = c(NA, -487676, -0, -870.0, -2.5172401652318307e-07)), row.names = FALSE, sep = "\t", qmethod = "double")
#-- writetab-530
write.csv({ options(scipen = 20); c(12857142857142.857, -813643, 494.612, 896632, -3241316360.4691043, 0.5373281704412348) })
#-- writetab-534
write.csv2(c(NA, TRUE))
#-- writetab-538
write.table(data.frame(b = c(NA, FALSE, FALSE, NA, FALSE, FALSE), row.names = c("r0", "r1\"", "r2\"", "r3\"", "r4\"", "r5")), na = "", eol = ";", sep = "\t", col.names = FALSE, qmethod = "double")
#-- writetab-542
write.table(data.frame(x.y = c(FALSE, FALSE, TRUE, NA, TRUE, FALSE), b = c(907.5945, -359.2, -0.0021580139494202454, -7.73638050099082e-13, -0, NA), `q r` = c(743084, 619786, -793740, -0, 200000000.0, 0.011332287140313979)), row.names = FALSE, sep = ",", col.names = TRUE, qmethod = "double")
#-- writetab-546
write.csv2(matrix(c(7000000000000000.0, 73e18, -589.56547, NA, 404.0822), 5, dimnames = list(c("m0", "m1", "m2", "m3", "m4"), c("c0"))), quote = 1, row.names = FALSE)
#-- writetab-550
write.csv(data.frame(x.y = factor(c("")), row.names = c("r0"), check.names = FALSE), row.names = 3:3, na = "a\"b")
#-- writetab-554
write.csv(data.frame(`q r` = c(86e1, -32.0), V = c(FALSE, FALSE), b = c(25298398L, -328785115L), x.y = c("\t,", "b1")), row.names = 3:4)
