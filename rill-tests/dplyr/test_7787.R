# Rill corpus: dplyr's verbs called inside a function (dplyr 1.2.1): the function's argument is its caller's value,
# not the data's column of that name; {{ arg }} and `...` pass the caller's code on, with the columns.  And promises
# under with().
#-- f-function-d-e-mutate-d-z-e-v-f-d-v-1
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z=e+v)
f(d,v*2)$z
#-- f-function-d-e-filter-d-v-e-f-d-v-0-2
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) filter(d,v<e)
f(d,v*0+3)
#-- f-function-d-e-mutate-d-z-sum-e-f-d-3
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z=sum(e))
f(d,v)$z
#-- f-function-d-e-summarise-d-z-sum-e-f-4
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) summarise(d,z=sum(e))
f(d,v)
#-- f-function-d-e-arrange-d-e-f-d-v-5
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) arrange(d,e)
f(d,-v)
#-- f-function-d-e-mutate-d-z-e-f-d-v-z-6
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z=e)
f(d,v)$z
#-- f-function-d-e-v-mutate-d-z-e-f-d-z-7
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e=v) mutate(d,z=e)
f(d)$z
#-- f-function-d-v-mutate-d-z-v-f-d-7-z-8
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,v) mutate(d,z=v)
f(d,7)$z
#-- f-function-d-n-mutate-d-z-v-n-f-d-10-9
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,n) mutate(d,z=v+n)
f(d,10)$z
#-- f-function-d-n-mutate-d-z-v-n-n-3-f-10
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,n) mutate(d,z=v+n)
n<-3
f(d,n+1)$z
#-- f-function-d-n-mutate-d-z-v-n-g-func-11
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,n) mutate(d,z=v+n)
g<-function(v) f(d,v+1)
g(5)$z
#-- f-function-d-e-mutate-d-z-e-v-f-d-v-12
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z={{e}}+v)
f(d,v*2)$z
#-- f-function-d-e-mutate-group-by-d-g-z-13
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(group_by(d,g),z=e+v)
f(d,v*2)$z
#-- f-function-d-e-select-d-v-mutate-z-e-14
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) select(d,v)|>mutate(z=e)
f(d,v)$z
#-- f-function-d-e-mutate-d-z-e-w-z-z-5-15
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z=e,w=z)
z<-5
f(d,z)$w
#-- f-function-d-mutate-d-f-d-z-v-2-z-16
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) mutate(d,...)
f(d,z=v*2)$z
#-- f-function-d-mutate-d-z-sum-f-d-v-z-17
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) mutate(d,z=sum(...))
f(d,v)$z
#-- f-function-d-e-mutate-d-z-ifelse-v-2-18
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z=ifelse(v>2,e,0))
f(d,v)$z
#-- f-function-d-e-count-d-z-e-v-f-d-v-2-19
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) count(d,z=e+v)
f(d,v*2)
#-- f-function-d-e-mutate-d-z-e-data-v-f-20
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z=e+.data$v)
f(d,v)$z
#-- f-function-d-e-mutate-d-z-mean-e-f-d-21
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z=mean(e))
f(d,c(v,1))$z
#-- f-function-d-e-mutate-d-e-f-d-v-2-22
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}})
f(d,v*2)
#-- f-function-d-e-mutate-d-e-f-d-g-23
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}})
f(d,g)
#-- f-function-d-e-summarise-d-m-mean-e-24
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) summarise(d,m=mean({{e}}))
f(d,v)
#-- f-function-d-e-summarise-d-mean-e-f-25
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) summarise(d,mean({{e}}))
f(d,v)
#-- f-function-d-e-group-by-d-e-f-d-g-26
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) group_by(d,{{e}})
f(d,g)
#-- f-function-d-e-group-by-d-e-f-d-g-1-27
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) group_by(d,{{e}})
f(d,g>1)
#-- f-function-d-e-select-d-e-f-d-g-28
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) select(d,{{e}})
f(d,g)
#-- f-function-d-e-arrange-d-desc-e-f-d-29
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) arrange(d,desc({{e}}))
f(d,v)
#-- f-function-d-e-filter-d-e-2-f-d-v-30
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) filter(d,{{e}}>2)
f(d,v)
#-- f-function-d-e-filter-d-e-f-d-v-2-31
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) filter(d,{{e}})
f(d,v>2)
#-- f-function-d-e-count-d-e-f-d-g-32
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) count(d,{{e}})
f(d,g)
#-- f-function-d-e-g-summarise-group-by-33
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e,g) summarise(group_by(d,{{g}}),m=mean({{e}}))
f(d,v,g)
#-- f-function-d-e-k-100-mutate-d-z-e-k-34
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e){k<-100
mutate(d,z={{e}})}
k<-7
f(d,v+k)$z
#-- f-function-d-e-mutate-d-z-e-h-functi-35
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z={{e}})
h<-function(d,q){k<-3
f(d,{{q}}+k)}
h(d,v)$z
#-- f-function-d-e-mutate-d-z-e-h-functi-36
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z={{e}})
h<-function(d,q) f(d,q)
h(d,v)$z
#-- f-function-d-e-mutate-d-z-e-trycatch-37
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z={{e}})
tryCatch(f(d,nope),error=function(e) cat(conditionMessage(e),"\n"))
#-- f-function-d-e-mutate-d-z-e-trycatch-38
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z=e)
tryCatch(f(d,nope),error=function(e) cat(conditionMessage(e),"\n"))
#-- f-function-d-e-mutate-d-z-e-f-d-n-z-39
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z=e)
f(d,n())$z
#-- f-function-d-e-mutate-d-z-e-f-d-n-z-40
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z={{e}})
f(d,n())$z
#-- f-function-d-e-mutate-d-z-c-e-f-d-v-41
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z=c({{e}}))
f(d,v)$z
#-- f-function-d-e-d-mutate-z-e-1-f-d-v-42
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) d |> mutate(z=e+1)
f(d,v)$z
#-- f-function-d-e-d-mutate-z-e-1-f-d-v-43
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) d %>% mutate(z=e+1)
f(d,v)$z
#-- f-function-d-e-d-mutate-z-v-e-f-d-v-44
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) d %>% mutate(z=.$v+e)
f(d,v)$z
#-- f-function-d-e-d-mutate-z-e-1-f-d-v-45
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) d %>% mutate(z={{e}}+1)
f(d,v)$z
#-- mutate-d-z-sum-v-rev-z-46
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
mutate(d,z=sum(v %>% rev))$z
#-- mutate-d-w-v-z-w-sum-z-47
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
mutate(d,w=v,z=(w %>% sum))$z
#-- summarise-d-a-mean-v-b-a-1-48
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
summarise(d,a=mean(v),b=a+1)
#-- mutate-d-z-v-z-49
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
mutate(d,z={{v}})$z
#-- f-function-x-x-2-f-mutate-d-z-v-z-50
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(x) x*2
f(mutate(d,z=v)$z)
#-- f-function-d-mutate-d-z-v-k-k-2-f-d-51
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d) mutate(d,z=v*k)
k<-2
f(d)$z
#-- f-function-d-k-mutate-d-z-v-k-f-d-3-52
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,k) mutate(d,z=v*k)
f(d,3)$z
#-- f-function-d-cond-filter-d-cond-f-d-53
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,cond) filter(d,cond)
f(d,c(TRUE,FALSE,TRUE,FALSE))
#-- f-function-d-cond-filter-d-cond-f-d-54
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,cond) filter(d,cond)
f(d,v>50)
#-- f-function-d-col-mutate-d-z-data-col-55
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,col) mutate(d,z=.data[[col]])
f(d,"v")$z
#-- f-function-d-col-d-col-f-d-v-56
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,col) d[[col]]
f(d,"v")
#-- f-function-d-x-summarise-group-by-d-57
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,x) summarise(group_by(d,g),s=sum(v)+x)
f(d,v)
#-- f-function-d-mutate-d-f-d-v-2-58
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) mutate(d,...)
f(d,v*2)
#-- f-function-d-mutate-d-k-3-f-d-z-v-k-59
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) mutate(d,...)
k<-3
f(d,z=v*k,w=z+1)
#-- f-function-d-group-by-d-f-d-g-60
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) group_by(d,...)
f(d,g)
#-- f-function-d-group-by-d-f-d-g-1-61
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) group_by(d,...)
f(d,g>1)
#-- f-function-d-select-d-f-d-g-62
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) select(d,...)
f(d,g)
#-- f-function-d-select-d-f-d-g-63
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) select(d,...)
f(d,-g)
#-- f-function-d-select-d-f-d-q-g-64
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) select(d,...)
f(d,q=g)
#-- f-function-d-select-d-f-d-v-g-65
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) select(d,...)
f(d,v:g)
#-- f-function-d-select-d-f-d-starts-wit-66
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) select(d,...)
f(d,starts_with("g"))
#-- f-function-d-e-select-d-e-f-d-c-g-v-67
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) select(d,{{e}})
f(d,c(g,v))
#-- f-function-d-e-select-d-e-f-d-g-68
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) select(d,{{e}})
f(d,-g)
#-- f-function-d-e-select-d-e-f-d-g-69
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) select(d,-{{e}})
f(d,g)
#-- f-function-d-e-select-d-x-e-f-d-g-70
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) select(d,x={{e}})
f(d,g)
#-- f-function-d-e-select-d-v-e-f-d-g-71
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) select(d,v,{{e}})
f(d,g)
#-- f-function-d-e-select-d-e-f-d-g-72
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) select(d,{{e}})
f(d,"g")
#-- f-function-d-e-select-d-all-of-e-f-d-73
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) select(d,all_of(e))
f(d,"g")
#-- f-function-d-filter-d-f-d-v-1-g-1-74
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) filter(d,...)
f(d,v>1,g==1)
#-- f-function-d-arrange-d-f-d-desc-v-75
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) arrange(d,...)
f(d,desc(v))
#-- f-function-d-arrange-d-f-d-g-desc-v-76
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) arrange(d,...)
f(d,g,desc(v))
#-- f-function-d-e-arrange-d-e-f-d-desc-77
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) arrange(d,{{e}})
f(d,desc(v))
#-- f-function-d-summarise-d-f-d-m-mean-78
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) summarise(d,...)
f(d,m=mean(v),n=n())
#-- f-function-d-summarise-d-f-d-mean-v-79
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) summarise(d,...)
f(d,mean(v))
#-- f-function-d-count-d-f-d-g-80
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) count(d,...)
f(d,g)
#-- f-function-d-h-d-h-function-d-mutate-81
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) h(d,...)
h<-function(d,...) mutate(d,...)
f(d,v+1)
#-- f-function-d-v-5-mutate-d-q-v-f-d-z-82
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) {v<-5
mutate(d,...,q=v)}
f(d,z=v)
#-- f-function-d-e-v-5-mutate-d-z-e-f-d-83
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) {v<-5
mutate(d,z=e)}
f(d,v)$z
#-- f-function-d-e-g-e-mutate-d-z-g-f-d-84
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) {g<-e
mutate(d,z=g)}
f(d,v)$z
#-- f-function-d-e-u-e-mutate-d-z-u-f-d-85
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) {u<-e
mutate(d,z=u)}
f(d,v)$z
#-- f-function-d-e-mutate-d-z-e-2-f-d-v-86
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z={{e}}*2)
f(d,v+1)$z
#-- f-function-d-e-mutate-d-e-2-f-d-v-1-87
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}}*2)
f(d,v+1)
#-- f-function-d-e-mutate-d-e-g-f-d-v-88
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}}+g)
f(d,v)
#-- f-function-d-e-mutate-d-sum-e-1-f-d-89
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,sum({{e}},1))
f(d,v)
#-- f-function-d-e-mutate-d-z-e-f-d-5-z-90
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z={{e}})
f(d,5)$z
#-- f-function-d-e-mutate-d-e-f-d-5-91
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}})
f(d,5)
#-- f-function-d-e-mutate-d-e-f-d-a-92
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}})
f(d,"a")
#-- f-function-d-e-mutate-d-z-e-f-d-null-93
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z={{e}})
f(d,NULL)
#-- f-function-d-e-filter-group-by-d-g-e-94
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) filter(group_by(d,g),{{e}}==max({{e}}))
f(d,v)
#-- f-function-d-e-mutate-group-by-d-g-z-95
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(group_by(d,g),z=mean({{e}}))
f(d,v)
#-- f-function-d-e-mutate-d-a-e-b-a-e-f-96
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,a={{e}},b=a+{{e}})
f(d,v)
#-- f-function-d-e-mutate-d-w-v-2-z-e-f-97
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,w=v*2,z={{e}})
f(d,w)
#-- f-function-d-e-v-mutate-d-z-e-f-d-z-98
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e=v) mutate(d,z={{e}})
f(d)$z
#-- f-function-d-k-4-mutate-d-z-k-v-f-d-99
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d) {k<-4
mutate(d,z={{k}}*v)}
f(d)$z
#-- f-function-d-k-k-4-mutate-d-z-k-v-f-100
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,k) {k<-4
mutate(d,z={{k}}*v)}
f(d,v)$z
#-- f-function-d-e-mutate-d-z-e-f-d-v-z-101
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z={e})
f(d,v)$z
#-- f-function-d-e-mutate-d-z-e-v-f-d-v-102
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z={e;v})
f(d,v)$z
#-- f-function-d-e-mutate-d-z-e-f-d-v-z-103
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z=(e))
f(d,v)$z
#-- f-function-d-e-n-mutate-d-z-v-n-g-e-104
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e,n) mutate(d,z=v>n&g==e)
f(d,1,n=2)$z
#-- f-function-d-e-mutate-d-z-e-y-e-i-0-105
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z=e,y=e)
i<-0
f(d,{i<<-i+1;i})
i
#-- f-function-d-e-mutate-d-z-e-y-e-i-0-106
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z={{e}},y={{e}})
i<-0
f(d,{i<<-i+1;i})
i
#-- f-function-d-list-mutate-d-mutate-d-107
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) list(mutate(d,...),mutate(d,...))
i<-0
x<-f(d,z={i<<-i+1;i})
i
#-- f-function-d-e-d-group-by-g-summaris-108
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) d |> group_by(g) |> summarise(m=mean({{e}}),k=e)
f(d,v)
#-- f-function-x-d-mutate-d-z-v-x-mutate-109
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(x,d) mutate(d,z=v*x)
mutate(f(v,d),y=z+v)
#-- mutate-d-z-mutate-d-q-v-1-q-z-110
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
mutate(d,z=mutate(d,q=v+1)$q)$z
#-- f-function-d-e-mutate-d-z-mutate-d-q-111
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z=mutate(d,q=v+e)$q)
f(d,v)$z
#-- f-function-d-e-mutate-d-z-mutate-d-q-112
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z=mutate(d,q=v+{{e}})$q)
f(d,g)$z
#-- f-function-d-e-mutate-d-z-sapply-e-s-113
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z=sapply({{e}},sqrt))
f(d,v*v)$z
#-- f-function-d-e-mutate-d-z-sapply-e-s-114
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,z=sapply(e,sqrt))
f(d,v)$z
#-- delayedassign-p-v-1-with-d-p-115
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
delayedAssign("p",v+1)
with(d,p)
#-- delayedassign-p-v-1-with-d-p-v-116
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
delayedAssign("p",v+1)
with(d,p+v)
#-- delayedassign-p-v-1-mutate-d-z-p-v-z-117
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
delayedAssign("p",v+1)
mutate(d,z=p+v)$z
#-- v2-1-f-function-a-a-with-list-v-2-v-118
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
v2<-1
f<-function(a) a
with(list(v=2),v)
#-- with-d-map-sum-v-g-1-119
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
with(d,Map(sum,v,g))[[1]]
#-- with-d-ifelse-v-2-v-0-120
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
with(d,ifelse(v>2,v,0))
#-- with-d-mapply-sum-v-g-121
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
with(d,mapply(sum,v,g))
#-- subset-d-sapply-v-sqrt-1-122
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
subset(d,sapply(v,sqrt)>1)
#-- transform-d-z-sapply-v-sqrt-123
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
transform(d,z=sapply(v,sqrt))
#-- subset-d-v-1-select-g-124
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
subset(d,v>1,select=g)
#-- with-d-outer-v-v-1-125
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
with(d,outer(v,v,"+"))[1,]
#-- with-d-do-call-sum-list-v-126
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
with(d,do.call(sum,list(v)))
#-- with-d-try-v-2-127
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
with(d,try(v*2))
#-- with-d-reduce-sum-v-128
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
with(d,Reduce(sum,v))
#-- with-d-switch-a-a-v-129
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
with(d,switch("a",a=v))
#-- library-tidyr-f-function-d-e-drop-na-130
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
library(tidyr)
f<-function(d,e) drop_na(d,{{e}})
f(d,v)
#-- library-tidyr-f-function-d-drop-na-d-131
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
library(tidyr)
f<-function(d,...) drop_na(d,...)
f(d,v)
#-- lm-v-g-d-coefficients-132
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
lm(v~g,d)$coefficients
#-- f-function-d-fo-lm-fo-d-coefficients-133
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,fo) lm(fo,d)$coefficients
f(d,v~g)
#-- f-function-d-e-mutate-d-e-1-f-d-v-1-134
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}}+1)
f(d,v+1)
#-- f-function-d-e-mutate-d-1-e-f-d-v-1-135
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,1-{{e}})
f(d,v-1)
#-- f-function-d-e-mutate-d-e-2-f-d-v-2-136
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}}^2)
f(d,v*2)
#-- f-function-d-e-mutate-d-e-f-d-v-1-137
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,-{{e}})
f(d,v+1)
#-- f-function-d-e-mutate-d-e-1-f-d-v-1-138
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}}>1)
f(d,v+1)
#-- f-function-d-e-mutate-d-e-2-f-d-v-139
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}}*2)
f(d,-v)
#-- f-function-d-e-mutate-d-e-2-f-d-v-1-140
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}}*2)
f(d,v>1)
#-- f-function-d-e-mutate-d-e-2-f-d-v-3-141
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}}/2)
f(d,v*3)
#-- f-function-d-e-mutate-d-2-e-f-d-v-3-142
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,2/{{e}})
f(d,v*3)
#-- f-function-d-e-mutate-d-e-f-d-v-1-g-143
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,!{{e}})
f(d,v>1&g>1)
#-- f-function-d-e-mutate-d-e-2-f-d-v-1-144
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}}*2)
f(d,(v+1))
#-- f-function-d-e-mutate-d-sqrt-e-f-d-v-145
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,sqrt({{e}}))
f(d,v+1)
#-- f-function-d-a-b-mutate-d-a-b-f-d-v-146
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,a,b) mutate(d,{{a}}&{{b}})
f(d,v>1|g>1,v>2)
#-- f-function-d-select-d-f-d-g-147
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) select(d,...)
f(d,!g)
#-- f-function-d-e-select-d-e-f-d-g-148
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) select(d,!{{e}})
f(d,g)
#-- f-function-d-e-select-d-c-e-f-d-c-v-149
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) select(d,-c({{e}}))
f(d,c(v))
#-- f-function-d-select-d-f-d-v-v-150
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) select(d,...)
f(d,v,-v)
#-- f-function-d-select-d-f-d-contains-v-151
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) select(d,...)
f(d,contains("v"),everything())
#-- f-function-d-select-d-f-d-1-152
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) select(d,...)
f(d,1)
#-- f-function-d-select-d-f-d-2-1-153
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,...) select(d,...)
f(d,2:1)
#-- f-function-d-e-mutate-d-1-e-f-d-v-1-154
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,1+{{e}})
f(d,v+1)
#-- f-function-d-e-mutate-d-1-e-f-d-v-1-155
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,1-{{e}})
f(d,v*1)
#-- f-function-d-e-mutate-d-e-f-d-v-2-156
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,-{{e}})
f(d,v*2)
#-- f-function-d-e-mutate-d-e-f-d-v-2-157
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,-{{e}})
f(d,v/2)
#-- f-function-d-e-mutate-d-e-f-d-v-2-158
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,-{{e}})
f(d,v%%2)
#-- f-function-d-e-mutate-d-e-f-d-v-2-159
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,-{{e}})
f(d,v^2)
#-- f-function-d-e-mutate-d-e-f-d-v-2-160
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,-{{e}})
f(d,v>2)
#-- f-function-d-e-mutate-d-e-2-f-d-v-3-161
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}}/2)
f(d,v/3)
#-- f-function-d-e-mutate-d-e-f-d-v-1-162
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,!{{e}})
f(d,v>1)
#-- f-function-d-e-mutate-d-e-f-d-v-1-163
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,!{{e}})
f(d,v+1)
#-- f-function-d-e-mutate-d-e-2-f-d-v-2-164
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}}^2)
f(d,v^2)
#-- f-function-d-e-mutate-d-2-e-f-d-v-2-165
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,2^{{e}})
f(d,v^2)
#-- f-function-d-e-mutate-d-e-2-f-d-v-3-166
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}}%%2)
f(d,v%%3)
#-- f-function-d-e-mutate-d-2-e-f-d-v-3-167
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,2%%{{e}})
f(d,v%%3)
#-- f-function-d-e-mutate-d-e-true-f-d-v-168
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}}&TRUE)
f(d,v>1&g>1)
#-- f-function-d-e-mutate-d-true-e-f-d-v-169
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,TRUE&{{e}})
f(d,v>1&g>1)
#-- f-function-d-e-mutate-d-e-2-f-d-v-170
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}}^2)
f(d,-v)
#-- f-function-d-e-mutate-d-2-e-f-d-v-171
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,2^{{e}})
f(d,-v)
#-- f-function-d-e-mutate-d-e-2-f-d-v-172
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}}+2)
f(d,!v)
#-- f-function-d-e-mutate-d-2-e-f-d-v-173
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,2+{{e}})
f(d,-v)
#-- f-function-d-e-mutate-d-e-1-f-d-v-2-174
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}}==1)
f(d,v>2)
#-- f-function-d-e-mutate-d-e-true-f-d-v-175
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}}&TRUE)
f(d,!v)
#-- f-function-d-e-mutate-d-1-e-f-d-v-2-176
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,1<{{e}})
f(d,v>2)
#-- f-function-d-e-mutate-d-e-f-d-v-177
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,-{{e}})
f(d,-v)
#-- f-function-d-e-mutate-d-e-in-1-2-f-d-178
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,{{e}}%in%1:2)
f(d,v+1)
#-- f-function-d-e-mutate-d-true-e-f-d-v-179
library(dplyr, warn.conflicts = FALSE)
v <- 100; d <- data.frame(v = 1:4, g = c(1, 1, 2, 2))
f<-function(d,e) mutate(d,TRUE&!{{e}})
f(d,v>1)
#-- each-group-1
library(dplyr, warn.conflicts = FALSE); d <- data.frame(g=c("a","a","b"), v=c(1,2,30)); f <- function(d, x) summarise(group_by(d, g), s = sum({{ x }})); f(d, v); f(d, v * 2)
#-- each-group-2
library(dplyr, warn.conflicts = FALSE); d <- data.frame(g=c("a","a","b"), v=c(1,2,30)); f <- function(d, x) mutate(group_by(d, g), s = {{ x }} - mean({{ x }})); f(d, v); f(d, v + 1)
#-- each-group-3
library(dplyr, warn.conflicts = FALSE); d <- data.frame(g=c("a","a","b"), v=c(1,2,30)); f <- function(d, ...) summarise(group_by(d, g), ...); f(d, s = sum(v * 2))
#-- each-group-4
library(dplyr, warn.conflicts = FALSE); d <- data.frame(g=c("a","a","b"), v=c(1,2,30)); f <- function(d, ...) mutate(d, ...); h <- function(d, x) f(d, z = {{ x }} * 2); h(d, v); h(d, v + 1)
#-- each-group-5
library(dplyr, warn.conflicts = FALSE); d <- data.frame(g=c("a","a","b"), v=c(1,2,30)); f <- function(d, x) arrange(d, desc({{ x }})); f(d, v); f(d, -v)
#-- each-group-6
library(dplyr, warn.conflicts = FALSE); d <- data.frame(g=c("a","a","b"), v=c(1,2,30)); f <- function(d, x) mutate(d, {{ x }}, {{ x }} + 1); f(d, v * 2)
#-- each-group-7
library(dplyr, warn.conflicts = FALSE); d <- data.frame(g=c("a","a","b"), v=c(1,2,30)); f <- function(x) tibble(a = {{ x }}); f(3)
#-- each-group-8
library(dplyr, warn.conflicts = FALSE); d <- data.frame(g=c("a","a","b"), v=c(1,2,30)); n <- 5; f <- function(d, x) { n <- 7; mutate(d, z = {{ x }} + n) }; f(d, v * n)
#-- each-group-9
library(dplyr, warn.conflicts = FALSE); d <- data.frame(g=c("a","a","b"), v=c(1,2,30)); f <- function(d, ...) mutate(d, z = sum(...)); v <- 100; f(d, v)
#-- each-group-10
library(dplyr, warn.conflicts = FALSE); d <- group_by(data.frame(g=c("a","a","b"), v=c(1,2,30)), g); f <- function(d, x) summarise(d, m = max({{ x }}), k = sum({{ x }} > 2), n = n()); f(d, v * 2)
#-- each-group-11
library(dplyr, warn.conflicts = FALSE); d <- group_by(data.frame(g=c("a","a","b"), v=c(1,2,30)), g); f <- function(d, x) filter(d, {{ x }} == max({{ x }})); f(d, v * 2)
#-- each-group-12
library(dplyr, warn.conflicts = FALSE); d <- group_by(data.frame(g=c("a","a","b"), v=c(1,2,30)), g); f <- function(d, ...) filter(d, ...); f(d, v == max(v))
#-- each-group-13
library(dplyr, warn.conflicts = FALSE); d <- group_by(data.frame(g=c("a","a","b"), v=c(1,2,30)), g); f <- function(d, ...) mutate(d, ...); f(d, z = v / sum(v))
#-- each-group-14
library(dplyr, warn.conflicts = FALSE); d <- group_by(data.frame(g=c("a","a","b"), v=c(1,2,30)), g); f <- function(d, x) mutate(d, a = mean({{ x }}), b = a + {{ x }}); f(d, v + 1)
#-- each-group-15
library(dplyr, warn.conflicts = FALSE); d <- group_by(data.frame(g=c("a","a","b"), v=c(1,2,30)), g); f <- function(d, x) mutate(d, v = 0, b = {{ x }}); f(d, v + 1)
#-- each-group-16
library(dplyr, warn.conflicts = FALSE); d <- data.frame(g=c("a","a","b"), v=c(1,2,30)); f <- function(d, x) mutate(d, v = 0, b = {{ x }}, v = 5, c = {{ x }}); f(d, v + 1)
#-- each-group-17
library(dplyr, warn.conflicts = FALSE); d <- group_by(data.frame(g=c("a","a","b"), v=c(1,2,30)), g); h <- function(d, y) f(d, {{ y }} + 1); f <- function(d, x) summarise(d, s = sum({{ x }})); h(d, v * 2)
#-- each-group-18
library(dplyr, warn.conflicts = FALSE); d <- group_by(data.frame(g=c("a","a","b"), v=c(1,2,30)), g); h <- function(d, ...) f(d, ...); f <- function(d, ...) summarise(d, ...); h(d, s = sum(v), t = mean(v * 2))
#-- each-group-19
library(dplyr, warn.conflicts = FALSE); d <- group_by(data.frame(g=c("a","a","b"), v=c(1,2,30)), g); f <- function(d, e) summarise(d, s = sum(v) + e); f(d, {cat("once\n"); 1})
#-- each-group-20
library(dplyr, warn.conflicts = FALSE); d <- group_by(data.frame(g=c("a","a","b"), v=c(1,2,30)), g); f <- function(d, x) summarise(d, s = if (n() > 1) mean({{ x }}) else {{ x }}); f(d, v)
#-- each-group-21
library(dplyr, warn.conflicts = FALSE); d <- group_by(data.frame(g=c("a","a","b"), v=c(1,2,30)), g); f <- function(d, x) summarise(d, s = paste({{ x }}, collapse = "-")); f(d, v * 2)
#-- each-group-22
library(dplyr, warn.conflicts = FALSE); d <- group_by(data.frame(g=c("a","a","b"), v=c(1,2,30)), g); f <- function(d, x) summarise(d, s = sum(ifelse({{ x }} > 1, {{ x }}, 0))); f(d, v)
#-- each-group-23
library(dplyr, warn.conflicts = FALSE); d <- group_by(data.frame(g=c("a","a","b"), v=c(1,2,30)), g); f <- function(d, x) summarise(d, s = sum(sapply({{ x }}, sqrt))); f(d, v * 1)
#-- each-group-24
library(dplyr, warn.conflicts = FALSE); d <- group_by(data.frame(g=c("a","a","b"), v=c(1,2,30)), g); f <- function(d, ...) summarise(d, s = sum(...)); v <- 100; f(d, v, 1)
#-- used-argument-1
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); v <- 100; f <- function(d, x) { x; mutate(d, z = {{ x }}) }; f(d, v)
#-- used-argument-2
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); v <- 100; f <- function(d, x) { x; mutate(d, z = {{ x }}) }; f(d, v * 2)
#-- used-argument-3
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); v <- 100; f <- function(d, x) { x; mutate(d, {{ x }}) }; f(d, v * 2)
#-- used-argument-4
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); f <- function(d, x) select(d, {{ x }}); f(d, v); f(d, -v); f(d, c(g, v)); f(d, v:g)
#-- used-argument-5
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); f <- function(d, ...) select(d, ...); f(d, g, v); h <- function(d, x) f(d, {{ x }}); h(d, g)
#-- used-argument-6
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); f <- function(d, by, x) summarise(group_by(d, {{ by }}), s = sum({{ x }})); f(d, g, v * 2); f(d, g == "a", v)
#-- used-argument-7
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); f <- function(d, by) count(d, {{ by }}); f(d, g); f(d, v > 1)
#-- used-argument-8
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); f <- function(d, x) filter(d, {{ x }} > 1); f(d, v); f(d, .data$v); nm <- "v"; f(d, .data[[nm]])
#-- used-argument-9
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); f <- function(d, n) mutate(d, z = .data[[n]] * 2); f(d, "v")
#-- used-argument-10
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); f <- function(d, x) mutate(d, z = {{ x }}); tryCatch(f(d, nope), error = function(e) cat(conditionMessage(e), "\n"))
#-- used-argument-11
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); f <- function(d, x) mutate(d, {{ x }} * 2, -{{ x }}, ({{ x }})^2, {{ x }}^2); f(d, v + 1)
#-- used-argument-12
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); f <- function(d, x) arrange(d, desc({{ x }})); f(d, v); f(d, g)
#-- used-argument-13
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); k <- 3; f <- function(d, x) mutate(d, z = {{ x }}); (function() { k <- 5; f(d, v * k) })()
#-- used-argument-14
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); f <- function(d, x = v) mutate(d, z = {{ x }}); f(d)
#-- used-argument-15
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); x <- c(7, 8); mutate(d, z = {{ x }})
#-- used-argument-16
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); f <- function(d, x) d %>% filter({{ x }} > 0) %>% mutate(w = {{ x }} + nrow(.)); f(d, v)
#-- used-argument-17
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); f <- function(d, ...) mutate(d, z = ..1 + v); v <- 100; f(d, v)
#-- used-argument-18
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); f <- function(d, x) mutate(d, z = {{ x }}); lapply(1:2, function(i) f(d, v * i)$z)
#-- used-argument-19
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); v <- 100; f <- function(d, x) { a <- mutate(d, z = x); mutate(a, w = {{ x }}) }; f(d, v)
#-- used-argument-20
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); v <- 100; f <- function(d, x) { a <- mutate(d, z = {{ x }}); mutate(a, w = {{ x }} + x) }; f(d, v)
#-- used-argument-21
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); f <- function(d, x) { if (is.numeric(x)) mutate(d, {{ x }} + 1) else 0 }; f(d, 5)
#-- used-argument-22
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); f <- function(d, x) { stopifnot(!missing(x)); mutate(d, {{ x }}) }; f(d, v * 2)
#-- used-argument-23
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); h <- function(d, y) { y; f(d, {{ y }}) }; f <- function(d, x) mutate(d, z = {{ x }}); v <- 9; h(d, v)
#-- used-argument-24
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, g = c("a", "b")); h <- function(d, y) { y; f(d, y) }; f <- function(d, x) mutate(d, z = {{ x }}); v <- 9; h(d, v)
#-- used-argument-25
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v = 1:2, y = c(5, 6)); h <- function(d, y) f(d, y); f <- function(d, x) mutate(d, z = {{ x }}); h(d, v)
