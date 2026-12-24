# %>% with parentheses on its right, among data, with a model's formula, and columns named `.` and .x.
#-- parenthesized-function
library(dplyr, warn.conflicts = FALSE)
. <- 10; 5 %>% (function(x) x + .)
#-- parenthesized-function-b
library(dplyr, warn.conflicts = FALSE)
. <- 10; f <- function(.) 5 %>% (function(x) x + .); f(3); 5 %>% ((function(x) x + .))
#-- parenthesized-function-c
library(dplyr, warn.conflicts = FALSE)
g <- 5 %>% (function(x) function() x); g(); h <- function(y) 5 %>% (function(x) x + y); h(2)
#-- parenthesized-function-d
library(dplyr, warn.conflicts = FALSE)
f <- function() { a <- 1; 5 %>% (function(x) a <<- x); a }; f()
#-- parenthesized-assigns
library(dplyr, warn.conflicts = FALSE)
x <- 0; 3 %>% ({ x <- 5; sum }); x
#-- parenthesized-assigns-c
library(dplyr, warn.conflicts = FALSE)
f <- function() { x <- 0; r <- 3 %>% ({ x <- 5; sum }); c(r, x) }; f()
#-- parenthesized-assigns-d
library(dplyr, warn.conflicts = FALSE)
f <- function() { 3 %>% ({ return(9); sum }); 1 }; f()
#-- parenthesized-assigns-f
library(dplyr, warn.conflicts = FALSE)
4 %>% (.); f <- sum; 4 %>% (f)
#-- parenthesized-assigns-g
library(dplyr, warn.conflicts = FALSE)
4 %>% (. %>% sum(1))
#-- parenthesized-assigns-h
library(dplyr, warn.conflicts = FALSE)
4 %>% (missing_fn)
#-- parenthesized-assigns-i
library(dplyr, warn.conflicts = FALSE)
4 %>% (5)
#-- parenthesized-assigns-j
library(dplyr, warn.conflicts = FALSE)
l <- list(f = sqrt); 4 %>% (l$f); 4 %>% l$f(); 4 %>% {l$f}(); 4 %>% (l$f)()
#-- with-null-assigns
library(dplyr, warn.conflicts = FALSE)
x <- 1; NULL %>% with(x <- 2); x
#-- with-null-assigns-b
library(dplyr, warn.conflicts = FALSE)
x <- 1; 5 %>% with(., data={x <- 2; list()}); x
#-- with-null-assigns-c
library(dplyr, warn.conflicts = FALSE)
x <- 1; list() %>% with(x <- 2); x; list(a = 1) %>% with({x <- 2; x + a}); x
#-- with-null-assigns-d
library(dplyr, warn.conflicts = FALSE)
f <- function() { x <- 1; NULL %>% with(x <- 2); x }; f()
#-- with-null-assigns-e
library(dplyr, warn.conflicts = FALSE)
x <- 1; data.frame(a = 1:2) %>% subset({x <- 2; a > 1}); x; data.frame(a = 1:2) %>% transform(b = {x <- 3; a}); x
#-- with-null-assigns-f
library(dplyr, warn.conflicts = FALSE)
x <- 1; NULL %>% with({x <<- 2; 5}); x; NULL %>% with(x + 1)
#-- dot-function-column-x
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a=1:2,.x=3:4); mutate(d, across(a, function(.) .x %>% {sum(.)}))$a
#-- dot-function-column-x-b
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a=1:2,.x=3:4); nrow(filter(d, if_any(a, function(.) .x %>% {sum(.)} > 5))); nrow(filter(d, if_all(a, function(.) .x %>% {sum(.)} > 5)))
#-- dot-function-column-x-c
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a=1:2,b=3:4); mutate(d, across(a, function(.) b %>% {sum(.)}))$a; mutate(d, across(a, ~ .x %>% {sum(.)}))$a; mutate(d, across(a, ~ b %>% {sum(.)}))$a
#-- dot-function-column-x-d
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a=1:2); .x <- 3:4; mutate(d, across(a, function(.) .x %>% {sum(.)}))$a; mutate(d, across(a, function(.) .x %>% sum()))$a
#-- column-named-dot
library(dplyr, warn.conflicts = FALSE)
mutate(data.frame(.=1:2), across(everything(), ~4 %>% {sum(.x,.)}))[[1]]
#-- column-named-dot-b
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(. = 1:2, b = 3:4); mutate(d, across(b, ~ 4 %>% {sum(.x, .)}))$b; mutate(d, across(b, ~ . %>% sum()))$b; mutate(d, z = 4 %>% {sum(., b)})$z; mutate(d, z = . + b)$z
#-- column-named-dot-c
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(. = 1:2, b = 3:4); mutate(d, across(b, ~ .x + .))$b; mutate(d, across(b, ~ .))$b; mutate(d, across(b, function(.) . + 1))$b
#-- column-named-dot-d
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(. = 1:2, b = 3:4); mutate(d, z = b %>% sum(.))$z; mutate(d, z = b %>% {. * 2})$z; mutate(d, across(b, ~ 4 %>% sum(.x, .)))$b
#-- lm-outside-predictor
library(dplyr, warn.conflicts = FALSE)
x <- 1:3; fit <- data.frame(y=2:4) %>% lm(y~x, data=.); unname(fit$coefficients)
#-- lm-outside-predictor-d
library(dplyr, warn.conflicts = FALSE)
x <- 1:3; g <- c("a", "b", "a"); data.frame(y = c(2, 3, 5)) %>% aggregate(y ~ g, data = ., FUN = sum); data.frame(y = c(2, 3, 5)) %>% model.frame(y ~ x, data = .)
#-- stack-select
library(dplyr, warn.conflicts = FALSE)
data.frame(x=1:3,y=2:4) %>% stack(select=x) %>% nrow()
#-- xtabs-na-action
library(dplyr, warn.conflicts = FALSE)
data.frame(x=1:3) %>% xtabs(~x,data=.,na.action=na.omit) %>% sum()
#-- xtabs-na-action-b
library(dplyr, warn.conflicts = FALSE)
data.frame(x=1:3) %>% xtabs(~factor(x),data=.) %>% sum(); data.frame(x=1:3) %>% xtabs(~x,data=.)
#-- with-other-name
library(dplyr, warn.conflicts = FALSE)
w <- with; data.frame(x=1:2) %>% w(sum(x))
#-- with-other-name-b
library(dplyr, warn.conflicts = FALSE)
data.frame(x=1:2) %>% with({sum(x)},data=.)
#-- with-other-name-c
library(dplyr, warn.conflicts = FALSE)
s <- subset; data.frame(x=1:2) %>% s(x>1) %>% nrow()
#-- with-other-name-d
library(dplyr, warn.conflicts = FALSE)
data.frame(x=1:2) %>% subset(subset = x > 1, x = .); t2 <- transform; data.frame(x = 1:2) %>% t2(y = x * 2); data.frame(x = 1:2) %>% within({y <- x + 1}, data = .)
#-- with-other-name-f
library(dplyr, warn.conflicts = FALSE)
data.frame(x=1:2) %>% with(expr = sum(x)); data.frame(x=1:2) %>% with(data = ., expr = sum(x)); data.frame(x=1:2) %>% with(sum(x), data = .)
#-- more-5
library(dplyr, warn.conflicts = FALSE)
4 %>% ("sqrt")
#-- more-6
library(dplyr, warn.conflicts = FALSE)
4 %>% (NULL)
#-- more-7
library(dplyr, warn.conflicts = FALSE)
{cat("l\n"); 4} %>% ({cat("r\n"); sqrt})
#-- more-8
library(dplyr, warn.conflicts = FALSE)
1:3 %>% (function(x) invisible(x)); y <- 1:3 %>% (function(x) x * 2) %>% (function(x) sum(x)); y
#-- more-11
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:3); d %>% (function(d) subset(d, a > 1)); d %>% (function(d) with(d, sum(a))); with(d, a %>% (function(v) v + a))
#-- more-12
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:3); mutate(d, b = a %>% (function(v) v + a)); mutate(d, b = a %>% (function(v) rev(v))); d %>% mutate(z = 2) %>% (function(q) q$z)
#-- more-13
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:3); mutate(d, across(a, ~ .x %>% (function(v) v + 1)))$a; mutate(d, across(a, ~ (.x + 1) %>% (function(v) v * 2)))$a
#-- more-14
library(dplyr, warn.conflicts = FALSE)
f <- function(n) { k <- n %>% (function(x) x + n); k }; f(3); sapply(1:3, function(i) i %>% (function(x) x + i))
#-- more-15
library(dplyr, warn.conflicts = FALSE)
for (i in 1:3) { i %>% ({ if (i == 2) break; print }) }; i
#-- more-16
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(. = 1:2, b = 3:4); mutate(d, across(b, ~ 4 %>% {sum(.x)}))$b; mutate(d, across(b, ~ .x + 1))$b; mutate(d, across(b, ~ .x %>% sum()))$b
#-- more-17
library(dplyr, warn.conflicts = FALSE)
mutate(data.frame(. = 1:2), across(everything(), function(v) 4 %>% {sum(v)}))[[1]]
#-- more-18
library(dplyr, warn.conflicts = FALSE)
mutate(data.frame(. = 1:2), across(everything(), ~ 4 %>% {sum(.)}))[[1]]; mutate(data.frame(. = 1:2), across(everything(), ~ .x * 2))[[1]]; mutate(data.frame(. = 1:2), across(everything(), ~ sum(.)))[[1]]
#-- more-19
library(dplyr, warn.conflicts = FALSE)
f <- function(d) d %>% stack(select = x) %>% nrow(); f(data.frame(x = 1:3, y = 2:4))
#-- more-20
library(dplyr, warn.conflicts = FALSE)
v <- c("x"); data.frame(x=1:3,y=2:4) %>% stack(select=v); data.frame(x=1:3,y=2:4) %>% stack(select=-x); data.frame(x=1:3,y=2:4) %>% {k <- "y"; stack(., select=k)}
#-- more-21
library(dplyr, warn.conflicts = FALSE)
g <- c("a", "b", "a"); data.frame(x=1:3) %>% xtabs(~g, data=.); data.frame(x=1:3) %>% xtabs(x~g, data=.); data.frame(x=c(1,NA,3)) %>% xtabs(~x,data=.); data.frame(x=c(1,NA,3), h = c("u", "v", "v")) %>% xtabs(x~h,data=.)
#-- more-22
library(dplyr, warn.conflicts = FALSE)
x <- 1:3; data.frame(y = 2:4) %>% { x <- c(2, 4, 9); lm(y ~ x, data = .) } %>% { unname(.$coefficients) }; fo <- y ~ x; data.frame(y = 2:4) %>% { x <- c(2, 4, 9); unname(lm(fo, data = .)$coefficients) }
#-- more-23
library(dplyr, warn.conflicts = FALSE)
x <- c(1, 2, 4); fo <- y ~ x; unname(lm(fo, data.frame(y = 2:4))$coefficients); data.frame(y = 2:4) %>% lm(fo, data = .) %>% { unname(.$coefficients) }; fo %>% lm(data.frame(y = 2:4)) %>% { unname(.$coefficients) }
#-- more-24
library(dplyr, warn.conflicts = FALSE)
g <- c("a", "b", "a"); fo <- ~ g; data.frame(x=1:3) %>% { g <- c("z", "z", "z"); xtabs(fo, data=.) }
#-- more-25
library(dplyr, warn.conflicts = FALSE)
fo <- 1 %>% { x <- c(1, 2, 4); y ~ x }; lm(fo, data.frame(y = 2:4))
#-- more-26
library(dplyr, warn.conflicts = FALSE)
. <- c(1, 2, 4); data.frame(y = 2:4) %>% { unname(lm(y ~ x, data = data.frame(., x = 1:3))$coefficients) }
#-- more-27
library(dplyr, warn.conflicts = FALSE)
x <- 1; list(a = 1) %>% with({x <- 2; a}); x; x <- 1; NULL %>% within(x <- 2)
#-- more-28
library(dplyr, warn.conflicts = FALSE)
f <- function(d, m) { d %>% subset(a > m) %>% transform(z = a * m) %>% with(sum(z)) }; f(data.frame(a = 1:4), 2)
#-- more-29
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:3); d %>% with(function(x) x + a) %>% { .(1) }; d %>% with(a %>% sum(.)); d %>% with({ . <- 5; sum(a) + . }); d %>% with(nrow(.))
#-- more-30
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:3); d %>% subset(a > nrow(.) - 1); d %>% transform(n = nrow(.)); d %>% within({ n <- nrow(.) }); l <- list(q = 5); d %>% with(l$q + a)
#-- more-31
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(. = 1:3); d %>% with(length(.)); d %>% transform(n = length(.))
#-- column-named-dot-piped
library(dplyr, warn.conflicts = FALSE)
mutate(data.frame(a = 1:2, . = 3:4), across(everything(), ~ .x %>% sum(1)))
#-- base-function-parenthesized
library(dplyr, warn.conflicts = FALSE)
4 %>% (sum); 4 %>% (if (TRUE) sum else mean); 4 %>% (list(sum)[[1]])
