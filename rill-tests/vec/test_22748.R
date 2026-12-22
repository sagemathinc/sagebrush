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
