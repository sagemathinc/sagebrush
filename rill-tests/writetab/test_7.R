#-- writetab-file-emptied-before-na
p <- tempfile(); writeLines("old", p)
write.table(1, p, col.names = FALSE, na = {print(readLines(p)); "NA"}); print(readLines(p))
q <- tempfile(); write.table(1, q, col.names = FALSE, na = {print(file.exists(q)); "NA"})
writeLines("old", p); r <- tryCatch(write.table(1, p, col.names = FALSE, dec = "xx"), error = function(e) conditionMessage(e)); r; readLines(p)
writeLines("old", p); r <- tryCatch(write.table(1, p, eol = stop("X")), error = function(e) conditionMessage(e)); r; readLines(p)
writeLines("old", p); r <- tryCatch(write.table(1, p, sep = stop("N")), error = function(e) conditionMessage(e)); r; readLines(p)
#-- writetab-stdout-in-order
write.table(1, stdout(), na = {cat("M\n"); "-"})
write.csv(c(1, NA), na = {cat("M\n"); "-"})
#-- writetab-ignored-arguments
write.csv(1, append = NA)
#-- writetab-quote-before-x
s <- function(n, v) { cat(n, ""); v }
pr <- function(e, ...) { r <- tryCatch(e, error = function(e) cat("E:", conditionMessage(e), "\n")) }
pr(write.table({cat("X\n"); 1}, quote = NA)); pr(write.table({cat("X\n"); 1}, quote = c(TRUE, FALSE))); pr(write.table({cat("X\n"); 1}, quote = 5))
pr(write.table({cat("X\n"); 1}, qmethod = "z", quote = stop("Q")))
#-- writetab-console-encoding
write.csv(1, fileEncoding = "UTF-8"); write.table(1, fileEncoding = stop("F"))
#-- writetab-csv-append-twice
p <- tempfile(); writeLines("old", p)
suppressWarnings(write.csv(1, p, append = TRUE, append = TRUE)); print(readLines(p))
suppressWarnings(write.csv(1, p, append = TRUE)); print(readLines(p))
r <- tryCatch(suppressWarnings(write.csv(1, sep = ",", sep = ";")), error = function(e) conditionMessage(e)); r
r <- tryCatch(suppressWarnings(write.csv(1, sep = ",", fi = "")), error = function(e) conditionMessage(e)); r
r <- tryCatch(suppressWarnings(write.csv(1, append = 1, fi = "")), error = function(e) conditionMessage(e)); r
#-- writetab-uncaught-0
write.table(1, row.names=c("a","b"))
#-- writetab-uncaught-4
write.table(1, quote="a")
#-- writetab-uncaught-18
write.table(1, quote=stop("Q"))
#-- writetab-mixed-101-2
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "r"); 
tryCatch(write.table(TRUE, file = con, na = s("na", 1), quote = TRUE), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-6
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(s("x", numeric()), file = p, fileEncoding = s("fileEncoding", "")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-10
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(data.frame(`a b`=1,check.names=FALSE), row.names = s("row.names", TRUE)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-15
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "w"); 
tryCatch(write.table(table(c("a","b","a")), file = con, sep = s("sep", ",")), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-20
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(NULL, p, row.names = s("row.names", "r"), fileEncoding = "", append = FALSE, col.names = s("col.names", NULL)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-24
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", as.difftime(1.5,units="hours")), file = p, append = s("append", 1), row.names = s("row.names", FALSE), sep = s("sep", ",")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-28
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(matrix(c("a","b",NA,"d"),2), file = "", row.names = FALSE), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-32
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "r"); 
tryCatch(write.csv(s("x", data.frame(a=1:2,b=c("x","y"))), file = con, fileEncoding = "", append = s("append", FALSE), row.names = NA, na = NA_character_), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-36
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(matrix(0,0,3), row.names = "r", file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-40
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(c(a=1,b=2), file = "", row.names = s("row.names", FALSE), qmethod = s("qmethod", "double"), col.names = FALSE), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-45
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(factor(c("u",NA,"v")), na = s("na", NA_character_)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-49
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(table(character()), p, col.names = , qmethod = s("qmethod", "d")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-54
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(1, file = p, row.names = c("r","s")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-101-58
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(file = p, data.frame(a=c(1.5,NA),d=as.Date(c("2020-01-01",NA)),f=factor(c("u","v"))), row.n = logical()), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-2
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(c(a=1,b=2), file = p, fileEncoding = "", n = "-", qu = c(1,2)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-7
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(dec = s("dec", 1), qmethod = s("qmethod", "d"), s("x", c(Inf,-Inf,NaN)), eol = NA_character_), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-11
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(matrix(0,0,0), p, append = FALSE), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-15
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", 1e5), file = p, append = s("append", TRUE), qmethod = "d", qu = s("quote", NA), row.names = NA), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-19
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(s("x", I("a")), file = "", append = 1, col.names = NULL, eol = 1, qmet = s("qmethod", "z")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-23
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(s("x", matrix(0,0,3)), "", row.names = s("row.names", 1:2)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-28
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", I(1.5)), file = p, se = "\t"), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-32
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(as.Date(c("2020-01-01",NA)), "", fileEncoding = "", sep = NA_character_, dec = s("dec", ","), append = FALSE), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-36
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(I("a"), file = p, qmethod = "escape", fileEncoding = s("fileEncoding", "")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-40
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "r"); 
tryCatch(write.csv(c(u="p",v=NA), file = con, sep = ",", row.names = s("row.names", NA)), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-44
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(na = , row.names = c("r","s"), s("x", table(c("a","b","a"))), p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-48
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "r"); 
tryCatch(write.csv2(file = con, col.names = FALSE, c(u="p",v=NA), fileEncoding = s("fileEncoding", ""), eol = "!\n"), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-52
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(matrix(0,0,0), file = p, append = s("append", FALSE), col.names = "h", qmethod = "escape"), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-102-56
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "r"); 
tryCatch(write.table(c(1.5,NA,1e-20), file = con, eol = 1), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-0
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "w"); 
tryCatch(write.csv(s("x", as.difftime(1.5,units="hours")), file = con, eol = 1, col.names = TRUE, row.names = NA), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-5
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(s("x", data.frame()), file = "", quote = NA, na = s("na", 1), dec = ""), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-9
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p); 
tryCatch(write.table(table(character()), file = con, na = s("na", 1), sep = s("sep", 1)), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-13
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(s("x", 1), file = "", na = s("na", 1), col.names = s("col.names", FALSE)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-17
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "r"); 
tryCatch(write.table(123456789.123, file = con, qmethod = s("qmethod", NULL), sep = "\t"), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-21
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(table(character()), p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-25
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(100000L, p, quote = TRUE), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-29
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", table(c("a","b"),c("u","v"))), p, row.names = , fileEncoding = s("fileEncoding", "")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-33
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(data.frame(`a b`=1,check.names=FALSE), p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-37
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(as.difftime(1.5,units="hours"), file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-42
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(s("x", I("a")), p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-46
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(c(u="p",v=NA), file = p, col.names = "h"), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-50
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv(NULL, file = "", sep = TRUE, qmethod = s("qmethod", NULL), eol = "!\n"), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-54
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(as.difftime(1.5,units="hours"), file = p, sep = s("sep", ","), append = s("append", "T"), col.names = FALSE), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-103-59
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table("a\"b", file = p, fileEncoding = s("fileEncoding", ""), r = , na = NULL), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-4
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(100000L, file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-9
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", matrix(0,0,3)), append = s("append", NULL)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-13
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(c(Inf,-Inf,NaN), file = p, col.names = , quote = s("quote", NA), eol = s("eol", "!\n"), append = logical()), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-17
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(data.frame(a=c(1.5,NA),d=as.Date(c("2020-01-01",NA)),f=factor(c("u","v"))), p, row.names = s("row.names", "r")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-21
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", matrix(0,0,0)), file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-25
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(123456789.123, p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-29
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(c(a=1,b=2), p, row.names = ), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-33
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p); 
tryCatch(write.csv2(s("x", data.frame(a=numeric())), file = con), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-38
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }
con <- file(p, "a"); 
tryCatch(write.table(NULL, file = con, eol = s("eol", "!\n")), error = function(e) cat("E:", conditionMessage(e), "\n"))
tryCatch(close(con), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-42
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(s("x", TRUE), p, eol = s("eol", "!\n"), qmethod = s("qmethod", 1)), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-47
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(table(character()), p, eol = NA_character_, na = 1), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-51
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.csv2(s("x", c(a=1,b=2)), file = p), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
#-- writetab-mixed-104-56
p <- tempfile(); writeLines("old", p)
s <- function(n, v) { cat(n, ""); v }

tryCatch(write.table(c(a=1,a=2), file = "", col.names = c("h","i"), eol = c("|\n","x"), qmet = s("qmethod", "z")), error = function(e) cat("E:", conditionMessage(e), "\n"))
cat(readLines(p, warn = FALSE), sep = "|")
