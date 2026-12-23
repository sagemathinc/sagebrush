# Rill corpus: find(), the search path's entries that hold a name.
# Each case runs in a fresh R session; its recorded output is test_8.out.json (run.py --regen).
#-- packages
find("mean"); find("lm"); find("read.csv"); find("pdf"); find("setClass"); find("hist"); find("iris"); find("pi")
find("+"); find("[["); find("if"); find("{"); find("%in%"); find("[<-"); find("::"); find("T"); find(".Machine")
#-- several-packages
find("plot"); find("body<-"); find("kronecker"); find("cbind"); find("Ops")
#-- not-implemented-in-rill
find("mosaicplot"); find("arima"); find("setRefClass"); find("txtProgressBar"); find(".knownS3Generics"); find("print.lm")
#-- none
find("nosuchthing"); find("mea"); find("a*"); find("NULL"); find("Autoloads"); length(find("nosuch"))
#-- global
x <- 1; find("x"); mean <- 3; find("mean"); .hid <- 1; find(".hid"); `a b` <- 1; find("a b"); rm(x); find("x")
f <- function() { yy <- 2; find("yy") }; f(); f <- function() { gg <<- 2; find("gg") }; f()
axb <- 1; find("a.b"); a.b <- 1; find("a.b")
#-- mode
mean <- 3; find("mean", mode = "function"); find("mean", mode = "numeric"); find("mean", "any")
find("pi", mode = "function"); find("rivers", mode = "numeric"); find("rivers", mode = "list"); find("iris", mode = "list")
find("LETTERS", mode = "character"); find("sum", mode = "closure"); find(".Options", mode = "list"); find("arima", mode = "function")
l <- list(1); find("l", mode = "list"); i <- 1L; find("i", mode = "double"); e <- new.env(); find("e", mode = "environment")
delayedAssign("lz", {cat("forced\n"); 1}); find("lz"); find("lz", mode = "numeric")
#-- attached
attach(data.frame(speed = 1:3), name = "dd"); find("speed"); speed <- 2; find("speed")
attach(list(mean = 5)); mean <- 2; find("mean"); find("mean", mode = "numeric"); find("mean", mode = "function")
attach(list(q1 = 1), name = "one"); attach(list(q1 = 2), name = "one", warn.conflicts = FALSE); find("q1")
detach("dd"); rm(speed); find("speed")
#-- numeric
find("sd", numeric = TRUE); mean <- 1; find("mean", numeric = TRUE); find("plot", "function", TRUE)
find("nosuch", numeric = TRUE); class(find("sd", numeric = TRUE)); search()[find("sd", numeric = TRUE)]
attach(list(q1 = 1), name = "one"); q1 <- 3; find("q1", numeric = TRUE)
#-- as-a-function
sapply(c("mean", "sd", "iris"), find); sapply(c("mean", "nosuch"), find); do.call("find", list("sd"))
f <- function(...) find(...); f("sd", mode = "function"); "package:base" %in% find("sum")
#-- several-names
find(c("mean", "median"))
f <- function() find(c("sd", "mean")); f()
#-- mode-of-hidden-names
find(".__C__numeric", mode = "environment"); find(".__C__numeric"); find(".__T__$:base", mode = "environment")
