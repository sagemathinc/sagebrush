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
