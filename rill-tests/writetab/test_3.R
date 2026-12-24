#-- writetab-3
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.csv(df, row.names = FALSE)
#-- writetab-7
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df, col.names = c("p","q","r","s","t"))
#-- writetab-11
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
tryCatch({ write.table(df, row.names = FALSE, col.names = NA) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-15
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df, qmethod = "d")
#-- writetab-19
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
tryCatch({ write.table(df, quote = "a") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-23
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
suppressWarnings(write.csv(df, col.names = FALSE))
#-- writetab-27
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
suppressWarnings(write.csv(df, append = TRUE))
#-- writetab-31
write.table(1:3)
#-- writetab-35
write.table(matrix(1:6, 2))
#-- writetab-39
write.table(matrix(c("a","b","c","d"), 2), quote = 1)
#-- writetab-43
write.table(list(a=1:2, b=c("x","y")))
#-- writetab-47
write.csv(data.frame())
#-- writetab-51
write.table(data.frame(x = c("a\\b", "c\nd", "e\tf", "")))
#-- writetab-55
write.table(table(c("a","b","a")))
#-- writetab-59
write.csv(head(iris, 3))
#-- writetab-63
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df, sep = c(",", ";"))
#-- writetab-67
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
tryCatch({ write.table(df, dec = "ab") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-71
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df, col.names = 1:5)
#-- writetab-75
write.table(factor(c("a","b")))
#-- writetab-79
tryCatch({ write.csv() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-83
write.table(1:2, row.names = FALSE, col.names=FALSE)
#-- writetab-87
write.table(data.frame(b = c("x","y")), quote = 1, col.names=NA)
#-- writetab-91
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.csv(df, "", FALSE)
#-- writetab-95
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
suppressWarnings(write.csv(df, sep = ","))
#-- writetab-99
suppressWarnings({ options(scipen = -10); write.table(data.frame(x = c(1, 123))) })
#-- writetab-103
tryCatch({ write.table(data.frame(a = 1), quote = 0) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-107
tryCatch({ write.table(data.frame(a = "u"), quote = c(TRUE, FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-111
write.table(data.frame(a = "u"), row.names = "q")
#-- writetab-115
tryCatch({ write.table(data.frame(a = "u"), col.names = NULL) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-119
tryCatch({ write.table(data.frame(a = "u", b = 1), col.names = c(TRUE, TRUE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-123
write.table(data.frame(a = c(NA, 1)), na = "\"x")
#-- writetab-127
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df, sep = "\t", row.names = FALSE, quote = FALSE)
#-- writetab-131
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
write.csv(df, p, row.names = FALSE); print(read.csv(text = readLines(p)))
#-- writetab-135
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
writeLines("old", p); tryCatch(write.table(df, p, row.names = "a"), error = function(e) cat("no\n")); rd()
#-- writetab-139
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df, stdout())
#-- writetab-143
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, file = c("a", "b")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-147
write.table(matrix(1:4, 2, dimnames = list(NULL, c("a", "b"))))
#-- writetab-151
write.table(matrix(1:2, 1)[0, , drop = FALSE])
#-- writetab-155
tryCatch({ write.table(matrix("a"), quote = 2) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-159
write.table(table(c(TRUE, FALSE)))
#-- writetab-163
write.table(c(a = "x", b = "y"))
#-- writetab-167
write.table(integer(0))
#-- writetab-171
write.table(1:3, col.names = "n", row.names = FALSE)
#-- writetab-175
write.table(as.Date(c(a = "2024-01-01")))
#-- writetab-179
write.table(data.frame(x = c(0.00001234, 0.0001, 0.001, 1000000, 1234567, 3e6)))
#-- writetab-183
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.csv({cat("x\n"); df}, {cat("file\n"); ""}, quote = {cat("quote\n"); FALSE}, eol = {cat("eol\n"); "\n"}, na = {cat("na\n"); "NA"}, row.names = {cat("rn\n"); TRUE}, fileEncoding = {cat("fe\n"); ""})
#-- writetab-187
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
suppressWarnings({ write.csv({cat("x\n"); df}, sep = {cat("sep\n"); ";"}) })
#-- writetab-191
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, na = 0) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-195
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, row.names = "TRUE") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-199
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.csv(df, row.names = NULL) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-203
write.csv(iris[c(1, 51, 101), ])
#-- writetab-207
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
suppressWarnings(write.csv(df, qmethod = "double", append = TRUE, col.names = NA, dec = ".", sep = ","))
#-- writetab-211
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
suppressWarnings(write.csv(df, p, append = TRUE)); rd()
#-- writetab-215
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
suppressWarnings(write.table(df, append = TRUE, col.names = c("p", "q")))
#-- writetab-219
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
writeLines("old", p); con <- file(p, "a"); suppressWarnings(write.table(df, con)); close(con); rd()
#-- writetab-223
t <- function(n, v) { cat(n, ""); v }
write.table(t("x", 1:2), t("file", ""), append = t("app", FALSE), quote = t("q", TRUE), sep = t("sep", " "), eol = t("eol", "\n"), na = t("na", "NA"), dec = t("dec", "."), row.names = t("rn", FALSE), col.names = t("cn", FALSE), qmethod = t("qm", "double"), fileEncoding = t("fe", ""))
#-- writetab-227
t <- function(n, v) { cat(n, ""); v }
write.csv(1:2, row.names = t("rn", c("a", "b")))
#-- writetab-231
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df[, 0], col.names = NA)
#-- writetab-235
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.csv(df[0, 0])
#-- writetab-239
write.csv(matrix(1:4, 2)[0, ])
#-- writetab-243
tryCatch({ write.table(setNames(1:2, c("a", NA))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-247
write.table(list(a = 1, a = 2))
#-- writetab-251
write.table(list(a = 1:4, b = 1:2))
#-- writetab-255
write.table(data.frame(a = 1.5e20), dec = ",")
#-- writetab-259
write.table(factor(c(u = "a", v = "b")))
#-- writetab-263
write.table(table(c("a", "b")), row.names = FALSE)
#-- writetab-267
write.table(table(x = mtcars$cyl, y = mtcars$gear))
#-- writetab-271
write.csv(quantile(1:9))
#-- writetab-275
write.csv(data.frame(x = 1:2, y = c(a = 1, b = 2)))
#-- writetab-279
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.csv2(df)
#-- writetab-283
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
suppressWarnings(write.csv(df, qmethod = "d"))
#-- writetab-287
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df, row.names = 0:2)
#-- writetab-291
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df, col.names = factor(c("k", "l")))
#-- writetab-295
tryCatch({ write.table(matrix(c("a", "b"), 1), quote = 3) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-299
write.table(NULL, quote = FALSE)
#-- writetab-303
t <- function(n, v) { cat(n, ""); v }
write.table(c("a", "b"), sep = "\t", quote = FALSE, col.names = FALSE)
#-- writetab-307
write.table(5L + 1L, col.names = NA, sep = ",")
#-- writetab-311
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
f <- function(...) write.csv(...); f(df, row.names = FALSE)
#-- writetab-315
do.call("write.table", list(1:2, sep = ","))
#-- writetab-319
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
k <- 0; write.csv(df, row.names = { k <- k + 1; TRUE }); print(k)
#-- writetab-323
lapply(1:2, function(i) write.table(i, col.names = FALSE, row.names = FALSE))
#-- writetab-327
write.csv(subset(mtcars, mpg > 25), quote = FALSE)
#-- writetab-331
write.csv(mtcars[mtcars$cyl == 4, ][1:2, 1:2])
#-- writetab-335
p <- tempfile()
write.csv(mtcars, p); writeLines(readLines(p, n = 3)); print(length(readLines(p)))
#-- writetab-339
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
writeLines("old", p); tryCatch(write.csv(df, p, row.names = "a"), error = function(e) 1); rd()
#-- writetab-343
write.csv(data.frame(x = numeric(0), y = character(0)), row.names = FALSE)
#-- writetab-347
write.table(c(1.10, 2.123456789012345678))
#-- writetab-351
write.table(c(1e5, 123456, 1e6, 1200000, 1e10), row.names = FALSE, col.names = FALSE)
#-- writetab-355
write.table(diag(2), row.names = FALSE, col.names = FALSE)
#-- writetab-359
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, col.names = {cat("cn\n"); "b"}, row.names = {cat("rn\n"); "a"}) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-363
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df, na = NA_character_)
#-- writetab-367
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df[0, ], row.names = character(0))
#-- writetab-371
write.table(data.frame(a = "\\\""), qmethod = "double"); write.table(data.frame(a = "\\\""))
#-- writetab-375
write.csv(head(esoph, 2))
#-- writetab-379
write.csv(NA_character_)
#-- writetab-383
write.table(unlist(list(a = 1, b = list(c = 2, d = 3))))
#-- writetab-387
write.table(paste0("id", 1:3), quote = FALSE)
#-- writetab-391
write.table(cbind(x = 1:2, y = c("a", NA)), na = "?")
#-- writetab-395
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, row.names = {cat("rn\n"); FALSE}, col.names = {cat("cn\n"); NA}, sep = {cat("sep\n"); ","}) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-399
write.csv(noquote(c(a = "x")))
#-- writetab-403
write.csv(data.frame(`q r` = c("", ".", "é"), a = c("日", "\n\t", "NA"), b = c(-145487, -3.3654152491227713e+21, 706.61436), row.names = c("r0\"", "r1", "r2")), row.names = FALSE)
#-- writetab-407
write.csv2(data.frame(V = c("1\t'"), `q r` = c(769763737L), x.y = c("éé"), a = c(-6.273053361213853e-25), b = c(TRUE), row.names = c("r0 ")), quote = FALSE, row.names = TRUE)
#-- writetab-411
write.table({ options(scipen = -3); data.frame(b = c(571428571.4285715, 22e5), a = c(FALSE, TRUE), `q r` = c("", "\\\né")) }, sep = " | ", dec = "-", col.names = NA, qmethod = "double")
#-- writetab-415
write.csv(data.frame(b = c(660363204L, 250318819L, 1155690444L), V = c(21.0, 31e9, -417.481951), row.names = c("r0 ", "r1\"", "r2\"")), quote = numeric(0))
#-- writetab-419
write.table(data.frame(b = c(-1766239078L), a = c(670629180L), V = factor(c("\\éNA")), a = factor(c("  '")), `q r` = c(-514860010L)), quote = 1, na = "é", eol = "|\n", dec = ",")
#-- writetab-423
write.table(data.frame(x.y = factor(c("1\t", NA, "\t")), x.y = factor(c("é", "\"\t", NA)), `q r` = c(-6864295677331.8, 775760, 743714)), quote = numeric(0), eol = ";", sep = " | ", col.names = NA, qmethod = "double")
#-- writetab-427
write.csv(c("", ";", ";", "", ".\t"), quote = numeric(0), row.names = TRUE)
#-- writetab-431
write.csv2({ options(scipen = 5); matrix(c("", "", "", NA, "é' ", ".;;", "NA1\"\"1", "", "NA'1b", ",\\\\", "", "\\日;", ",", "...", "b\n;'", ""), 4, dimnames = list(NULL, NULL)) }, na = "é", eol = ";")
#-- writetab-435
write.csv2(c(NA, TRUE, TRUE))
#-- writetab-439
write.table(matrix(c(".NA\"'\n", "", "NA,\"\n", "日bé", "", "\t", "日\"\n\n1", "bNA", ",\\;日\t", "日\téa", ".  .", NA, "\"NAab", "NANA..\n", "a;\","), 3, dimnames = list(NULL, c("c0", "c1", "c2", "c3", "c4"))), quote = FALSE)
#-- writetab-443
write.table(c(126.82, 0.009084409593630662, 233333333333.33334, 6.703986083856503e+28), dec = ",")
#-- writetab-447
write.table(data.frame(`q r` = c(NA, NA, TRUE, NA, NA, NA)), na = "a\"b")
#-- writetab-451
write.csv(data.frame(V = c(-1540803395L, NA_integer_, -1439406052L), `q r` = factor(c(",NA'", ";'..", "é\n")), a = c(-0, 468835, 57.142857142857146), V = factor(c("", "é'", "é")), x.y = c(NA, -571997, 3e+17), check.names = FALSE))
#-- writetab-455
write.table(matrix(c(".\n.", "\t", "'é\n1\"", "aé;.", "", " .", "", "a\t','", "", " 日\n,", ".", "\\日'", "", "'.é", NA, "é\\é日", "b1\"ba", "\"a ", "\\11NA1", "é"), 5), quote = FALSE, na = "é", sep = " | ", col.names = TRUE)
#-- writetab-459
write.table(data.frame(x.y = c(301240988L), V = c(-166.8685)), quote = numeric(0), na = "a\"b", sep = " | ", dec = "-")
#-- writetab-463
write.csv(data.frame(x.y = c(1304559840L, -220333355L, 958325794L, 1703572735L, -952690849L, 1462650895L), V = c("é\"\\", "\né", "'日.\"", "\na\\é;", "NA'", ".日,,"), b = c(2065990832L, 748519118L, 369691685L, -1287789349L, -57647897L, 704622557L), a = c("\"", NA, "a \t", "NA;", "1'. \n", ""), check.names = FALSE), row.names = TRUE)
#-- writetab-467
write.csv(data.frame(`q r` = c(NA, 0.3357315169241658, -1.011456534397486e-31, 485.321148, 846420, 71e-4), x.y = c(638.59, 0.8916754316807567, -649624, 742973, 0.056132284682071876, -469.09), V = c(1601537375L, 652984717L, -2116213455L, -614105308L, -714990758L, -1340455663L), b = c(1660077564L, -555730487L, 1098867131L, 1663209949L, 121473882L, NA_integer_), V = c(297222, -787.206, 7500000000000000.0, 5.6526716144418134e-05, -778.4939, 7e-19), row.names = c("r0", "r1", "r2 ", "r3", "r4 ", "r5\"")), na = "")
#-- writetab-471
write.table(c(FALSE, NA, TRUE, TRUE), quote = 1, row.names = 3:6, dec = ",")
#-- writetab-475
write.csv2({ options(scipen = 1); data.frame(x.y = c(-509316019L, 2046251473L, -79202703L, 2126161268L, 858209547L), x.y = c(-1653986892L, -491374812L, -984755629L, 997017146L, 1255963931L), x.y = c(-1486167713.2458162, 10000.0, 660503, 505.456, 527334), row.names = c("r0", "r1\"", "r2 ", "r3 ", "r4")) }, quote = c(1, 2))
#-- writetab-479
write.table({ options(scipen = 5); matrix(c("a\n", "", "\\\n", "bb ", " \n", "' ", "", "NA\t", ",;", ";NA", "", "", "", "b ", NA, ".\n", "\t\\\t", "1'", "1é, ", "\" 日", "é .", "", NA, "日' é ", "\""), 5, dimnames = list(NULL, NULL)) }, quote = 1, eol = "|\n", sep = "\t")
#-- writetab-483
write.csv(matrix(c(NA, "", "", NA, "é', a", "éé\n1", "1\n'.", "1a,\na", "b \n", ";.\"", "日", " \néNA日", "NA", "1\t,aé", "b"), 3), quote = c(1, 2))
#-- writetab-487
write.table(c(NA, TRUE, FALSE, TRUE, TRUE, TRUE), quote = TRUE, dec = ".")
#-- writetab-491
write.csv(data.frame(x.y = c(-846843, Inf, -243.9268, -217.0, -786505), a = c(NA_integer_, 1067511743L, -1557846398L, 576785197L, NA_integer_), `q r` = c(TRUE, TRUE, TRUE, TRUE, FALSE), row.names = c("r0 ", "r1\"", "r2", "r3", "r4"), check.names = FALSE), row.names = TRUE, na = "é")
#-- writetab-495
write.table(data.frame(`q r` = factor(c("", NA)), V = c(434472441L, 1420557590L)), dec = ",")
#-- writetab-499
write.csv(c("", "'béb ", "' 日aNA", " a", "b\\é", ";.a'1"), eol = ";")
#-- writetab-503
write.csv2({ options(scipen = 5); data.frame(b = c(208.21, 0.3435954793960837, 656189), b = c(NA_integer_, 493409681L, -1704341499L), V = c(FALSE, FALSE, TRUE), a = c(1512654561L, -1488079016L, -1245569446L)) })
#-- writetab-507
tryCatch({ write.csv(matrix(c(100000000000.0, 46e6, NA, -347.738704), 4, dimnames = list(NULL, NULL)), quote = c(1, 2), eol = ";") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-511
write.table({ options(scipen = 5); data.frame(b = c("NA日", "'\na", ";"), row.names = c("r0", "r1 ", "r2\"")) }, eol = ";", sep = "", dec = ".", col.names = TRUE, qmethod = "double")
#-- writetab-515
write.csv2(data.frame(V = c("", "."), b = c(90000.0, 0.3883959978104322), a = c(NA, 756155)), quote = numeric(0), row.names = FALSE, eol = ";")
#-- writetab-519
write.table(c(FALSE, FALSE, FALSE), row.names = TRUE, sep = ",", dec = ".", qmethod = "double")
#-- writetab-523
write.table(c(0.584154596101973, 145.0, 63e7, -166984, NA, 507.0), quote = numeric(0))
#-- writetab-527
write.table(data.frame(V = c(7.084283473422408e-18), row.names = c("r0")), row.names = FALSE)
#-- writetab-531
write.csv2(data.frame(b = c("日1 '", "aa", ""), b = c(1929811647L, -358872474L, 1139928360L), V = c(FALSE, FALSE, TRUE)), row.names = FALSE)
#-- writetab-535
write.table(data.frame(`q r` = c(0, NA), x.y = c(1000000000000.0, 5e18), x.y = c(3.831459056928712e+22, 0.8248527933224392), b = c(437743, 125.8263), a = c(TRUE, TRUE), check.names = FALSE), quote = FALSE, eol = ";")
#-- writetab-539
tryCatch({ write.table(c(TRUE, NA, FALSE, FALSE, FALSE, FALSE), quote = c(1, 2), sep = " | ", col.names = FALSE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-543
write.csv(c(231155, -230.775993, -8.598909713524038e-09, -866533, 516.586, 11250000.0), row.names = 3:8, eol = "|\n")
#-- writetab-547
write.csv2(data.frame(V = c(TRUE, NA, FALSE), x.y = c(-790846, 41e5, 73e-11), V = c("\"NA\n1", NA, "é\t"), a = c(725838962L, 1930278468L, -1489828703L), row.names = c("r0", "r1", "r2\""), check.names = FALSE), row.names = FALSE)
#-- writetab-551
write.table(data.frame(a = c(NA_integer_, -343727974L, 687371979L), V = c(-447098, 98e12, -985.4532), row.names = c("r0\"", "r1\"", "r2\""), check.names = FALSE), quote = TRUE, na = "é", sep = "\t", dec = ",")
