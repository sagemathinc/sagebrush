# Rill corpus: a list, dates and time differences longer than max.print (R 4.5.3).
# Each case runs in a fresh R session; its recorded output is test_22751.out.json (run.py --regen).
#-- print-22751-1
options(max.print=1)
list(a=1,b=2)
#-- print-22751-2
options(max.print=2)
list(1:5,2,3)
list(list(1,2,3),4)
list(a=1:3,b=list(1:3,2:9,1,2),c=3)
#-- print-22751-3
options(max.print=1)
list(matrix(1:4,2),2)
list(NULL,NULL,list())
#-- print-22751-4
print(list(1,2,3),max=0)
print(list(1:3,2,3),max=1)
#-- print-22751-5
options(max.print=2)
x<-list(1,2,3)
names(x)<-c("a","","c")
x
list(sum=1,"a",c("b","c","d"),TRUE)
#-- print-22751-6
options(max.print=3)
list(list(list(1,2,3,4,5),2,3,4,5),3,4,5,6)
#-- print-22751-7
print(list(as.Date(1:5)),max=2)
#-- print-22751-8
print(as.Date(1:5),max=2)
#-- print-22751-9
options(max.print=2)
as.Date(1:5)
as.Date(1:3)
as.Date(1:2)
as.Date(c(a=1,b=2,c=3,d=4))
list(as.Date(1:3),as.Date(1:2),1)
#-- print-22751-10
print(list(as.difftime(1:5,units="days")),max=2)
#-- print-22751-11
options(max.print=2)
as.difftime(1:5,units="days")
as.difftime(1:3,units="days")
list(as.difftime(1:5,units="days"),as.difftime(1:3,units="days"))
#-- print-22751-12
print(list(a=as.Date(c(1,NA,3,100000))),max=3)
print(list(as.Date(1:5)),max=0)
#-- print-22751-13
print(list(as.Date(1:5)),max=4)
print(list(as.Date(1:5)),max=5)
print(list(a=list(b=as.Date(1:5))),max=1)
#-- print-22751-14
options(max.print=1)
as.Date(1:5)
as.Date(1:2)
#-- print-22751-15
print(as.Date(1:5),max=0)
#-- print-22751-16
print(as.Date(1:5),max=10)
print(as.Date(1:5),max=5)
print(as.Date(1:5),max=4)
print(as.Date(integer(0)),max=0)
#-- print-22751-17
options(max.print=3)
x<-as.Date(c(1,20000,3,4))
names(x)<-c("a","bb","ccccccccccccc","d")
x
#-- print-22751-18
print(as.difftime(1:5,units="days"),max=2)
#-- print-22751-19
options(max.print=2)
x<-hist(c(1,2,3),plot=FALSE)
class(x)
list(a=NULL,b=NULL,c=NULL,d=NULL)
list(NULL,list(),1,2)
list(1,2,3,4)
setNames(list(1,2,3,4),c("a",NA,"","q"))
#-- print-22751-20
options(max.print=2)
warnings()
list(list(),list(),list())
#-- print-22751-21
print(list(1,2,3),max=1)
print(list(1,2),max=0)
print(list(1),max=0)
print(list(a=1,b=2),max=0)
print(list(list(1,2),3),max=0)
#-- print-22751-22
print(list(numeric(0),character(0),matrix(1:4,2)),max=0)
#-- print-22751-23
print(list(numeric(0)),max=0)
print(list(integer(0),3),max=1)
print(list(c(a=1,b=2)),max=0)
print(list(1:2),max=0)
print(list("a"),max=0)
print(list(NULL),max=0)
print(list(list()),max=0)
#-- print-22751-24
options(max.print=2)
as.Date(integer(0))
list(as.Date(integer(0)))
as.Date(c(NA,NA,NA))
outer(as.Date(1),1:3,"+")
#-- print-22751-25
options(max.print=2)
d<-as.difftime(c(a=1,b=2,c=3,d=4),units="mins")
d
d[1:3]
#-- print-22751-26
print(as.difftime(1:5,units="days"),max=0)
print(as.difftime(1:5,units="days"),max=4)
print(as.difftime(1:5,units="days"),max=3,digits=2)
print(as.difftime(c(1.234,2),units="days"),max=1)
print(as.Date(1:3),max=2,digits=3)
#-- print-22751-27
print(as.Date(1:5),2)
#-- print-22751-28
print(list(1:3,2,3,4),max=2)
print(list(1,list(1,2,3,4),3),max=2)
print(list(1,list(1:9,2,3)),max=2,digits=3)
