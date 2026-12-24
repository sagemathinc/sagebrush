#-- pipe-own-k1
library(dplyr, warn.conflicts = FALSE)
y <- 7; x <- 3; x %>% list(nrow(mutate({y <- 2; data.frame(a = 1)}, b = 1))); y
#-- pipe-own-k3
library(dplyr, warn.conflicts = FALSE)
y <- 7; data.frame(a=1:2) %>% with({y <- 5; a + y}); y
#-- pipe-own-k4
library(dplyr, warn.conflicts = FALSE)
y <- 7; data.frame(a=1:2) %>% with({y <<- 5; a + y}); y
#-- pipe-own-k5
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a=1:2, b=3:4); d %>% subset(a > 1); d %>% transform(c = a + nrow(.)); d %>% within(c <- a * 2); d %>% with(sum(a, nrow(.)))
#-- pipe-own-k6
library(dplyr, warn.conflicts = FALSE)
y <- 7; d <- data.frame(a=1:2); d %>% transform(c = {y <- 1; a}) %>% nrow; y
#-- pipe-own-k8
library(dplyr, warn.conflicts = FALSE)
f <- function() assign("zz", 1, envir = parent.frame()); g <- function(x) { assign("zz", 1, envir = parent.frame()); x }; 3 %>% g; exists("zz")
#-- pipe-own-k9
library(dplyr, warn.conflicts = FALSE)
f <- function(x) environment(); e <- 3 %>% f; get("x", e)
#-- pipe-own-k11
library(dplyr, warn.conflicts = FALSE)
f <- function(x) { x %>% list(missing(x)) }; tryCatch(f(1), error = function(e) cat("error\n"))
#-- pipe-own-k12
library(dplyr, warn.conflicts = FALSE)
f <- function(...) 3 %>% list(..., ...length2()); tryCatch(f(1), error = function(e) cat("error\n"))
#-- pipe-own-k13
library(dplyr, warn.conflicts = FALSE)
f <- function(...) 3 %>% c(...); f(1, 2); g <- function(x, ...) x %>% f(...); g(4, 5, 6)
#-- pipe-own-k14
library(dplyr, warn.conflicts = FALSE)
f <- function(n) { if (n == 0) return("done"); (n - 1) %>% f }; f(200)
#-- pipe-own-k15
library(dplyr, warn.conflicts = FALSE)
m <- 1:6 %>% matrix(2); m %>% apply(1, sum); m %>% t %>% dim; m %>% .[1, ]
#-- pipe-own-k16
library(dplyr, warn.conflicts = FALSE)
c(b=2, a=1) %>% sort %>% names; c("x y", "z") %>% strsplit(" ") %>% unlist
#-- pipe-own-k17
library(dplyr, warn.conflicts = FALSE)
1:3 %>% lapply(function(i) i * 2) %>% do.call(rbind, .)
#-- pipe-own-k18
library(dplyr, warn.conflicts = FALSE)
f <- function(x) { x <- x %>% sum(1); x }; f(2); x <- 5; x <- x %>% `+`(1); x
#-- pipe-own-k19
library(dplyr, warn.conflicts = FALSE)
x <- 1:3; x %>% `[<-`(2, 9L); x; x %>% `names<-`(c("a","b","c")); names(x)
#-- pipe-own-k21
library(dplyr, warn.conflicts = FALSE)
f <- function(x, y = x * 2) x + y; 3 %>% f; 3 %>% f(y = .); 3 %>% f(1, .)
#-- pipe-own-k22
library(dplyr, warn.conflicts = FALSE)
f <- function(x) { on.exit(cat("bye\n")); x %>% print; 9 }; f(1)
#-- pipe-own-k25
library(dplyr, warn.conflicts = FALSE)
f <- function(x) { g <- function() parent.frame(); identical(1 %>% (function(v) parent.frame())(), environment()) }; f(1)
#-- pipe-own-k26
library(dplyr, warn.conflicts = FALSE)
x <- 3; h <- function(v) { x <- 10; v %>% sum(x) }; h(1); x %>% sum(x)
#-- pipe-own-k27
library(dplyr, warn.conflicts = FALSE)
data.frame(a=1:2) %>% mutate(z = sapply(a, function(i) i + nrow(.)))
#-- pipe-own-k29
library(dplyr, warn.conflicts = FALSE)
data.frame(a=1:3) %>% filter(a > mean(.$a)); data.frame(a=1:3) %>% summarise(m = mean(a), n = nrow(.))
#-- pipe-own-k30
library(dplyr, warn.conflicts = FALSE)
h <- function(d, col) d %>% mutate(z = {{ col }} * 2) %>% select({{ col }}, z); h(data.frame(q=1:2, r=3:4), q)
#-- pipe-own-k31
library(dplyr, warn.conflicts = FALSE)
h <- function(d, ...) d %>% group_by(...) %>% summarise(n = n()); h(data.frame(q=c(1,1,2)), q)
#-- pipe-own-k32
library(dplyr, warn.conflicts = FALSE)
k <- 3; data.frame(a=1:3) %>% mutate(b = a * k) %>% filter(b > k) %>% nrow
#-- pipe-own-inner-left
library(dplyr, warn.conflicts = FALSE)
x <- 3; y <- 7
x %>% list({y <- 4; y} %>% sum(1)); y
x %>% list((y <- 4) %>% sum(1), y); y
#-- pipe-own-verb-data
library(dplyr, warn.conflicts = FALSE)
x <- 3; y <- 7
x %>% list(nrow(mutate({y <- 2; data.frame(a = 1)}, b = 1))); y
#-- pipe-own-for
library(dplyr, warn.conflicts = FALSE)
x <- 3; y <- 7
x %>% list(for (i in 1:3) NULL) %>% length; exists("i")
#-- pipe-own-substitute
library(dplyr, warn.conflicts = FALSE)
x <- 3; y <- 7
x %>% substitute(); 3 %>% substitute()
#-- pipe-own-get
library(dplyr, warn.conflicts = FALSE)
x <- 3; y <- 7
x %>% list(length(get("."))); x %>% list(get("y"))
#-- pipe-own-super-in-function
library(dplyr, warn.conflicts = FALSE)
x <- 3; y <- 7
x %>% list(sapply(1:2, function(i) { y <<- i; length(.) + i })); y
