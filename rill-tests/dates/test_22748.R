# Rill corpus: seq() of Dates: which argument picks the method, day steps past the end by rounding, and integer days.
# Each case runs in a fresh R session; its recorded output is test_22748.out.json (run.py --regen).
#-- p000
print(seq(zz=as.Date(0),1,3))
#-- p001
print(seq(by=1,from=as.Date(1),length.out=3))
#-- p002
print(as.numeric(seq(as.Date(0),as.Date(3-1e-11),by=1)))
#-- p003
print(typeof(seq(as.Date(2147483648),by=-1,length.out=3)))
#-- p004
print(seq(1,3,length.out=as.Date(2)-as.Date(0)))
#-- p005
print(seq(as.Date(1),as.Date(3),length.out=as.Date(2)-as.Date(0)))
#-- p007
print(as.numeric(seq(as.Date(0),as.Date(3-1e-8),by=1)))
#-- p008
print(as.numeric(seq(as.Date(-2147483648),by=1,length.out=3)))
#-- p009
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(along.with=as.Date(1:3)))
#-- p010
print(rep_len(as.Date(2),NA))
#-- p012
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(3-1e-11),by=1))
#-- p013
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(3-1e-8),by=1))
#-- p014
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(3-1e-7),by=1))
#-- p015
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(3-9e-8),by=1))
#-- p016
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(3-1.1e-7),by=1))
#-- p017
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(3-1e-6),by=1))
#-- p018
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(30-1e-6),by=10))
#-- p019
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(30-5e-7),by=10))
#-- p020
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(30-2e-7),by=10))
#-- p021
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(30-1e-7),by=10))
#-- p022
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(30-1e-8),by=10))
#-- p023
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(30-1e-10),by=10))
#-- p024
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(300-1e-8),by=100))
#-- p025
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(3-1e-8),by="day"))
#-- p026
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(3-1e-8),by="1 day"))
#-- p027
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(21-1e-8),by="week"))
#-- p028
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0.5),as.Date(3.5-1e-8),by=1))
#-- p029
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0.5),as.Date(3.5-1e-11),by=1))
#-- p030
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(1.5-1e-8),by=.5))
#-- p031
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(1.5-1e-11),by=.5))
#-- p032
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(3),as.Date(1e-8),by=-1))
#-- p033
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(3),as.Date(1e-11),by=-1))
#-- p034
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(30),as.Date(1e-11),by=-10))
#-- p035
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(30),as.Date(1e-8),by=-10))
#-- p036
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(3+1e-8),by=1))
#-- p037
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(3.7),by=1))
#-- p038
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(3.7),by=2))
#-- p039
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(3.7),by=2L))
#-- p040
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0L),as.Date(3L),by=2L))
#-- p041
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0L),as.Date(3L),by=1))
#-- p042
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0L),as.Date(3L)))
#-- p043
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(3-1e-8)))
#-- p044
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(1),as.Date(4-1e-8),by=1))
#-- p045
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(10000),as.Date(10003-1e-8),by=1))
#-- p046
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(10000),as.Date(10003-1e-11),by=1))
#-- p047
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(2147483648),by=-1,length.out=3))
#-- p048
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(2147483647),by=-1,length.out=3))
#-- p049
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(2147483647),by=1,length.out=3))
#-- p050
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(2147483648),as.Date(2147483646),by=-1))
#-- p051
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(-2147483648),by=1,length.out=3))
#-- p052
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(-2147483647),by=1,length.out=3))
#-- p053
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(-2147483646),by=-1,length.out=3))
#-- p054
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(to=as.Date(-2147483648),by=-1,length.out=3))
#-- p055
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(to=as.Date(2147483648),by=1,length.out=3))
#-- p056
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(to=as.Date(2147483650),by=1,length.out=3))
#-- p057
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(-2147483648),as.Date(-2147483646),by=1))
#-- p058
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),by=2147483648,length.out=1))
#-- p059
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),by=2147483648,length.out=2))
#-- p060
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
d<-seq(by=1,from=as.Date(1),length.out=3); cat(class(d)); h(d)
#-- p061
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
d<-seq(by=1,to=as.Date(1),length.out=3); cat(class(d)); h(d)
#-- p062
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(by=1,from=as.Date(1),to=as.Date(3)))
#-- p063
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(by=2L,from=as.Date(1),to=as.Date(9)))
#-- p064
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(by="day",from=as.Date(1),to=as.Date(3)))
#-- p065
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(by="day",from=as.Date(1),length.out=3))
#-- p066
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(length.out=3,from=as.Date(1),to=as.Date(3)))
#-- p067
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(length.out=3,from=as.Date(1),to=as.Date(9)))
#-- p068
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(length.out=2,from=as.Date(1),to=as.Date(9)))
#-- p069
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(length.out=3,from=as.Date(1)))
#-- p070
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(length.out=3,to=as.Date(1)))
#-- p071
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(length.out=0,from=as.Date(1)))
#-- p072
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(length.out=1,from=as.Date(1)))
#-- p073
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(length.out=3,from=as.Date(1),by=2))
#-- p074
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(length.out=3,to=as.Date(1),by=2))
#-- p075
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(along.with=1:3,from=as.Date(1),by=2))
#-- p076
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(along.with=1:3,from=as.Date(1)))
#-- p077
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(1,as.Date(3)))
#-- p078
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(1,as.Date(3),by=1))
#-- p079
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(1,to=as.Date(3),length.out=2))
#-- p080
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(1,to=as.Date(3),length.out=3))
#-- p081
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(to=as.Date(3),from=1))
#-- p082
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(to=3,from=as.Date(1)))
#-- p083
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(to=3,from=as.Date(1),by=1))
#-- p084
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(by=1,to=3,from=as.Date(1)))
#-- p085
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(by=1,to=as.Date(3),from=1))
#-- p086
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(by=as.Date(1),1,3))
#-- p087
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(by=as.Date(1),1,length.out=3))
#-- p089
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(1,3,length.out=as.Date(2)))
#-- p090
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(length.out=as.Date(2),1,3))
#-- p091
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(length.out=as.Date(2),1))
#-- p092
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(as.Date(1),length.out=as.Date(3)))
#-- p094
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(as.Date(1),as.Date(3),length.out=factor("a")))
#-- p095
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(as.Date(1),as.Date(3),length.out=factor(c("a","b"))[2]))
#-- p096
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(along.with=as.Date(1:3),from=1))
#-- p097
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(along.with=as.Date(1:3),from=1,by=2))
#-- p100
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(zz=as.Date(0),1,3,by=1))
#-- p101
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(zz=as.Date(0),as.Date(1),by="day",length.out=2))
#-- p102
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(rep_len(1,sum)); M(rep_len(1,function(x)x)); M(rep_len(1,globalenv()))
#-- p104
rep(times=factor("a"),x=as.Date(3))
#-- p105
rep(times=as.Date(2),x=as.Date(3))
#-- p106
rep(times=as.Date(2),x=c(a=1))
#-- p110
rep(times=as.Date(2)-as.Date(0),x=as.Date(3))
#-- p111
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq("-1e308","1e308",by=0)); M(seq("-1e308","1e308",by=1)); M(seq("0","1",by=0)); M(seq(-1e308,1e308,by=0)); M(seq(length.out=1e308)); M(seq(1,3,length.out=1e308)); M(seq(1,length.out=1e308)); M(seq(1,by=2,length.out=1e308)); M(seq(to=1,by=2,length.out=1e308)); M(seq(1,1,length.out=1e308)); M(seq(1,length.out=5e15)); M(seq(1,3,length.out=5e15)); M(seq(as.Date(1),length.out=1e308,by=1)); M(seq(as.Date(1),as.Date(2),length.out=1e308)); M(seq(as.Date(1),length.out=1e308,by="month"))
#-- p112
x<-seq(length.out=3,from=as.Date(1L)); cat(typeof(x)); x<-seq(length.out=3,from=as.Date(1),to=as.Date(3)); cat(typeof(x)); x<-seq(length.out=2,from=as.Date(1),to=as.Date(3)); cat(typeof(x)); x<-seq(length.out=3L,from=as.Date(1L)); cat(typeof(x));x<-seq(length.out=3L,from=as.Date(1L),by=1L); cat(typeof(x)); x<-seq(length.out=3L,to=as.Date(1L),by=1L); cat(typeof(x)); x<-seq(length.out=3,from=as.Date(1.5)); print(x)
#-- p113
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(length.out=3,from=as.Date(1),to=5)); M(seq(length.out=2,from=as.Date(1),to=5)); M(seq(length.out=3,from=5,to=as.Date(1))); M(seq(length.out=0,from=as.Date(1),by=1)); M(seq(length.out=1,from=as.Date(1),by=1)); M(seq(length.out=1,from=as.Date(1),to=as.Date(4))); M(seq(length.out=3,from=as.Date(1),to=as.Date(1))); M(seq(length.out=3,from=as.Date(1),to=1))
#-- p114
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(by=1,from=as.Date(1),to=as.Date(1))); M(seq(by=1,from=as.Date(0),to=as.Date(0))); M(seq(by=1,from=as.Date(1),to=1)); M(seq(by=1,from=1,to=as.Date(1))); M(seq(by=0,from=as.Date(1),to=as.Date(3))); M(seq(by=NA,from=as.Date(1),to=as.Date(3))); M(seq(by=1,from=as.Date(NA),to=as.Date(3))); M(seq(by=1,from=as.Date(5),to=as.Date(3))); M(seq(by=1,from=as.Date(1),to=as.Date(1:2)))
#-- p116
seq(along.with=as.Date(1:3))
#-- p119
x<-seq(length.out=2,from=as.Date(1L),to=as.Date(4L)); cat(typeof(x)); x<-seq(length.out=1,from=as.Date(1L),to=as.Date(4L)); cat(typeof(x)); x<-seq(length.out=2,from=as.Date(1L),to=4L); cat(typeof(x)); x<-seq(length.out=3,from=as.Date(1L),to=as.Date(1L)); cat(typeof(x)); x<-seq(length.out=3,from=1L,to=as.Date(1L)); cat(typeof(x)); print(x); x<-seq(length.out=3,from=as.Date(1L),to=as.Date(3L)); cat(typeof(x)); x<-seq(length.out=1,from=as.Date(1L)); cat(typeof(x)); x<-seq(length.out=2,from=as.Date(c(a=1)),to=as.Date(4)); print(x); print(seq(length.out=2,from=as.Date(c(a=1)))); print(seq(length.out=3,from=as.Date(c(a=1)),to=as.Date(c(b=1))))
#-- p120
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(by=1,from=0,to=as.Date(0))); M(seq(by=1,from=as.Date(0),to=0)); M(seq(by=1,to=as.Date(3))); M(seq(by=1,from=as.Date(3))); M(seq(by=1,to=as.Date(1))); M(seq(by="a",from=1,to=as.Date(3))); M(seq(by=1:2,from=as.Date(1),to=as.Date(3))); M(seq(by=1e-10,from=as.Date(1),to=as.Date(3))); M(seq(by=Inf,from=as.Date(1),to=as.Date(3))); M(seq(by=1,from=as.Date(1),to=as.Date(1+1e-15)))
#-- p121
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(by=1,from=as.Date(1),to=as.Date(3),length.out=3)); M(seq(length.out=-1,from=as.Date(1))); M(seq(length.out="3",from=as.Date(1))); M(seq(length.out=1:2,from=as.Date(1),by=1))
#-- p123
f<-function(...) seq(...); f(by=1,from=as.Date(1),length.out=2)
#-- p124
seq(zz=as.Date(0),from=as.Date(1),length.out=3)
#-- p125
seq(zz=1,from=as.Date(1),length.out=3)
#-- p126
seq(zz=1,from=as.Date(1),length.out=3,by=1)
#-- p127
seq(as.Date(0),as.Date(3),by=matrix(1))
#-- p128
seq(as.Date(0),as.Date(3),by=matrix(2))
#-- p129
seq(as.Date(0),by=matrix(2),length.out=3)
#-- p130
rep_len(as.Date(c(a=2)),NA); rep_len(as.Date(2),NaN); rep_len(as.Date(2),Inf); rep_len(as.Date(2),NA_integer_)
#-- p131
f<-function(...) seq(...,length.out=3); f(1); f(as.Date(1)); f(from=as.Date(1),by=2)
#-- p132
do.call(seq,list(1,5,by=2)); do.call("seq",list(as.Date(1),by=1,length.out=2)); do.call("seq",list(by=1,from=as.Date(1),length.out=2))
#-- p134
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(seq(as.Date("2020-01-01"),as.Date("2020-01-05"),by="day")); M(seq(as.Date("2020-01-05"),as.Date("2020-01-01"),by=-1)); M(seq(as.Date("2020-01-05"),as.Date("2020-01-01"),by=1)); M(seq(as.Date("2020-01-01"),as.Date("2020-01-05"),by=-1)); M(seq(as.Date("2020-01-01"),as.Date("2020-01-01"),by=1))
#-- p135
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(c(q=1)),as.Date(2),by=1)); h(seq(as.Date(c(q=1)),as.Date(1.5),by=1)); h(seq(as.Date(1),as.Date(1+1e-7),by=1)); h(seq(as.Date(1),as.Date(2-1e-8),by=1)); h(seq(as.Date(2),as.Date(1+1e-8),by=-1)); h(seq(as.Date(c(q=1)),as.Date(2-1e-8),by=1)); h(seq(as.Date(1),as.Date(2),by=1L)); h(seq(as.Date(1e10),as.Date(1e10+2),by=1)); h(seq(as.Date(1L),as.Date(3.5),by=1L))
#-- p137
M <- function(x) print(tryCatch(x, error = function(e) conditionMessage(e)))
M(rep(times=2,x=factor("a"))); M(rep(2,x=factor("a"))); M(rep(factor("a"),times=as.Date(2)))
#-- p138
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),by=.5,length.out=3))
#-- p139
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(-3e9),by=1,length.out=2))
#-- p140
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(-2147483649),by=1,length.out=2))
#-- p141
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(-2147483648),by=0,length.out=2))
#-- p142
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(-2147483648),by=2,length.out=1))
#-- p143
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(2147483647),by=0,length.out=2))
#-- p144
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(-2147483648),by=2,length.out=2))
#-- p145
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(c(q=5)),by=2,length.out=1))
#-- p146
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(c(q=5)),as.Date(5),by=2))
#-- p147
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(0),as.Date(1e-10),by=1))
#-- p148
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(1),as.Date(1-1e-8),by=-1))
#-- p150
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(10000),as.Date(10000+1e-13),by=1))
#-- p151
h <- function(x) cat(typeof(x), sprintf("%.17g", as.numeric(x)), names(x), "\n")
h(seq(as.Date(1000),as.Date(1000.9999999),by=1))
#-- length00
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(length.out=3, from=as.Date(0), to=as.Date(1)))
k(seq(length.out=3, from=as.Date(0), to=as.Date(-1)))
k(seq(length.out=3, from=as.Date(-1), to=as.Date(0)))
k(seq(length.out=3, from=as.Date(-1), to=as.Date(-2)))
k(seq(length.out=3, from=as.Date(-2), to=as.Date(-1)))
k(seq(length.out=3, from=as.Date(-3), to=as.Date(-2)))
k(seq(length.out=3, from=as.Date(3), to=as.Date(4)))
k(seq(length.out=3, from=as.Date(4), to=as.Date(5)))
#-- length01
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(length.out=11, from=as.Date(0), to=as.Date(5)))
k(seq(length.out=11, from=as.Date(5), to=as.Date(0)))
k(seq(length.out=11, from=as.Date(0), to=as.Date(-5)))
k(seq(length.out=11, from=as.Date(-5), to=as.Date(0)))
k(seq(length.out=11, from=as.Date(-5), to=as.Date(5)))
k(seq(length.out=4, from=as.Date(.25), to=as.Date(3.25)))
k(seq(length.out=4, from=as.Date(.5), to=as.Date(3.5)))
k(seq(length.out=6, from=as.Date(.5), to=as.Date(3)))
#-- length02
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(length.out=7, from=as.Date(-.5), to=as.Date(.5)))
k(seq(length.out=5, from=as.Date(1e10), to=as.Date(1e10+2)))
k(seq(length.out=5, from=as.Date(0), to=as.Date(.1)))
k(seq(length.out=11, from=as.Date(0), to=as.Date(1)))
k(seq(as.Date(0), as.Date(1), length.out=3))
k(seq(as.Date(1), as.Date(9), length.out=4))
k(seq(as.Date(1), as.Date(4), length.out=5))
k(seq(length.out=3L, from=as.Date(2L), to=as.Date(1)))
#-- length03
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(length.out=3, from=as.Date(2L), to=as.Date(1)))
k(seq(length.out=3, from=as.Date(2L), to=as.Date(1L)))
k(seq(length.out=3, from=as.Date(2), to=as.Date(1L)))
k(seq(length.out=3, from=as.Date(2), to=as.Date(1)))
k(seq(length.out=5, from=as.Date(1L), to=as.Date(4L)))
k(seq(length.out=5L, from=as.Date(1L), to=as.Date(4L)))
k(seq(length.out=5L, from=as.Date(1L), to=as.Date(4)))
k(seq(length.out=4L, from=as.Date(1L), to=as.Date(9)))
#-- length04
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(length.out=4L, from=as.Date(9L), to=as.Date(1)))
k(seq(length.out=3L, from=as.Date(1L), to=as.Date(9.5)))
k(seq(along.with=1:4, from=as.Date(1L), to=as.Date(9L)))
k(seq(along.with=1:4, length.out=4, from=as.Date(1L), to=as.Date(9L)))
k(seq(along.with=1:4, length.out=4L, from=as.Date(1L), to=as.Date(9L)))
k(seq(length.out=4L, from=as.Date(1L)))
k(seq(length.out=4L, from=as.Date(1)))
k(seq(length.out=4L, to=as.Date(1L)))
#-- mixed00
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(from=NA, zz=as.Date(1.5), by=matrix(1), to=c(a=2)))
k(seq(to=as.Date(1), length.out=2, from=as.Date(2L)))
k(seq(by=-1, from=as.Date(2L)))
k(seq(to=NULL, zz=2.5, length.out=as.Date(3)-as.Date(0)))
k(seq(length.out="2", by="month", to=1L, from=as.Date(4)))
k(seq(by=Inf, to="2", zz=as.Date(1.5), from=3))
k(seq(by="month", to=as.Date(2L), from=TRUE))
k(seq(from=c(a=2), to=as.Date(4), length.out=NA))
#-- mixed01
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(by=2L, from=as.Date(0)))
k(seq(from=as.Date(1), to=as.Date(2L)))
k(seq(along.with=NULL, from=as.Date(4)))
k(seq(length.out=as.Date(3)-as.Date(0)))
k(seq(from=as.Date(2L), length.out=3L, to=1))
k(seq(to=as.Date(1), by="2 days"))
k(seq(length.out=as.Date(3)-as.Date(0), from=1L, to=5L))
k(seq(length.out=3, by=matrix(2L), from=as.Date(4)))
#-- mixed02
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(along.with=as.Date(1:2), by=Inf, from=as.Date(2)-as.Date(0), to=as.Date(1.5)))
k(seq(from="2", to="2", along.with=as.Date(1:2)))
k(seq(length.out=-1, from=as.Date(2L)))
k(seq(to=as.Date(1.5), from=matrix(1)))
k(seq(from=as.Date(1), by=0.5, to=as.Date(1.5)))
k(seq(from=0, to=as.Date(1), length.out=3L, by=1))
k(seq(length.out=NULL, by="day", from=as.Date(2L)))
k(seq(from=as.Date(1), length.out=1))
#-- mixed03
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(from=as.Date(2L), by=2L))
k(seq(length.out=3L, by=1L, from=as.Date(4), to=NULL))
k(seq(from=as.Date(4), to=as.Date(2L), length.out=NA))
k(seq(zz=TRUE, from=as.Date(2L), to=c(a=2)))
k(seq(from=-2, to=as.Date(0)))
k(seq(to=5L, length.out="2", from=as.Date(0)))
k(seq(by=2, length.out=NULL, to=as.Date(1.5), from=as.Date(1.5)))
k(seq(length.out=NULL, from=as.Date(0)))
#-- mixed04
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(from=matrix(1), to=as.Date(1)))
k(seq(to=1, from=as.Date(1)))
k(seq(length.out=NULL, from=as.Date(1)))
k(seq(by=matrix(2L), to=as.Date(1), along.with=1:3))
k(seq(by=matrix(1), length.out=as.Date(3)-as.Date(0), from=TRUE, to="2"))
k(seq(from=as.Date(1.5), length.out=-1, to=as.Date(4)))
k(seq(length.out=3, along.with=as.Date(1:2), from=0))
k(seq(from=as.Date(4), to=as.Date(1), by=matrix(2L), zz=1, length.out=3L))
#-- mixed05
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(from=as.Date(0), to=as.Date(0), zz=matrix(1), by=0))
k(seq(length.out=3L, from=NA, zz=as.Date(2L)))
k(seq(from=as.Date(1), by=Inf))
k(seq(from=as.Date(0), to=as.Date(0)))
k(seq(length.out=2.2, from=as.Date(1)))
k(seq(from=matrix(1), by=matrix(2L), to=matrix(1), length.out=as.Date(3)-as.Date(0)))
k(seq(from=as.Date(0)))
k(seq(along.with=1:3, to=as.Date(0), from=c(a=2), by=matrix(1)))
#-- mixed06
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(by=2L, length.out=as.Date(3)-as.Date(0), from=5L))
k(seq(by=matrix(1), from=as.Date(4), length.out=0))
k(seq(from=TRUE, zz=as.Date(0), to=-2))
k(seq(by=matrix(1), from=as.Date(1.5)))
k(seq(to=1L, length.out=3L, by=-1, from=as.Date(1.5)))
k(seq(length.out=3, from=TRUE, zz=as.Date(2L)))
k(seq(from=as.Date(4), length.out=3))
k(seq(by=2, from=1, length.out=3, zz=as.Date(2L)))
#-- mixed07
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(by=Inf, to=as.Date(0), from=as.Date(0)))
k(seq(by=-1, to=5L, length.out=-1, along.with=as.Date(1:2)))
k(seq(to=as.Date(0), by=matrix(1), from=c(a=2)))
k(seq(from=2.5, by="2 days", to=as.Date(2L), length.out=0))
k(seq(from=-2, along.with=as.Date(1:2)))
k(seq(to=as.Date(0), from=0))
k(seq(length.out=3, from=TRUE, to=as.Date(2L)))
k(seq(by=2, along.with=NULL, to=as.Date(4)))
#-- mixed08
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(from=2.5, to=NA, zz=as.Date(4)))
k(seq(to=as.Date(2L), by=1L, from=5L))
k(seq(zz=as.Date(2L), from=1L))
k(seq(to=-2, from=as.Date(2L), length.out=3, by="day"))
k(seq(from=as.Date(4), by=-2L, zz=as.Date(1.5)))
k(seq(to=0, by=0, length.out=as.Date(3)-as.Date(0)))
k(seq(length.out=3L, to=NULL, from=as.Date(1.5)))
k(seq(from=as.Date(4), by=NA, length.out=NULL))
#-- mixed09
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(length.out=3, by=1, to=as.Date(0), along.with=NULL))
k(seq(from=as.Date(1), by="month"))
k(seq(length.out="2", from=as.Date(1.5), to=-2, by="month"))
k(seq(by=2L, length.out=-1, from=as.Date(0)))
k(seq(from=as.Date(2L), by=1L, along.with=NULL))
k(seq(by=2L, from=2.5, to=as.Date(1)))
k(seq(along.with=as.Date(1:2), from=NULL, length.out=1, by=-2L, to=c(a=2)))
k(seq(length.out=0, by=NA, to=as.Date(2L), from="2"))
#-- mixed10
k <- function(x) {r <- tryCatch(suppressWarnings(x), error=function(e) conditionMessage(e)); if (is.character(r)) cat("E", r, "\n") else {cat(typeof(r), class(r), dim(r), sprintf("%.17g", as.numeric(r)), "|", names(r), "\n")}}
k(seq(along.with=1:3, to=as.Date(1), from=as.Date(2L), length.out=3L))
k(seq(length.out=2.2, zz=as.Date(4), from=NULL, to=as.Date(1.5)))
k(seq(by=0.5, from=as.Date(2L), to=as.Date(1.5), length.out="2"))
k(seq(to=0, zz=as.Date(0), length.out=NA, from=c(a=2)))
k(seq(length.out=1, from=as.Date(1.5), to=1))
k(seq(zz=as.Date(0), by=Inf, from=as.Date(0), length.out=as.Date(3)-as.Date(0)))
k(seq(length.out=as.Date(3)-as.Date(0), from=2.5, to=1L))
k(seq(by=0, from=as.Date(2L)))
