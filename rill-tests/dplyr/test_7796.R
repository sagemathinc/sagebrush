#-- pipe-env-a1
library(dplyr, warn.conflicts = FALSE)
x<-1; x %>% c({x<-4;x}); x
#-- pipe-env-a2
library(dplyr, warn.conflicts = FALSE)
x<-1; r <- x %>% c({x<<-4;x}); r; x
#-- pipe-env-a3
library(dplyr, warn.conflicts = FALSE)
x<-1; data.frame(a=1:2) %>% mutate(b={x<-a;x+1}); x
#-- pipe-env-a4
library(dplyr, warn.conflicts = FALSE)
x<-1; data.frame(a=1:2) %>% mutate(b={x<<-a;x+1}); x
#-- pipe-env-a5
library(dplyr, warn.conflicts = FALSE)
x<-1; data.frame(a=1:2) %>% with({x<-a;x+1}); x
#-- pipe-env-a6
library(dplyr, warn.conflicts = FALSE)
x<-1; data.frame(a=1:2) %>% within({x<-a}); x
#-- pipe-env-a7
library(dplyr, warn.conflicts = FALSE)
x<-1; {x<-5;x} %>% c(2); x
#-- pipe-env-a8
library(dplyr, warn.conflicts = FALSE)
f<-function(){x<-1; r<-{x<-5;x} %>% c(2); c(r,x)}; f()
#-- pipe-env-a9
library(dplyr, warn.conflicts = FALSE)
x<-1; {x<<-5;x} %>% c(2); x
#-- pipe-env-a10
library(dplyr, warn.conflicts = FALSE)
x<-1; 3 %>% sum(y <- 2); exists("y")
#-- pipe-env-a11
library(dplyr, warn.conflicts = FALSE)
x<-1; 3 %>% assign("x", .); x
#-- pipe-env-a12
library(dplyr, warn.conflicts = FALSE)
x<-1; "x" %>% assign(3); x
#-- pipe-env-a13
library(dplyr, warn.conflicts = FALSE)
x<-1; 1:3 %>% sapply(function(i) {x <<- i; i}); x
#-- pipe-env-a14
library(dplyr, warn.conflicts = FALSE)
x<-1; with(list(x=2), 1:3 %>% c(x<-9)); x
#-- pipe-env-a15
library(dplyr, warn.conflicts = FALSE)
f<-function(){x<-1; data.frame(a=1:2) %>% mutate(b={x<<-a;x+1}); x}; f()
#-- pipe-env-a16
library(dplyr, warn.conflicts = FALSE)
x<-1; 4 %>% c(tryCatch({x<-7;x},error=function(e) 0)); x
#-- pipe-env-c3
library(dplyr, warn.conflicts = FALSE)
for (i in 1:3) i %>% { if (. == 2) break }; i
#-- pipe-env-c4
library(dplyr, warn.conflicts = FALSE)
c(3,1,2) %>% { sort(.)[2] }
#-- pipe-env-c5
library(dplyr, warn.conflicts = FALSE)
x <- 7; c(3,1,2) %>% { x <- sum(.); y <- x * 2; c(x, y, .) }; x; exists("y")
#-- pipe-env-c6
library(dplyr, warn.conflicts = FALSE)
x <- 7; c(3,1,2) %>% { x <<- sum(.); x }; x
#-- pipe-env-c7
library(dplyr, warn.conflicts = FALSE)
data.frame(a=1:3, b=4:6) %>% { .$a + .$b }
#-- pipe-env-c8
library(dplyr, warn.conflicts = FALSE)
data.frame(a=1:3, b=4:6) %>% { sapply(names(.), function(n) sum(.[[n]])) }
#-- pipe-env-c9
library(dplyr, warn.conflicts = FALSE)
5 %>% { function(x) x + . } -> f; f(2)
#-- pipe-env-c11
library(dplyr, warn.conflicts = FALSE)
4 %>% { c(., 1) } %>% { sum(.) + length(.) }
#-- pipe-env-c12
library(dplyr, warn.conflicts = FALSE)
g <- function(d, k) d %>% { z <- .$a * k; z[z > 2] }; g(data.frame(a=1:3), 2)
#-- pipe-env-c13
library(dplyr, warn.conflicts = FALSE)
with(list(a=3), a %>% { b <- . + a; b * a })
#-- pipe-env-c14
library(dplyr, warn.conflicts = FALSE)
mutate(data.frame(a=1:3), z = a %>% { m <- mean(.); . - m })
#-- pipe-env-c15
library(dplyr, warn.conflicts = FALSE)
{ cat("in\n"); 4 } %>% { cat("out\n"); 1 }
#-- pipe-env-c16
library(dplyr, warn.conflicts = FALSE)
4 %>% { invisible(.) }
#-- pipe-env-c17
library(dplyr, warn.conflicts = FALSE)
4 %>% { stop("no") }
#-- pipe-env-c18
library(dplyr, warn.conflicts = FALSE)
4 %>% { print(.); . + 1 } %>% print
#-- pipe-env-c19
library(dplyr, warn.conflicts = FALSE)
3 %>% assign("x", .); exists("x"); 5 %>% c(y <- 2); exists("y"); w <- 1; 5 %>% c(assign("w", 4)); w
#-- pipe-env-c20
library(dplyr, warn.conflicts = FALSE)
4 %>% (function(x) x + 1)
#-- pipe-env-c21
library(dplyr, warn.conflicts = FALSE)
4 %>% (function(x) x + 1)()
#-- pipe-env-c22
library(dplyr, warn.conflicts = FALSE)
4 %>% { environment() } %>% ls
#-- pipe-env-c23
library(dplyr, warn.conflicts = FALSE)
f <- function(x) deparse(substitute(x)); 4 %>% f; 4 %>% f(); 4 %>% c({y <- 1; f(.)})
#-- pipe-env-c24
library(dplyr, warn.conflicts = FALSE)
f <- function(v) { v %>% { . <- 3; . } }; f(1); x <- 2; x[2] <- 5; x %>% { x[1] <- 9; x }; x
#-- pipe-env-c25
library(dplyr, warn.conflicts = FALSE)
data.frame(g=c("a","b","a"), v=1:3) %>% { split(.$v, .$g) } %>% sapply(sum)
#-- pipe-env-c26
library(dplyr, warn.conflicts = FALSE)
data.frame(g=c("a","b","a"), v=1:3) %>% group_by(g) %>% summarise(s=sum(v)) %>% { setNames(.$s, .$g) }
#-- pipe-env-c27
library(dplyr, warn.conflicts = FALSE)
10 %>% { if (. > 5) "big" else "small" }
#-- pipe-env-c28
library(dplyr, warn.conflicts = FALSE)
tryCatch(4 %>% { stop("no") }, error=function(e) conditionMessage(e))
