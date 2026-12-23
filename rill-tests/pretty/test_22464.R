# Rill corpus: pretty() of character vectors and lists, and f.min = NULL (#22464).
#-- pretty-c-1-2-1
pretty(c("1","2"))
#-- pretty-a-2
pretty("a")
#-- pretty-c-1-a-3
pretty(c("1","a"))
#-- pretty-character-4
pretty(character())
#-- pretty-3-5
pretty("3")
#-- pretty-na-character-6
pretty(NA_character_)
#-- pretty-true-7
pretty(TRUE)
#-- pretty-c-1-2-n-2-8
pretty(c("1","2"),n=2)
#-- pretty-1-9
pretty(" 1 ")
#-- pretty-0x10-10
pretty("0x10")
#-- pretty-1-11
.pretty("1")
#-- pretty-c-1-2-12
.pretty(c("1","2"))
#-- pretty-1-3-f-min-null-13
pretty(1:3,f.min=NULL)
#-- pretty-1-3-f-min-numeric-14
pretty(1:3,f.min=numeric())
#-- pretty-1-3-f-min-na-15
pretty(1:3,f.min=NA)
#-- pretty-1-3-f-min-1-16
pretty(1:3,f.min=-1)
#-- pretty-1-3-f-min-c-1-2-17
pretty(1:3,f.min=c(1,2))
#-- pretty-1-3-f-min-true-18
pretty(1:3,f.min=TRUE)
#-- pretty-1-3-f-min-null-19
.pretty(1:3,f.min=NULL)
#-- pretty-list-1-2-20
pretty(list(1,2))
#-- pretty-list-1-2-21
pretty(list("1",2))
#-- pretty-1-3-n-null-22
pretty(1:3,n=NULL)
#-- pretty-1-3-min-n-null-23
pretty(1:3,min.n=NULL)
#-- pretty-1-3-shrink-sml-null-24
pretty(1:3,shrink.sml=NULL)
#-- pretty-1-3-eps-correct-null-25
pretty(1:3,eps.correct=NULL)
#-- pretty-a-n-stop-n-26
pretty("a",n=stop("n"))
#-- pretty-c-1-a-n-cat-n-5-27
pretty(c("1","a"),n={cat("n ");5})
#-- pretty-c-1-a-n-stop-n-28
pretty(c("1","a"),n=stop("n"))
#-- p-pretty-p-a-29
p <- pretty
p("a")
#-- pretty-a-30
.pretty("a")
#-- pretty-c-1-a-31
.pretty(c("1","a"))
#-- pretty-c-1-inf-nan-na-32
pretty(c("1","Inf","NaN","NA"))
#-- pretty-c-1-na-33
pretty(c("1",NA))
#-- pretty-c-1e2-5-34
pretty(c("1e2","5"))
#-- pretty-c-1l-5-35
pretty(c("1L","5"))
#-- pretty-36
pretty("")
#-- pretty-list-37
pretty(list())
#-- pretty-list-1-2-38
pretty(list(1:2))
#-- pretty-list-1-2-3-39
pretty(list(1:2,3))
#-- pretty-list-1-null-40
pretty(list(1,NULL))
#-- pretty-list-1-a-41
pretty(list(1,"a"))
#-- pretty-list-true-4l-42
pretty(list(TRUE,4L))
#-- pretty-list-a-1-b-3-43
pretty(list(a=1,b=3))
#-- pretty-list-1-na-44
pretty(list(1,NA))
#-- pretty-list-sum-45
pretty(list(sum))
#-- pretty-data-frame-a-1-b-3-46
pretty(data.frame(a=1,b=3))
#-- pretty-data-frame-a-1-3-47
pretty(data.frame(a=1:3))
#-- pretty-factor-c-a-b-48
pretty(factor(c("a","b")))
#-- pretty-c-a-1-b-2-49
pretty(c(a="1",b="2"))
#-- pretty-matrix-c-1-2-1-50
pretty(matrix(c("1","2"),1))
#-- pretty-1-3-f-min-null-n-2-51
pretty(1:3,f.min=NULL,n=2)
#-- pretty-1-3-f-min-null-eps-correct-52
pretty(1:3,f.min=NULL,eps.correct=1)
#-- pretty-list-a-b-3-53
pretty(list("a","b",3))
#-- pretty-list-a-b-3-54
.pretty(list("a","b",3))
#-- pretty-list-a-b-55
pretty(list("a","b"))
#-- pretty-list-a-b-56
.pretty(list("a","b"))
#-- pretty-list-x-numeric-y-4-57
pretty(list("x",numeric(),"y",4))
#-- pretty-as-list-rep-a-49-58
pretty(as.list(rep("a",49)))
#-- pretty-list-numeric-1-59
pretty(list(numeric(),1))
#-- pretty-list-character-1-60
pretty(list(character(),1))
#-- pretty-list-numeric-1-61
.pretty(list(numeric(),1))
#-- pretty-list-numeric-62
.pretty(list(numeric()))
#-- pretty-list-integer-63
pretty(list(integer()))
#-- pretty-data-frame-x-integer-64
pretty(data.frame(x=integer()))
#-- pretty-data-frame-x-integer-y-nu-65
pretty(data.frame(x=integer(),y=numeric()))
#-- pretty-list-list-1-2-66
pretty(list(list(1),2))
#-- pretty-list-list-1-1-67
.pretty(list(list(1),1))
#-- pretty-list-list-1-2-2-68
pretty(list(list(1,2),2))
#-- pretty-list-c-a-1-2-69
pretty(list(c(a=1),2))
#-- pretty-list-c-a-x-2-70
pretty(list(c(a="x"),2))
#-- pretty-list-factor-a-2-71
pretty(list(factor("a"),2))
#-- pretty-list-factor-c-a-b-2-72
pretty(list(factor(c("a","b")),2))
#-- pretty-list-as-date-2020-01-01-2-73
pretty(list(as.Date("2020-01-01"),2))
#-- pretty-list-matrix-3-2-74
pretty(list(matrix(3),2))
#-- pretty-list-a-1-2-75
pretty(list("a",1:2))
#-- pretty-list-null-1-76
pretty(list(NULL,1))
