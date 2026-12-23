# Rill corpus: stop() called by Reduce, Filter, apply, outer and aggregate, and its domain.
# Each case runs in a fresh R session; its recorded output is test_22748.out.json (run.py --regen).
#-- p000
print(Reduce(stop,1)); print(Filter(stop,character()))
#-- p001
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(apply(matrix("x"),1,stop))
#-- p002
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(aggregate(data.frame(a="x"),list("g"),stop))
#-- p003
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(outer("x","y",stop))
#-- p004
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(stop("x",domain=stop("bad")))
#-- p005
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(stop(1:2,domain=NA))
#-- p006
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(stop(NULL,domain=NA))
#-- p007
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(stop("x",domain=NA_real_))
#-- p008
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(stop("x",domain=FALSE))
#-- p011
Reduce(stop,c("a","b"))
#-- p012
Reduce(stop,c("a","b"),accumulate=TRUE)
#-- p015
f<-function(x) Reduce(stop,x); f(c("a","b"))
#-- p016
apply(matrix("x"),1,stop)
#-- p017
apply(matrix(1:4,2),1,stop)
#-- p018
apply(matrix(1:4,2),1,stop,"z")
#-- p019
apply(matrix(1:4,2),1,stop,call.=FALSE)
#-- p020
f<-function() apply(matrix(1:4,2),1,stop); f()
#-- p023
outer("x","y",stop)
#-- p024
outer(1:2,1:2,stop)
#-- p025
outer(1:2,1:2,"stop")
#-- p026
f<-function() outer(1:2,1:2,stop); f()
#-- p027
outer(1,1,stop,call.=FALSE)
#-- p028
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(Reduce(stop,c("a","b"))); M(Reduce(stop,c("a","b"),"i")); M(Reduce(stop,c("a","b"),right=TRUE))
#-- p029
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(Filter(stop,list(1,2))); M(Filter("stop",3))
#-- p030
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
s<-stop; M(Filter(s,3)); M(apply(matrix(1:2),1,s)); M(outer(1,2,s))
#-- p031
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(apply(matrix(1:4,2),1,stop)); M(apply(matrix(1:4,2),2,"stop","e",call.=FALSE))
#-- p032
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(aggregate(data.frame(a=1:3),list(c(1,1,2)),stop)); M(aggregate(a~b,data.frame(a=1:2,b=1),stop)); M(aggregate(a~b,data.frame(a=1:2,b=1),"stop"))
#-- p033
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(outer(1:2,1:2,stop)); M(outer(1:2,3,"stop","q"))
#-- p034
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(stop("x",domain=cat("d\n")))
#-- p035
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(stop(cat("a\n"),domain=cat("d\n"),call.={cat("c\n");TRUE}))
#-- p036
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(stop("x",domain="R-foo")); M(stop("x",domain="")); M(stop("x",domain=character())); M(stop("x",domain=c("a","b"))); M(stop("x",domain=c(NA,NA)))
#-- p037
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(stop("x",domain=NULL)); M(stop("x",domain=1)); M(stop("x",domain=TRUE)); M(stop("x",domain=NA_character_)); M(stop("x",domain=NA_integer_)); M(stop("x",domain=NaN)); M(stop("x",domain=c(NA_real_,2)))
#-- p039
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(stop(domain=1)); M(stop(domain=NA)); M(stop(NULL,domain=1)); M(stop(character(),domain=NA))
#-- p040
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(stop("a","b",domain=NA)); M(stop(1:2,"b",domain=NA)); M(stop("b",1:2,3.5,domain=NA)); M(stop(1:2,3:4,domain=NA))
#-- p041
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(stop(TRUE,domain=NA)); M(stop(1L,domain=NA)); M(stop(NA,domain=NA)); M(stop(c("a","b"),domain=NA)); M(stop(c(a="x"),domain=NA)); M(stop(1.5,domain=NA)); M(stop(c(1.5,2),domain=NA))
#-- p042
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(stop(factor("q"),domain=NA)); M(stop(as.Date(1),domain=NA)); M(stop(c(1,NA),domain=NA)); M(stop(c(NA,"b"),domain=NA)); M(stop("a\"b",domain=NA)); M(stop(c("a\"b","\n"),domain=NA))
#-- p043
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(stop("a",NULL,domain=NA)); M(stop("a",character(),domain=NA)); M(stop(as.character(1:12),domain=NA)); M(stop(1:12,domain=NA)); M(stop(1:200,domain=NA))
#-- p044
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(stop("x",domain=stop("bad"),call.=FALSE)); M(stop(stop("in"),domain=stop("bad")))
#-- p045
f<-function(d) stop("x",domain=d); f(NA);
#-- p053
f<-function() stop("x",domain=absent); f()
#-- p056
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(stop(c(NA,NA),domain=NA)); M(stop(c(NA_character_,NA),domain=NA)); M(stop(c(NA_character_,"a",NA),domain=NA)); M(stop(c(a="x",b="y"),domain=NA)); M(stop("\u00e9",domain=NA)); M(stop(c("\u00e9","z\\"),domain=NA)); M(stop(3:5,domain=NA_character_)); M(stop(3:5,domain="R")); M(stop(factor(c("p","q")),domain=NA)); M(stop(as.Date(1:2),domain=NA)); M(stop(c(TRUE,NA),domain=NA)); M(stop(c(1i,2),domain=NA))
#-- p057
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(stop(character(),domain=character())); M(stop(domain=c(NA,NA))); M(stop(domain="a")); M(stop(domain=FALSE,call.=FALSE)); M(stop(character(),domain=FALSE)); M(stop("",domain=FALSE))
#-- p061
f<-function(x) Reduce(stop,x); g<-function() f(c("a","b")); g()
#-- p062
s<-stop; f<-function() apply(matrix(1:2),1,s); f()
#-- p063
s<-stop; f<-function() outer(1:2,1,s); f()
#-- p064
s<-stop; f<-function() Reduce(s,1:3); f()
#-- p066
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(stop(domain=c(NA,NA))); M(stop(domain=1)); M(stop(domain=NA)); M(stop(call.=FALSE,domain=1))
#-- p067
x<-tryCatch(stop("q",domain=NA),error=function(e) "caught"); print(x)
#-- p068
r<-try(stop(1:2,domain=NA),silent=TRUE); cat(class(r),"\n")
#-- p069
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
f<-function(...) stop(..., domain=NA); M(f("a",1)); M(f(1:2))
#-- p070
f<-function(...) stop(..., domain=NA); f("a",1)
#-- p071
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
f<-function(d) stop("x",domain={cat("in\n");d}); M(f(NA))
#-- p072
f<-function() stop("x",domain=NA); f()
#-- p073
f<-function() stop("x",domain="R-base"); f()
#-- domain00
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(stop(TRUE, domain=c(NA,1)))
k(stop(domain=NaN))
k(stop(domain=""))
k(stop(c("p",NA), c("p",NA), c("p",NA), call.=TRUE))
k(stop("a", c("p",NA)))
k(stop(domain=NA_character_))
k(stop(domain=list(2)))
k(stop("", domain=NA, "a", as.Date(1)))
#-- domain01
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(stop(1:2, TRUE, domain=NA_character_))
k(stop(TRUE, factor("q"), TRUE, domain=NaN))
k(stop(domain=NULL, factor("q")))
k(stop(c("p",NA), character(), character()))
k(stop(character(), c(a="x"), domain=character()))
k(stop(domain=c(NA,1), 1.5))
k(stop(as.Date(1), domain=NA, call.=TRUE))
k(stop(TRUE, c(a="x"), ""))
#-- domain02
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(stop(domain=c(NA,1), c("p",NA)))
k(stop(as.Date(1), "a"))
k(stop(domain="R", TRUE, factor("q"), call.=0))
k(stop(c(a="x"), domain=c(NA,1), call.=NA, ""))
k(stop(domain="R"))
k(stop(c("p",NA), domain=NA, c("p",NA)))
k(stop("a", "a"))
k(stop(call.=TRUE, c(a="x"), NA, NA))
#-- domain03
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(stop(NULL, character(), domain=""))
k(stop(domain="", c(a="x"), 1.5))
k(stop(call.="F"))
k(stop(domain=character(), c("p",NA), call.=NA, character()))
k(stop(1:2, domain=""))
k(stop(call.=TRUE, domain=NA_character_, ""))
k(stop(c("p",NA), NA, as.Date(1)))
k(stop(call.=TRUE, 1:2, c("p",NA), domain=NULL))
#-- domain04
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(stop(call.=FALSE, domain=1))
k(stop(TRUE, factor("q"), domain=FALSE))
k(stop(c(a="x"), NULL))
k(stop(as.Date(1), c("p",NA), call.=TRUE))
k(stop(domain=c(NA,1), c("p",NA), c("p",NA), "a"))
k(stop(NA, 1:2, "", domain=NaN))
k(stop("a", domain=NA_character_))
k(stop("", NA, NULL))
#-- domain05
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(stop(NULL, c("p",NA), domain="", "a"))
k(stop(domain=c(NA,1), 1:2, 1.5, c(a="x")))
k(stop(as.Date(1), "a", call.=TRUE))
k(stop(c("p",NA)))
k(stop(domain=NA, 1.5, 1.5))
k(stop(character(), factor("q"), call.=TRUE, TRUE))
k(stop(call.=0, c("p",NA), "", factor("q"), domain=NaN))
k(stop(1.5, domain=FALSE, TRUE))
#-- domain06
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(stop(c(a="x"), c(a="x"), TRUE))
k(stop(domain=c(NA,1), "", call.=TRUE))
k(stop(call.=TRUE, domain=FALSE))
k(stop(call.="F", domain=1))
k(stop(factor("q"), ""))
k(stop(character(), TRUE, ""))
k(stop(call.=TRUE, as.Date(1)))
k(stop())
#-- domain07
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(stop("", domain=NaN))
k(stop(c("p",NA), c("p",NA), domain=character()))
k(stop(domain=FALSE))
k(stop(character(), call.=FALSE, domain="R"))
k(stop(domain=NULL, TRUE, 1.5, 1:2))
k(stop(NA))
k(stop(c(a="x"), domain="R"))
k(stop(TRUE, call.="F"))
#-- domain08
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(stop(domain=1))
k(stop(c("p",NA), character(), call.=TRUE, 1.5, domain=NULL))
k(stop(domain=character(), "a", character(), as.Date(1)))
k(stop(domain=NA_character_, NULL))
k(stop(c(a="x"), domain=""))
k(stop(factor("q"), NULL, domain=character(), call.=TRUE))
k(stop(domain=c(NA,1)))
k(stop(factor("q"), "", c(a="x")))
#-- domain09
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(stop(NULL, c(a="x")))
k(stop(call.=NA, domain=NaN))
k(stop(domain=c(NA,1), TRUE, "", factor("q")))
k(stop(TRUE, 1.5, TRUE))
k(stop(domain=NULL, TRUE))
k(stop(domain=character()))
k(stop(domain=c(NA,1), character()))
k(stop(domain=1, call.=FALSE))
#-- domain10
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(stop("", domain=1))
k(stop(NA, factor("q"), domain=NULL, c("p",NA)))
k(stop(domain=NULL))
k(stop("a"))
k(stop(factor("q"), "a", domain=NULL, c("p",NA)))
k(stop(factor("q"), "a", as.Date(1), domain=""))
k(stop(domain=c(NA,1), call.=TRUE))
k(stop(call.=NA, as.Date(1)))
#-- domain11
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(stop(call.=TRUE, domain="", 1:2))
k(stop(1.5, domain="", call.=FALSE))
k(stop(TRUE, c(a="x"), c(a="x"), domain=NULL))
k(stop(1:2, 1.5, 1.5, domain=""))
k(stop(character(), domain=NA_character_, "a", call.=NA))
k(stop(domain=NA_character_, call.=0))
k(stop(1:2, 1:2, as.Date(1)))
k(stop(domain=NA, NA))
#-- domain12
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(stop(call.=FALSE, domain=list(2)))
k(stop(call.=0, domain="R"))
k(stop(domain="", character(), "", "a"))
k(stop("", factor("q"), domain="R", ""))
k(stop(domain=character(), call.=TRUE))
k(stop(domain=character(), NULL))
k(stop(domain="", 1:2, call.=FALSE, 1.5, c("p",NA)))
k(stop("a", "a", domain=character()))
#-- domain13
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(stop(character()))
k(stop(NULL, "a", NA, domain=NA))
k(stop(1.5, domain=FALSE))
k(stop(domain=NA))
k(stop(domain=1, call.="F"))
k(stop(TRUE, c(a="x"), NULL))
k(stop(1:2, domain=c(NA,1), "a"))
k(stop(as.Date(1), call.=NA, 1.5, NULL, domain="R"))
#-- domain14
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(stop(call.="F", as.Date(1), "a"))
k(stop(domain=NULL, 1:2, character(), factor("q")))
k(stop(domain=FALSE, call.=TRUE, as.Date(1), factor("q")))
k(stop(domain=NA, as.Date(1), c("p",NA)))
