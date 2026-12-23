#-- writetab-row-names-empty-keeps-file
s <- function(n, v) { cat(n, ""); v }
pr <- function(e, ...) { r <- tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n")) }
p <- tempfile(); writeLines("old", p)
pr(write.table(numeric(), p, row.names = logical())); print(readLines(p))
pr(write.table(1, p, row.names = c("a", "b"))); print(readLines(p))
pr(write.table(1, p, col.names = 1:3)); print(readLines(p))
pr(write.table(1, p, quote = 5)); print(readLines(p))
pr(write.table(1, p, qmethod = "z")); print(readLines(p))
pr(write.table(1, p, append = 1)); print(readLines(p))
#-- writetab-connection-header-on-error
p <- tempfile(); con <- file(p, "w"); tryCatch(write.table(1, con, dec = "xx"), error = function(e) invisible(NULL)); close(con); print(readLines(p))
con <- file(p); tryCatch(write.table(1, con, dec = "xx"), error = function(e) invisible(NULL))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n")); print(readLines(p))
#-- writetab-classed-numbers
write.csv2(as.difftime(1.5, units = "hours"), quote = 1); write.csv2(as.difftime(1.5, units = "hours"))
write.csv2(I(1.5)); write.csv2(I(1.5), quote = 1); write.csv2(noquote(c(2.5, NA))); write.csv2(noquote(1.5), quote = 1)
write.csv2(1.5); write.csv2(I("a")); write.table(I(TRUE), quote = 1)
#-- writetab-csv-matching
s <- function(n, v) { cat(n, ""); v }
pr <- function(e, ...) { r <- tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n")) }
pr(write.csv(1, q = FALSE)); pr(write.csv(1, "", FALSE, FALSE, "!")); cat("\n")
pr(write.csv(1, r = FALSE)); pr(write.csv(1, f = "")); pr(write.csv(1, s = ";")); pr(write.csv(1, zz = 1, "", yy = 2))
pr(write.csv(1, row.names = s("r", FALSE), fi = "")); pr(write.csv(1, row.n = s("r", NA), fi = "")); pr(write.csv(1, row.names = s("r", NA), row.names = FALSE))
pr(write.csv(1, row.names = s("r", FALSE), zz = 1))
#-- writetab-error-order
s <- function(n, v) { cat(n, ""); v }
pr <- function(e, ...) { r <- tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n")) }
pr(write.table(1, na = FALSE, dec = stop("D"))); pr(write.table(1, na = FALSE, dec = "xx")); pr(write.table(1, sep = 1, eol = 2)); pr(write.table(1, col.names = FALSE, eol = 2, sep = 1, na = 3))
#-- writetab-empty-arguments
s <- function(n, v) { cat(n, ""); v }
pr <- function(e, ...) { r <- tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n")) }
pr(write.table(1, , FALSE, FALSE)); pr(write.csv(1, , FALSE)); pr(write.csv(1, , , FALSE)); pr(write.table(1, sep = , quote = )); pr(write.csv(1, row.names = )); pr(write.table()); pr(write.csv(row.names = FALSE))
#-- writetab-append-warning-quiet
p <- tempfile(); write.table(1, p); write.table(2, p, append = TRUE, col.names = FALSE); print(readLines(p))
#-- writetab-uncaught-2
write.table(1, quote=NA)
#-- writetab-uncaught-13
f <- function(...) write.table(1, ...); f(row.names=c("a","b"))
#-- writetab-mixed-101-0
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(s("x", table(Freq=c("a","b"))), "", eol = s("eol", NA_character_), row.names = s("row.names", logical()), na = NA_character_, sep = "\t"), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-4
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", matrix(1:2,1,dimnames=list("r",c("p","q")))), file = "", col.names = s("col.names", TRUE)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-8
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "w"); 
tryCatch(write.table(c(u="p",v=NA), file = con, col.names = s("col.names", c("h","i")), sep = ), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-13
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(data.frame(a=1:2,b=c("x","y")), p, qmethod = s("qmethod", "d"), append = 1, na = NA_character_, row.names = s("row.names", FALSE)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-18
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(structure(1:2,names=c(NA,NA)), qmethod = s("qmethod", "escape"), eol = "!\n", row.nam = NA), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-22
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(data.frame(a=c(1.5,NA),d=as.Date(c("2020-01-01",NA)),f=factor(c("u","v"))), p, row.names = c(TRUE,FALSE), eol = NA_character_, dec = s("dec", NA_character_), fileEncoding = ""), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-26
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(table(c("a","b","a"))), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-30
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p); 
tryCatch(write.table(TRUE, file = con), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-34
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(data.frame(), p, quote = s("quote", NULL), dec = s("dec", "")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-38
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(data.frame(a=1:2,b=c("x","y")), p, fileEncoding = ""), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-42
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(s("x", structure(1:2,names=c(NA,NA))), eol = NA_character_, dec = s("dec", "xx"), col.names = NA), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-47
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(structure(1:3,names=c("a",NA,"a")), p, qmethod = "escape", sep = s("sep", ""), col.names = s("col.names", NA), quote = s("quote", logical())), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-52
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(as.difftime(1.5,units="hours"), eol = "!\n", p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-56
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(data.frame(`a b`=1,check.names=FALSE), row = s("row.names", TRUE)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-0
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(matrix(0,0,3), file = p, sep = s("sep", "\t"), na = 1, dec = "xx"), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-4
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", as.Date(c("2020-01-01",NA))), file = "", quote = s("quote", NA), qmethod = "d", eol = "!\n"), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-9
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(matrix(0,0,3), file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-13
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(matrix(0,0,3), file = p, fileEnc = ""), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-17
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(noquote(c(2.5,NA)), "", dec = "", eol = s("eol", "!\n")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-21
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", c(1.5,NA,1e-20)), p, eol = "!\n"), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-25
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(table(c("a","b"),c("u","v")), file = "", na = s("na", NA_character_)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-30
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(table(c("a","b"),c("u","v")), file = p, qmethod = s("qmethod", "d")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-34
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "w"); 
tryCatch(write.csv2(as.Date(c("2020-01-01",NA)), file = con, qmethod = "escape", col.names = s("col.names", c(TRUE,FALSE))), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-38
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(c(a=1,a=2), p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-42
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(c(Inf,-Inf,NaN), p, qmethod = s("qmethod", "d"), row.names = FALSE), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-46
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(list(a=1:2,b="u"), file = p, fileEncoding = "", qmethod = s("qmethod", 1)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-50
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(s("x", c(1L,NA)), file = p, append = s("append", TRUE), quote = TRUE, col.names = s("col.names", FALSE)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-54
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", matrix(0,0,0)), file = "", dec = s("dec", "xx"), append = TRUE, col.names = NA), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-58
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", structure(1:3,names=c("a",NA,"a"))), p, qmethod = "d", append = FALSE, sep = ","), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-3
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", I("a")), file = p, qmethod = 1, fileEncoding = s("fileEncoding", ""), append = TRUE), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-7
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(s("x", data.frame(`a b`=1,check.names=FALSE)), file = p, qmethod = "double", col.names = s("col.names", TRUE)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-11
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(c(a=1,a=2), file = p, quote = s("quote", FALSE), row.names = s("row.names", c(TRUE,FALSE)), eol = s("eol", "!\n"), dec = c(",","x")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-15
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(matrix(1:2,1,dimnames=list("r",c("p","q"))), file = p, col.names = s("col.names", FALSE), quote = ), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-19
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "a"); 
tryCatch(write.csv(NULL, file = con, qmethod = "z", sep = s("sep", NA_character_), dec = 1, append = FALSE), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-23
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "r"); 
tryCatch(write.csv2(123456789.123, file = con), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-27
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", matrix(1:4,2)), file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-31
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(c(1L,NA), file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-35
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "w"); 
tryCatch(write.table(c(a=1,b=2), file = con, dec = ), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-40
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(100000L, file = p, file = s("fileEncoding", "")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-44
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p); 
tryCatch(write.table(c(Inf,-Inf,NaN), file = con, qmethod = , quote = s("quote", c(NA,9)), dec = s("dec", c(",","x"))), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-48
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(as.Date(c("2020-01-01",NA)), file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-52
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(matrix(1:4,2), file = p, quote = TRUE, fileEncoding = ""), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-56
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(0.1+0.2, file = p, dec = s("dec", "xx"), col.names = TRUE), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-1
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", structure(1:3,names=c("a",NA,"a"))), p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-7
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", c(a=1,b=2)), sep = , dec = ",", quote = NA, append = s("append", TRUE)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-11
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(1, file = p, quote = 0, fileEncoding = s("fileEncoding", ""), qmethod = s("qmethod", "d"), na = ""), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-15
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(s("x", matrix(0,3,0)), dec = "xx", col.names = 1:3, qmethod = "z", file = p, append = s("append", 1)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-19
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(c(1L,NA), file = "", col.names = NA, eol = NA_character_), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-23
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(matrix(1:2,1,dimnames=list("r",c("p","q"))), file = p, dec = s("dec", "")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-27
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", 1e5), file = p, na = s("na", c("m","x"))), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-31
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", matrix(0,0,0)), file = p, dec = s("dec", c(",","x")), quote = NULL), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-36
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(TRUE, file = "", sep = 1, fileEncoding = "", qmethod = "escape", na = s("na", c("m","x"))), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-40
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(s("x", c(a=1,b=2)), file = p, row. = s("row.names", NULL), col.names = NA), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-45
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(table(c("a","b","a")), col.names = c(TRUE,FALSE), qmethod = "escape"), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-49
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "a"); 
tryCatch(write.table(table(Freq=c("a","b")), file = con, qmethod = "d"), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-54
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(dec = "xx", append = , data.frame(a=numeric())), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-58
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(structure(1:3,names=c("a",NA,"a")), file = p, sep = 1), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
