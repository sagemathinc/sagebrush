# Rill corpus: code a function hands to dplyr's verbs, with the place where it was written (dplyr 1.2.1, tidyr 1.3.2,
# tibble 3.3.1): {{ x }}, `...` and ..1 see the columns of the verb that takes them, then their own caller's variables; any
# other use of an argument is its value.  First the findings of the review of #22906, then the cases on both sides of
# each boundary.
#-- finding-1-dots-already-evaluated
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:2); v <- 100
f <- function(...) { list(...); mutate(d, ...) }; f(z = v)$z
#-- finding-2-dot-one-in-filter
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:2); v <- 100
f <- function(...) filter(d, ..1); f(v > 1)$v
#-- finding-3-dots-in-tibble
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:2); v <- 100
f <- function(...) tibble(v = 1:2, ...); f(z = v)$z
#-- finding-4-with-and-transform-through-lapply
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:2); v <- 100
lapply(list(d), with, v + 1)[[1]]
lapply(list(d), transform, z = v + 1)[[1]]$z
#-- finding-5-column-taken-twice-is-no-group
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g = 1:2, g.1 = 3), g.1); group_vars(x[c("g", "g")]); names(x[c("g", "g")])
#-- finding-6-embraced-operand-in-parentheses
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:2); v <- 100
f <- function(x) mutate(d, v + 1[1], {{ x }}[1]); f(v + 1)[[2]]; names(f(v + 1))
#-- finding-7-embraced-pronoun-index-is-the-callers
library(dplyr, warn.conflicts = FALSE)
a <- data.frame(p = 5, q = 7, col = "q"); col <- "p"
f <- function(x) mutate(a, z = {{ x }}); f(.data[[col]])$z
#-- finding-8-embraced-selection-helper-in-select
library(dplyr, warn.conflicts = FALSE)
a <- data.frame(p = 0, a = 1, b = 2); p <- "a"
f <- function(x) { p <- "b"; select(a, {{ x }}) }; names(f(starts_with(p)))
#-- finding-9-embraced-selection-helper-in-drop-na
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
a <- data.frame(p = 1:2, a = c(1, NA), b = c(NA, 2)); p <- "a"
f <- function(x) { p <- "b"; drop_na(a, {{ x }}) }; f(starts_with(p))$p
#-- finding-10-embraced-after-its-column-is-removed
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:2); v <- 100
f <- function(x) { v <- 200; mutate(d, v = NULL, z = {{ x }} + 1) }; f(v)$z
#-- finding-11-embraced-group-is-a-column
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:2); v <- 100
k <- 5; f <- function(x) group_by(d, {{ x }}); group_vars(f(v))
tryCatch(f(k), error = function(e) cat(conditionMessage(e), "\n"))
#-- finding-12-embraced-names
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:2); v <- 100
f <- function(x) mutate(d, {{ x }}); names(f(.data$v)); names(f({ v + 1 }))
f <- function(x) { x; mutate(d, {{ x }}) }; names(f(1:2)); names(f(c(7, 8)))
#-- finding-13-embraced-in-a-nested-verb
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:2); v <- 100
f <- function(x) mutate(d, z = mutate(data.frame(q = 3:4), w = {{ x }})$w); f(v)$z
#-- finding-14-desc-through-dots
library(dplyr, warn.conflicts = FALSE)
a <- data.frame(v = c("a", "c", "b")); f <- function(...) arrange(a, ...); f(desc(v))$v
f <- function(x) arrange(a, {{ x }}); f(desc(v))$v
#-- finding-15-embraced-null-and-missing
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:2); v <- 100
f <- function(x) { x; mutate(d, v = {{ x }}) }; names(f(NULL))
f <- function(x) select(d, {{ x }}); names(f())
#-- finding-16-mutate-of-a-grouping-variable
library(dplyr, warn.conflicts = FALSE)
a <- group_by(tibble(g = 1:2, v = 3:4), g); f <- function(x) mutate(a, {{ x }}); f(g)$v; f(g)
mutate(a, g = 5)
#-- where-code-is-read-1
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2); v <- 100
f <- function(x) mutate(d,z={{x}}); f(v)$z
f <- function(x){x; mutate(d,z={{x}})}; f(v)$z
f <- function(x=v) mutate(d,z={{x}}); f()$z
f <- function(x) mutate(d,{{x}}); f()
f <- function(x) {x <- v; mutate(d,{{x}})}; f(3)
f <- function() {y <- 7; mutate(d,z={{y}})}; f()
f <- function() {y <- 7; mutate(d,{{y}})}; f()
f <- function() {y <- 7:8; mutate(d,{{y}})}; f()
f <- function(x) {g <- function() mutate(d,z={{x}}); g()}; f(v)
f <- function(x) {v <- 5; g <- function(y) mutate(d,z={{y}}); g(x)}; f(v)
#-- where-code-is-read-2
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2); v <- 100
f <- function(x) {v <- 5; g <- function(y) mutate(d,z={{y}}); g({{x}})}; f(v)
f <- function(x) {v <- 5; g <- function(...) mutate(d,...); g({{x}})}; f(v)
f <- function(x) {v <- 5; g <- function(...) mutate(d,...); g(x)}; f(v)
f <- function(x) {v <- 5; g <- function(...) mutate(d,...); g(z={{x}}+v)}; f(v)
f <- function(...) mutate(d,z=..1); f(v)$z
f <- function(...) mutate(d,z=..1+1); f(v)$z
f <- function(...) mutate(d,z={{..1}}); f(v)$z
f <- function(...) mutate(d,...); f(z=v)$z
f <- function(...) {list(...); mutate(d,...)}; f(v)
f <- function(...) {list(...); mutate(d,...)}; f(1:2+0L)
#-- where-code-is-read-3
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2); v <- 100
f <- function(x) mutate(d,z=mutate(data.frame(q=3:4),w={{x}})$w); f(v)$z
f <- function(...) mutate(d,z=mutate(data.frame(q=3:4),...)$w); f(w=v)$z
f <- function(x) mutate(d,z=mutate(data.frame(q=3:4),w={{x}}+v)$w); f(v)$z
f <- function(x) mutate(d,z=mutate(data.frame(q=3:4),w={{x}})$w); f(q)$z
f <- function(x) mutate(d,z=mutate(data.frame(q=3:4),w=v)$w); f(q)$z
f <- function(x) mutate(d,z=mean({{x}})); f(v)$z
f <- function(x) mutate(d,z=ifelse({{x}}>1,{{x}},0)); f(v)$z
f <- function(x) mutate(d,z={v <- 50; {{x}}}); f(v)$z
f <- function(x) mutate(d,z={{{x}}; k}); f({k <- 50})$z
f <- function(x) mutate(d,z={{x}}+v,v=0,u={{x}}); f(v)
#-- where-code-is-read-4
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2); v <- 100
f <- function(x) summarise(d,s=sum({{x}}),{{x}}); f(max(v))
f <- function(x) tibble(v=1:2,z={{x}}); f(v)$z
f <- function(x) tibble(v=1:2,{{x}}); names(f(v+1))
lapply(list(d),with,v+1)[[1]]
lapply(list(d),transform,z=v+1)[[1]]$z
f <- function(x) lapply(list(d),mutate,z={{x}})[[1]]; f(v)
f <- function(x) do.call(mutate,list(d,z=x)); f(v)
do.call(with,list(d,quote(v+1)))
do.call(transform,list(d,z=quote(v+1)))
Map(with,list(d),v+1)
#-- where-code-is-read-5
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2); v <- 100
Map(transform,list(d),z=v+1)
mapply(function(a,b) a,1,v)
f <- function(...) filter(d,..1); f(v>1)$v
#-- selections-1
library(dplyr, warn.conflicts = FALSE)
a <- data.frame(p=0,a=1,b=2); p <- "a"
f <- function(x){p <- "b"; select(a,{{x}})}; names(f(starts_with(p)))
f <- function(...){p <- "b"; select(a,...)}; names(f(starts_with(p)))
f <- function(...){p <- "b"; select(a,..1)}; names(f(starts_with(p)))
f <- function(x) select(a,{{x}}); names(f(-p))
f <- function(x) select(a,b,{{x}}); names(f(-b))
f <- function(x) select(a,b,p,{{x}}); names(f(-b))
f <- function(...) select(a,b,p,...); names(f(-b))
f <- function(x) select(a,b,p,-{{x}}); names(f(b))
f <- function(x) select(a,-{{x}}); names(f(b))
f <- function(x) select(a,-{{x}}); names(f(c(a,b)))
#-- selections-2
library(dplyr, warn.conflicts = FALSE)
a <- data.frame(p=0,a=1,b=2); p <- "a"
f <- function(x) select(a,-{{x}}); names(f(-b))
f <- function(x) select(a,c({{x}},p)); names(f(b))
f <- function(x) select(a,c(p,b,{{x}})); names(f(-b))
f <- function(x) select(a,c({{x}},p)); names(f(-p))
f <- function(x,y) select(a,{{x}}:{{y}}); names(f(p,a))
f <- function(x) select(a,!{{x}}); names(f(p))
f <- function(x) select(a,new={{x}}); names(f(p))
tryCatch({ f <- function(x) select(a,{{x}}); names(f(new=p)) }, error = function(e) cat(conditionMessage(e), "\n"))
f <- function(...) select(a,...); names(f(new=p))
f <- function(x) select(a,{{x}}); names(f())
#-- selections-3
library(dplyr, warn.conflicts = FALSE)
a <- data.frame(p=0,a=1,b=2); p <- "a"
f <- function(x) select(a,b,{{x}}); names(f())
f <- function(x) select(a,c(b,{{x}})); names(f())
f <- function(x) select(a,{{x}}); names(f("b"))
f <- function(x) select(a,{{x}}); names(f(2))
f <- function(x) {x; select(a,{{x}})}; names(f("b"))
f <- function(x) {x; select(a,{{x}})}; names(f(p))
f <- function(x) {x; select(a,{{x}})}; names(f(NULL))
f <- function(x) select(a,{{x}}); names(f(NULL))
f <- function(x) select(a,{{x}}); names(f(c()))
f <- function(x) select(a,starts_with({{x}})); names(f(p))
#-- selections-4
library(dplyr, warn.conflicts = FALSE)
a <- data.frame(p=0,a=1,b=2); p <- "a"
f <- function(x) select(a,starts_with(x)); names(f(p))
f <- function(x) select(a,all_of({{x}})); names(f(p))
f <- function(x) select(a,all_of(x)); names(f(p))
f <- function(x) {p <- "b"; select(a,all_of({{x}}))}; names(f(p))
f <- function(x) {p <- "b"; select(a,{{x}})}; names(f(all_of(p)))
f <- function(x) {p <- "b"; select(a,{{x}})}; names(f(any_of(c(p,"zz"))))
tryCatch({ names(select(a,zz)) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) select(a,{{x}}); names(f(zz)) }, error = function(e) cat(conditionMessage(e), "\n"))
f <- function(x) select(a,{{x}}); names(f(everything()))
f <- function(x) select(a,{{x}}); k <- 1; names(f(last_col(k)))
a <- data.frame(p=0,a=1,b=2); p <- "a"
#-- selections-5
library(dplyr, warn.conflicts = FALSE)
a <- data.frame(p=0,a=1,b=2); p <- "a"
f <- function(x) select(a,({{x}})); names(f(p))
f <- function(x) select(a,{{x}}&!b); names(f(everything()))
#-- drop-na-selections-1
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
a <- data.frame(p=1:2,a=c(1,NA),b=c(NA,2)); p <- "a"
f <- function(x){p <- "b"; drop_na(a,{{x}})}; f(starts_with(p))$p
f <- function(...){p <- "b"; drop_na(a,...)}; f(starts_with(p))$p
f <- function(x) drop_na(a,{{x}}); f(b)$p
f <- function(x) drop_na(a,{{x}}); f()$p
f <- function(x) drop_na(a,{{x}}); f(NULL)$p
f <- function(x) {x; drop_na(a,{{x}})}; f("b")$p
f <- function(x) drop_na(a,{{x}}); f(-b)$p
drop_na(a,NULL)$p
drop_na(a,c())$p
#-- groups-and-counts-1
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2); v <- 100; k <- 5
tryCatch({ f <- function(x) group_by(d,{{x}}); group_vars(f(k)) }, error = function(e) cat(conditionMessage(e), "\n"))
f <- function(x) group_by(d,{{x}}); group_vars(f(v))
f <- function(x) group_by(d,{{x}}); group_vars(f(v+k))
f <- function(x) group_by(d,{{x}}); group_vars(f())
f <- function(x) group_by(d,{{x}}); group_vars(f(NULL))
f <- function(x) group_by(d,z={{x}}); f(k)
f <- function(x) group_by(d,z={{x}}); f(v)
f <- function(x) {x; group_by(d,{{x}})}; f(k)
f <- function(x) {x; group_by(d,{{x}})}; f(v)
f <- function(x) group_by(d,{{x}}+1); f(v)
#-- groups-and-counts-2
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2); v <- 100; k <- 5
f <- function(x) group_by(d,{{x}}); f(.data$v)
f <- function(x) {k <- 7; group_by(d,{{x}})}; f(v+k)
f <- function(...) {list(...); group_by(d,...)}; f(k)
tryCatch({ f <- function(...) group_by(d,...); f(k) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(...) group_by(d,..1); f(k) }, error = function(e) cat(conditionMessage(e), "\n"))
f <- function(...) group_by(d,...); f(k+v)
tryCatch({ f <- function(x) group_by(d,x); f(v) }, error = function(e) cat(conditionMessage(e), "\n"))
f <- function(x) count(d,{{x}}); f(v)
f <- function(x) count(d,{{x}}); f(k+v)
f <- function(x) count(d,z={{x}}); f(k+v)
#-- groups-and-counts-3
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2); v <- 100; k <- 5
f <- function(x) {x; count(d,{{x}})}; f(v)
f <- function(x) count(d,{{x}}); f()
f <- function(x) count(d,v,sort={{x}}); f(TRUE)
f <- function(x) count(d,v,name={{x}}); f("w")
f <- function(x) group_by(group_by(d,v),{{x}},.add=TRUE); group_vars(f(v+1))
#-- sort-keys-1
library(dplyr, warn.conflicts = FALSE)
a <- data.frame(v=c("a","c","b")); w <- 3:1
f <- function(...) arrange(a,...); f(desc(v))$v
f <- function(x) arrange(a,{{x}}); f(desc(v))$v
f <- function(x) arrange(a,desc({{x}})); f(v)$v
f <- function(x) arrange(a,{{x}}); f(v)$v
f <- function(x) arrange(a,{{x}}); f(w)$v
f <- function(x) arrange(a,desc({{x}})); f(w)$v
f <- function(x) arrange(a,desc({{x}})); f(desc(w))$v
f <- function(x) arrange(a,{{x}}); f()$v
f <- function(x) arrange(a,x); f(desc(w))$v
f <- function(x) {x; arrange(a,{{x}})}; f(w)$v
#-- sort-keys-2
library(dplyr, warn.conflicts = FALSE)
a <- data.frame(v=c("a","c","b")); w <- 3:1
f <- function(x) arrange(a,-{{x}}); f(w)$v
#-- grouped-verbs-1
library(dplyr, warn.conflicts = FALSE)
a <- group_by(tibble(g=1:2,v=3:4),g); g <- 7
f <- function(x) mutate(a,{{x}}); f(g)$v
f <- function(x) mutate(a,{{x}}); f(g)
f <- function(x) mutate(a,g={{x}}); f(g)
f <- function(x) mutate(a,g={{x}}); f(g+1)
mutate(a,g=5)
mutate(a,g)
mutate(a,g=g)
mutate(a,g=v)
f <- function(x) {x; mutate(a,g={{x}})}; f(g)
f <- function(...) mutate(a,...); f(g=g*2)
#-- grouped-verbs-2
library(dplyr, warn.conflicts = FALSE)
a <- group_by(tibble(g=1:2,v=3:4),g); g <- 7
f <- function(x) mutate(ungroup(a),{{x}}); f(g)
f <- function(x) summarise(a,{{x}}); f(g)
f <- function(x) summarise(a,s={{x}}); f(v)
f <- function(x) summarise(a,s={{x}}*2); f(sum(v))
f <- function(x) filter(a,{{x}}); f(v==max(v))
f <- function(x) filter(a,v>{{x}}); f(3)
f <- function(x) filter(a,{{x}}); f()
f <- function(x) summarise(a,{{x}}); f()
f <- function(x) {x; filter(a,{{x}})}; f(TRUE)
f <- function(x) summarise(a,n={{x}}); f(n())
#-- labels-errors-and-nesting-1
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2); v <- 100
tryCatch({ f <- function(x) mutate(d,z={{{x}}}); f(v) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z={{x+1}}); f(v) }, error = function(e) cat(conditionMessage(e), "\n"))
f <- function(x) mutate(d,{{x}}[1]); f(v+1)
f <- function(x) mutate(d,{{x}}[1]); f(v)
f <- function(x) mutate(d,{{x}}[1]); f(c(v))
f <- function(x) mutate(d,{{x}}[1]); f(-v)
f <- function(x) mutate(d,{{x}}[[1]]); f(v*2)
f <- function(x) mutate(d,{{x}}[1]); f(v[1:2])
f <- function(x) mutate(d,{{x}}[1]); f((v+1))
f <- function(x) mutate(d,{{x}}[1]); f({v+1})
#-- labels-errors-and-nesting-2
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2); v <- 100
f <- function(x) mutate(d,{{x}}*2); f({v+1})
f <- function(x) mutate(d,{{x}}); f({v+1})
f <- function(x) mutate(d,{{x}}); f(list(9)[[1]])
f <- function(x) {x; mutate(d,{{x}}+1)}; f(1:2+0L)
f <- function(x) {x; mutate(d,{{x}}+1)}; f(v)
f <- function(x) {x; mutate(d,{{x}}^2)}; f(-3)
f <- function(x) mutate(d,{{x}}^2); f(-3)
f <- function(x) {x; mutate(d,{{x}}[1])}; f(c(7,8))
f <- function(x) {x; mutate(d,sum({{x}}))}; f(c(7,8))
f <- function(x) {x; mutate(d,{{x}})}; f(c(7,8))
#-- labels-errors-and-nesting-3
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2); v <- 100
f <- function(x) {x; mutate(d,{{x}})}; f("a")
f <- function(x) {x; mutate(d,{{x}})}; f(NULL)
f <- function(x) {x; mutate(d,{{x}})}; f(factor(c("a","b")))
f <- function(x) {x; mutate(d,z={{x}})}; f(c(a=1,b=2))
f <- function(x) mutate(d,{{x}}); f(.data$v)
f <- function(x) mutate(d,{{x}}+1); f(.data$v)
f <- function(x) mutate(d,{{x}}); k <- "v"; f(.data[[k]])
d <- data.frame(v=1:2); v <- 100
f <- function(x) mutate(d,{{x}}+1); k <- "v"; f(.data[[k]])
d <- data.frame(v=1:2); v <- 100
f <- function(x) {k <- "zz"; mutate(d,{{x}}+1)}; k <- "v"; f(.data[[k]])
d <- data.frame(v=1:2); v <- 100
f <- function(x) mutate(d,.data[[{{x}}]]); f("v")
#-- labels-errors-and-nesting-4
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2); v <- 100
f <- function(x) mutate(d,z=.data[[x]]); f("v")
f <- function(g) mutate(d,z={{g}}(v)); f(sum)
f <- function(g) mutate(d,{{g}}(v)); f(sum)
tryCatch({ f <- function(x) mutate(d,{{x}}+"a"); f(v) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z={{x}}+"a"); f(v+1) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z={{x}}); f(v+"a") }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z={{x}}); f(stop("no")) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z={{x}}); f(log("a")) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z=log({{x}})); f("a") }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z={{x}}); f(nope) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- labels-errors-and-nesting-5
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2); v <- 100
tryCatch({ f <- function(x) mutate(d,z={{x}}); f(.data$nope) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z={{x}}[[5]]); f(v) }, error = function(e) cat(conditionMessage(e), "\n"))
f <- function(x) mutate(d,pmax({{x}},0)); f(v)
f <- function(x) mutate(d,!{{x}}); f(v>1)
f <- function(x) mutate(d,!{{x}}); f(v)
f <- function(x) mutate(d,-{{x}}); f(v+1)
f <- function(x) mutate(d,-{{x}}); f(-v)
f <- function(x) mutate(d,-{{x}}); f(v^2)
f <- function(x) mutate(d,{{x}}%%2); f(v*2)
f <- function(x) mutate(d,{{x}}^{{x}}); f(v*1)
#-- labels-errors-and-nesting-6
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2); v <- 100
f <- function(x) mutate(d,{{x}}:2); f(v[1]+0)
f <- function(x) mutate(d,1-{{x}}); f(v-1)
f <- function(x) mutate(d,{{x}}-1); f(v-1)
f <- function(x) mutate(d,{{x}}>1); f(v>1)
f <- function(x) mutate(d,{{x}}$a); f(list(a=v))
tryCatch({ f <- function(x) mutate(d,{{x}}$a); f(list(a=v)+1) }, error = function(e) cat(conditionMessage(e), "\n"))
f <- function(x) d %>% mutate(z={{x}}+nrow(.)); f(v)
f <- function(x) d %>% mutate(z={{x}}) %>% filter({{x}}>1); f(v)
f <- function(x) d |> mutate(z={{x}}) |> summarise({{x}},n()); f(max(v))
d %>% mutate(z={{v}})
#-- labels-errors-and-nesting-7
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2); v <- 100
mutate(d,z={{v}})
mutate(d,z={{pi}})
with(list(y=8),mutate(d,z={{y}}))
with(list(y=8),mutate(d,z=y))
f <- function(x) mutate(d,vs=ncol(select(data.frame(ab=1,cd=2,ac=3),starts_with({{x}})))); f("a")
f <- function(x) mutate(d,vs=ncol(select(data.frame(ab=1,cd=2,ac=3),starts_with({{x}})))); v <- "a"; f(v)
d <- data.frame(v=1:2); v <- 100
f <- function(x) mutate(d,vs=ncol(select(data.frame(ab=1,cd=2,ac=3),{{x}}))); v <- "a"; f(starts_with(v))
d <- data.frame(v=1:2); v <- 100
f <- function(x) mutate(d,vs=nrow(count(data.frame(k=1:3),{{x}}))); f(k)
f <- function(x) mutate(d,vs=nrow(filter(data.frame(k=1:3),k>{{x}}))); v <- 1; f(v)
d <- data.frame(v=1:2); v <- 100
f <- function(x) mutate(d,s=sum(summarise(data.frame(k=1:3),q=sum({{x}}))$q)); v <- 1; f(v+k)
d <- data.frame(v=1:2); v <- 100
#-- labels-errors-and-nesting-8
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2); v <- 100
f <- function(x) mutate(d,s=nrow(filter(data.frame(k=1:3),{{x}}))); v <- 1; f(k>v)
d <- data.frame(v=1:2); v <- 100
f <- function(x) mutate(d,s=tibble(v=5:6,q={{x}})$q); f(v)
f <- function(x) tibble(q=mutate(d,s={{x}})$s); f(v)
f <- function(x) tibble(v=5:6,q=mutate(data.frame(k=1:2),s=v)$s); f(v)
f <- function(...) mutate(d,s=..1); f(z=v)
f <- function(...) mutate(d,..1); f(z=v)
f <- function(...) mutate(d,...,u=z); f(z=v+1)
f <- function(a,...) {g <- function(...) summarise(...); g(a,...)}; f(d,s=sum(v))
f <- function(x) mutate(d,{{x}},{{x}}); f(v+1)
f <- function(x,y=x) mutate(d,z={{y}}); f(v)
#-- labels-errors-and-nesting-9
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2); v <- 100
f <- function(x,y={{x}}) mutate(d,z={{y}}); f(v)
f <- function(x) filter(d,{{x}}); f(TRUE)
f <- function(x) filter(d,{{x}}==2L); f(v)
f <- function(x) local({v <- 7; mutate(d,z={{x}})}); f(v)
f <- function(x) local({v <- 7; mutate(d,z=x)}); f(v)
f <- function(x) sapply(1:2,function(i) mutate(d,z={{x}}*i)$z); f(v)
f <- function(x) lapply(list(x),function(q) mutate(d,z={{q}})$z); f(v)
f <- function(x,...) UseMethod("f"); f.default <- function(x,y,...) mutate(x,z={{y}}); f(d,v)
d <- data.frame(v=1:2); v <- 100
f <- function(x) if (missing(x)) 0 else mutate(d,z={{x}}); f(v)
f <- function(x) tryCatch(mutate(d,z={{x}}),error=function(e) "err"); f(v)
#-- labels-errors-and-nesting-10
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2); v <- 100
delayedAssign("k",v+1); mutate(d,z={{k}})
d <- data.frame(v=1:2); v <- 100
delayedAssign("k",v+1); mutate(d,z=k)
d <- data.frame(v=1:2); v <- 100
#-- tibble-subsets-by-a-group-1
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g=1:2,g.1=3),g.1)
group_vars(x[c("g","g")])
x[c("g","g")]
names(x[c("g","g")])
group_vars(x[c(1,1)])
names(x[c("g","g.1","g")])
group_vars(x[c("g.1","g.1")])
names(x[c("g.1","g.1")])
group_vars(x[,c("g","g")])
group_vars(x["g"])
group_vars(x["g.1"])
#-- tibble-subsets-by-a-group-2
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g=1:2,g.1=3),g.1)
group_vars(x[2:1])
group_vars(x[-2])
group_vars(x[c(TRUE,FALSE)])
group_vars(x[1,])
summarise(x[1:2,],s=sum(g))
group_vars(x[0,])
group_vars(x[x$g>1,])
x[1,,drop=TRUE]
group_vars(x[])
y <- x; y$g.1 <- 1:2; summarise(y,n=n())
x <- group_by(tibble(g=1:2,g.1=3),g.1)
#-- tibble-subsets-by-a-group-3
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g=1:2,g.1=3),g.1)
y <- x; y$g.1 <- NULL; group_vars(y)
x <- group_by(tibble(g=1:2,g.1=3),g.1)
y <- x; y$g <- 9; group_vars(y); y
x <- group_by(tibble(g=1:2,g.1=3),g.1)
y <- x; y$new <- 9:8; y
x <- group_by(tibble(g=1:2,g.1=3),g.1)
y <- x; y$g.1 <- 5; y
x <- group_by(tibble(g=1:2,g.1=3),g.1)
y <- tibble(a=1:4); y$b <- 1; y
x <- group_by(tibble(g=1:2,g.1=3),g.1)
y <- x; names(y) <- c("a","b"); group_vars(y)
x <- group_by(tibble(g=1:2,g.1=3),g.1)
y <- x; y$zz <- NULL; group_vars(y)
x <- group_by(tibble(g=1:2,g.1=3),g.1)
#-- tibble-columns-taken-twice-1
library(dplyr, warn.conflicts = FALSE)
x <- tibble(g=1:2,h=3:4)
names(x[c("g","g")])
x[c("g","g")]
x[c(1,1)]
x[,c("g","g")]
names(x[c(1,2,1)])
names(as.data.frame(x)[c("g","g")])
names(x[1,c(1,1)])
#-- tibble-subsets-by-two-groups-1
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g=c(1,1,2),h=3:5),g,h)
group_vars(x[c("h","g")])
group_vars(x["h"])
group_vars(x[c("g","g")])
group_vars(x[c("g","h","h")])
x[c("g","h","h")]
y <- x; y$h <- NULL; group_vars(y)
x <- group_by(tibble(g=c(1,1,2),h=3:5),g,h)
y <- x; y$g <- 1; summarise(y,n=n(),.groups="drop")
x <- group_by(tibble(g=c(1,1,2),h=3:5),g,h)
head(x,1)
group_vars(tail(x,2))
group_vars(x[2,"g"])
#-- tibble-subsets-by-two-groups-2
library(dplyr, warn.conflicts = FALSE)
x <- group_by(tibble(g=c(1,1,2),h=3:5),g,h)
x[2,"g",drop=TRUE]
x[[2,"g"]]
x[["g"]]
x[x$g==1,"h"]
nrow(x[4,])
#-- tibble-with-repeated-names-1
library(dplyr, warn.conflicts = FALSE)
x <- tibble(g=1:2,h=3:4)[c("g","g","h")]
x[1,]
x[,1]
x["g"]
x[c(1,2)]
x[-1]
x[c(TRUE,FALSE,TRUE)]
x[]
x[1,c("h","h"),drop=TRUE]
x[x$g>1,]
x[NULL]
#-- tibble-with-repeated-names-2
library(dplyr, warn.conflicts = FALSE)
x <- tibble(g=1:2,h=3:4)[c("g","g","h")]
x[1:2,3]
head(x,1)
select(x,h)
tryCatch({ mutate(x,z=1) }, error = function(e) cat(conditionMessage(e), "\n"))
x[c(1,3)]
x[c(1,1),]
#-- selections-by-value-1
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2,w=3:4,u=5:6)
tryCatch({ f <- function(x) {x; select(d,{{x}})}; f(-1) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) {x; select(d,{{x}})}; f(-5) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) {x; select(d,{{x}})}; f(c(-1,-2)) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) {x; select(d,w,{{x}})}; f(-1) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) {x; select(d,w,v,{{x}})}; f(-1) }, error = function(e) cat(conditionMessage(e), "\n"))
f <- function(x) select(d,{{x}}); f(-1)
tryCatch({ f <- function(x) select(d,{{x}}); f(-5) }, error = function(e) cat(conditionMessage(e), "\n"))
f <- function(x) select(d,w,v,{{x}}); f(-1)
select(d,-1)
tryCatch({ select(d,-5) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- selections-by-value-2
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2,w=3:4,u=5:6)
select(d,w,v,-1)
select(d,-(1:2))
f <- function(x) {x; select(d,-{{x}})}; f(1)
tryCatch({ f <- function(x) {x; select(d,-{{x}})}; f(-1) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) {x; select(d,-{{x}})}; f(5) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) {x; select(d,{{x}})}; f(5) }, error = function(e) cat(conditionMessage(e), "\n"))
f <- function(x) {x; select(d,{{x}})}; f(1:2)
f <- function(x) {x; select(d,{{x}})}; f(c("w","v"))
tryCatch({ f <- function(x) {x; select(d,{{x}})}; f("zz") }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) {x; select(d,{{x}})}; f(1.5) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- selections-by-value-3
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2,w=3:4,u=5:6)
f <- function(x) {x; select(d,{{x}},{{x}})}; f("w")
f <- function(x) {x; select(d,{{x}}:u)}; f(2)
f <- function(x) {x; select(d,{{x}}|v)}; f("w")
tryCatch({ arrange(d,nosuch) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ arrange(d,v,nosuch+1) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ arrange(d,desc(nosuch)) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ arrange(d,v,desc(nosuch)) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(...) arrange(d,...); f(v,nosuch) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) arrange(d,{{x}}); f(nosuch) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) arrange(d,x); f(nosuch) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- selections-by-value-4
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2,w=3:4,u=5:6)
tryCatch({ arrange(group_by(d,v),nosuch) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ arrange(d,.data$nosuch) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ arrange(d,log("a")) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ arrange(d,stop("a")) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ filter(d,v>1,nosuch) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) {x; select(d,{{x}})}; f(c(-1,2)) }, error = function(e) cat(conditionMessage(e), "\n"))
f <- function(x) {x; select(d,{{x}})}; f(character(0))
f <- function(x) {x; select(d,{{x}})}; f(integer(0))
tryCatch({ f <- function(x) {x; select(d,c({{x}},v))}; f(-1) }, error = function(e) cat(conditionMessage(e), "\n"))
f <- function(x) {x; select(d,n={{x}})}; f("w")
#-- selections-by-value-5
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2,w=3:4,u=5:6)
do.call(select,list(d,"w"))
do.call(select,list(d,quote(w),NULL))
do.call(select,list(d,n="w"))
do.call(mutate,list(d,z=c(7,8)))
do.call(mutate,list(d,c(7,8)))
do.call(mutate,list(d,NULL))
do.call(filter,list(d,c(TRUE,FALSE)))
do.call(group_by,list(d,5))
tryCatch({ select(d,-1.5) }, error = function(e) cat(conditionMessage(e), "\n"))
select(d,NULL)
#-- selections-by-value-6
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2,w=3:4,u=5:6)
select(d,c(-1,-2))
select(d,c(-1L))
#-- verbs-in-verbs-1
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
d <- data.frame(v=1:2,w=3:4,u=5:6); v <- 100
tryCatch({ do.call(select,list(d,-1)) }, error = function(e) cat(conditionMessage(e), "\n"))
do.call(select,list(d,quote(-1)))
do.call(select,list(d,1))
tryCatch({ do.call(select,list(d,-1L,2)) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ do.call(select,list(d,quote(w),-1)) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ do.call("select",list(d,c(-1,-2))) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ do.call(drop_na,list(d,-1)) }, error = function(e) cat(conditionMessage(e), "\n"))
lapply(list(d),select,-1)[[1]]
mutate(d,z=lapply(list(data.frame(q=7:8)),mutate,t=v)[[1]]$t)
mutate(d,z=lapply(list(data.frame(q=7:8)),mutate,t=v+q)[[1]]$t)
#-- verbs-in-verbs-2
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
d <- data.frame(v=1:2,w=3:4,u=5:6); v <- 100
f <- function() mutate(d,z=lapply(list(data.frame(q=7:8)),mutate,t=v+q)[[1]]$t); f()
f <- function(x) mutate(d,z=lapply(list(data.frame(q=7:8)),mutate,t={{x}})[[1]]$t); f(v)
f <- function(x=v) mutate(d,z=lapply(list(data.frame(q=7:8)),mutate,t={{x}})[[1]]$t); f()
f <- function(...) mutate(d,z=lapply(list(data.frame(q=7:8)),mutate,...)[[1]]$t); f(t=v)
f <- function(...) mutate(d,z=lapply(list(data.frame(q=7:8)),mutate,t=..1)[[1]]$t); f(v)
f <- function(x) mutate(d,z=do.call(mutate,list(data.frame(q=7:8),t={{x}}))$t); f(v)
f <- function(x) mutate(d,z=do.call(mutate,list(data.frame(q=7:8),t=x))$t); f(v)
with(list(q=1:2),mutate(d,z=q+v))
with(list(v=9),lapply(list(d),mutate,z=v)[[1]])
with(list(k=9),lapply(list(d),mutate,z=v+k)[[1]])
#-- verbs-in-verbs-3
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
d <- data.frame(v=1:2,w=3:4,u=5:6); v <- 100
with(list(k=9,v=3),with(d,v+k))
mutate(d,z=with(list(v=7,k=1),v+k+w))
mutate(d,z=lapply(list(list(k=1)),with,v+k)[[1]])
mutate(d,z=transform(data.frame(q=7:8),t=v)$t)
mutate(d,z=nrow(subset(data.frame(q=7:8),q>v+6)))
mutate(d,z=sum(filter(data.frame(q=7:8),q>v+6)$q))
mutate(d,z=data.frame(q=7:8) %>% mutate(t=v+q) %>% .$t)
f <- function(x) mutate(d,z=(data.frame(q=7:8) %>% mutate(t={{x}}))$t); f(v)
f <- function(x) filter(d,v %in% filter(data.frame(q=1:2),q>{{x}})$q); v <- 1; f(v)
d <- data.frame(v=1:2,w=3:4,u=5:6); v <- 100
f <- function(x) summarise(d,z=sum(mutate(d,v=9,s={{x}})$s)); f(v)
#-- verbs-in-verbs-4
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
d <- data.frame(v=1:2,w=3:4,u=5:6); v <- 100
f <- function(x) mutate(d,v=9,z=sum(mutate(d,s={{x}})$s)); f(v)
f <- function(x,y={{x}}+1) mutate(d,z={{y}}); f(v)
f <- function(x,y=x+1) mutate(d,z={{y}}); f(v)
f <- function(x,y=x+v) {v <- 1000; mutate(d,z={{y}})}; f(v)
f <- function(x=w,v=1000) mutate(d,z={{x}}+v); f()
#-- whole-functions-1
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
d <- data.frame(v=1:2,w=3:4,u=5:6); v <- 100; k <- 5
tryCatch({ f <- function(...) select(d,-..1); f(v) }, error = function(e) cat(conditionMessage(e), "\n"))
f <- function(...) select(d,c(...)); f(v,w)
tryCatch({ f <- function(...) select(d,c(..1,u)); f(v) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(...) mutate(d,z=sum(...)); f(v,w) }, error = function(e) cat(conditionMessage(e), "\n"))
f <- function(...) mutate(d,z=c(...)); f(v,k)
f <- function(...) filter(d,...,v>1); f(w>1)
f <- function(...) filter(d,...); f()
f <- function(...) mutate(d,...); f()
f <- function(...) summarise(d,...); f()
f <- function(...) arrange(d,...); f()
#-- whole-functions-2
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
d <- data.frame(v=1:2,w=3:4,u=5:6); v <- 100; k <- 5
f <- function(...) group_by(d,...); group_vars(f())
f <- function(...) mutate(d,...); f(z=v,,y=2)
f <- function(...) mutate(d,...); f(,z=v)
f <- function(...) mutate(d,...); f(z=v,)
f <- function(x) mutate(d,{{x}},z=1); f()
f <- function(x,...) mutate(d,...,{{x}}); f(v+1,z=v)
f <- function(x,y) mutate(d,{{y}},{{x}}); f(v+1)
tryCatch({ f <- function(x) mutate(d,z={{x}}); f(z) }, error = function(e) cat(conditionMessage(e), "\n"))
f <- function(x) mutate(d,x={{x}}); f(v)
f <- function(x) mutate(d,x=x); f(v)
#-- whole-functions-3
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
d <- data.frame(v=1:2,w=3:4,u=5:6); v <- 100; k <- 5
f <- function(x) mutate(d,x={{x}},y=x); f(v)
f <- function(v) mutate(d,z={{v}}); f(w)
f <- function(v) mutate(d,z=v); f(w)
f <- function(w) mutate(d,z={{w}}+w); f(v)
f <- function(d) mutate(d,z=nrow(d)); f(d)
f <- function(d,x) mutate(d,z={{x}}); f(d,nrow(d))
f <- function(d,x) mutate(d,z={{x}}); f(d[1,],nrow(d))
f <- function(x) {y <- {{x}}; mutate(d,z=y)}; f(k)
f <- function(x) {y <- x; mutate(d,z={{y}})}; f(k)
f <- function(x) summarise(group_by(d,{{x}}),n=n(),s=sum(v)); f(v>1)
#-- whole-functions-4
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
d <- data.frame(v=1:2,w=3:4,u=5:6); v <- 100; k <- 5
f <- function(g,x) d %>% group_by({{g}}) %>% summarise(m=mean({{x}})); f(w,v)
f <- function(g,x) d %>% group_by({{g}}) %>% summarise(mean({{x}})); f(w,v*2)
f <- function(g,x) d %>% group_by({{g}}) %>% mutate(m={{x}}-mean({{x}})) %>% ungroup(); f(w,v*2)
f <- function(g,x) d %>% group_by({{g}}) %>% filter({{x}}==max({{x}})); f(w>3,v)
f <- function(g,x) d %>% group_by({{g}}) %>% arrange(desc({{x}})); f(w>3,v)
f <- function(...) d %>% group_by(...) %>% summarise(n=n()); f(v,w>3)
f <- function(...) d %>% count(...); f(v,b=w>3)
f <- function(g,...) d %>% group_by({{g}}) %>% summarise(...); f(w,a=sum(v),b=a*2)
f <- function(x) d %>% select({{x}}) %>% names; f(v:w)
f <- function(x) d %>% select(a={{x}}); f(w)
#-- whole-functions-5
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
d <- data.frame(v=1:2,w=3:4,u=5:6); v <- 100; k <- 5
f <- function(x) d %>% mutate(z={{x}}) %>% drop_na({{x}}); f(v)
f <- function(x) d %>% mutate(z=n_distinct({{x}})); f(v>1)
f <- function(x) mutate(d,z={for (i in 1:2) y <- {{x}}*i; y}); f(v)
f <- function(x) mutate(d,z=if (sum({{x}})>2) "a" else "b"); f(v)
f <- function(x) mutate(d,z=Reduce(`+`,{{x}})); f(v)
f <- function(x) mutate(d,z=sapply({{x}},sqrt)); f(v)
f <- function(x) mutate(d,z=vapply({{x}},exp,1)); f(v)
f <- function(x) mutate(d,z=paste({{x}},"a",sep="_")); f(v)
f <- function(x) mutate(d,z=do.call(sum,list({{x}},1))); f(v)
f <- function(x) mutate(d,z=round({{x}},digits=1)); f(v/3)
#-- whole-functions-6
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
d <- data.frame(v=1:2,w=3:4,u=5:6); v <- 100; k <- 5
f <- function(x) mutate(d,z=quantile({{x}},.5)); f(v)
f <- function(x) mutate(d,z=suppressWarnings(as.integer({{x}}))); f("a")
f <- function(x) mutate(d,z=seq_along({{x}})); f(v)
f <- function(x) mutate(d,z=seq(1,length.out=length({{x}}))); f(v)
f <- function(x) mutate(d,z=switch("a",a={{x}},b=1)); f(v)
f <- function(x) mutate(d,z=is.na({{x}})|{{x}}>1); f(v)
f <- function(x) mutate(d,z=({{x}})); f(v)
f <- function(x) mutate(d,({{x}})); f(v)
f <- function(x) mutate(d,z=c({{x}}[1],0)); f(v)
f <- function(x) mutate(d,z=.data$v+{{x}}); f(v)
#-- whole-functions-7
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
d <- data.frame(v=1:2,w=3:4,u=5:6); v <- 100; k <- 5
f <- function(x) mutate(d,z=cumsum({{x}})); f(v)
f <- function(x) mutate(d,z=nrow(table({{x}}))); f(v)
f <- function(x) mutate(d,z=nrow(cbind({{x}},1))); f(v)
f <- function(x) mutate(d,z=colnames(cbind({{x}},w))[1]); f(v)
f <- function(x) mutate(d,z=match.arg({{x}},"a")); f("a")
f <- function(x) mutate(d,z=invisible({{x}})); f(v)
f <- function(x) mutate(d,z=exists("v")); f(v)
f <- function(x) mutate(d,z=identity({{x}})); f(v)
f <- function(x) mutate(d,z=outer({{x}},1)[,1]); f(v)
f <- function(x) mutate(d,z=aggregate({{x}},list(w),sum)$x); f(v)
#-- whole-functions-8
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
d <- data.frame(v=1:2,w=3:4,u=5:6); v <- 100; k <- 5
tryCatch({ f <- function(x) mutate(d,z=missing({{x}})); f(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- empty-arguments-1
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
d <- data.frame(v=1:2,w=3:4,u=5:6); v <- 100; k <- 5
f <- function(...) mutate(d,...); f(z=v,,y=2)
f <- function(...) mutate(d,...); f(z=v,)
f <- function(...) select(d,...); f(v,)
f <- function(...) select(d,...); f(,v)
f <- function(...) filter(d,...); f(v>1,)
f <- function(...) filter(d,...); f(,v>1)
f <- function(...) arrange(d,...); f(,-v)
f <- function(...) arrange(d,...); f(-v,)
f <- function(...) summarise(d,...); f(n(),)
f <- function(...) summarise(d,...); f(,n())
#-- empty-arguments-2
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
d <- data.frame(v=1:2,w=3:4,u=5:6); v <- 100; k <- 5
f <- function(...) group_by(d,...); f(,v)
f <- function(...) group_by(d,...); f(v,)
f <- function(...) count(d,...); f(v,)
f <- function(...) count(d,...); f(,v)
f <- function(...) tibble(...); f(v,)
f <- function(...) drop_na(d,...); f(v,)
f <- function(...) drop_na(d,...); f(,v)
f <- function(x,y) filter(d,{{x}},{{y}}); f(v>1)
f <- function(x,y) filter(d,{{x}},{{y}}); f(,v>1)
f <- function(x,y) arrange(d,{{x}},{{y}}); f(,-v)
#-- empty-arguments-3
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
d <- data.frame(v=1:2,w=3:4,u=5:6); v <- 100; k <- 5
f <- function(x,y) summarise(d,{{x}},{{y}}); f(,n())
f <- function(x,y) count(d,{{x}},{{y}}); f(,v)
f <- function(x,y) drop_na(d,{{x}},{{y}}); f(,v)
f <- function(x,y) select(d,{{x}},{{y}}); f(,v)
f <- function(x,y) group_by(d,{{x}},{{y}}); f(,v)
f <- function(x) tibble(a=1,{{x}}); f()
f <- function(x) summarise(d,a=1,{{x}}); f()
f <- function(x) arrange(d,-v,{{x}}); f()
f <- function(x) group_by(d,v,{{x}}); f()
f <- function(...) select(d,c(...)); f(v,w)
#-- empty-arguments-4
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
d <- data.frame(v=1:2,w=3:4,u=5:6); v <- 100; k <- 5
f <- function(...) select(d,c(...)); names(f())
f <- function(...) select(d,c(u,...)); names(f(-w,v))
f <- function(...) {p <- "u"; select(d,c(...))}; p <- "w"; names(f(starts_with(p)))
d <- data.frame(v=1:2,w=3:4,u=5:6); v <- 100; k <- 5
f <- function(...) {list(...); select(d,c(...))}; names(f("w"))
f <- function(...) select(d,!c(...)); names(f(v))
f <- function(...) drop_na(d,c(...)); names(f(v))
f <- function(...) select(d,all_of(c(...))); names(f("v","w"))
f <- function(...) select(d,-c(...)); names(f("v","w"))
f <- function(...) select(d,starts_with(c(...))); names(f("v","w"))
#-- computed-groups-and-labels-1
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2,w=3:4); v <- 100; k <- 5
names(mutate(d,1-{v}))
names(mutate(d,5%%{v}))
names(mutate(d,{v}/2))
names(tibble(v=1:2,-{v}))
names(tibble(v=1:2,sum({v})))
names(tibble(v=1:2,pmax({v},1)))
names(tibble(v=1:2,{v}[1]))
names(tibble(v=1:2,({v})))
names(tibble(v=1:2,{v}))
names(mutate(d,v+v+v+v+v+v+v+v+v+v+v+v+v+v+v+v+v+v+v+v+v+v+v))
#-- computed-groups-and-labels-2
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2,w=3:4); v <- 100; k <- 5
names(tibble(v=1:2,pmax(v+v+v+v+v+v+v+v+v+v+v,v+v+v+v+v+v+v+v+v+v+v+v)))
names(tibble(v=1:2,ifelse(v>1,"aaaaaaaaaaaaaaaaaaaaaaaaaaaaaa","bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")))
names(tibble(v=1:2,!{v}))
names(mutate(d,1+{v}+2))
tryCatch({ group_by(d,k) }, error = function(e) cat(conditionMessage(e), "\n"))
group_by(d,v+1,k)
group_by(d,k,v+1)
group_by(d,z=v,k)
group_by(d,k,z=v)
tryCatch({ group_by(d,v+1,nope) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- computed-groups-and-labels-3
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2,w=3:4); v <- 100; k <- 5
tryCatch({ group_by(d,v,k) }, error = function(e) cat(conditionMessage(e), "\n"))
group_by(d,NULL,k)
count(d,v+1,k)
count(d,z=v,k)
tryCatch({ count(d,v+1,nope) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ group_by(d,.data$v,k) }, error = function(e) cat(conditionMessage(e), "\n"))
tibble(`a b`=integer(0))
tibble(`a b`=integer(0),c=1L[0])
tibble(`2`=integer(0))
filter(tibble(`a b`=1:2),`a b`>5)
#-- computed-groups-and-labels-4
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2,w=3:4); v <- 100; k <- 5
tibble(`a b`=1:2)[0,]
group_by(tibble(`a b`=1:2),`a b`)[0,]
group_by(d,.data$v,v+1,k)
group_by(d,"v",k)
count(d,"v",k)
f <- function(x,y) {k <- 9; group_by(d,{{x}},{{y}})}; f(v+1,k)
f <- function(x,y) {k <- 9; count(d,{{x}},{{y}})}; f(v+1,k)
f <- function(...) {k <- 9; group_by(d,...)}; f(v+1,k)
group_by(d,w,v+k,k,v)
group_by(d,v+1,`v + 1`)
#-- computed-groups-and-labels-5
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2,w=3:4); v <- 100; k <- 5
group_by(d,z=v,z)
tryCatch({ group_by(d,z,z=v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- errors-1
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2,w=3:4); v <- 100; k <- 5; e <- data.frame(q1=1:2)
tryCatch({ f <- function(x=nope) mutate(d,z={{x}}); f() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x=nope[1]) mutate(d,z={{x}}+1); f() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z={{x}}); f(nope) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z={{x}}); g <- function() f(nope); g() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z={{x}}); g <- function() f(log("a")); g() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z={{x}}); g <- function() f(stop("a")); g() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function() mutate(d,z=nope); f() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function() mutate(d,z=nrow(filter(e,q1>nope))); f() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z=nrow(filter(e,q1>{{x}}))); f(nope) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(...) mutate(d,...); g <- function() f(z=nope); g() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- errors-2
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2,w=3:4); v <- 100; k <- 5; e <- data.frame(q1=1:2)
tryCatch({ f <- function(...) mutate(d,...); g <- function() f(z=log(-1:nope)); g() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z=x); g <- function() f(nope); g() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z=x); g <- function() f(log("a")); g() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) select(d,{{x}}); g <- function() f(nope); g() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) select(d,{{x}}); g <- function() f(starts_with(nope)); g() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) filter(group_by(d,v),{{x}}); g <- function() f(w>nope); g() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) group_by(d,{{x}}); g <- function() f(w>nope); g() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) tibble({{x}}); g <- function() f(nope); g() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) tibble(z={{x}}); f(log("a")) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z={{x}}[["a"]]); f(v) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- errors-3
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2,w=3:4); v <- 100; k <- 5; e <- data.frame(q1=1:2)
tryCatch({ f <- function(x) mutate(d,z={{x}}+c("a")); f(v) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z=w+{{x}}); f("a") }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z=-{{x}}); f("a") }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z=sqrt({{x}})); f("a") }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z=stop({{x}})); f("msg") }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ mutate(d,z=mutate(e,w=nope)$w) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ mutate(group_by(d,v),z=nrow(filter(e,q1>nope))) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ mutate(d,z=n_distinct()) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ mutate(d,z=nrow(group_by(e,zz))) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ mutate(d,z=ncol(select(e,zz))) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- errors-4
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:2,w=3:4); v <- 100; k <- 5; e <- data.frame(q1=1:2)
tryCatch({ mutate(d,z=mutate(e,w=mutate(e,u=nope)$u)$w) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ summarise(d,z=sum(summarise(e,a=q1)$a)) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ filter(d,filter(e,a)$b) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ tibble(a=mutate(e,w=nope)$w) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ tibble(a=nope) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ mutate(d,z=tibble(a=nope)$a) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ mutate(d,z=tibble(a=1:2,b=1:3)$a) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ mutate(d,z=tibble(a=1,a=2)$a) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ arrange(d,arrange(e,nope)$q1) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- errors-and-groups-1
library(dplyr, warn.conflicts = FALSE)

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function() mutate(d,z=nope); f() }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function() mutate(d,z=stop("a")); f() }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function(x) mutate(d,z={{x}}); g <- function() f(stop("a")); g() }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function(x) mutate(d,z=x); g <- function() f(nope); g() }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function(x) mutate(d,z=x); g <- function() f(stop("a")); g() }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function(x=nope) mutate(d,z={{x}}); f() }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function(x=stop("a")) mutate(d,z={{x}}); f() }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function(x=nope) mutate(d,z=x); f() }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function(x) mutate(d,z={{x}}); g <- function() f(1+"a"); g() }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function(x) mutate(d,z={{x}}); g <- function() f(v[[9]]); g() }, error = function(e) cat(conditionMessage(e), "\n"))

#-- errors-and-groups-2
library(dplyr, warn.conflicts = FALSE)

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function(x) mutate(d,z={{x}}); g <- function() f(nofun(1)); g() }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function() mutate(d,z=nofun(1)); f() }, error = function(e) cat(conditionMessage(e), "\n"))

d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function() mutate(d,z=d[["a"]][[4]]); f()

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function() mutate(d,z=v[[9]]); f() }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function(x) mutate(d,z={{x}}); g <- function(y) f(y); g() }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function() summarise(d,z=nope); f() }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function() filter(d,nope); f() }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function() group_by(d,z=nope); f() }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function() arrange(d,nope); f() }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function(x) mutate(d,z=sum({{x}},nope)); g <- function() f(1); g() }, error = function(e) cat(conditionMessage(e), "\n"))

#-- errors-and-groups-3
library(dplyr, warn.conflicts = FALSE)

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z=nrow(filter(e,q1>nope))) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z=nrow(group_by(e,zz))) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z=ncol(select(e,zz))) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z=tibble(a=1:2,b=1:3)$a) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z=tibble(a=nope)$a) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z=arrange(e,nope)$q1) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z=summarise(e,a=nope)$a) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z=nrow(group_by(e,a=nope))) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z={nrow(filter(e,q1>1)); nope}) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z={select(e,q1); stop("b")}) }, error = function(e) cat(conditionMessage(e), "\n"))

#-- errors-and-groups-4
library(dplyr, warn.conflicts = FALSE)

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z={tibble(a=1); nope}) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z={arrange(e,q1); nope}) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z={summarise(e,a=1); nope}) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z={group_by(e,q1); nope}) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z={mutate(e,a=1); nope}) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z={count(e,q1); nope}) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z={ungroup(e); nope}) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); summarise(G,z=nrow(filter(e,q1>nope))) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); filter(G,nrow(filter(e,q1>nope))>0) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); summarise(G,z={mutate(e,a=1); nope}) }, error = function(e) cat(conditionMessage(e), "\n"))

#-- errors-and-groups-5
library(dplyr, warn.conflicts = FALSE)

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); filter(G,{mutate(e,a=1); nope}) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z=mutate(group_by(e,q1),a=nope)$a) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z=filter(group_by(e,q1),nope)$q1) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z={mutate(group_by(e,q1),a=1); nope}) }, error = function(e) cat(conditionMessage(e), "\n"))

d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z={mutate(e,a=1); n()})

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z=1,y={mutate(e,a=1); 1},x=nope) }, error = function(e) cat(conditionMessage(e), "\n"))

d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(d,z={mutate(e,a=1); n()})

d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z={mutate(e,a=1); v})

d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(G,z={mutate(e,a=n()); w})

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); f <- function(x) select(d,{{x}}); g <- function() f(starts_with(nope)); g() }, error = function(e) cat(conditionMessage(e), "\n"))

#-- errors-and-groups-6
library(dplyr, warn.conflicts = FALSE)

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); select(d,starts_with(nope)) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); select(d,all_of(nope)) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); select(d,c(v,starts_with(nope))) }, error = function(e) cat(conditionMessage(e), "\n"))

tryCatch({ d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v); h <- function() stop('hh'); mutate(d,z=n_distinct()) }, error = function(e) cat(conditionMessage(e), "\n"))

#-- errors-of-functions-1
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v)
tryCatch({ n_distinct() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function() n_distinct(); f() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z=x); f(nope) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x=nope) mutate(G,z=x); f() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x=y,y) mutate(d,z={{x}}); f() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x) mutate(d,z={{x}}+x); f(nope) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(x,y=nope) mutate(d,z={{x}}+y); f(1) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ g <- function(y=nope) f(y); f <- function(x) mutate(d,z={{x}}); g() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ g <- function(y=nope) f(y); f <- function(x) mutate(d,z=x); g() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function() mutate(d,z=mean(nope)); f() }, error = function(e) cat(conditionMessage(e), "\n"))
#-- errors-of-functions-2
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v)
tryCatch({ f <- function(x) mutate(d,z=mean({{x}})); g <- function() f(nope); g() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ mutate(d,z=mean(nope)) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(n) select(d,all_of(n)); f(nope) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(n) select(d,all_of(n)); g <- function() f(nope); g() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(n) select(d,all_of({{n}})); g <- function() f(nope); g() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(n) select(d,all_of(n)); f() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function(...) select(d,...); g <- function() f(any_of(nofun(1))); g() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ f <- function() select(d,last_col(nope)); f() }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ select(d,starts_with("a",ignore.case=nope)) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ select(d,-starts_with(nope)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- errors-of-functions-3
suppressPackageStartupMessages({ library(dplyr); library(tidyr) })
d <- data.frame(v=1:2,w=3:4); v <- 100; e <- data.frame(q1=1:2); G <- group_by(d,v)
tryCatch({ select(d,!any_of(nope)) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ select(d,u=all_of(nope)) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ drop_na <- 1; mutate(G,z=ncol(select(e,all_of(nope)))) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ mutate(d,z=mutate(group_by(e,q1),b=nope)$b) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ mutate(group_by(e,q1),z=mutate(d,b=mutate(d,c=nope)$c)$b) }, error = function(e) cat(conditionMessage(e), "\n"))
tryCatch({ summarise(G,z=sum(summarise(e,a=q1)$a)) }, error = function(e) cat(conditionMessage(e), "\n"))
#-- one-value-for-a-tibble-of-no-rows
suppressPackageStartupMessages(library(dplyr))
x <- tibble(g = character(0), y = integer(0))
d <- x; d$y <- 1; print(d); print(summarise(d, s = sum(y)))
d <- group_by(x, g); d$g <- "q"; print(d); print(group_vars(d))
d <- x; d$z <- factor("u", levels = c("v", "u")); print(d); print(levels(d$z))
#-- column-assigned-null-or-a-vector
suppressPackageStartupMessages(library(dplyr))
x <- tibble(g = 1:2, v = 3:4); G <- group_by(x, g)
d <- x; d$g <- NULL; print(d); d <- G; d$g <- NULL; print(d)
d <- G; d$new <- NULL; print(d); d <- G; d$g <- 5; print(d); print(group_vars(d))
#-- column-assigned-a-builtin-tibble
suppressPackageStartupMessages(library(dplyr))
x <- tibble(g = 1:2)
r <- tryCatch({ x$g <- mean; "ok" }, error = function(e) "caught")
print(r); print(names(x))
#-- column-assigned-a-builtin-grouped-tibble
suppressPackageStartupMessages(library(dplyr))
x <- group_by(tibble(g = 1:2, v = 3:4), g)
r <- tryCatch({ x$g <- mean; "ok" }, error = function(e) "caught")
print(r); print(names(x))
#-- column-assigned-a-function-tibble
suppressPackageStartupMessages(library(dplyr))
x <- tibble(g = 1:2)
r <- tryCatch({ x$g <- function(z) z; "ok" }, error = function(e) "caught")
print(r); print(names(x))
#-- column-assigned-a-function-grouped-tibble
suppressPackageStartupMessages(library(dplyr))
x <- group_by(tibble(g = 1:2, v = 3:4), g)
r <- tryCatch({ x$g <- function(z) z; "ok" }, error = function(e) "caught")
print(r); print(names(x))
#-- column-assigned-a-list-tibble
suppressPackageStartupMessages(library(dplyr))
x <- tibble(g = 1:2)
r <- tryCatch({ x$g <- list(1, "a"); "ok" }, error = function(e) "caught")
print(r); print(names(x))
#-- column-assigned-a-list-grouped-tibble
suppressPackageStartupMessages(library(dplyr))
x <- group_by(tibble(g = 1:2, v = 3:4), g)
r <- tryCatch({ x$g <- list(1, "a"); "ok" }, error = function(e) "caught")
print(r); print(names(x))
#-- column-assigned-a-formula-tibble
suppressPackageStartupMessages(library(dplyr))
x <- tibble(g = 1:2)
r <- tryCatch({ x$g <- y ~ x; "ok" }, error = function(e) "caught")
print(r); print(names(x))
#-- column-assigned-a-formula-grouped-tibble
suppressPackageStartupMessages(library(dplyr))
x <- group_by(tibble(g = 1:2, v = 3:4), g)
r <- tryCatch({ x$g <- y ~ x; "ok" }, error = function(e) "caught")
print(r); print(names(x))
#-- column-assigned-an-environment-tibble
suppressPackageStartupMessages(library(dplyr))
x <- tibble(g = 1:2)
r <- tryCatch({ x$g <- new.env(); "ok" }, error = function(e) "caught")
print(r); print(names(x))
#-- column-assigned-an-environment-grouped-tibble
suppressPackageStartupMessages(library(dplyr))
x <- group_by(tibble(g = 1:2, v = 3:4), g)
r <- tryCatch({ x$g <- new.env(); "ok" }, error = function(e) "caught")
print(r); print(names(x))
#-- column-assigned-a-name-tibble
suppressPackageStartupMessages(library(dplyr))
x <- tibble(g = 1:2)
r <- tryCatch({ x$g <- quote(a); "ok" }, error = function(e) "caught")
print(r); print(names(x))
#-- column-assigned-a-name-grouped-tibble
suppressPackageStartupMessages(library(dplyr))
x <- group_by(tibble(g = 1:2, v = 3:4), g)
r <- tryCatch({ x$g <- quote(a); "ok" }, error = function(e) "caught")
print(r); print(names(x))
