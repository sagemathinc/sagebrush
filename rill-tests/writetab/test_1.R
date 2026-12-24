#-- writetab-1
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df)
#-- writetab-5
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df, col.names = NA, sep = ",")
#-- writetab-9
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df, row.names = c("p","q","r"))
#-- writetab-13
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df, dec = ",")
#-- writetab-17
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df, quote = 2)
#-- writetab-21
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df, eol = "|")
#-- writetab-25
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
suppressWarnings(write.csv(df, dec = ","))
#-- writetab-29
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.csv(df, na = "")
#-- writetab-33
write.table(c(a=1,b=2))
#-- writetab-37
write.csv(matrix(c(1.5,2,3,4), 2, dimnames = list(c("r1","r2"), c("A","B"))))
#-- writetab-41
write.table("a")
#-- writetab-45
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.csv(df[0, ])
#-- writetab-49
write.table(data.frame(x = c(1e5, 1)), quote = FALSE)
#-- writetab-53
write.table(data.frame(`a b` = 1, `c"d` = 2, check.names = FALSE))
#-- writetab-57
write.csv(table(c("a","b"), c("x","y")))
#-- writetab-61
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df, sep = "ab")
#-- writetab-65
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
write.table(df, na = c("a","b"))
#-- writetab-69
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
tryCatch({ write.table(df, row.names = NA) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-73
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"), c = c(TRUE, NA, FALSE), d = factor(c("u", "v", NA)), e = c(1L, NA, 3L))
x <- write.csv(df); print(x)
#-- writetab-77
write.table(TRUE)
#-- writetab-81
write.csv2(data.frame(a=1.5,b="x"))
#-- writetab-85
write.csv(data.frame(a=1:2, row.names=c("p","q\"r")), quote = 1)
#-- writetab-89
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.csv(df, foo = 1) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-93
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.csv(df, qu = FALSE)
#-- writetab-97
options(digits = 3); write.table(data.frame(x = pi))
#-- writetab-101
write.table(data.frame(a = 1.5), quote = 1)
#-- writetab-105
tryCatch({ write.table(data.frame(a = "u"), quote = 1.5) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-109
tryCatch({ write.table(data.frame(a = "u"), quote = NA_real_) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-113
tryCatch({ write.table(data.frame(a = c("u","v")), row.names = c(TRUE, FALSE)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-117
write.table(data.frame(a = "u"), col.names = NA_character_)
#-- writetab-121
write.table(data.frame(a = "NA"))
#-- writetab-125
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df, eol = "")
#-- writetab-129
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
suppressWarnings({ write.table(df, p); write.table(df, p, append = TRUE); rd() })
#-- writetab-133
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
suppressWarnings({ con <- file(p, "w"); write.csv(df, con); write.table(df, con, append = TRUE); close(con); rd() })
#-- writetab-137
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
writeLines("old", p); tryCatch(write.table(df, p, na = NA), error = function(e) cat("no\n")); rd()
#-- writetab-141
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, 1) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-145
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, file = TRUE) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-149
write.table(matrix(c(1/3, 2, 1e10, NA), 2), dec = ",")
#-- writetab-153
write.table(matrix(c("a", NA), 1), na = "zz", quote = FALSE)
#-- writetab-157
write.table(matrix(1:4, 2), row.names = c("z", "w"), col.names = NA)
#-- writetab-161
write.csv(table(mtcars$cyl, mtcars$gear))
#-- writetab-165
write.table(NA)
#-- writetab-169
write.table(list(a = 1))
#-- writetab-173
write.csv(c(1.5, 2) * 2)
#-- writetab-177
write.table(data.frame(x = c(1234567890123456789, 2^53, 1e15 + 0.5, 123456789012345.6)))
#-- writetab-181
write.table(data.frame(a = 1, a = 2, check.names = FALSE))
#-- writetab-185
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table({cat("x\n"); df}, {cat("file\n"); ""}, quote = {cat("quote\n"); "a"}) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-189
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, qmethod = c("double", "escape")) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-193
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df, eol = c("|", "/"))
#-- writetab-197
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.csv(df, row.names = NA) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-201
write.csv(NULL)
#-- writetab-205
write.csv(head(airquality, 5))
#-- writetab-209
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
suppressWarnings(write.csv(df, "", FALSE, FALSE))
#-- writetab-213
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
suppressWarnings(write.table(df, append = TRUE, col.names = FALSE))
#-- writetab-217
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
suppressWarnings(write.table(df[0, ], p, append = TRUE))
#-- writetab-221
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
t <- function(n, v) { cat(n, ""); v }
write.table(t("x", df), t("file", p), append = t("app", FALSE), quote = t("q", TRUE), sep = t("sep", " "), eol = t("eol", "\n"), na = t("na", "NA"), dec = t("dec", "."), row.names = t("rn", TRUE), col.names = t("cn", TRUE), qmethod = t("qm", "double"), fileEncoding = t("fe", ""))
#-- writetab-225
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
t <- function(n, v) { cat(n, ""); v }
write.table(t("x", df[, 0]), na = t("na", "NA"), dec = t("dec", "."), sep = t("sep", " "), eol = t("eol", "\n"))
#-- writetab-229
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df[, 0], row.names = FALSE, col.names = FALSE)
#-- writetab-233
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.csv(df[, 0], row.names = FALSE)
#-- writetab-237
write.csv(matrix(1:2, 2)[, 0])
#-- writetab-241
write.table(c(a = 1, 2))
#-- writetab-245
write.table(as.Date(c(a = "2024-01-01", a = "2024-01-02")))
#-- writetab-249
write.table(list(a = NULL))
#-- writetab-253
write.table(data.frame(a = c("é", "日")), quote = FALSE, sep = "→")
#-- writetab-257
write.table(data.frame(a = c(NaN, Inf, -Inf)), na = "")
#-- writetab-261
write.table(data.frame(a = factor(c("a", "b"))), quote = FALSE)
#-- writetab-265
write.csv(table(c(1.5, 2)))
#-- writetab-269
write.table(array(1:3))
#-- writetab-273
write.csv(cbind(a = 1:2, b = c("x", "y")))
#-- writetab-277
write.csv(noquote("a"))
#-- writetab-281
write.csv2(data.frame(x = c(1e20, 1.5e-10)))
#-- writetab-285
tryCatch({ write.table(file = "") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-289
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df, row.names = factor(c("k", "l", "m")))
#-- writetab-293
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df, quote = c(2, 2))
#-- writetab-297
write.table(NULL, col.names = FALSE)
#-- writetab-301
write.table(data.frame(a = 1), sep = "", eol = "", quote = FALSE, row.names = FALSE, col.names = FALSE)
#-- writetab-305
write.table(within <- 3)
#-- writetab-309
write.table(c(1e5, 1e5 + 0.1), row.names = FALSE)
#-- writetab-313
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
f <- function(x, ...) write.table(x, ..., sep = "|"); f(df, quote = FALSE)
#-- writetab-317
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
df |> head(1) |> write.table(quote = FALSE)
#-- writetab-321
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
x <- write.table(df); is.null(x)
#-- writetab-325
write.csv(as.Date(c("2024-01-01", NA)), na = "none", row.names = FALSE)
#-- writetab-329
write.csv(merge(data.frame(k = 1:3, a = 4:6), data.frame(k = 2:4, b = c("x", "y", "z"))))
#-- writetab-333
t <- function(n, v) { cat(n, ""); v }
write.table(head(iris), sep = "\t", quote = FALSE, row.names = FALSE)
#-- writetab-337
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
rd <- function() writeLines(readLines(p, warn = FALSE))
con <- file(p, "w"); writeLines("# made by me", con); write.csv(df, con, row.names = FALSE); close(con); rd()
#-- writetab-341
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
p <- tempfile()
write.table(df, p, eol = "\r\n"); print(nchar(readLines(p)))
#-- writetab-345
write.table(c(1/0, -1/0, 0/0))
#-- writetab-349
p <- tempfile()
t <- function(n, v) { cat(n, ""); v }
write.table(data.frame(p = c(0.05, 1e-16, 2.2e-16)), quote = FALSE, sep = "\t")
#-- writetab-353
t <- function(n, v) { cat(n, ""); v }
tryCatch({ write.table(t(1:3)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-357
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, row.names = {cat("rn\n"); NA}, col.names = {cat("cn\n"); "b"}) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-361
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, qmethod = NA_character_) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-365
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, dec = "é") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-369
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
write.table(df, quote = TRUE, qmethod = "double", na = "\"")
#-- writetab-373
write.csv(head(chickwts, 2))
#-- writetab-377
write.csv(TRUE)
#-- writetab-381
write.csv(c(x = "é", `日` = "ü"))
#-- writetab-385
write.table(rowSums(matrix(1:4, 2)))
#-- writetab-389
write.table(rbind(a = 1:2, b = 3:4))
#-- writetab-393
df <- data.frame(a = c(1, 2.5, NA), b = c("x", NA, "a\"b"))
tryCatch({ write.table(df, quote = {cat("q\n"); 9}, col.names = {cat("cn\n"); "a"}) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-397
write.csv(c("|x", "a*b"), quote = FALSE)
#-- writetab-401
write.csv(matrix(c(".", "\"\t\t\\", "", ";b\".", "日", NA, ".NA;'\n", NA), 2, dimnames = list(c("m0", "m1"), NULL)), quote = FALSE, row.names = FALSE)
#-- writetab-405
write.table(data.frame(b = factor(c(";..NA\"", "", "a")), V = c(7142.857142857143, -319943, 775.9124), b = c(-1281528389L, 1048823816L, NA_integer_), `q r` = c(-0.09843543114118572, 233333.33333333334, 393.47), a = c("1\t", "'b\t", "'日,\t")), quote = 1, dec = ",")
#-- writetab-409
write.csv(data.frame(`q r` = c(TRUE, NA, TRUE)), na = "a\"b")
#-- writetab-413
write.csv2(matrix(c("1,", "éNA", "é", "", "a", "", "日\\", "", ",", "\\1\"1", "\"'.\\b", " ; ,\\"), 3))
#-- writetab-417
write.csv2(c(-35835628L, 372009537L, 1691062470L, -1891187858L, -591348080L, -540758573L), row.names = FALSE)
#-- writetab-421
write.csv(data.frame(x.y = c(195.0, 34e12, 2.3333333333333332e+16, 9.567329597901595e-15, 338398, 5.877123106158872e-09)), quote = 1, row.names = 3:8, eol = ";")
#-- writetab-425
write.csv2({ options(scipen = 20); factor(c("\\\n", "NAb1", "", ",")) }, quote = TRUE)
#-- writetab-429
write.csv2(matrix(c("\tNAb1", ".\na,", "1\nNANA\"", "\t"), 1, dimnames = list(c("m0"), NULL)), row.names = FALSE, eol = ";")
#-- writetab-433
write.table(data.frame(x.y = c(-673618996L, 1346847230L, 227338990L, NA_integer_, 1683267664L), b = factor(c(NA, ";", "bbNA\t", "é", ",'.")), `q r` = c(-241.77861, 37.5, -144.1315, 87500.0, NA), a = c(TRUE, FALSE, TRUE, FALSE, FALSE), a = c(0.3333333333333333, -255289, NA, -463.48711, 25000.0)), row.names = FALSE, eol = "|\n", dec = "-", qmethod = "double")
#-- writetab-437
write.csv2(data.frame(`q r` = c("b\"\",;", "\n", "é\\")), quote = numeric(0))
#-- writetab-441
write.table(data.frame(x.y = c("", ", é", " ;", " \" ", ".\n", "\t"), `q r` = c("", NA, "'\\", "", "\tNA\\", "NA"), check.names = FALSE), row.names = TRUE, sep = "\t", col.names = NA)
#-- writetab-445
write.table(matrix(c(" ", "ab日", "NA1", ""), 4), sep = " | ", dec = "-")
#-- writetab-449
write.table(data.frame(a = c(-1172428951L, -1205909706L, -1392375213L, -473075133L, 612410846L, NA_integer_), b = c(996372797L, 1315655947L, 184888253L, NA_integer_, 922897330L, -2098028577L), row.names = c("r0 ", "r1 ", "r2\"", "r3 ", "r4", "r5 ")), sep = "\t")
#-- writetab-453
write.csv({ options(scipen = -3); data.frame(`q r` = c(-349676576L, -1359776733L, -1526548043L, -1680525606L, -1856635703L, -18477333L)) }, quote = TRUE)
#-- writetab-457
write.table(matrix(c("é\n", "\"", "é;", ";,\n", "b\\"), 1, dimnames = list(c("m0"), c("c0", "c1", "c2", "c3", "c4"))), quote = FALSE, eol = ";", qmethod = "double")
#-- writetab-461
write.table(data.frame(x.y = c(-709757728L), V = c(-9.309968822944152e-08)), quote = numeric(0), na = "a\"b", sep = " | ", dec = ",", col.names = NA)
#-- writetab-465
write.csv({ options(scipen = -3); c(1800497236L, 254099663L, -994244898L, -118144732L, -417772066L, -1546972818L) }, eol = ";")
#-- writetab-469
write.table(data.frame(x.y = factor(c(NA, "\\\t;b")), b = c("é", "\t'日"), check.names = FALSE), na = "a\"b", eol = "|\n", qmethod = "double")
#-- writetab-473
write.csv2(c(NA_integer_), row.names = 3:3)
#-- writetab-477
write.csv2(data.frame(b = c(648863, 21.0, 1.0, -633153, 0), x.y = c(1412485549L, -1684489146L, 78331948L, 130444603L, -309037022L), V = c(1142674440L, -676520750L, -2049562607L, 492219727L, -591583630L), `q r` = c(NA, FALSE, FALSE, NA, NA), V = c(991088676L, -1015128403L, 197405747L, NA_integer_, -1324624214L)), quote = TRUE, row.names = 3:7, na = "")
#-- writetab-481
tryCatch({ write.table(matrix(c(Inf, 9.925566649665482e-20, 0.8965752151470641, 257.0, 0.7876587560686751, 166.034023), 6), quote = c(1, 2), na = "a\"b", qmethod = "double") }, error = function(e) cat(conditionMessage(e), "\n"))
#-- writetab-485
write.csv(data.frame(b = factor(c("11", "\t'", ";  \"", ",,a;\\", "a;", " NA'")), V = c(NA, 228791, 45e-14, -172.55, -25.02, -0.9318824477745022), a = c("", "日NA", "a", "b'a", "\";a", "NA日aa"), `q r` = c(FALSE, NA, TRUE, TRUE, NA, NA), row.names = c("r0 ", "r1\"", "r2 ", "r3", "r4\"", "r5")), row.names = 3:8)
#-- writetab-489
write.csv(data.frame(`q r` = c(FALSE, FALSE), b = c(NA, TRUE), row.names = c("r0", "r1")), quote = 1)
#-- writetab-493
write.csv2(data.frame(x.y = c(TRUE, NA, FALSE, FALSE), V = c(-333.0, 45.435955, 9.738686277807454e+18, 909236), `q r` = c(52e-7, -955.0, 0.1693135617584952, NA), b = c(FALSE, NA, NA, NA), a = c(60000000.0, -498.7422, 0.0021330672579547485, -3.630823684111939e+27), row.names = c("r0 ", "r1 ", "r2 ", "r3")), quote = FALSE)
#-- writetab-497
write.table(data.frame(b = c(NA_integer_), V = c(-616.16), x.y = c(2076482580L), `q r` = c(TRUE), `q r` = c(-652.1481)), row.names = TRUE, sep = "", col.names = NA)
#-- writetab-501
write.table(data.frame(`q r` = factor(c("", "a  a", NA)), a = factor(c("b'", ". 1a1", ".\\.é;")), V = c("\"aNA1.", "é\\..日", "ab1  "), row.names = c("r0 ", "r1 ", "r2\"")), quote = c(1, 2), row.names = FALSE, na = "-", sep = " | ")
#-- writetab-505
write.csv2(matrix(c(-777963, 5.959524740431006e-12, NA), 3, dimnames = list(NULL, c("c0"))))
#-- writetab-509
write.csv(data.frame(`q r` = c(-933795024L), check.names = FALSE), quote = 1, na = "-")
#-- writetab-513
write.csv2(c(NA_integer_, 1988842550L, -963038052L, NA_integer_, -648151774L))
#-- writetab-517
write.csv(matrix(c(",", "1\",\"", "日11NA ", "é日", "1"), 5, dimnames = list(c("m0", "m1", "m2", "m3", "m4"), c("c0"))), row.names = 3:7)
#-- writetab-521
write.csv(data.frame(x.y = c(";'", "\n\tNA1"), b = c(NA_integer_, 344555339L), x.y = factor(c("é", "a")), row.names = c("r0 ", "r1")), quote = 1)
#-- writetab-525
write.table(c(";", "\t1", ";é1'"), quote = TRUE, row.names = TRUE, sep = " | ", qmethod = "double")
#-- writetab-529
write.csv2(c(".a'", NA, "a"), na = "a\"b", eol = "|\n")
#-- writetab-533
write.table(data.frame(`q r` = factor(c(",", "b1b"))), row.names = FALSE, na = "a\"b", eol = ";", sep = "\t", dec = ",", col.names = TRUE, qmethod = "double")
#-- writetab-537
write.table(data.frame(x.y = c(694065, 888800, 711.05, -567111), row.names = c("r0", "r1 ", "r2\"", "r3\"")), row.names = 3:6, dec = "-")
#-- writetab-541
write.csv2(data.frame(`q r` = c(NA, ",b'", NA), b = c("',\n日a", "é", "\""), a = c(TRUE, TRUE, NA), x.y = c(2063649788L, -1304877686L, -1557217544L), check.names = FALSE), na = "-")
#-- writetab-545
write.csv(data.frame(b = c(NA, FALSE, FALSE, FALSE, NA, TRUE), b = c(-1038514985L, 1396023889L, 1758439838L, -874757700L, 385560869L, -1549873756L), row.names = c("r0 ", "r1", "r2 ", "r3\"", "r4\"", "r5")), row.names = FALSE)
#-- writetab-549
write.table(data.frame(`q r` = c(449.0573, 67e-8), x.y = c("NA;b;", ""), row.names = c("r0", "r1\""), check.names = FALSE), quote = c(1, 2), na = "-", sep = "")
#-- writetab-553
write.table({ options(scipen = 5); c(187725369L, NA_integer_, 1142535697L, -1906448128L, 1693591501L, -2012485726L) }, sep = ",", dec = ",")
