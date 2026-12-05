#-- superassign-locked-base
pi <<- 1
pi
#-- superassign-locked-right
1 ->> pi
#-- superassign-locked-function
sum <<- 1
#-- superassign-locked-shadowed
sum <- 2
sum <<- 3
sum
#-- superassign-locked-dataset
iris <<- 1
#-- superassign-locked-value
T <<- 0
#-- superassign-new-name
zzz <<- 1
zzz
5 ->> yyy
yyy
#-- superassign-existing-global
x <- 1
x <<- 2
x
#-- error-after-warning
as.numeric("bad") + "x"
#-- error-after-warning-call
as.integer("1e10") + "x"
#-- error-after-warning-brace
{ as.numeric("bad"); "a" + 1 }
