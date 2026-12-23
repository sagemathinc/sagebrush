# Rill corpus: a grouped tibble indexed with `[` and changed with `$<-` stays grouped by the columns it still has
# (dplyr 1.2.1, tibble 3.3.1): its groups are those of its new values.
#-- x-1-2-1
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[1:2,]
#-- group-vars-x-1-2-2
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
group_vars(x[1:2,])
#-- x-1-2-v-3
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[1:2,"v"]
#-- x-g-4
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x["g"]
#-- x-v-5
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x["v"]
#-- x-c-v-h-6
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[c("v","h")]
#-- x-c-true-false-true-true-7
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[c(TRUE,FALSE,TRUE,TRUE),]
#-- x-0-8
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[0,]
#-- x-1-9
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[-1,]
#-- x-1-drop-true-10
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[1,,drop=TRUE]
#-- x-1-11
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[,1]
#-- x-1-drop-true-12
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[,1,drop=TRUE]
#-- x-2-drop-true-13
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[,2,drop=TRUE]
#-- x-1-2-1-2-drop-true-14
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[1:2,1:2,drop=TRUE]
#-- x-15
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[]
#-- x-16
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[,]
#-- x-c-4-1-17
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[c(4,1),]
#-- x-3-2-18
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[3:2]
#-- x-x-v-1-19
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[x$v>1,]
#-- x-g-20
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[["g"]]
#-- x-1-2-summarise-s-sum-v-21
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[1:2,] |> summarise(s=sum(v))
#-- y-set-x-y-g-set-c-1-1-1-1-y-22
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$g<-c(1,1,1,1)
y
#-- y-set-x-y-g-set-c-1-1-1-1-group-vars-23
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$g<-c(1,1,1,1)
group_vars(y)
summarise(y,s=sum(v))
#-- y-set-x-y-v-set-0-y-24
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$v<-0
y
#-- y-set-x-y-g-set-null-y-25
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$g<-NULL
y
#-- y-set-x-y-g-set-null-group-vars-y-26
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$g<-NULL
group_vars(y)
#-- y-set-x-y-new-set-1-4-y-27
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$new<-1:4
y
#-- y-set-x-names-y-set-c-g-h-v-y-28
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
names(y)<-c("G","H","V")
y
#-- y-set-x-names-y-set-c-g-h-v-group-va-29
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
names(y)<-c("G","H","V")
group_vars(y)
#-- y-set-x-names-y-3-set-w-y-30
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
names(y)[3]<-"w"
y
#-- y-set-x-names-y-1-set-k-group-vars-y-31
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
names(y)[1]<-"k"
group_vars(y)
#-- y-set-x-rownames-y-32
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
rownames(y)
#-- y-set-x-transform-y-v-1-33
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
transform(y,v=1)
#-- y-set-x-class-y-1-2-34
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
class(y[1:2,])
#-- y-set-x-y-order-y-v-35
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y[order(-y$v),]
#-- y-set-x-y-h-set-c-a-a-b-b-y-36
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$h<-c("a","a","b","b")
y
#-- y-set-x-y-g-set-factor-c-u-v-u-v-y-37
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$g<-factor(c("u","v","u","v"))
y
#-- z-set-ungroup-x-z-1-2-38
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
z<-ungroup(x)
z[1:2,]
#-- z-set-ungroup-x-z-g-set-1-z-39
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
z<-ungroup(x)
z$g<-1
z
#-- z-set-ungroup-x-names-z-1-set-k-z-40
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
z<-ungroup(x)
names(z)[1]<-"k"
z
#-- w-set-group-by-x-h-add-true-w-1-2-41
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
w<-group_by(x,h,.add=TRUE)
w[1:2,]
#-- w-set-group-by-x-h-add-true-w-h-42
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
w<-group_by(x,h,.add=TRUE)
w["h"]
#-- w-set-group-by-x-h-add-true-w-c-h-v-43
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
w<-group_by(x,h,.add=TRUE)
w[c("h","v")]
#-- w-set-group-by-x-h-add-true-w-g-set-44
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
w<-group_by(x,h,.add=TRUE)
w$g<-NULL
w
#-- w-set-group-by-x-h-add-true-w-3-45
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
w<-group_by(x,h,.add=TRUE)
w[,3]
#-- x-c-3-1-g-46
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[c(3,1),"g"]
#-- x-v-2-47
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[["v"]][2]
#-- x-2-2-48
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[2,2]
#-- x-2-2-drop-true-49
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[2,2,drop=TRUE]
#-- x-2-1-drop-true-50
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[2,1,drop=TRUE]
#-- x-v-drop-true-51
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[,"v",drop=TRUE]
#-- x-1-drop-false-52
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[1,,drop=FALSE]
#-- x-1-3-c-v-g-53
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[1:3,c("v","g")]
#-- x-c-v-h-54
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[,c("v","h")]
#-- x-1-3-h-55
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[1:3,"h"]
#-- x-c-v-g-56
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x[c("v","g")]
#-- y-set-x-1-2-y-v-set-0-y-57
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x[1:2,]
y$v<-0
y
#-- y-set-x-y-g-set-c-p-q-p-p-summarise-58
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$g<-c("p","q","p","p")
summarise(y,n=n())
#-- y-set-x-y-g-set-1-group-vars-y-59
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$G<-1
group_vars(y)
#-- y-set-x-y-g-set-c-1-1-1-1-y-g-set-nu-60
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$g<-c(1,1,1,1)
y$g<-NULL
y
#-- y-set-x-y-h-set-null-y-61
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$h<-NULL
y
#-- y-set-x-y-v-set-null-y-h-set-null-y-62
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$v<-NULL
y$h<-NULL
y
#-- y-set-x-y-g-set-c-na-1-na-1-y-63
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$g<-c(NA,1,NA,1)
y
#-- y-set-x-y-g-set-factor-c-u-v-u-v-lev-64
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$g<-factor(c("u","v","u","v"),levels=c("v","u","w"))
summarise(y,n=n())
#-- y-set-x-y-rows-set-1-group-vars-y-65
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$.rows<-1
group_vars(y)
#-- y-set-x-y-zz-set-null-y-66
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$zz<-NULL
y
#-- w-set-group-by-x-h-add-true-w-h-set-67
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
w<-group_by(x,h,.add=TRUE)
w$h<-"b"
w
#-- w-set-group-by-x-h-add-true-w-h-set-68
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
w<-group_by(x,h,.add=TRUE)
w$h<-NULL
w$g<-NULL
class(w)
#-- w-set-group-by-x-h-add-true-w-c-h-g-69
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
w<-group_by(x,h,.add=TRUE)
w[c("h","g")]
#-- w-set-group-by-x-h-add-true-w-w-h-b-70
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
w<-group_by(x,h,.add=TRUE)
w[w$h=="b",] |> summarise(s=sum(v),.groups="drop")
#-- w-set-group-by-x-h-add-true-w-w-h-b-71
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
w<-group_by(x,h,.add=TRUE)
w[w$h=="b",]
#-- filter-x-2-4-v-max-v-72
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
filter(x[2:4,],v==max(v))
#-- mutate-x-2-4-m-mean-v-73
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
mutate(x[2:4,],m=mean(v))
#-- x-filter-v-1-1-2-74
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
x |> filter(v>1) |> _[1:2,]
#-- y-set-x-names-y-1-set-v2-y-1-2-75
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
names(y)[1]<-"v2"
y[1:2,]
#-- nrow-x-0-group-vars-x-0-76
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
nrow(x[0,])
group_vars(x[0,])
#-- z-set-ungroup-x-z-1-drop-true-77
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
z<-ungroup(x)
z[1,,drop=TRUE]
#-- z-set-ungroup-x-z-1-2-1-2-drop-true-78
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
z<-ungroup(x)
z[1:2,1:2,drop=TRUE]
#-- z-set-ungroup-x-z-1-2-1-drop-true-79
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
z<-ungroup(x)
z[1:2,1,drop=TRUE]
#-- z-set-ungroup-x-z-1-1-2-drop-true-80
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
z<-ungroup(x)
z[1,1:2,drop=TRUE]
#-- z-set-ungroup-x-z-1-2-drop-true-81
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
z<-ungroup(x)
z[1,2,drop=TRUE]
#-- transform-x-g-1-82
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
transform(x,g=1)
#-- summarise-transform-x-g-1-n-n-83
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
summarise(transform(x,g=1),n=n())
#-- y-set-x-y-g-set-1-count-y-84
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$g<-1
count(y)
#-- y-set-x-y-g-set-rev-y-g-mutate-y-m-s-85
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$g<-rev(y$g)
mutate(y,m=sum(v))
#-- f-set-function-d-d-g-set-1-d-f-x-x-86
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
f<-function(d){d$g<-1
d}
f(x)
x
#-- y-set-x-y-g-set-1-x-87
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
y$g<-1
x
#-- y-set-x-names-y-1-set-q-x-88
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x[]
names(y)[1]<-"q"
x
#-- y-set-x-x-g-set-1-group-vars-y-y-89
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x
x$g<-1
group_vars(y)
y
#-- y-set-x-1-2-y-g-set-null-summarise-y-90
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = c(1, 2, 1, 2), h = c("a", "b", "b", "b"), v = 1:4), g)
y<-x[1:2,]
y$g<-NULL
summarise(y,s=sum(v))
