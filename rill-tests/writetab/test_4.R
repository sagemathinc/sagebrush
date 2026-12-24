#-- writetab-4
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df, quote = FALSE)
#-- writetab-8
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
tryCatch({ write.table(df, col.names = c("p","q")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-12
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df, na = "-")
#-- writetab-16
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
tryCatch({ write.table(df, qmethod = "z") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-20
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
tryCatch({ write.table(df, quote = 9) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-24
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
suppressWarnings(write.csv(df, col.names = NA))
#-- writetab-28
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.csv(df, quote = FALSE)
#-- writetab-32
write.csv(1:3)
#-- writetab-36
write.csv(matrix(1:6, 2))
#-- writetab-40
write.table(matrix(c(1.5,NA,NaN,Inf), 2))
#-- writetab-44
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df[0, ])
#-- writetab-48
write.table(data.frame(x = c(pi, 1/3, 1e-20, 1e20, 123456789, 0.1+0.2, 1e5, 1e15, 100000, 1e-5, 123456.789)))
#-- writetab-52
write.csv(data.frame(x = c("a\\b", "c\nd", "e\tf", "")))
#-- writetab-56
write.csv(table(c("a","b","a")))
#-- writetab-60
write.csv(head(iris, 3), row.names = FALSE, quote = FALSE)
#-- writetab-64
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
tryCatch({ write.table(df, na = NA) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-68
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
tryCatch({ write.table(df, quote = NA) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-72
write.table(data.frame(x = "é", y = "日本"))
#-- writetab-76
write.table(as.Date("2024-01-01"))
#-- writetab-80
tryCatch({ write.table() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-84
write.table(data.frame(a=1:2, row.names=c("p","q\"r")))
#-- writetab-88
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.csv(df, row = FALSE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-92
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.csv(df, row.names = c("u","v","w"))
#-- writetab-96
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
suppressWarnings(write.csv2(df, dec = "."))
#-- writetab-100
options(scipen = 5); write.table(data.frame(x = c(1e5, 1e-7, 123456)))
#-- writetab-104
write.table(data.frame(a = "u"), quote = numeric(0))
#-- writetab-108
tryCatch({ write.table(data.frame(a = "u"), quote = -1) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-112
write.table(data.frame(a = "u"), row.names = 7)
#-- writetab-116
p <- tempfile()
write.table(data.frame(a = c("u","v")), row.names = c("p", NA))
#-- writetab-120
p <- tempfile()
write.table(data.frame(a = factor(c("p", "q\"r"))), quote = TRUE)
#-- writetab-124
write.table(data.frame(a = NA), na = "")
#-- writetab-128
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
write.table(df, p); rd()
#-- writetab-132
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
write.csv(df, file = p); rd()
#-- writetab-136
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
writeLines("old", p); tryCatch(write.table(df, p, col.names = "a"), error = function(e) cat("no\n")); rd()
#-- writetab-140
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.csv(df, stdout())
#-- writetab-144
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, file = NA) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-148
write.table(matrix(1:4, 2, dimnames = list(c("a", "b"), NULL)))
#-- writetab-152
write.table(matrix(1:4, 2, dimnames = list(c("a", "b"), c("x", NA))))
#-- writetab-156
write.table(matrix(1), quote = 1)
#-- writetab-160
write.table(table(a = c("x", "y"), b = c("u", "v")), sep = ",")
#-- writetab-164
write.table(c(TRUE, NA))
#-- writetab-168
write.table(list())
#-- writetab-172
x5 <- c(1.5, 2); write.table(x5)
#-- writetab-176
write.table(data.frame(x = 0.1 + 0.2, y = 1 - 0.9, z = 1/7 * 1e5, w = 100 * 1.1))
#-- writetab-180
write.table(data.frame(x = c(-1.5, -1e-10, -100000)))
#-- writetab-184
tryCatch({ write.table(1:2, {cat("file\n"); ""}, quote = {cat("quote\n"); FALSE}, sep = {cat("sep\n"); ","}, row.names = {cat("rn\n"); "a"}, col.names = {cat("cn\n"); "b"}, qmethod = {cat("qm\n"); "zz"}) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-188
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, qmethod = NA) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-192
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, dec = NA) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-196
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, col.names = "TRUE") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-200
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.csv(df, quote = "a") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-204
write.table(head(ToothGrowth, 2))
#-- writetab-208
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
suppressWarnings(write.csv(df, "", TRUE))
#-- writetab-212
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
suppressWarnings(write.table(df, append = TRUE))
#-- writetab-216
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
suppressWarnings(write.table(df, p, append = TRUE, col.names = c("p", "q")))
#-- writetab-220
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
tryCatch({ writeLines("old", p); con <- file(p); suppressWarnings(write.table(df, con, append = TRUE)); close(con); rd() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-224
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
t <- function(n, v) { cat(n, ""); v }
write.table(t("x", df[0, ]), na = t("na", "NA"), dec = t("dec", "."), sep = t("sep", " "), eol = t("eol", "\n"))
#-- writetab-228
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df[, 0], row.names = FALSE)
#-- writetab-232
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.csv(df[, 0])
#-- writetab-236
write.table(matrix(1:2, 2)[, 0])
#-- writetab-240
write.table(c(a = 1, a = 2))
#-- writetab-244
write.table(c(a = "x", a = "y"))
#-- writetab-248
write.table(list(a = c(x = 1, y = 2)))
#-- writetab-252
write.table(list(a = character(0)))
#-- writetab-256
write.table(data.frame(a = c(NaN, NA, 1)), na = "miss")
#-- writetab-260
write.table(ordered(c("a", "b")))
#-- writetab-264
write.table(table(c("a", "b")), col.names = FALSE, quote = FALSE)
#-- writetab-268
write.table(prop.table(table(c("a", "b", "b"))))
#-- writetab-272
write.csv(colMeans(iris[, 1:4]))
#-- writetab-276
write.csv(I(1:2))
#-- writetab-280
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.csv2(df, row.names = FALSE)
#-- writetab-284
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df, "", FALSE, FALSE, ",")
#-- writetab-288
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df, row.names = c(1.5, 2, 1e5))
#-- writetab-292
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df, quote = 2L)
#-- writetab-296
write.table(NULL, row.names = FALSE)
#-- writetab-300
write.table(data.frame(a = 1:2, b = 3:4)[2, , drop = FALSE])
#-- writetab-304
write.table(1:3, eol = " ", row.names = FALSE, col.names = FALSE)
#-- writetab-308
write.table(-1.0e-5)
#-- writetab-312
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
f <- function(...) suppressWarnings(write.csv(...)); f(df, sep = ";")
#-- writetab-316
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
df |> write.csv(row.names = FALSE)
#-- writetab-320
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
f <- function(r) write.csv(df, row.names = r); k <- 0; f({ k <- k + 1; FALSE }); print(k)
#-- writetab-324
write.csv(as.Date(c("2024-01-01", NA)), quote = 1)
#-- writetab-328
write.csv(transform(head(women), bmi = weight / height^2), row.names = FALSE)
#-- writetab-332
write.csv(data.frame(n = c(10, 200), s = c("a,b", "c;d")), row.names = FALSE)
#-- writetab-336
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
write.csv(df, p); write.table(df, p, sep = ",", append = TRUE, col.names = FALSE); rd()
#-- writetab-340
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
write.table(df, p, na = {cat("na\n"); "-"}); rd()
#-- writetab-344
write.table(1e-5); write.table(100000L); write.table(1e5L)
#-- writetab-348
write.table(data.frame(x = c(1e-15, 1e15, 1e16, 123456789.123456789)))
#-- writetab-352
write.table(letters[1:3], row.names = FALSE, col.names = FALSE, quote = FALSE)
#-- writetab-356
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, quote = {cat("q\n"); 9}, row.names = {cat("rn\n"); "a"}) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-360
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, qmethod = "") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-364
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df, dec = c(",", "."))
#-- writetab-368
p <- tempfile()
write.table(1:2, row.names = c(a = "p", b = "q"))
#-- writetab-372
write.csv(warpbreaks[1:3, ])
#-- writetab-376
write.csv(women[0, ])
#-- writetab-380
write.csv("")
#-- writetab-384
write.table(strsplit("a b", " ")[[1]])
#-- writetab-388
write.table(outer(1:2, 1:3))
#-- writetab-392
write.table(apply(matrix(1:4, 2), 1, sum))
#-- writetab-396
write.csv("https://example.com")
#-- writetab-400
write.table(noquote("a\"b"))
#-- writetab-404
write.csv2({ options(scipen = 1); c(-2025938540L, 1715577041L, 1267952987L, 1638327304L, 435319772L, -66750132L) }, quote = numeric(0), na = "")
#-- writetab-408
write.table(data.frame(x.y = c(FALSE, TRUE, NA, FALSE, TRUE, FALSE)), quote = FALSE, na = "é", dec = ".")
#-- writetab-412
write.csv2(matrix(c(165.81804), 1, dimnames = list(c("m0"), c("c0"))), na = "")
#-- writetab-416
write.table(matrix(c(NA, -4.6926662575341926e+17, 251466, -478807, -817540, 2000000000.0), 3, dimnames = list(NULL, NULL)), sep = "\t", col.names = FALSE)
#-- writetab-420
write.csv2(data.frame(`q r` = c("NAb\\,é", "\t;\nb", "b", "日NA\n"), b = c("a", "\\a,';", "\\'bNA;", ""), `q r` = c(6.673046477246879e-16, 0.7972623734387264, -870764, -44.50401), row.names = c("r0", "r1 ", "r2", "r3")), quote = c(1, 2))
#-- writetab-424
write.table(matrix(c(4.475559155984845e-30, 390.139, NA, 51e-10), 4), dec = ".")
#-- writetab-428
write.table({ options(scipen = 20); c(-212603675L, 951243721L) }, sep = "\t", dec = "-", qmethod = "double")
#-- writetab-432
write.csv2(matrix(c(0.7349256017903105, 6250000000000000.0), 1, dimnames = list(NULL, NULL)), quote = numeric(0))
#-- writetab-436
write.csv(data.frame(`q r` = c(91e-3, -2.3832735477761702e-26), a = c(TRUE, TRUE), x.y = c(0.6367981849481505, 10000.0)), row.names = 3:4, na = "é")
#-- writetab-440
write.table(data.frame(a = c(TRUE, NA, FALSE), check.names = FALSE), row.names = 3:5, eol = ";")
#-- writetab-444
write.table(data.frame(V = c(FALSE, NA, TRUE), x.y = c(464478758L, 2026035576L, -216174540L), row.names = c("r0", "r1 ", "r2"), check.names = FALSE), quote = c(1, 2), row.names = FALSE, eol = ";", col.names = FALSE, qmethod = "double")
#-- writetab-448
write.csv(data.frame(`q r` = c(571428571428.5714, -797.5, 59e-12)))
#-- writetab-452
write.table(data.frame(a = c(NA, FALSE, TRUE, TRUE, TRUE, TRUE), b = c(".", "\"", "", "'\nb\"\n", " ", ""), row.names = c("r0\"", "r1\"", "r2 ", "r3 ", "r4\"", "r5\"")), quote = TRUE, row.names = FALSE, qmethod = "double")
#-- writetab-456
write.csv(data.frame(V = c(2010245148L, -162220356L, 2115773901L, -1190136870L, -1371590777L, 1601520799L), x.y = c(TRUE, NA, TRUE, TRUE, TRUE, FALSE), `q r` = c("NA", "éé.;", "", "';.", "1NA'", "',\n\\"), a = c(-255.519468, 0.9211642650257477, 706.086, 546.0, NA, -8767811.724477952), b = c(NA, FALSE, FALSE, NA, FALSE, FALSE), row.names = c("r0\"", "r1 ", "r2\"", "r3", "r4", "r5"), check.names = FALSE), eol = ";")
#-- writetab-460
write.table(matrix(c("NA\\", "", ",'", "\\a'\n"), 2, dimnames = list(NULL, NULL)), quote = c(1, 2), row.names = 3:4, col.names = FALSE, qmethod = "double")
#-- writetab-464
write.csv2({ options(scipen = 20); data.frame(V = c(624105315L, -1365952023L, -1420361352L, -2019228751L, -276316048L, NA_integer_), `q r` = c(-1873517219L, 1303832926L, 1663998594L, -1269878544L, -1042550072L, -2080493142L), b = c(-498834, -391.0, 0.5553219292138312, 110.5698, 688942, NA), x.y = factor(c("NA\t\\\"\\", "", NA, "", "\n'.NANA", "é1bb")), a = c("日b\"", ". ab\n", NA, "", ",,1,", NA), row.names = c("r0", "r1 ", "r2", "r3 ", "r4\"", "r5\"")) }, quote = 1)
#-- writetab-468
write.csv({ options(scipen = 5); c(FALSE) }, eol = "|\n")
#-- writetab-472
write.table(data.frame(x.y = c(FALSE, FALSE, NA, NA, NA, FALSE), x.y = c(FALSE, NA, FALSE, FALSE, FALSE, NA), a = factor(c(" 'NA", "", "1;\n", "'\t\\", ",a\t,,", NA)), x.y = c(FALSE, FALSE, TRUE, NA, NA, FALSE), check.names = FALSE), row.names = 3:8, eol = "|\n", sep = "\t", qmethod = "double")
#-- writetab-476
write.table(data.frame(a = c(0.6984728283674086, 789.0, NA), x.y = c("\\", "", "11\n'"), `q r` = c(-736.784, 0.17786976134460686, 3750000000.0), V = c(". \"\".", "éb", "\\NA;;")), quote = c(1, 2), dec = "-")
#-- writetab-480
write.table(data.frame(`q r` = c(TRUE, FALSE)), quote = TRUE, row.names = FALSE)
#-- writetab-484
write.table(data.frame(V = factor(c("é")), x.y = c(-1374266552L), row.names = c("r0"), check.names = FALSE), quote = 1, row.names = FALSE)
#-- writetab-488
write.table(data.frame(x.y = factor(c("b\"", NA)), b = c(NA_integer_, 1705741948L), row.names = c("r0", "r1 ")), quote = numeric(0), row.names = FALSE, sep = "\t")
#-- writetab-492
write.table(matrix(c(0.21970414806997096, 7000000000.0, 6.270548267538796e+20, -6.916825654843999e+28, -452462, 600858), 2, dimnames = list(c("m0", "m1"), NULL)), row.names = 3:4, na = "é", eol = ";", col.names = FALSE)
#-- writetab-496
write.table(matrix(c("\né;", ";\t\t\\", "日NAéa", "", "", "", ";\\NAé", "", "\"',", "", ",.", "1éa ", "a", ".", "éé\ta"), 3))
#-- writetab-500
write.table(data.frame(x.y = c(NA, FALSE, NA, TRUE, NA), x.y = c(FALSE, FALSE, FALSE, FALSE, TRUE), a = c(NA, TRUE, NA, TRUE, FALSE), a = c(236.0, -1.6566733000122435e-30, -913.641, -316466, 927162), row.names = c("r0\"", "r1 ", "r2", "r3 ", "r4"), check.names = FALSE), row.names = TRUE, sep = " | ")
#-- writetab-504
write.table(data.frame(a = c(NA), b = c("1日\\1 "), b = c(-55379), a = c(TRUE), check.names = FALSE), row.names = TRUE, sep = "\t", qmethod = "double")
#-- writetab-508
write.table(data.frame(V = c(TRUE, NA), a = factor(c("abNAé", NA)), b = factor(c(".", "NAb\\")), x.y = c(-8.549711490874945e-31, NA), check.names = FALSE), row.names = 3:4, sep = " | ", dec = ",", col.names = TRUE)
#-- writetab-512
write.csv2(factor(c("NA;1\"1")), row.names = 3:3, na = "é")
#-- writetab-516
write.csv(c("1\\\t", ";a\tNA", "\"NA"), na = "é", eol = "|\n")
#-- writetab-520
write.table(data.frame(V = c(TRUE, TRUE, FALSE, TRUE, FALSE, NA), V = c(-462.52, -760.6268, 9000000000.0, 0.7147980300763828, 0.5202036913954322, 90e-14), x.y = c(TRUE, NA, FALSE, FALSE, FALSE, TRUE), `q r` = c("b ", "b;;", "\nNA", "\"bé1", "NA,\n", "NA'é\"'"), row.names = c("r0\"", "r1 ", "r2 ", "r3 ", "r4", "r5")), row.names = TRUE, na = "é")
#-- writetab-524
write.csv2(matrix(c(";ba,,", "", "b,", "NA日NA", "aa", NA, "1\t\\NAb", "NA '.'", "\" é.", "\na1", "NA1;", NA, "", "", ";,", "\t;,é日", "\"", "\n", "NANA\n", ",,.\\\n", "b;\n", "\\\"", "a,1\t", ".;'", "\"\n'"), 5, dimnames = list(c("m0", "m1", "m2", "m3", "m4"), c("c0", "c1", "c2", "c3", "c4"))))
#-- writetab-528
write.csv2(data.frame(x.y = c(0, -165.0), `q r` = c(FALSE, NA), x.y = c(1333333333.3333333, -350.3979), x.y = c(81e14, -667030699.6423995), row.names = c("r0\"", "r1\"")), na = "-", eol = ";")
#-- writetab-532
write.csv(data.frame(`q r` = c(1965210133L, -1268114480L, -1322588304L, -788213286L, -1387723616L, -157730913L)), row.names = FALSE, eol = "|\n")
#-- writetab-536
tryCatch({ write.csv(c(NA, TRUE, NA, FALSE, TRUE, NA), quote = c(1, 2), na = "é") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-540
write.table(c("1\\日", "", "", "日.", ".\t"), eol = "|\n", sep = "\t", col.names = FALSE, qmethod = "double")
#-- writetab-544
write.table(data.frame(x.y = c(1667020170L, -35619010L, 1021401064L, NA_integer_), x.y = factor(c("\\", NA, " ,,,\\", "")), row.names = c("r0", "r1 ", "r2", "r3\""), check.names = FALSE), quote = numeric(0))
#-- writetab-548
write.table(matrix(c(100.0, 739.409, -8.586651956660352e+26, 246.0, -579.8, 0.7575983786430827, -5.1773163680849857e-23, 844513, 0.0660904023054627, -7.064469084369134e-13, -864.8, -9.921912309806653e-08, NA, 0.5106165657780265, 153.84064, 2333333333.3333335, 0.5260856804549104, 8.016468254821922e-11, 90000000000000.0, -869.0), 5, dimnames = list(c("m0", "m1", "m2", "m3", "m4"), NULL)), na = "-")
#-- writetab-552
write.table(matrix(c(283.0, -5.482650150421102e-05, 544.1677, -642.0), 4, dimnames = list(NULL, NULL)), row.names = FALSE, dec = ",", qmethod = "double")
#-- writetab-quote-fraction
d <- data.frame(a = c("x", "y"), b = c("u", NA), n = 1:2)
write.table(d[1:2], quote = 1.5)
write.csv(d, quote = c(2.9, 1.1))
write.table(d["a"], quote = 1)
r <- tryCatch(write.table(d[1:2], quote = 2.9), error = function(e) conditionMessage(e)); r
r <- tryCatch(write.table(d["a"], quote = 1.5), error = function(e) conditionMessage(e)); r
write.csv(d, quote = numeric(0)); write.table(as.matrix(d[1:2]), quote = 2.0)
