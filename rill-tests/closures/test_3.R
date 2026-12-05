# Distinguish apply's eager simplify from sapply/mapply's delayed controls.
#-- apply-simplify-before-callback
flag <- TRUE
apply(matrix(1:4,2),1L,function(x){flag<<-FALSE;sum(x)},simplify=flag)
#-- apply-unsimplified-before-callback
flag <- FALSE
typeof(apply(matrix(1:4,2),1L,function(x){flag<<-TRUE;sum(x)},simplify=flag))
#-- mapply-empty-controls
mapply(function(x)x,integer(0),MoreArgs={cat("more\n");list()},USE.NAMES={cat("names\n");TRUE},SIMPLIFY={cat("simplify\n");TRUE})
#-- mapply-empty-simplify-missing
mapply(function(x)x,integer(0),SIMPLIFY=NA)
#-- mapply-empty-more-invalid
mapply(function(x)x,integer(0),MoreArgs=1L)
#-- reduce-list-scalar-accumulators
x <- Reduce(function(a,b)list(2L),list(list(1L),list(2L)),accumulate=TRUE)
typeof(x[[1]])
typeof(x[[2]])
x
#-- reduce-mixed-scalar-accumulators
Reduce(function(a,b)list(2L),list(1L,2L),accumulate=TRUE)
#-- reduce-nonscalar-preserve-list
Reduce(function(a,b)c(3L,4L),list(list(1L),list(2L)),accumulate=TRUE)
#-- sapply-missing-parent-name
names(sapply(c(NA_character_,"b"),function(x)list(t=x)))
names(sapply(c(NA_character_,"b"),function(x)c(t=x)))
#-- first-class-ifelse-type
f <- ifelse
typeof(f)
is.function(f)
f(FALSE,stop("unused"),3L)
