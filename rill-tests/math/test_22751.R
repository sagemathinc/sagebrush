# Rill corpus: round() and other maths with a table or a time difference as the digits (R 4.5.3).
# Each case runs in a fresh R session; its recorded output is test_22751.out.json (run.py --regen).
#-- math-22751-1
class(round(1.235,table(c("a","b"))))
#-- math-22751-2
t<-table(c("a","b","a"))
round(t,1)
round(t/3,t)
round(t/3,2)
round(c(x=1.234,y=2.345),t)
round(1.2345,c(a=1,b=2))
round(1.2345,matrix(1:4,2))
#-- math-22751-3
t<-table(c("a","b","a"))
round(c(1.234,2.345,3,4),t)
#-- math-22751-4
t<-table(c("a","b","a"))
round(c(1.234,2.345,3),t)
#-- math-22751-5
t<-table(c("a","b","a"))
log(8,t)
#-- math-22751-6
d<-as.difftime(c(1.234,2.345),units="days")
round(c(1.234,5.555),d)
round(table(c("a","b")),d)
#-- math-22751-7
t<-table(c("a","b","a"))
round(matrix(c(1.234,2.345),2),t)
#-- math-22751-8
t<-table(c("a","b","a"))
round(matrix(c(1.234,2.345),1),t)
#-- math-22751-9
round(1.234,table(character()))
#-- math-22751-10
log(8,table(c("a","b","a")))
log(as.difftime(1:2,units="days"),2)
#-- math-22751-11
signif(123.456,table(c("a","b")))
class(signif(123.456,table(c("a","b"))))
round(1.235,digits=table(c("a","b")))
round(digits=table(c("a","b")),1.235)
round(5L,table(c("a","b")))
round("a",table(1))
#-- math-22751-12
f<-function(y) sqrt(y)
f(as.difftime(1,units="days"))
#-- math-22751-13
abs(x=as.Date(1:2))
#-- math-22751-14
exp(as.difftime(1,units="days"))
#-- math-22751-15
tryCatch(sum(as.Date(1)),error=function(e) conditionMessage(e))
#-- math-22751-16
tryCatch(prod(as.difftime(1,units="days")),error=function(e) conditionMessage(e))
