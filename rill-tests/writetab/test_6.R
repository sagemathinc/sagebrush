#-- writetab-args-order-file
s <- function(n, v) { cat(n, ""); v }
pr <- function(e, ...) { r <- tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n")) }
p <- tempfile(); writeLines("old", p)
pr(write.table(s("x", 1), s("file", p), qmethod = s("qmethod", "d"), quote = s("quote", TRUE), sep = s("sep", ","), eol = s("eol", "\n"), na = s("na", "-"), dec = s("dec", "."), row.names = s("row.names", TRUE), col.names = s("col.names", TRUE), append = s("append", FALSE), fileEncoding = s("fileEncoding", ""))); print(readLines(p))
#-- writetab-connection-for-reading
s <- function(n, v) { cat(n, ""); v }
pr <- function(e, ...) { r <- tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n")) }
p <- tempfile(); writeLines("old", p)
con <- file(p, "r"); pr(write.table(1, con, eol = s("eol", 1))); pr(close(con))
con <- file(p, "r"); pr(write.table(1, con, col.names = FALSE, eol = s("eol", 1))); pr(close(con)); print(readLines(p))
#-- writetab-missing-vector-names
write.csv(setNames(1:2, c(NA, NA)), row.names = FALSE)
r <- tryCatch(write.csv(setNames(1:2, c(NA, NA))), error = function(e) conditionMessage(e)); r
write.csv(setNames(1:3, c("a", "b", "a")))
#-- writetab-csv-forwarded
f <- function(...) write.csv(1, ...)
f(row.names = {cat("R\n"); FALSE})
write.csv(1, row.names = {cat("R\n"); FALSE})
f(q = FALSE)
g <- function(...) write.table(1, ...); g(row.names = {cat("R\n"); FALSE}, , quote = {cat("Q\n"); FALSE})
#-- writetab-missing-sep-eol
write.table(1, eol = NA_character_); cat("\n")
write.table(1, col.names = FALSE, sep = NA_character_)
write.table(NA, na = NA_character_)
write.table(1, col.names = FALSE, sep = c(";", "x"), eol = c("|\n", "x"))
#-- writetab-no-columns
s <- function(n, v) { cat(n, ""); v }
pr <- function(e, ...) { r <- tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n")) }
p <- tempfile(); writeLines("old", p)
m <- matrix(0, 2, 0); pr(write.table(m, row.names = FALSE, sep = s("sep", ","), eol = s("eol", "!\n"), na = s("na", "-"))); pr(write.table(m)); pr(write.csv(m, row.names = FALSE)); pr(write.csv(m))
for (e in list(1, "", c("a\n", "b"), NA, character())) { pr(write.table(m, p, row.names = FALSE, eol = e)); print(readLines(p, warn = FALSE)) }
d <- data.frame(a = 1:2)[, 0]; pr(write.table(d, row.names = FALSE)); pr(write.csv(d)); pr(write.table(m, p, row.names = FALSE, eol = stop("Z"))); print(readLines(p))
#-- writetab-connection-open-warning
p <- tempfile(); writeLines("old", p); con <- file(p, "a"); write.table(1, con); close(con); print(readLines(p))
#-- writetab-uncaught-3
write.table(1, quote=5)
#-- writetab-uncaught-15
write.table(1, na=stop("N"))
#-- writetab-mixed-101-1
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(qmethod = "d", data.frame(), eol = , file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-5
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(I(1.5), p, eol = s("eol", "!\n"), row.names = TRUE, na = s("na", NA_character_)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-9
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p); 
tryCatch(write.csv2(s("x", c(Inf,-Inf,NaN)), file = con, eol = NULL, quote = FALSE, dec = "xx", append = TRUE), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-14
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "w"); 
tryCatch(write.table(123456789.123, file = con, quote = s("quote", FALSE), fileEncoding = "", sep = s("sep", "\t"), na = s("na", NA_character_)), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-19
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv("a\"b", "", sep = ",", eol = s("eol", "!\n")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-23
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", structure(1:3,names=c("a",NA,"a"))), file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-27
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(matrix(1:4,2), file = "", sep = s("sep", "\t"), fileEncoding = "", append = s("append", 1)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-31
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(c(a=1,b=2)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-35
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", c(a=1,b=2)), row.names = FALSE, qmethod = s("qmethod", NULL), fileEncoding = s("fileEncoding", "")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-39
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(100000L, file = "", na = NULL, row.names = TRUE), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-43
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", data.frame(a=1:2,b=c("x","y"))), p, append = s("append", NULL), q = s("qmethod", "z")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-48
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "r"); 
tryCatch(write.table(noquote(c(2.5,NA)), file = con, sep = s("sep", ","), eol = NA_character_, col.names = s("col.names", NA), fileEncoding = s("fileEncoding", "")), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-53
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(matrix(c("a","b",NA,"d"),2), file = ""), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-57
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(c(u="p",v=NA), file = p, col.names = s("col.names", TRUE), fileEncoding = s("fileEncoding", ""), dec = s("dec", ""), append = 1), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-1
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(c(a=1,b=2), p, row.names = FALSE, sep = s("sep", ""), dec = s("dec", NULL)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-5
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(table(c("a","b"),c("u","v")), file = p, eol = s("eol", 1), dec = ",", col.names = s("col.names", NA)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-10
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(I(1.5), file = p, append = "T", eol = s("eol", NA_character_), quote = TRUE, fileEncoding = ""), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-14
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(p, na = NULL, table(character())), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-18
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(c(1.5,NA,1e-20), file = p, quote = "a"), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-22
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(data.frame(a=c(1.5,NA),d=as.Date(c("2020-01-01",NA)),f=factor(c("u","v"))), file = p, row.n = NA), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-26
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "r"); 
tryCatch(write.csv2(table(Freq=c("a","b")), file = con, quote = 1, qmethod = NULL), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-31
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", I("a")), file = p, append = s("append", NA), eol = NULL, na = , quote = s("quote", c(1,2))), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-35
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(table(c("a","b","a")), p, dec = s("dec", NA_character_)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-39
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(as.Date(c("2020-01-01",NA)), "", append = NULL, sep = ","), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-43
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "a"); 
tryCatch(write.table(data.frame(), file = con, fileEncoding = s("fileEncoding", "")), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-47
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(s("x", matrix(0,3,0)), append = FALSE, quote = NULL), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-51
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "w"); 
tryCatch(write.csv2(c(1.5,NA,1e-20), file = con), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-55
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(file = p, table(c("a","b"),c("u","v"))), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-59
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "w"); 
tryCatch(write.csv2(123456789.123, file = con), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-4
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", matrix(0,0,3)), file = p, quote = TRUE, na = s("na", "")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-8
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(dec = ",", p, quote = 0, qmethod = "escape", fi = "", s("x", table(character()))), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-12
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(matrix(c("a","b",NA,"d"),2), quote = NULL, file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-16
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(matrix(1:2,1,dimnames=list("r",c("p","q"))), file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-20
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2("a\"b", file = p, na = 1, dec = s("dec", ","), row.names = s("row.names", NA)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-24
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p); 
tryCatch(write.csv2(structure(1:2,names=c(NA,NA)), file = con, na = NA_character_, quote = TRUE, col.names = s("col.names", NA), qmethod = s("qmethod", "z")), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-28
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "w"); 
tryCatch(write.table(as.Date(c("2020-01-01",NA)), file = con, sep = s("sep", ","), eol = "!\n"), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-32
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(table(c("a","b"),c("u","v")), file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-36
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(1, file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-41
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "a"); 
tryCatch(write.table(s("x", I(1.5)), file = con, quote = logical()), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-45
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(c(Inf,-Inf,NaN), file = p, fileEncoding = "", append = c(TRUE,TRUE), na = NA_character_), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-49
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", table(character())), file = "", dec = "xx"), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-53
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(c(1.5,NA,1e-20), append = FALSE, na = s("na", NA_character_), eol = s("eol", NA_character_), row.names = FALSE), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-57
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(s("x", 100000L), p, append = NULL), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-3
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(structure(1:2,names=c(NA,NA)), "", qmethod = s("qmethod", "escape")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-8
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(s("x", matrix(1:4,2)), file = p, row.names = s("row.names", FALSE), eol = NA_character_, sep = ""), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-12
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", NULL), file = p, col.names = s("col.names", FALSE), append = 1), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-16
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(na = s("na", NA_character_), col.names = s("col.names", TRUE), append = FALSE, file = p, NULL), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-20
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "a"); 
tryCatch(write.table(100000L, file = con, dec = ",", qmethod = "escape", row.names = TRUE, sep = s("sep", "\t")), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-24
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(TRUE, file = p, quote = NA, fileEncoding = "", row.names = TRUE), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-28
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "w"); 
tryCatch(write.table(data.frame(a=c(1.5,NA),d=as.Date(c("2020-01-01",NA)),f=factor(c("u","v"))), file = con, quote = 2, fileEncoding = s("fileEncoding", ""), sep = s("sep", NA_character_)), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-32
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(matrix(1:2,1,dimnames=list("r",c("p","q"))), file = p, fileEncoding = s("fileEncoding", ""), quote = 1.5, row.names = s("row.names", FALSE)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-37
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "a"); 
tryCatch(write.csv(file = con, fi = "", append = s("append", 1), matrix(1:2,1,dimnames=list("r",c("p","q")))), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-41
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(c(Inf,-Inf,NaN), file = p, row.names = NA, fileEncoding = s("fileEncoding", "")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-46
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "r"); 
tryCatch(write.table(NULL, file = con, quote = integer(), qmethod = "double", append = 1), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-50
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(s("x", data.frame(`a b`=1,check.names=FALSE)), file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-55
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", factor(c("u",NA,"v"))), ""), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-59
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "r"); 
tryCatch(write.csv2(table(c("a","b"),c("u","v")), file = con, append = s("append", 1)), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
