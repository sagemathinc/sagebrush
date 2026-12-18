# Callback forcing, simplification and first-class-function repair witnesses.
#-- promised-callback-recursion
f <- function(cb={f();sum}) lapply(1L,"cb")
f()
#-- promised-callback-recursion-low-limit
options(expressions=50)
f <- function(cb={f();sum}) lapply(1L,"cb")
f()
#-- lapply-function-before-input
x <- 1L
lapply(x,{x<-9L;function(v)v})
#-- vapply-function-before-input
x <- 1L
vapply(x,{x<-9L;function(v)v},0L)
#-- sapply-delayed-simplify
run <- function(){flag<-FALSE;sapply(1:2,function(x){flag<<-TRUE;x},simplify=flag)}
run()
#-- mapply-delayed-simplify
run <- function(){flag<-FALSE;mapply(function(x){flag<<-TRUE;x},1:2,SIMPLIFY=flag)}
run()
#-- reduce-accumulated-vectors
x <- Reduce(function(a,b)a+b,list(1:2,3:4),accumulate=TRUE)
typeof(x)
x
#-- reduce-accumulated-scalars
Reduce(function(a,b)a+b,1:4,accumulate=TRUE)
Reduce(function(a,b)a+b,1:4,right=TRUE,accumulate=TRUE)
#-- vapply-disable-template-names
is.null(attr(vapply(1:2,function(x)c(x,x),c(a=0L,b=0L),USE.NAMES=FALSE),"dimnames"))
attr(vapply(1:2,function(x)c(x,x),c(a=0L,b=0L)),"dimnames")
#-- apply-list-array
x <- apply(matrix(1:6,2),1:2,function(x)x,simplify=FALSE)
typeof(x)
dim(x)
attr(x,"dim")
#-- apply-list-array-transpose
x <- apply(matrix(1:6,2),2:1,function(x)x,simplify=FALSE)
typeof(x)
dim(x)
attr(x,"dim")
#-- filter-numeric-missing
Filter(function(x) if(x==2) NA_real_ else x>1,1:4)
Filter(function(x) if(x==2) NA_integer_ else x>1,1:4)
Filter(function(x) if(x==2) NaN else x>1,1:4)
#-- sapply-list-result-names
names(sapply(c(a=1,b=2),function(x)list(t=x)))
names(sapply(1:2,function(x)list(t=x)))
#-- first-class-ifelse
f <- ifelse
f(TRUE,1L,2L)
lapply(list(TRUE,FALSE),ifelse,yes=1L,no=2L)
f(FALSE,stop("unused"),3L)
#-- tryCatch-reordered-handler
tryCatch(error=function(e)conditionMessage(e),expr=stop("boom"))
tryCatch(expr=stop("boom"),error=function(e)conditionMessage(e))
#-- mapply-empty-result-names
f <- function(x, y) x
print(mapply(f, "A", integer())); print(mapply(f, c("A", "B"), integer())); print(mapply(f, character(), integer()))
print(mapply(f, integer(), "A")); print(mapply(f, 1, integer())); print(mapply(f, "A", integer(), USE.NAMES = FALSE))
print(Map(f, "A", integer())); print(mapply(f, "A", integer(), SIMPLIFY = FALSE)); print(Map(f, character(), integer()))
print(names(mapply(f, c("A", "B"), integer()))); print(mapply(f, c(a = 1)[0], integer()))
