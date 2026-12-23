# Rill corpus: Reduce()'s argument order, accumulated NULLs and init; Map(), mapply(), Filter() and outer() given arguments that fail or aren't functions (#22464).
#-- a-false-reduce-sum-1-3-right-a-tru-1
a <- FALSE; Reduce(sum,1:3,right={a <- TRUE; FALSE},accumulate=a)
#-- reduce-sum-1-3-right-cat-r-false-a-2
Reduce(sum,1:3,right={cat("r ");FALSE},accumulate={cat("a ");TRUE})
#-- reduce-sum-1-3-right-cat-r-false-a-3
Reduce(sum,1:3,right={cat("r ");FALSE},accumulate={cat("a ");TRUE},init={cat("i ");1})
#-- reduce-sum-1-3-right-cat-r-true-ac-4
Reduce(sum,1:3,right={cat("r ");TRUE},accumulate={cat("a ");TRUE},init={cat("i ");1})
#-- reduce-cat-f-sum-cat-x-1-3-right-c-5
Reduce({cat("f ");sum},{cat("x ");1:3},right={cat("r ");TRUE},accumulate={cat("a ");TRUE})
#-- reduce-sum-1l-right-cat-r-false-ac-6
Reduce(sum,1L,right={cat("r ");FALSE},accumulate={cat("a ");TRUE})
#-- reduce-sum-1l-right-cat-r-false-ac-7
Reduce(sum,1L,right={cat("r ");FALSE},accumulate={cat("a ");TRUE},init={cat("i ");1})
#-- reduce-sum-1-3-right-na-init-stop-8
tryCatch({
Reduce(sum,1:3,right=NA,init=stop("i"))
}, error = function(e) conditionMessage(e))
#-- reduce-sum-1-3-right-na-9
tryCatch({
Reduce(sum,1:3,right=NA)
}, error = function(e) conditionMessage(e))
#-- reduce-sum-1-3-accumulate-na-10
tryCatch({
Reduce(sum,1:3,accumulate=NA)
}, error = function(e) conditionMessage(e))
#-- reduce-sum-1-3-accumulate-na-right-11
Reduce(sum,1:3,accumulate=NA,right=stop("r"))
#-- reduce-sum-1-3-accumulate-na-right-12
tryCatch({
Reduce(sum,1:3,accumulate=NA,right=stop("r"),init=1)
}, error = function(e) conditionMessage(e))
#-- reduce-sum-1-3-accumulate-na-init-13
tryCatch({
Reduce(sum,1:3,accumulate=NA,init=stop("i"))
}, error = function(e) conditionMessage(e))
#-- reduce-sum-1-3-right-stop-r-init-s-14
Reduce(sum,1:3,right=stop("r"),init=stop("i"),accumulate=stop("a"))
#-- reduce-sum-1-3-right-stop-r-accumu-15
Reduce(sum,1:3,right=stop("r"),accumulate=stop("a"))
#-- reduce-sum-integer-right-stop-r-ac-16
Reduce(sum,integer(),right=stop("r"),accumulate=stop("a"))
#-- reduce-sum-1-3-init-null-right-tru-17
Reduce(sum,1:3,init=NULL,right=TRUE,accumulate=TRUE)
#-- reduce-sum-1-3-init-null-accumulat-18
Reduce(sum,1:3,init=NULL,accumulate=TRUE)
#-- reduce-sum-1-3-init-null-19
Reduce(sum,1:3,init=NULL)
#-- reduce-sum-integer-init-invisible-20
Reduce(sum,integer(),init=invisible(2))
#-- reduce-sum-1-3-init-invisible-2-21
Reduce(sum,1:3,init=invisible(2))
#-- reduce-stop-test-1-22
tryCatch({
Reduce(stop("test"),1)
}, error = function(e) conditionMessage(e))
#-- reduce-stop-test-1-2-23
tryCatch({
Reduce(stop("test"),1:2)
}, error = function(e) conditionMessage(e))
#-- reduce-warning-w-sum-1-2-24
Reduce({warning("w"); sum},1:2)
#-- reduce-sum-1-3-accumulate-true-ini-25
tryCatch({
Reduce(sum,1:3,accumulate="TRUE",init=1)
}, error = function(e) conditionMessage(e))
#-- reduce-sum-1-3-accumulate-true-ini-26
tryCatch({
Reduce(sum,1:3,accumulate="TRUE",init=stop("i"))
}, error = function(e) conditionMessage(e))
#-- reduce-sum-1-3-accumulate-false-27
tryCatch({
Reduce(sum,1:3,accumulate="FALSE")
}, error = function(e) conditionMessage(e))
#-- reduce-sum-1-3-accumulate-true-rig-28
tryCatch({
Reduce(sum,1:3,accumulate="TRUE",right=TRUE)
}, error = function(e) conditionMessage(e))
#-- reduce-sum-1-3-accumulate-true-rig-29
tryCatch({
Reduce(sum,1:3,accumulate="TRUE",right=TRUE,init=1)
}, error = function(e) conditionMessage(e))
#-- reduce-sum-1-3-accumulate-yes-30
tryCatch({
Reduce(sum,1:3,accumulate="yes")
}, error = function(e) conditionMessage(e))
#-- reduce-sum-1-3-right-true-31
Reduce(sum,1:3,right="TRUE")
#-- reduce-sum-1-3-right-true-accumula-32
Reduce(sum,1:3,right="TRUE",accumulate=TRUE)
#-- reduce-sum-1-3-right-false-init-1-33
Reduce(sum,1:3,right="FALSE",init=1)
#-- reduce-function-a-b-if-b-2-null-el-34
Reduce(function(a,b) if (b == 2) NULL else c(a,b),1:4,accumulate=TRUE)
#-- reduce-function-a-b-if-b-2-null-el-35
Reduce(function(a,b) if (b == 2) NULL else c(a,b),1:4,accumulate=TRUE,init=0)
#-- reduce-function-a-b-if-a-2-null-el-36
Reduce(function(a,b) if (a == 2) NULL else c(a,b),1:4,accumulate=TRUE,right=TRUE)
#-- reduce-function-a-b-if-a-2-null-el-37
Reduce(function(a,b) if (a == 2) NULL else c(a,b),1:4,accumulate=TRUE,right=TRUE,init=9)
#-- reduce-function-a-b-if-b-4-null-el-38
Reduce(function(a,b) if (b == 4) NULL else b,1:4,accumulate=TRUE)
#-- reduce-function-a-b-if-a-1-null-el-39
Reduce(function(a,b) if (a == 1) NULL else a,1:4,accumulate=TRUE,right=TRUE)
#-- reduce-function-a-b-if-b-2-0-null-40
Reduce(function(a,b) if (b %% 2 == 0) NULL else b,1:6,accumulate=TRUE)
#-- reduce-function-a-b-if-b-2-0-null-41
Reduce(function(a,b) if (b %% 2 == 0) NULL else b,1:6,accumulate=TRUE,init=NULL)
#-- reduce-function-a-b-if-a-2-0-null-42
Reduce(function(a,b) if (a %% 2 == 0) NULL else a,1:6,accumulate=TRUE,right=TRUE)
#-- reduce-function-a-b-if-a-2-0-null-43
Reduce(function(a,b) if (a %% 2 == 0) NULL else a,1:6,accumulate=TRUE,right=TRUE,init=NULL)
#-- reduce-function-a-b-a-list-null-1-44
Reduce(function(a,b) a,list(NULL,1),accumulate=TRUE)
#-- reduce-function-a-b-b-list-1-null-45
Reduce(function(a,b) b,list(1,NULL),accumulate=TRUE)
#-- reduce-function-a-b-b-list-1-null-46
Reduce(function(a,b) b,list(1,NULL),accumulate=TRUE,right=TRUE)
#-- reduce-function-a-b-null-1-2-init-47
Reduce(function(a,b) NULL,1:2,init=NULL,accumulate=TRUE)
#-- reduce-function-a-b-null-1-2-init-48
Reduce(function(a,b) NULL,1:2,init=NULL,accumulate=TRUE,right=TRUE)
#-- reduce-sum-1l-accumulate-true-init-49
Reduce(sum,1L,accumulate=TRUE,init=NULL)
#-- reduce-sum-1-3-right-na-accumulate-50
tryCatch({
Reduce(sum,1:3,right=NA,accumulate=stop("a"))
}, error = function(e) conditionMessage(e))
#-- reduce-sum-1-3-right-yes-51
tryCatch({
Reduce(sum,1:3,right="yes")
}, error = function(e) conditionMessage(e))
#-- reduce-sum-1-3-right-c-true-false-52
tryCatch({
Reduce(sum,1:3,right=c(TRUE,FALSE))
}, error = function(e) conditionMessage(e))
#-- reduce-sum-1-3-accumulate-c-true-f-53
tryCatch({
Reduce(sum,1:3,accumulate=c(TRUE,FALSE))
}, error = function(e) conditionMessage(e))
#-- reduce-sum-1-3-right-logical-54
tryCatch({
Reduce(sum,1:3,right=logical())
}, error = function(e) conditionMessage(e))
#-- reduce-sum-1-3-accumulate-true-55
tryCatch({
Reduce(sum,1:3,accumulate="TRUE")
}, error = function(e) conditionMessage(e))
#-- reduce-function-a-b-null-1-3-accum-56
Reduce(function(a,b) NULL,1:3,accumulate=TRUE)
#-- reduce-function-a-b-null-1-3-accum-57
Reduce(function(a,b) NULL,1:3,accumulate=TRUE,right=TRUE)
#-- reduce-sum-1l-init-null-right-true-58
Reduce(sum,1L,init=NULL,right=TRUE,accumulate=TRUE)
#-- reduce-function-a-b-c-a-b-1-3-init-59
Reduce(function(a,b) c(a,b),1:3,init=NULL,right=TRUE,accumulate=TRUE)
#-- reduce-sum-list-init-stop-i-accumu-60
Reduce(sum,list(),init=stop("i"),accumulate=stop("a"))
#-- reduce-sum-integer-init-cat-i-3-ac-61
Reduce(sum,integer(),init={cat("i ");3},accumulate={cat("a ");TRUE},right={cat("r ");TRUE})
#-- reduce-sum-integer-accumulate-true-62
Reduce(sum,integer(),accumulate=TRUE)
#-- reduce-sum-integer-init-2-accumula-63
Reduce(sum,integer(),init=2,accumulate=TRUE)
#-- outer-1-2-1-pretty-64
outer(1:2,1,pretty)
#-- outer-1-2-1-2-pretty-65
outer(1:2,1:2,pretty)
#-- outer-1-3-1-pretty-66
outer(1:3,1,pretty)
#-- aggregate-1-2-list-g-1-2-pretty-n-67
aggregate(1:2,list(g=1:2),pretty,n=1)
#-- aggregate-c-1-5-9-list-g-c-1-1-2-p-68
aggregate(c(1,5,9),list(g=c(1,1,2)),pretty,n=1)
#-- mapply-sum-integer-0-moreargs-list-69
mapply(sum,integer(0),MoreArgs=list(quote(a)))
#-- mapply-sum-integer-0-moreargs-list-70
mapply(sum,integer(0),MoreArgs=list(quote(stop("q"))))
#-- mapply-function-x-y-x-1-2-moreargs-71
mapply(function(x,y) x,1:2,MoreArgs=list(y=quote(1+2)))
#-- mapply-function-x-y-y-1-2-moreargs-72
mapply(function(x,y) y,1:2,MoreArgs=list(y=quote(1+2)))
#-- mapply-function-x-y-missing-y-1-2-73
mapply(function(x,y) missing(y),1:2,MoreArgs=list(y=quote(1+2)))
#-- mapply-function-x-y-x-1-2-moreargs-74
mapply(function(x,y) x,1:2,MoreArgs=list(y=quote(stop("q"))))
#-- map-function-x-y-x-1-2-moreargs-li-76
Map(function(x,y) x,1:2,MoreArgs=list(y=quote(nosuch)))
#-- mapply-function-x-x-1-2-moreargs-l-77
mapply(function(x,...) x,1:2,MoreArgs=list(y=quote(1+2)))
#-- mapply-function-x-sum-1-2-moreargs-78
mapply(function(x,...) sum(...),1:2,MoreArgs=list(y=quote(1+2)))
#-- mapply-sum-1-2-moreargs-list-quote-79
mapply(sum,1:2,MoreArgs=list(quote(1+2)))
#-- sum-c-a-b-outer-1-2-sum-80
tryCatch({
sum <- c("a","b")
outer(1,2,sum)
}, error = function(e) conditionMessage(e))
#-- sum-c-a-b-sapply-1-sum-81
sum <- c("a","b")
sapply(1,sum)
#-- sum-c-a-b-map-sum-1-82
sum <- c("a","b")
Map(sum,1)
#-- sum-character-outer-1-2-sum-83
tryCatch({
sum <- character()
outer(1,2,sum)
}, error = function(e) conditionMessage(e))
#-- sum-5-outer-1-2-sum-84
sum <- 5
outer(1,2,sum)
#-- sum-list-1-outer-1-2-sum-85
sum <- list(1)
outer(1,2,sum)
#-- sum-na-character-outer-1-2-sum-86
sum <- NA_character_
outer(1,2,sum)
#-- sum-prod-outer-3-2-sum-87
sum <- "prod"
outer(3,2,sum)
#-- outer-1-2-c-a-b-88
tryCatch({
outer(1,2,c("a","b"))
}, error = function(e) conditionMessage(e))
#-- outer-1-2-character-89
tryCatch({
outer(1,2,character())
}, error = function(e) conditionMessage(e))
#-- mapply-sum-1-use-names-as-complex-90
tryCatch({
mapply(sum,1,USE.NAMES=as.complex(NA))
}, error = function(e) conditionMessage(e))
#-- map-sum-1-use-names-as-complex-na-91
tryCatch({
Map(sum,1,USE.NAMES=as.complex(NA))
}, error = function(e) conditionMessage(e))
#-- mapply-sum-1-use-names-complex-rea-92
tryCatch({
mapply(sum,1,USE.NAMES=complex(real=NaN,imaginary=0))
}, error = function(e) conditionMessage(e))
#-- mapply-sum-1-use-names-complex-rea-93
tryCatch({
mapply(sum,1,USE.NAMES=complex(real=0,imaginary=NaN))
}, error = function(e) conditionMessage(e))
#-- mapply-sum-c-a-1-use-names-1i-94
mapply(sum,c(a=1),USE.NAMES=1i)
#-- mapply-sum-c-a-1-use-names-0i-95
mapply(sum,c(a=1),USE.NAMES=0i)
#-- map-sum-1-use-names-c-1i-0i-96
tryCatch({
Map(sum,1,USE.NAMES=c(1i,0i))
}, error = function(e) conditionMessage(e))
#-- mapply-sum-1-use-names-c-1i-0i-97
tryCatch({
mapply(sum,1,USE.NAMES=c(1i,0i))
}, error = function(e) conditionMessage(e))
#-- map-sum-1-use-names-complex-98
tryCatch({
Map(sum,1,USE.NAMES=complex())
}, error = function(e) conditionMessage(e))
#-- map-sum-1-use-names-factor-charact-99
tryCatch({
Map(sum,1,USE.NAMES=factor(character()))
}, error = function(e) conditionMessage(e))
#-- map-sum-1-use-names-factor-a-100
tryCatch({
Map(sum,1,USE.NAMES=factor("a"))
}, error = function(e) conditionMessage(e))
#-- map-sum-1-use-names-factor-c-a-b-101
tryCatch({
Map(sum,1,USE.NAMES=factor(c("a","b")))
}, error = function(e) conditionMessage(e))
#-- map-sum-1-use-names-character-102
tryCatch({
Map(sum,1,USE.NAMES=character())
}, error = function(e) conditionMessage(e))
#-- map-sum-1-use-names-c-a-b-103
tryCatch({
Map(sum,1,USE.NAMES=c("a","b"))
}, error = function(e) conditionMessage(e))
#-- map-sum-1-use-names-c-true-false-104
tryCatch({
Map(sum,1,USE.NAMES=c(TRUE,FALSE))
}, error = function(e) conditionMessage(e))
#-- map-sum-1-use-names-list-105
tryCatch({
Map(sum,1,USE.NAMES=list())
}, error = function(e) conditionMessage(e))
#-- map-sum-1-use-names-null-106
tryCatch({
Map(sum,1,USE.NAMES=NULL)
}, error = function(e) conditionMessage(e))
#-- m-map-m-sum-1-moreargs-stop-x-107
tryCatch({
m <- Map
m(sum,1,MoreArgs=stop("x"))
}, error = function(e) conditionMessage(e))
#-- m-map-m-sum-stop-x-108
tryCatch({
m <- Map
m(sum,stop("x"))
}, error = function(e) conditionMessage(e))
#-- m-map-m-sum-1-use-names-stop-x-109
tryCatch({
m <- Map
m(sum,1,USE.NAMES=stop("x"))
}, error = function(e) conditionMessage(e))
#-- m-map-m-stop-x-1-110
tryCatch({
m <- Map
m(stop("x"),1)
}, error = function(e) conditionMessage(e))
#-- m-mapply-m-sum-stop-x-111
m <- mapply
m(sum,stop("x"))
#-- m-mapply-m-sum-1-moreargs-stop-x-112
m <- mapply
m(sum,1,MoreArgs=stop("x"))
#-- r-filter-r-sum-stop-x-113
tryCatch({
r <- Filter
r(sum,stop("x"))
}, error = function(e) conditionMessage(e))
#-- r-reduce-r-sum-stop-x-114
r <- Reduce
r(sum,stop("x"))
#-- map-stop-test-1-115
tryCatch({
Map(stop("test"),1)
}, error = function(e) conditionMessage(e))
#-- mapply-stop-test-1-116
tryCatch({
mapply(stop("test"),1)
}, error = function(e) conditionMessage(e))
#-- filter-stop-test-1-117
tryCatch({
Filter(stop("test"),1)
}, error = function(e) conditionMessage(e))
#-- outer-1-2-stop-test-118
outer(1,2,stop("test"))
#-- f-function-map-stop-test-1-f-119
tryCatch({
f <- function() Map(stop("test"),1)
f()
}, error = function(e) conditionMessage(e))
#-- map-warning-w-sum-1-120
Map({warning("w"); sum},1)
#-- filter-warning-w-is-numeric-1-121
Filter({warning("w"); is.numeric},1)
#-- outer-1-2-1-2-122
outer(1,2,1+2)
#-- outer-1-2-c-1-2-123
outer(1,2,c(1,2))
#-- outer-1-2-3-124
outer(1,2,3)
#-- outer-1-2-true-125
outer(1,2,TRUE)
#-- outer-1-2-null-126
outer(1,2,NULL)
#-- do-call-map-list-c-1-2-1-127
tryCatch({
do.call("Map",list(c(1,2),1))
}, error = function(e) conditionMessage(e))
#-- do-call-map-list-3-1-128
tryCatch({
do.call("Map",list(3,1))
}, error = function(e) conditionMessage(e))
#-- do-call-filter-list-c-1-2-1-129
tryCatch({
do.call("Filter",list(c(1,2),1))
}, error = function(e) conditionMessage(e))
#-- do-call-reduce-list-c-1-2-1-2-130
tryCatch({
do.call("Reduce",list(c(1,2),1:2))
}, error = function(e) conditionMessage(e))
#-- do-call-sapply-list-1-c-1-2-131
tryCatch({
do.call("sapply",list(1,c(1,2)))
}, error = function(e) conditionMessage(e))
#-- do-call-mapply-list-c-1-2-1-132
tryCatch({
do.call("mapply",list(c(1,2),1))
}, error = function(e) conditionMessage(e))
#-- map-sum-1-3-1-2-1-2-133
Map(sum,1:3,1:2,1:2)
#-- outer-1-2-1-pretty-n-1-134
outer(1:2,1,pretty,n=1)
#-- outer-1-2-1-pretty-n-1-135
outer(1:2,1,pretty,n=-1)
#-- outer-a-1-pretty-136
outer("a",1,pretty)
#-- outer-1-2-1-3-pretty-n-5-137
outer(1:2,1:3,pretty,n=5)
#-- outer-1-2-1-pretty-138
outer(1:2,1,"pretty")
#-- aggregate-1-2-list-g-1-2-pretty-n-139
aggregate(1:2,list(g=1:2),"pretty",n=1)
#-- aggregate-x-g-data-frame-x-1-2-g-1-140
aggregate(x~g,data.frame(x=1:2,g=1:2),pretty,n=1)
#-- aggregate-1-2-list-g-1-2-nclass-st-141
aggregate(1:2,list(g=1:2),nclass.Sturges)
#-- mapply-sum-1-moreargs-list-quote-a-142
mapply(sum,1,MoreArgs=list(quote(a)))
#-- map-function-x-y-if-x-1-x-else-0-1-143
Map(function(x,y) if (x > 1) x else 0,1:2,MoreArgs=list(y=quote(nosuch)))
#-- mapply-function-x-length-list-1-2-145
mapply(function(x,...) length(list(...)),1:2,MoreArgs=list(y=quote(1+2)))
#-- mapply-function-x-nargs-1-2-morear-146
mapply(function(x,...) nargs(),1:2,MoreArgs=list(y=quote(1+2)))
#-- mapply-function-x-y-x-1-2-moreargs-147
mapply(function(x,y) x,1:2,MoreArgs=list(y=quote(a)))
#-- sum-list-prod-outer-3-2-sum-148
sum <- list("prod")
outer(3,2,sum)
#-- sum-new-env-outer-3-2-sum-149
sum <- new.env()
outer(3,2,sum)
#-- sum-1-2-outer-3-2-sum-150
sum <- 1:2
outer(3,2,sum)
#-- sum-nosuch-outer-3-2-sum-151
sum <- "nosuch"
outer(3,2,sum)
#-- sum-quote-prod-outer-3-2-sum-152
sum <- quote(prod)
outer(3,2,sum)
#-- outer-3-2-quote-prod-153
outer(3,2,quote(prod))
#-- outer-3-2-quote-1-2-154
outer(3,2,quote(1+2))
#-- outer-3-2-list-1-155
outer(3,2,list(1))
#-- outer-3-2-1-156
outer(3,2,-1)
#-- outer-3-2-1-2-158
outer(3,2,1:2)
#-- outer-3-2-c-a-1-159
outer(3,2,c(a=1))
#-- outer-3-2-fun-c-1-2-1-160
outer(3,2,FUN=c(1,2)+1)
#-- outer-3-2-161
tryCatch({
outer(3,2,"")
}, error = function(e) conditionMessage(e))
#-- do-call-map-list-1-2-1-162
tryCatch({
do.call("Map",list(1:2,1))
}, error = function(e) conditionMessage(e))
#-- do-call-map-list-c-1-5-2-1-163
tryCatch({
do.call("Map",list(c(1.5,2),1))
}, error = function(e) conditionMessage(e))
#-- do-call-map-list-c-true-na-1-164
tryCatch({
do.call("Map",list(c(TRUE,NA),1))
}, error = function(e) conditionMessage(e))
#-- do-call-map-list-c-a-b-1-165
tryCatch({
do.call("Map",list(c("a","b"),1))
}, error = function(e) conditionMessage(e))
#-- do-call-map-list-c-a-1-b-2-1-166
tryCatch({
do.call("Map",list(c(a=1,b=2),1))
}, error = function(e) conditionMessage(e))
#-- do-call-map-list-null-1-167
tryCatch({
do.call("Map",list(NULL,1))
}, error = function(e) conditionMessage(e))
#-- do-call-map-list-list-1-1-168
tryCatch({
do.call("Map",list(list(1),1))
}, error = function(e) conditionMessage(e))
#-- do-call-map-list-1i-1-169
tryCatch({
do.call("Map",list(1i,1))
}, error = function(e) conditionMessage(e))
#-- do-call-map-list-numeric-1-170
tryCatch({
do.call("Map",list(numeric(),1))
}, error = function(e) conditionMessage(e))
#-- do-call-sapply-list-1-1-2-171
tryCatch({
do.call("sapply",list(1,1:2))
}, error = function(e) conditionMessage(e))
#-- map-c-1-2-1-172
tryCatch({
Map(c(1,2),1)
}, error = function(e) conditionMessage(e))
#-- map-c-a-b-1-173
tryCatch({
Map(c("a","b"),1)
}, error = function(e) conditionMessage(e))
#-- map-1-2-1-174
tryCatch({
Map(1:2,1)
}, error = function(e) conditionMessage(e))
#-- map-1-1-175
tryCatch({
Map(-1,1)
}, error = function(e) conditionMessage(e))
#-- mapply-sum-1-use-names-c-na-true-176
tryCatch({
mapply(sum,1,USE.NAMES=c(NA,TRUE))
}, error = function(e) conditionMessage(e))
#-- map-sum-1-3-1-2-177
Map(sum,1:3,1:2)
#-- mapply-function-x-y-x-1-3-1-2-use-178
mapply(function(x,y) x,1:3,1:2,USE.NAMES={cat("u ");warning("un");TRUE})
#-- mapply-function-x-y-x-1-3-1-2-use-179
mapply(function(x,y) x,1:3,1:2,USE.NAMES=stop("un"))
#-- m-map-m-3-1-181
tryCatch({
m <- Map
m(3,1)
}, error = function(e) conditionMessage(e))
#-- m-map-m-nosuch-1-182
tryCatch({
m <- Map
m("nosuch",1)
}, error = function(e) conditionMessage(e))
#-- m-mapply-m-nosuch-1-183
tryCatch({
m <- mapply
m("nosuch",1)
}, error = function(e) conditionMessage(e))
#-- r-filter-r-3-1-184
tryCatch({
r <- Filter
r(3,1)
}, error = function(e) conditionMessage(e))
#-- r-reduce-r-3-1-2-185
tryCatch({
r <- Reduce
r(3,1:2)
}, error = function(e) conditionMessage(e))
#-- f-function-map-sum-1-use-names-sto-186
tryCatch({
f <- function() Map(sum,1,USE.NAMES=stop("x"))
f()
}, error = function(e) conditionMessage(e))
#-- map-sum-1-fun-3-187
tryCatch({
Map(sum,1,FUN=3)
}, error = function(e) conditionMessage(e))
#-- m-map-m-sum-1-use-names-na-188
tryCatch({
m <- Map
m(sum,1,USE.NAMES=NA)
}, error = function(e) conditionMessage(e))
#-- m-map-m-sum-1-moreargs-3-189
tryCatch({
m <- Map
m(sum,1,MoreArgs=3)
}, error = function(e) conditionMessage(e))
#-- map-sum-1-moreargs-3-190
tryCatch({
Map(sum,1,MoreArgs=3)
}, error = function(e) conditionMessage(e))
#-- map-as-integer-a-191
Map(as.integer,"a")
#-- filter-as-integer-a-192
Filter(as.integer,"a")
#-- filter-is-numeric-as-integer-a-193
Filter(is.numeric,as.integer("a"))
#-- do-call-outer-list-1-2-c-1-2-194
do.call("outer",list(1,2,c(1,2)))
#-- g-function-stop-x-map-sum-g-195
g <- function() stop("x")
Map(sum,g())
#-- g-function-stop-x-map-g-1-196
g <- function() stop("x")
Map(g(),1)
#-- g-function-stop-x-m-map-m-sum-1-mo-197
g <- function() stop("x")
m <- Map
m(sum,1,MoreArgs=g())
#-- g-function-stop-x-filter-is-numeri-198
g <- function() stop("x")
Filter(is.numeric,g())
#-- g-function-stop-x-filter-g-1-199
g <- function() stop("x")
Filter(g(),1)
#-- g-function-stop-x-reduce-g-1-2-200
g <- function() stop("x")
Reduce(g(),1:2)
#-- g-function-stop-x-reduce-sum-g-201
g <- function() stop("x")
Reduce(sum,g())
#-- g-function-stop-x-mapply-g-1-202
g <- function() stop("x")
mapply(g(),1)
#-- g-function-stop-x-mapply-sum-g-203
g <- function() stop("x")
mapply(sum,g())
#-- g-function-stop-x-map-sum-1-use-na-204
g <- function() stop("x")
Map(sum,1,USE.NAMES=g())
#-- g-function-stop-x-r-filter-r-is-nu-205
g <- function() stop("x")
r <- Filter
r(is.numeric,g())
#-- map-lapply-list-1-list-function-i-206
Map(lapply,list(1),list(function(i) stop("x")))
#-- reduce-sum-invisible-integer-203
Reduce(sum,invisible(integer()))
#-- reduce-sum-a-integer-204
Reduce(sum,{a <- integer()})
#-- reduce-sum-invisible-list-accumu-205
Reduce(sum,invisible(list()),accumulate=TRUE)
#-- reduce-sum-invisible-integer-ini-206
Reduce(sum,invisible(integer()),init=invisible(3))
#-- x-map-warning-1-warnings-1-207
x <- Map(warning,1)
names(warnings())
#-- mapply-median-list-1-3-4-6-morea-208
mapply(median,list(1:3,4:6),MoreArgs=list(unused=quote(a)))
#-- mapply-unique-1-2-moreargs-list-209
mapply(unique,1:2,MoreArgs=list(unused=quote(a)))
#-- mapply-duplicated-1-2-moreargs-l-210
mapply(duplicated,1:2,MoreArgs=list(unused=quote(a)))
#-- mapply-mean-list-1-3-4-6-morearg-211
mapply(mean,list(1:3,4:6),MoreArgs=list(unused=quote(a)))
#-- mapply-diff-list-c-1-1-moreargs-212
mapply(diff,list(c(1,1)),MoreArgs=list(unused=quote(a+b),lag=1))
#-- mapply-quantile-list-3-1-morearg-213
mapply(quantile,list(3:1),MoreArgs=list(unused=quote(a),probs=.5))
#-- map-median-list-1-3-4-6-moreargs-214
Map(median,list(1:3,4:6),MoreArgs=list(unused=quote(a)))
#-- mapply-median-list-1-3-moreargs-215
mapply(median,list(1:3),MoreArgs=list(na=quote(a)))
#-- mapply-median-list-3-1-moreargs-216
mapply(median,list(3:1),MoreArgs=list(quote(a)))
#-- f-function-outer-fun-sum-sum-7-f-217
f <- function(...) outer(...,FUN=sum)
sum <- 7
f(3,2)
#-- f-function-x-outer-x-sum-sum-7-f-218
f <- function(x,...) outer(x,...,sum)
sum <- 7
f(3,2)
#-- f-function-outer-sum-7-f-1-2-sum-219
f <- function(...) outer(...)
sum <- 7
f(1,2,sum)
#-- h-function-f-f-function-outer-su-220
h <- function(...) f(...)
f <- function(...) outer(...)
sum <- 7
h(1,2,sum)
#-- f-function-sum-3-outer-g-sum-f-1-221
f <- function(...){sum <- 3
outer(...)}
g <- sum
f(1,2,g)
#-- f-function-map-sum-7-f-sum-1-222
f <- function(...) Map(...)
sum <- 7
f(sum,1)
#-- f-function-map-sum-sum-7-f-1-223
f <- function(...) Map(sum,...)
sum <- 7
f(1)
#-- h-function-f-f-function-reduce-s-224
h <- function(...) f(...)
f <- function(...) Reduce(...)
sum <- 7
h(sum,2:3)
#-- outer-1-2-1-pretty-eps-correct-c-225
outer(1:2,1,pretty,eps.correct={cat("e");0},f.min={cat("f");0.1})
#-- outer-1-2-1-pretty-u5-bias-cat-u-226
outer(1:2,1,"pretty",u5.bias={cat("u");2},n={cat("n");1},{cat("s");.75})
#-- outer-1-2-1-pretty-foo-stop-z-227
outer(1:2,1,pretty,foo=stop("z"))
