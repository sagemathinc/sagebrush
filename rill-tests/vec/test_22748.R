# Rill corpus: seq(), rep(), rep_len() and complex() of matrices, functions, lists and huge lengths, and the arguments seq() forces first.
# Each case runs in a fresh R session; its recorded output is test_22748.out.json (run.py --regen).
#-- p000
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(bogus=stop("bad"),1,3))
#-- p001
print(suppressWarnings(seq(1,3,by=matrix(1))))
#-- p002
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(rep_len(1,sum))
#-- p003
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(rep(1,list(integer())))
#-- p004
print(names(rep_len(list(a=1)[0],2)))
#-- p005
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(complex(modulus=sum))
#-- p006
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq("-1e308","1e308",by=0))
#-- p007
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq("1","3",length.out=1e308))
#-- p008
print(is.nan(complex(modulus=Inf,argument=NA)))
#-- p017
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(-1e308,1e308,by=0)); M(seq(length.out=1e308))
#-- p018
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(1,3,length.out=factor("a")))
#-- p024
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(zz=factor("a"),1,3))
#-- p025
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(zz=cat("z\n"),1,3))
#-- p026
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(yy=1,zz=cat("z\n"),1,3))
#-- p028
rep_len(1,sum)
#-- p031
rep(1,list(integer()))
#-- p032
rep_len(list(a=1)[0],2); rep_len(list()[0],2); rep_len(list(a=1),2); rep_len(list(a=1)[0],0); names(rep_len(c(a=1)[0],2)); rep_len(list(1)[0],2)
#-- p033
rep(times=factor("a"),x=factor("z"))
#-- p034
rep(zz=1,x=factor("z"))
#-- p035
rep(zz=factor("z"),x=factor("z"),2)
#-- p037
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(complex(modulus=sum)); M(complex(argument=sum)); M(complex(modulus=function(x)x)); M(complex(modulus=list(1))); M(complex(modulus=list())); M(complex(modulus="a")); M(complex(modulus=globalenv())); M(complex(modulus=sum,argument=NULL)); M(complex(modulus=sum,argument=1:2)); M(complex(modulus=sum,length.out=0)); M(complex(modulus=1,argument=sum))
#-- p038
g<-function(z) cat(Re(z),Im(z),is.na(z),is.nan(z),"\n"); for(m in list(Inf,-Inf,NaN,NA,1,0)) for(a in list(NA,NaN,Inf,1,0)) g(complex(modulus=m,argument=a))
#-- p042
seq(1L,3L,by=matrix(1L))
#-- p045
seq(matrix(1),1.5,by=1)
#-- p046
seq(1,1.5,by=matrix(1))
#-- p047
seq(1,matrix(3),by=1)
#-- p050
seq(1,by=matrix(2),length.out=1)
#-- p051
seq(1L,by=matrix(2L),length.out=3)
#-- p053
seq(matrix(1),matrix(9),length.out=3)
#-- p056
seq(1L,1L,by=matrix(1L))
#-- p057
seq(1L,2L,by=matrix(5L))
#-- p058
seq(1L,by=matrix(5L),length.out=1)
#-- p059
seq(1L,by=matrix(5L),length.out=1L)
#-- p060
seq(matrix(1L),2L,by=5L)
#-- p064
seq(matrix(1),by=5,length.out=1)
#-- p065
seq(1,1.5,by=matrix(1,dimnames=list("a","b")))
#-- p067
seq(to=matrix(1),by=5,length.out=1)
#-- p071
seq(x<-2,5); print(x)
#-- p072
f<-function(...) seq(...); f(1,5,by=2); f(1,5,length.out=2); f(5); f(zz=2,1,3)
#-- p074
mapply(seq,1:2,3:4)
#-- p075
Map(seq,1:2,3:4)
#-- p076
seq(); seq(by=1); seq(to=3); seq(along.with=1:2,1); seq(length.out=2)
#-- p077
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(stop("a"),stop("b"))); M(seq(to=stop("a"),from=stop("b")))
#-- p080
seq(zz=NULL,1,3)
#-- p081
seq(zz=quote(a),1,3)
#-- p082
seq(1,3,zz=stop("no"))
#-- p083
x<-list(1,2,3)[seq(by=1,to=2,from=1)]; print(length(x))
#-- p084
names(rep(list(a=1)[0],length.out=2)); rep_len(list(a=1,b=2),3); str(rep_len(list(),2))
#-- p085
print(sprintf("%s",tryCatch(rep(1:2,times=list(1,NULL)),error=conditionMessage)))
#-- q000
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(rep(1,list(integer()))); M(rep(1,list(1:2))); M(rep(1,list(NULL))); M(rep(1,list())); M(rep(1,list("2"))); M(rep(1,sum)); M(rep(1,function(x)x)); M(rep(1:2,list(1,1:2))); M(rep(1:2,list(1,list(2)))); M(rep(1,list(list(2)))); M(rep(1,list(sum)))
#-- mixed00
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(length.out=4L, from=1L, to=9))
k(seq(length.out=4L, from=1L, to=9L))
k(seq(along.with=1:3, zz=1))
k(seq(zz=1, along.with=1:3))
k(seq(zz=1, length.out=0))
k(seq(length.out=3, zz=1))
k(seq(from=matrix(1), to=1, by=1))
k(seq(from=matrix(1), to=matrix(1), by=1))
#-- mixed01
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(from=matrix(0), to=matrix(0,dimnames=list("a","b")), by=1))
k(seq(from=1, to=matrix(1), by=1))
k(seq(from=0, to=matrix(0), by=1))
k(seq(from=matrix(1), to=1+1e-15, by=1))
k(seq(from=matrix(1), to=1, length.out=3))
k(seq(from=matrix(1), length.out=1))
k(seq(from=matrix(1), to=1))
k(seq(length.out=-1, from=c(a=2), by=NA))
#-- mixed02
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(from=-2, by="2 days"))
k(seq(length.out=NA, from=5L, to=1L))
k(seq(by=0, from=NA))
k(seq(length.out=3, to=matrix(1), from=NA, by=1L))
k(seq(by=matrix(2L), to=0, from=1L))
k(seq(from=3, to=1L, length.out=3L, by=-2L))
k(seq(by="day", from=NA, length.out=3L))
k(seq(to=0, length.out=3, by="2 days"))
#-- mixed03
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(from=NULL, length.out=3, to=1, by="month"))
k(seq(length.out=2.2, by=-2L, from=NULL))
k(seq(by=1L, from=-2, along.with="q"))
k(seq(to=TRUE, from=0))
k(seq(by="day", to=0, from=-2))
k(seq(from=TRUE, to=TRUE))
k(seq(length.out=3, by=matrix(1)))
k(seq(to=1, zz=1L, by="2 days", length.out=-1))
#-- mixed04
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(from=1L, to=-2, length.out=NA))
k(seq(to=TRUE, length.out=2.2))
k(seq(from=3, length.out=3, to=c(a=2)))
k(seq(length.out="2", to=NULL, by="day", from=c(a=2)))
k(seq(length.out="2", by=1, from=1L))
k(seq(by=NA, from=1, length.out=NA, to="2"))
k(seq(by=-1))
k(seq(length.out=3, by=0.5))
#-- mixed05
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(from=0, by="day"))
k(seq(to=NA, length.out=2.2))
k(seq(from=5L, to="2", length.out=0))
k(seq(by=2, from=matrix(1), to=5L))
k(seq(length.out=1, from="2"))
k(seq(from=c(a=2)))
k(seq(from=1, to=1L, by="2 days", length.out=2.2))
k(seq(by=-1, from="2", to=5L, length.out=0))
#-- mixed06
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(length.out=0, to=3))
k(seq(from=2.5, by="2 days", length.out=0))
k(seq(by=NA, from=0))
k(seq(from=1L, by=-1))
k(seq(from=1, by=1L))
k(seq(length.out=2.2, from=TRUE, by=1, to=1L))
k(seq(to=1L, from=1L))
k(seq(length.out=-1, from=2.5))
#-- mixed07
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(by=1L, from=2.5, length.out=NULL))
k(seq(length.out="2", from=c(a=2)))
k(seq(by=0, to=-2, from=-2))
k(seq(zz=0, from=3))
k(seq(to=5L, by=-1, length.out="2"))
k(seq(to=1L))
k(seq(from=3, by=0))
k(seq(from=2.5, by="day"))
#-- mixed08
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(from=-2, by=0))
k(seq(to="2", length.out=0, from=TRUE))
k(seq(by=0, from="2"))
k(seq(length.out=NA, by=Inf, from=TRUE))
k(seq(to=-2, from=2.5, length.out=NULL))
k(seq(by="day", zz=matrix(1), length.out=2))
k(seq(from=NA, by=-1, length.out=2.2))
k(seq(length.out=3, along.with="q", by="month", from=-2))
#-- mixed09
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(to=c(a=2)))
k(seq(zz=NULL, from=c(a=2)))
k(seq(to=-2, from=1, length.out="2"))
k(seq(from=1, to=3))
k(seq(length.out=3L, by=matrix(2L)))
k(seq(length.out=3L, by="day"))
k(seq(from=c(a=2), by=matrix(1), to=3))
k(seq(by=2L, from=1))
#-- mixed10
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(from=NA, to=NA))
k(seq(by=matrix(2L), from=1L))
k(seq(from=NA, to=1L, by=1))
k(seq(from=NA, to=-2, by=0))
k(seq(along.with=NULL, from=c(a=2), by="month", to=NA))
k(seq(to=-2))
k(seq(from=3, by=matrix(1)))
k(seq(by=NA, from=1))
#-- mixed11
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(from=1, length.out=NA))
k(seq(length.out=2.2, by=2L, along.with="q"))
k(seq(by=matrix(1), length.out=3, from=1))
k(seq(by=2L, from=c(a=2), length.out=2.2))
k(seq(by=Inf, length.out=1, to=1))
k(seq(from=c(a=2), length.out=-1))
k(seq(from=c(a=2), length.out=3))
#-- rep00
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep(times=2+0i, x=list(1,"z"), each=TRUE))
k(rep(x=character(), times="x"))
k(rep_len(x=list(), length.out="2"))
k(rep(each=-1, zz=list(1,2), x=TRUE, times=2+0i))
k(rep(x=TRUE, times=as.Date(2)-as.Date(0), each=TRUE))
k(rep(x=character(), length.out=matrix(2)))
k(rep_len(x=TRUE, length.out=2.7))
k(rep_len(length.out=2, x=c(a="p")[0]))
#-- rep01
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep_len(x=list(a=1), length.out=matrix(2)))
k(rep(x=1:2, times="2"))
k(rep(x=factor(c("u","v")), times=list(NULL), length.out=1e308))
k(rep_len(length.out=factor("a"), x=1i))
k(rep(x=character(), each=list(2)))
k(rep(x=list(1,"z"), times=2.7, each=list(1:2)))
k(rep(x=c(a=1,b=2), times=Inf, each=list(1,2)))
k(rep_len(x=list(1,"z"), length.out=matrix(2)))
#-- rep02
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep(x=list(a=1), times=-1, each=factor("a"), length.out=-1))
k(rep_len(length.out=TRUE, x=TRUE))
k(rep(x=as.Date(1:2)))
k(rep(x=list(1,"z"), times=3L))
k(rep_len(x=character(), length.out=-0.5))
k(rep(x=factor(c("u","v")), times="x"))
k(rep(x=as.Date(c(a=1)), times="2", zz=list(NULL)))
k(rep(x=1i, times=c(2,1), length.out=2+0i))
#-- rep03
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep(x=list()))
k(rep_len(length.out=0, x=matrix(1:4,2)))
k(rep(x=list(1,"z"), times=Inf))
k(rep(x=c(a=1,b=2), times=integer(0), each=NA, length.out=2+0i))
k(rep_len(x=list(a=1), length.out=TRUE))
k(rep(x=c(a=1,b=2), times=as.Date(2)-as.Date(0)))
k(rep(x=c(a="p")[0]))
k(rep(x=1:2, times=matrix(2)))
#-- rep04
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep(x=c(a="p")[0], times=Inf))
k(rep_len(x=matrix(1:4,2), length.out=1:2))
k(rep(length.out=2, each=sum, x=factor(c("u","v")), times=Inf))
k(rep(x=factor(c("u","v")), times=matrix(2), length.out=sum))
k(rep(x=factor(c("u","v")), times=1:2, each=c(2,1), length.out=integer(0)))
k(rep(x=list(), times=NULL))
k(rep(x=1i, times=2+0i, length.out=c(2,1)))
k(rep(x=factor(c("u","v")), each=list(NULL)))
#-- rep05
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep(times=-0.5, x=as.Date(3)-as.Date(1)))
k(rep_len(x=NULL, length.out=as.Date(2)-as.Date(0)))
k(rep(x=NULL, times=as.Date(2), each=list(2)))
k(rep(x=1i, each=1e308))
k(rep(x=TRUE))
k(rep(x=list(1,"z")))
k(rep(x=NULL, length.out="2"))
k(rep(x=1:2, zz=2.7))
#-- rep06
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep(x=list(a=1)[0], times=Inf, length.out=1e308))
k(rep_len(x=1i, length.out=list(1:2)))
k(rep_len(x=1i, length.out=factor("a")))
k(rep_len(x=list(), length.out=factor("a")))
k(rep(x=1i, times=2.7))
k(rep(x=NULL, times=2+0i))
k(rep(x=TRUE, times=-0.5, each=as.Date(2)-as.Date(0), length.out=factor("a")))
k(rep(each=c(2,1), x=list(a=1), length.out=list(integer())))
#-- rep07
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep(each=list(1:2), x=as.Date(c(a=1)), times=as.Date(2)))
k(rep(x=list(a=1)[0], length.out=integer(0)))
k(rep(length.out=TRUE, x=c(a="p")[0]))
k(rep(length.out=list(integer()), x=1:2))
k(rep(times=list(integer()), zz=list(1:2), x=TRUE))
k(rep_len(x=list(1,"z"), length.out=integer(0)))
k(rep(times=-0.5, x=c(a=1,b=2), each=list(1,2)))
k(rep(x=character(), times=list(integer()), each=NA))
#-- rep08
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep(times="x", x=list(a=1)[0], length.out=list(1:2)))
k(rep_len(length.out=sum, x=matrix(1:4,2)))
k(rep(times=-1, x=factor(c("u","v"))))
k(rep(x=NULL, length.out=list(2)))
k(rep(x=character(), each=-1))
k(rep(each=TRUE, x=list(a=1), length.out=TRUE))
k(rep_len(x=list(a=1), length.out=sum))
k(rep(x=as.Date(3)-as.Date(1), times=1e308, each=2, length.out="x"))
#-- rep09
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep(x=1, times=as.Date(2), length.out=as.Date(2)))
k(rep(x=list(), times=list(1:2)))
k(rep_len(x=1, length.out=0))
k(rep(x=c(a="p")[0], times="x"))
k(rep(x=as.Date(1:2), length.out=list(NULL), zz=as.Date(2)-as.Date(0)))
k(rep(x=list(1,"z"), times=3L, each=1:2))
k(rep(times=-1, x=as.Date(c(a=1))))
k(rep(x=1i, times=list(1:2)))
#-- rep10
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep_len(x=character(), length.out=list(1:2)))
k(rep(x=matrix(1:4,2), length.out=NULL, times=-1))
k(rep(x=1, times=TRUE, each=NA, length.out=TRUE))
k(rep(x=1, times="2", length.out=1e308))
k(rep(x=matrix(1:4,2)))
k(rep_len(length.out=NULL, x=TRUE))
k(rep(x=list(a=1)[0], times=2, length.out=NULL))
k(rep(x=character(), times=list(integer())))
#-- rep11
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep_len(x=c(a="p")[0], length.out=as.Date(2)-as.Date(0)))
k(rep(x=1, times=NA))
k(rep(each=2+0i, x=c(a="p")[0], length.out=2+0i, times="x"))
k(rep(times=2.7, length.out=c(2,1), x=as.Date(1:2)))
k(rep(x=list(a=1), times=NA, each=list(2), length.out=0))
k(rep(x=factor(c("u","v")), times=NULL, each=3L))
k(rep(x=list(a=1), zz=list(NULL)))
k(rep(x=c(a="p")[0], each=NA))
#-- rep12
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep(each=as.Date(2)-as.Date(0), x=c(a=1,b=2), length.out=c(2,1)))
k(rep(each=list(NULL), x=list()))
k(rep_len(x=list(), length.out=matrix(2)))
k(rep(x=1, length.out="2"))
k(rep(x=as.Date(3)-as.Date(1), each=-0.5, length.out=3L))
k(rep(x=list(), times=list(1,2), each=-0.5))
k(rep_len(x=NULL, length.out=2+0i))
k(rep_len(x=1i, length.out=c(2,1)))
#-- rep13
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep(times=1e308, x=1))
k(rep_len(x=character(), length.out=Inf))
k(rep(x=list(1,"z"), times=-1, each=-1))
k(rep(x=matrix(1:4,2), each=list(integer()), times=list(1,2), length.out=list(1:2)))
k(rep(times=0, x=as.Date(c(a=1))))
k(rep(x=NULL, each=Inf, length.out=as.Date(2), zz=as.Date(2)-as.Date(0)))
k(rep(x=list(), times=list(2)))
k(rep(each=matrix(2), x=list(a=1)))
#-- rep14
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep(length.out=2+0i, each=1:2, x=1i))
k(rep_len(x=as.Date(1:2), length.out="2"))
k(rep(x=list(1,"z"), each=NULL, times=list(2)))
k(rep(x=c(a="p")[0], each=-0.5))
k(rep(x=list(a=1)[0], each=factor("a")))
k(rep_len(x=matrix(1:4,2), length.out=2.7))
k(rep_len(x=c(a=1,b=2), length.out=Inf))
k(rep(x=as.Date(1:2), each=NULL))
#-- rep15
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep_len(x=list(1,"z"), length.out="2"))
k(rep(x=list(a=1), times=list(NULL)))
k(rep(x=TRUE, each=integer(0)))
k(rep(each=list(integer()), x=NULL))
k(rep(times=-1, x=list(1,"z")))
k(rep(times=matrix(2), x=list(a=1)[0], length.out="2"))
k(rep(x=list(a=1)[0], length.out=list(integer())))
k(rep(x=list(a=1)[0], times=2, each=2+0i, length.out=1:2))
#-- rep16
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep(x=as.Date(c(a=1)), times=NA, length.out=-0.5))
k(rep_len(x=list(1,"z"), length.out=list(integer())))
k(rep(x=list(1,"z"), times=as.Date(2)-as.Date(0), each=1e308, zz=Inf))
k(rep(x=c(a="p")[0], each=as.Date(2)-as.Date(0), times=as.Date(2)-as.Date(0)))
k(rep(times=factor("a"), x=1i))
k(rep_len(length.out=NA, x=TRUE))
k(rep(x=TRUE, times=0, each=2.7))
k(rep(x=character(), each=as.Date(2)-as.Date(0)))
#-- rep17
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep_len(x=1i, length.out=list(1,2)))
k(rep(each=list(1:2), x=character()))
k(rep(x=list(a=1), length.out=1:2))
k(rep(x=1:2, each=c(2,1)))
k(rep(x=character(), times=Inf, length.out="2"))
k(rep(x=list(a=1)[0], length.out=factor("a")))
k(rep(x=NULL, times="2", zz=1:2))
k(rep(times=NA, x=list(1,"z")))
#-- rep18
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep(x=list(a=1)[0], times=2+0i))
k(rep_len(x=TRUE, length.out=NA))
k(rep(x=as.Date(c(a=1)), zz=0))
k(rep(x=list(a=1), times=list(1:2)))
k(rep(x=TRUE, length.out=2+0i, each=Inf))
k(rep_len(length.out=-0.5, x=list(a=1)[0]))
k(rep(x=list(1,"z"), times=1e308, each=list(NULL)))
k(rep_len(x=list(a=1)[0], length.out=2))
#-- rep19
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) list("E", conditionMessage(e))); if (is.list(r)) {cat("list", length(r), names(r), "\n"); for (i in seq_along(r)) cat(as.character(r[[i]]), ";"); cat("\n")} else cat(typeof(r), class(r), dim(r), as.character(r), "|", names(r), "\n")}
k(rep(x=factor(c("u","v")), length.out=as.Date(2)-as.Date(0)))
k(rep(each=-1, x=list()))
k(rep(x=list(), times=as.Date(2)-as.Date(0), each=sum, zz=TRUE))
k(rep(x=as.Date(3)-as.Date(1), times=-1, length.out=Inf))
k(rep(x=1, times=NA, each=TRUE))
k(rep(x=TRUE, length.out=1:2))
k(rep(x=1, times=list(1,2)))
k(rep(times=factor("a"), x=1:2))
#-- complex00
z <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else cat(sprintf("%.15g", Re(r)), sprintf("%.15g", Im(r)), is.na(r), is.nan(r), "\n")}
z(complex(modulus=2L))
z(complex(length.out=3, argument=1))
z(complex(length.out="2", modulus=1))
z(complex(modulus=NULL, argument=0))
z(complex(argument=1, modulus=NA))
z(complex(length.out=NULL))
z(complex(argument=list(1)))
z(complex(modulus=TRUE, argument=numeric(0)))
#-- complex01
z <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else cat(sprintf("%.15g", Re(r)), sprintf("%.15g", Im(r)), is.na(r), is.nan(r), "\n")}
z(complex(modulus=NULL, length.out="2", argument=NA))
z(complex(modulus="a"))
z(complex(argument=1:2, modulus=Inf))
z(complex(argument=2L))
z(complex(modulus=1:2, argument=list(1), length.out="2"))
z(complex(modulus=0, argument=NaN))
z(complex(argument=NaN))
z(complex(modulus=1:2, argument="a"))
#-- complex02
z <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else cat(sprintf("%.15g", Re(r)), sprintf("%.15g", Im(r)), is.na(r), is.nan(r), "\n")}
z(complex(argument=numeric(0), modulus=sum))
z(complex(argument=list(1), modulus="a"))
z(complex(argument=0, modulus=numeric(0)))
z(complex(modulus=-Inf, argument=sum))
z(complex(argument=list(1), modulus=NA))
z(complex(argument=2L, modulus=-Inf))
z(complex(argument=numeric(0), length.out="2"))
z(complex(argument=NULL, modulus=0))
#-- complex03
z <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else cat(sprintf("%.15g", Re(r)), sprintf("%.15g", Im(r)), is.na(r), is.nan(r), "\n")}
z(complex(argument=-1, modulus=-1))
z(complex(modulus=list(1), argument=NA))
z(complex(argument=NaN, modulus=-Inf))
z(complex(modulus=0, argument=1:2))
z(complex(modulus=NaN))
z(complex(length.out=0, modulus=sum))
z(complex(modulus=list(1), argument=Inf))
z(complex(modulus=numeric(0), argument=-1))
#-- complex04
z <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else cat(sprintf("%.15g", Re(r)), sprintf("%.15g", Im(r)), is.na(r), is.nan(r), "\n")}
z(complex(length.out=3, modulus=NA, argument=1:2))
z(complex(argument="a", length.out=-1, modulus=-Inf))
z(complex(modulus=sum, argument=numeric(0)))
z(complex(argument=1, length.out="2", modulus=-1))
z(complex(modulus=NA, argument=NULL))
z(complex(modulus=sum, argument=NaN, length.out=2.5))
z(complex(argument=2L, modulus=2L))
z(complex(modulus=list(1), argument=NULL))
#-- complex05
z <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else cat(sprintf("%.15g", Re(r)), sprintf("%.15g", Im(r)), is.na(r), is.nan(r), "\n")}
z(complex(modulus=1:2))
z(complex(argument=NULL, modulus=-Inf))
z(complex(argument=1, modulus=2L))
z(complex(argument=NA, modulus=1))
z(complex(modulus=TRUE, argument=1:2))
z(complex(length.out=0, modulus=1))
z(complex(argument=NA, length.out=3))
z(complex(modulus=NULL, argument=NA))
#-- complex06
z <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else cat(sprintf("%.15g", Re(r)), sprintf("%.15g", Im(r)), is.na(r), is.nan(r), "\n")}
z(complex(modulus=numeric(0), argument=NA))
z(complex(modulus="a", length.out=0, argument=sum))
z(complex(modulus=list(1), length.out=3, argument=NA))
z(complex(argument=1, modulus="a"))
z(complex(argument=list(1), modulus="a", length.out=2.5))
z(complex(argument=1:2, modulus=NA))
z(complex(modulus=NA))
z(complex(argument="a", modulus=2L))
#-- complex07
z <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else cat(sprintf("%.15g", Re(r)), sprintf("%.15g", Im(r)), is.na(r), is.nan(r), "\n")}
z(complex(modulus=NA, argument=2L, length.out=3))
z(complex(modulus="a", argument=TRUE, length.out=0))
z(complex(modulus=2L, argument=2L))
z(complex(length.out=NULL, modulus=NaN, argument="a"))
z(complex(length.out=-1))
z(complex(length.out=2.5, argument=-Inf))
z(complex(argument=sum, modulus=0))
z(complex(argument=TRUE, modulus=NA))
