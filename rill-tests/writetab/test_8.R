#-- writetab-wide-no-rows
write.table(matrix(0, 0, 100000), col.names = FALSE)
write.table(matrix(0, 0, 3), row.names = NULL, col.names = FALSE); write.table(matrix(0, 0, 3), row.names = NULL)
#-- writetab-table-one-dim
write.csv(table(Freq = "a")); write.csv(table(c("b", "a", "b"), dnn = "a b")); write.table(table(Freq = c("a", "b")))
write.csv(table(character())); write.csv(table(c("a", "b"), c("u", "v")))
#-- writetab-ignored-append
write.csv(1, append = 1)
write.csv2(1.5, sep = ",", dec = ".", col.names = FALSE, qmethod = "escape")
#-- writetab-unread-arguments
write.table(numeric(), col.names = FALSE, sep = stop("S")); write.table(matrix(0, 0, 0), sep = stop("S"), col.names = FALSE, eol = stop("E"))
write.table(numeric(), na = stop("N"), dec = stop("D"))
write.table(1, col.names = FALSE, append = stop("A"), qmethod = "d")
#-- writetab-argument-errors
s <- function(n, v) { cat(n, ""); v }
pr <- function(e, ...) { r <- tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n")) }
pr(write.table(1, quote = c(NA_real_, 2))); pr(write.csv(1, row.names = c(TRUE, FALSE))); pr(write.csv(1, row.names = NA)); pr(write.csv(1, row.names = logical()))
pr(write.table(1, col.names = c(TRUE, FALSE))); pr(write.table(1, col.names = logical())); pr(write.table(1, col.names = NA, row.names = FALSE)); pr(write.table(1, file = character())); pr(write.table(1, file = c("a", "b"))); pr(write.table(1, file = TRUE)); pr(write.table(1, qmethod = 1)); pr(write.table(1, quote = "a"))
#-- writetab-append-warning
p <- tempfile(); write.table(1, p); write.table(2, p, append = TRUE); print(readLines(p))
#-- writetab-uncaught-1
write.table(1, col.names=c("a","b"))
#-- writetab-uncaught-5
write.table(1, col.names=NA, row.names=FALSE)
#-- writetab-uncaught-19
write.table(1, zz=1)
#-- writetab-mixed-101-3
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(data.frame(), file = p, dec = s("dec", "xx"), eol = "!\n", quote = FALSE), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-7
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p); 
tryCatch(write.csv(matrix(1:4,2), file = con, append = "T", fileEncoding = s("fileEncoding", "")), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-12
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(matrix(0,0,3), file = p, quote = 2), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-17
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", numeric()), file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-21
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(c(1L,NA), file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-25
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "r"); 
tryCatch(write.table(matrix(c("a","b",NA,"d"),2), file = con), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-29
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "a"); 
tryCatch(write.csv(sep = ",", file = con, dec = c(",","x"), data.frame(a=c(1.5,NA),d=as.Date(c("2020-01-01",NA)),f=factor(c("u","v"))), col.names = NA), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-33
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", table(character())), file = p, row.names = FALSE, fileEncod = s("fileEncoding", "")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-37
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "r"); 
tryCatch(write.csv2(factor(c("u",NA,"v")), file = con, col.names = s("col.names", FALSE), append = NULL), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-41
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "a"); 
tryCatch(write.table(table(Freq=c("a","b")), file = con, dec = 1, col.names = logical()), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-46
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(c(1.5,NA,1e-20), file = p, row.names = FALSE, sep = s("sep", "\t"), qmethod = s("qmethod", "double"), eol = NA_character_), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-51
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", 0.1+0.2), eol = s("eol", "!\n")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-55
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(noquote(c(2.5,NA)), file = p, row.names = NULL, qmethod = ""), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-59
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(I(1.5), file = ""), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-3
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", matrix(1:4,2)), p, dec = ",", eol = ), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-8
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(sep = s("sep", NA_character_), factor(c("u",NA,"v")), file = p, append = s("append", logical())), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-12
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(NULL, appe = NA, col.names = FALSE), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-16
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(matrix(1:2,1,dimnames=list("r",c("p","q"))), file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-20
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", data.frame(a=c(1.5,NA),d=as.Date(c("2020-01-01",NA)),f=factor(c("u","v")))), file = "", row.names = FALSE), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-24
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(as.Date(c("2020-01-01",NA)), p, append = s("append", 1), fileEncoding = "", col.names = s("col.names", logical())), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-29
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(123456789.123, file = p, row.nam = s("row.names", c("r","s"))), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-33
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "w"); 
tryCatch(write.table(s("x", matrix(1:2,1,dimnames=list("r",c("p","q")))), file = con), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-37
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(1e5, p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-41
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(table(c("a","b"),c("u","v")), p, dec = s("dec", ""), na = s("na", "-"), sep = "", eol = s("eol", "!\n")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-45
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(matrix(0,0,3), file = p, col.names = , dec = ","), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-49
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(c(1.5,NA,1e-20), file = "", fileEncoding = "", quote = s("quote", NULL), dec = "xx", col.names = NULL), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-53
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(data.frame(a=numeric()), file = p, fileEncoding = "", q = ), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-57
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(c(1L,NA), file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-1
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(matrix(0,0,0), file = p, eol = c("|\n","x")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-6
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "w"); 
tryCatch(write.csv(qmethod = "d", s("x", 0.1+0.2), file = con), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-10
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(factor(c("u",NA,"v")), p, dec = "xx", qmethod = s("qmethod", NULL)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-14
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(c(1.5,NA,1e-20), file = p, eol = NA_character_), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-18
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(factor(c("u",NA,"v")), p, na = "-"), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-22
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(table(c("a","b"),c("u","v")), file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-26
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(table(c("a","b","a")), file = "", sep = s("sep", ","), qmethod = "escape", fileEncoding = s("fileEncoding", "")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-30
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(s("x", I(1.5)), file = "", row.names = s("row.names", NULL), quo = NA, eol = 1), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-34
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(quote = "a", p, s("x", c(a=1,a=2)), append = FALSE, sep = "\t", col.names = TRUE), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-39
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(s("x", factor(c("u",NA,"v"))), "", dec = ",", eo = "!\n"), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-43
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(na = NA_character_, dec = s("dec", NA_character_), c(1L,NA), append = 1, p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-47
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "a"); 
tryCatch(write.table(s("x", table(c("a","b"),c("u","v"))), file = con, na = NA_character_, append = NA, fileEncoding = s("fileEncoding", "")), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-51
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(c(1.5,NA,1e-20), file = p, sep = NA_character_), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-55
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(fileEncoding = s("fileEncoding", ""), eol = "!\n", file = p, s("x", c(1.5,NA,1e-20))), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-0
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(dec = , qmethod = "double", sep = s("sep", ""), eol = , p, data.frame()), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-5
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", c(a=1,a=2)), col.names = TRUE, fileEncoding = ""), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-10
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", structure(1:2,names=c(NA,NA))), qmethod = s("qmethod", "escape")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-14
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "r"); 
tryCatch(write.table(data.frame(), file = con, sep = TRUE), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-18
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(table(Freq=c("a","b")), p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-22
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(s("x", TRUE), file = p, col = s("col.names", NULL)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-26
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", 1e5), "", sep = NA_character_, qmethod = "z"), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-30
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "a"); 
tryCatch(write.table(as.Date(c("2020-01-01",NA)), file = con, qmethod = ), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-34
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "r"); 
tryCatch(write.csv2(structure(1:2,names=c(NA,NA)), file = con, fileEncoding = s("fileEncoding", ""), quote = ), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-39
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(s("x", I(1.5)), file = p, quote = TRUE, append = s("append", NULL)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-43
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "r"); 
tryCatch(write.csv(s("x", data.frame()), file = con, eol = "!\n"), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-48
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", c(Inf,-Inf,NaN)), file = "", na = 1, col.names = s("col.names", NA)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-52
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(100000L, p, fileEncoding = s("fileEncoding", ""), dec = c(",","x"), quote = s("quote", FALSE), col.names = s("col.names", TRUE)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-57
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p); 
tryCatch(write.csv2(s("x", table(Freq=c("a","b"))), file = con, col.names = s("col.names", NA)), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
