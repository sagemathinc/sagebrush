# Rill corpus: as.difftime()'s unused arguments, long time differences in str(), print(<Date>, 2) (R 4.5.3).
# Each case runs in a fresh R session; its recorded output is test_22751.out.json (run.py --regen).
#-- dates-22751-1
as.difftime(1,units="days",format=stop("unused"))
#-- dates-22751-2
as.difftime(1,format="%H",units="hours")
as.difftime(1:2,format=3,units="mins")
#-- dates-22751-3
as.difftime(1,format=stop("x"))
#-- dates-22751-4
as.difftime(1,tz=stop("z"),units="days")
#-- dates-22751-5
as.difftime(factor("a"),format=stop("x"),units="days")
#-- dates-22751-6
as.difftime(TRUE,format=stop("x"),units="days")
#-- dates-22751-7
as.difftime(as.difftime(1,units="days"),format=stop("x"))
#-- dates-22751-8
options(scipen=999)
str(as.difftime(c(1e100,1e100),units="days"))
#-- dates-22751-9
options(scipen=999)
str(as.difftime(1e100,units="days"))
str(as.difftime(1e200,units="days"))
str(as.difftime(c(1e100,1),units="days"))
str(as.difftime(c(1,2,3,4,1e100),units="days"))
str(as.difftime(c(1,2,3,1e130,1),units="days"))
str(list(a=as.difftime(c(1e100,1e100),units="days")))
str(data.frame(a=as.difftime(c(1e100,1e100),units="days")))
#-- dates-22751-10
options(scipen=999)
for (k in c(60,61,62,63,64,65)) str(as.difftime(c(10^k,10^k),units="days"))
#-- dates-22751-11
options(scipen=999)
str(c(1e100,1e100))
str(list(c(1e100,1e100)))
str(c(a=1e100,b=1e100))
str(1e200)
#-- dates-22751-12
options(scipen=999)
str(as.difftime(c(1e100,NA,1e100),units="days"))
str(as.difftime(c(1e40,1e40,1e40,1e40,1e40),units="days"))
#-- dates-22751-13
str(as.difftime(c(1.23456789012345,1/3,2/3,1e-20,5),units="days"))
#-- dates-22751-14
print(as.Date(c(a=1,b=2)),max=0)
#-- dates-22751-15
print(list(list(1,2)),max=0)
#-- dates-22751-16
print(list(list(1,2,3),2),max=1)
print(list(a=list(b=list(1,2,3,4)),2),max=1)
#-- dates-22751-17
options(max.print=2)
as.Date(1)+table(c("a","b","c"))
#-- dates-22751-18
print(list(as.Date(c(1,20000,3)),2),max=2,digits=3)
print(as.Date(1:3),digits=2)
print(as.Date(1:3),max=0L)
f<-function(...) print(...)
f(as.Date(1:3),2)
lapply(list(as.Date(1:3)),print,2)
#-- dates-22751-19
options(max.print=3)
d<-as.difftime(1:4,units="days")
names(d)<-letters[1:4]
d
print(list(d),max=1)
#-- dates-22751-20
print(as.Date(1:3),1L)
x<-print(as.Date(1:3),max=1)
length(x)
print(c(as.Date(1:3)),TRUE)
#-- dates-22751-21
print(list(1:2,list(3,4,5)),max=1)
#-- dates-22751-22
options(max.print=2)
d<-data.frame(a=as.Date(1:4))
d
d$a
#-- dates-22751-23
options(max.print=2)
as.Date(1:4)[1:3]-as.Date(1)
list(a=1,2,b="x",sum)
#-- dates-22751-24
as.difftime(as.difftime(1,units="days"),units={cat("U\n");"mins"})
#-- dates-22751-25
as.difftime(TRUE,units={cat("U\n");"mins"})
#-- dates-22751-26
as.difftime(1,format={cat("F\n");"x"},units={cat("U\n");"mins"},tz={cat("T\n");"x"})
#-- dates-22751-27
as.difftime(1,units=stop("u"))
#-- dates-22751-28
f<-function(...) as.difftime(...)
f(1,stop("q"),"mins")
f(units="mins",2,format=stop("q"))
#-- dates-22751-29
as.difftime(1,units="days",format=nosuch)
#-- dates-22751-30
g<-function(d,fm) as.difftime(d,fm,units="hours")
g(1)
g(1,stop("z"))
#-- dates-22751-31
as.difftime(units={cat("U\n");"mins"},tim={cat("T\n");3})
#-- dates-22751-32
sapply(1:2,as.difftime,units="mins",format=stop("a"))
#-- dates-22751-33
as.difftime(format="%X",units="mins")
#-- dates-22751-34
f<-function(z) as.difftime(1,units=z)
f()
#-- dates-22751-35
f<-function(z) as.difftime(1,units=z)
f(stop("q"))
#-- dates-22751-36
f<-function(z) as.difftime(1,units=z)
f(nosuch)
#-- dates-22751-37
as.difftime(1,units=stop("u",call.=FALSE))
