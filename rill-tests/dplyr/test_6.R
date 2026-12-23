# Rill corpus: dplyr's verbs with arguments that come through a caller's `...`, lapply() or a parameter: each is
# evaluated in every group and every call, the data's columns first, then the variables where it was written.
#-- lapply-verbs
library(dplyr, warn.conflicts = FALSE)
l <- list(a = data.frame(v = 1:2, g = c("x", "y")), b = data.frame(v = 3:4, g = c("y", "x")))
lapply(l, filter, v > 1)[[2]]$v; lapply(l, mutate, w = v * 2)[[2]]$w; lapply(l, summarise, s = sum(v))[[2]]$s
lapply(l, arrange, g)[[2]]$v; lapply(l, arrange, desc(v))[[1]]$v; lapply(l, count, g)[[2]]; lapply(l, filter, v > 1, g == "x")[[2]]$v
Map(mutate, l, w = 5:6)[[2]]$w; x <- 5; lapply(l, mutate, w = v * x)[[2]]$w
#-- lapply-names
library(dplyr, warn.conflicts = FALSE)
l <- list(data.frame(v = 1:2, g = c("x", "y")), data.frame(v = 3:4, g = c("y", "x")))
names(lapply(l, mutate, v * 2)[[2]]); names(lapply(l, summarise, sum(v))[[2]]); names(lapply(l, select, k = v)[[2]])
lapply(l, group_by, g)[[2]] |> summarise(s = sum(v)); nm <- "v"; lapply(l, mutate, w = .data[[nm]] * 2)[[2]]$w
#-- dots-in-groups
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:4, g = c("x", "y", "x", "y")); f <- function(d, ...) summarise(d, ...); f(group_by(d, g), s = sum(v))$s
f <- function(d, ...) mutate(d, ...); f(group_by(d, g), s = sum(v))$s; f(group_by(d, g), w = n(), k = v / w)$k
f <- function(d, ...) filter(d, ...); f(group_by(d, g), v == max(v))$v; k <- 0
f <- function(d, ...) mutate(d, ...); f(group_by(d, g), w = {k <<- k + 1; k})$w; k
#-- dots-twice
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:2); f <- function(d, ...) { a <- mutate(d, ...); b <- mutate(data.frame(v = 10:11), ...); c(a$w, b$w) }; f(d, w = v * 2)
v <- 3; f <- function(d, ...) { r <- mutate(d, ...); c(r$w, list(...)$w) }; f(d, w = v * 2)
f <- function(d, ...) { z <- list(...); mutate(d, ...) }; f(d, w = v * 2)$w
#-- dots-through-functions
library(dplyr, warn.conflicts = FALSE)
l <- list(data.frame(v = 1:2), data.frame(v = 3:4)); h <- function(d, ...) mutate(d, ...)
f <- function(l, ...) lapply(l, h, ...); f(l, w = v * 2)[[2]]$w; f <- function(l) { k <- 2; lapply(l, mutate, w = v * k)[[2]]$w }; f(l)
f <- function(l, ...) lapply(l, function(z) summarise(z, ...)); f(l, s = sum(v))[[2]]$s
sapply(l, function(z, ...) nrow(filter(z, ...)), v > 1); f <- function(d, ...) h(d, ..., k = 1); f(l[[2]], w = v)
#-- dots-environment
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:2); q <- 3; f <- function(d, ...) { q <- 50; v <- 9; mutate(d, ...) }; f(d, z = q + v)$z
f <- function(d, ...) { g1 <- 5; mutate(d, ..., q = g1) }; f(d, w = v)
#-- dots-names-and-groups
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:4, g = c("x", "y", "x", "y")); f <- function(d, ...) mutate(d, ...); names(f(d, sum(v), k = v, v * 2))
f <- function(d, ...) group_by(d, ...) |> summarise(s = sum(v)); f(d, g); f <- function(d, ...) count(d, ..., sort = TRUE); f(d, g)
f <- function(d, ...) select(d, ...); names(f(d, -g)); names(f(d, k = g, v)); f <- function(d, ...) arrange(d, ...); f(d, g, desc(v))$v
f <- function(d, ...) d %>% group_by(g) %>% summarise(...); f(d, z = sum(v), m = max(v), .groups = "drop")
#-- dots-by-number
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:4, g = c("x", "y", "x", "y")); f <- function(d, ...) filter(d, ..1); f(d, v > 2)$v
f <- function(d, ...) mutate(d, z = ..1); f(d, v + 1)$z; f <- function(d, ...) mutate(d, z = ..1 + 1); v <- 5; f(d, v)$z
f <- function(d, ...) select(d, ..2); names(f(d, v, g))
#-- dots-tibble
library(dplyr, warn.conflicts = FALSE)
x <- 1:2; f <- function(...) tibble(...); f(x, y = x * 2, z = y + 1); lapply(1:2, tibble, b = 2)[[2]]$b
#-- parameter
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v = 1:4, g = c("x", "y", "x", "y")); v <- 100; f <- function(d, e) mutate(d, z = e); f(d, v * 2)$z
v <- 1; f <- function(d, k) d |> filter(v > k) |> mutate(z = k); f(d, v + 1); f <- function(d, k = v) mutate(d, z = k); f(d)$z
delayedAssign("p", v * 2); mutate(d, w = p)$w; f <- function(d, h) mutate(d, w = h(v)); f(d, sqrt)$w
#-- error-messages
library(dplyr, warn.conflicts = FALSE)
m <- function(x) tryCatch(x, error = function(e) cat(conditionMessage(e), "\n")); d <- data.frame(v = 1:2, g = c("x", "y"))
f <- function(d, e) mutate(d, z = e); m(f(d, v * 2)); f <- function(d, ...) mutate(d, ...); m(f(d, w = nosuch + 1))
f <- function(d, ...) filter(d, ...); m(f(group_by(d, g), v > nosuch))
#-- dots-refused-selection
library(dplyr, warn.conflicts = FALSE)
f <- function(d, ...) select(d, ...); names(f(data.frame(v = 1:2), starts_with("v")))
#-- labels-forwarded-1
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(mutate(d, .data$v)); names(mutate(d, .data[["v"]])); names(mutate(d, {v+1}))
#-- labels-forwarded-2
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(mutate(d, ifelse(v > 1, "aaaaaaaaaaaaaaaaaaaaaaaaaaaaa", "bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb")))
#-- labels-forwarded-3
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(mutate(d, v + 1111111111 + 1111111111 + 1111111111 + 1111111111 + 1111111111 + 1111111111 + 1111111111))
#-- labels-forwarded-4
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(mutate(d, if (TRUE) 1 else 2))
#-- labels-forwarded-5
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(mutate(d, (v+1))); names(mutate(d, -v)); names(mutate(d, v %% 2)); names(mutate(d, "a")); names(mutate(d, 1L)); names(mutate(d, 1.5)); names(mutate(d, TRUE)); names(mutate(d, NA))
#-- labels-forwarded-6
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(do.call(f, list(1:2, c("a","b"), c(1.5,2), c(TRUE,FALSE))))
#-- labels-forwarded-7
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(do.call(f, list(factor(c("a","b"))))); names(do.call(f, list(as.Date(c("2020-01-01","2020-01-02")))))
#-- labels-forwarded-8
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(do.call(f, list(1L, "z", 2.5)))
#-- labels-forwarded-9
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(do.call(tibble, list(1:2, c("a","b"))))
#-- labels-forwarded-10
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(tibble(1:2, c("a","b")))
#-- labels-forwarded-11
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
g <- function(...) tibble(...); `a b` <- 1; names(g(`a b`)); names(tibble(`a b`)); names(g(1:3))
#-- labels-forwarded-12
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(mutate(d, `a b` = 1, `a b`)); names(f(`a b` = 1, `a b`))
#-- labels-forwarded-13
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
nm <- "v"; names(f(.data[[nm]]+1)); names(mutate(d, .data[[nm]] + 1)); names(mutate(d, .data[[nm]]))
#-- labels-forwarded-14
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
k <- 0; d2 <- group_by(data.frame(v=1:4,g=c(1,2,1,2)),g); summarise(d2, s=sum(.data[[{k<<-k+1; if(k==1)"v" else "g"}]]))$s; k
#-- labels-forwarded-15
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
k <- 0; names(lapply(list(d,d),tally,name={k<<-k+1;paste0("n",k)})[[2]]); k
#-- labels-forwarded-16
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
k <- 0; lapply(list(d,d),count,v,sort={k<<-k+1;TRUE}) |> length(); k
#-- labels-forwarded-17
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
k <- 0; lapply(list(d,d),group_by,v,.add={k<<-k+1;TRUE}) |> length(); k
#-- labels-forwarded-18
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
h <- function(...) group_by(d, ...); show(h(k=v%%2)); show(h(v%%2)); show(h(v)); show(h(zz)); show(h({v}))
#-- labels-forwarded-19
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
h <- function(...) group_by(d, ...); z <- 7; show(h(z)); show(h(k=z)); show(h(k=v*z))
#-- labels-forwarded-20
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
v <- 50; f4 <- function(d, ...) mutate(d, z = sum(...)); show(f4(d, v)); f5 <- function(d, ...) filter(d, v > max(...)); show(f5(d, v)); f6 <- function(d, ...) mutate(d, z = sum(v, ...)); show(f6(d, v))
#-- labels-forwarded-21
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
v <- 50; f4 <- function(d, ...) mutate(d, z = paste(...)); show(f4(d, v)); f4 <- function(d, ...) summarise(d, z = mean(...)); show(f4(d, v, na.rm = TRUE)); f4 <- function(d, ...) summarise(d, z = mean(v, ...)); show(f4(d, na.rm = TRUE))
#-- labels-forwarded-22
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
v <- 50; f4 <- function(d, k) mutate(d, z = sum(k)); show(f4(d, v)); f4 <- function(d, k) mutate(d, z = sum(k, v)); show(f4(d, v))
#-- labels-forwarded-23
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
v <- 50; f4 <- function(d, ...) mutate(d, z = ..1); show(f4(d, v)); f4 <- function(d, ...) mutate(d, z = ..1 + 1); show(f4(d, v)); f4 <- function(d, ...) mutate(d, z = list(...)[[1]]); show(f4(d, v))
#-- labels-pronoun-1
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(mutate(d, 1+{v})); names(mutate(d, ({v}))); names(mutate(d, -{v})); names(mutate(d, abs({v})))
#-- labels-pronoun-2
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(mutate(d, .data$v + 1)); names(mutate(d, .data[["v"]] * 2)); names(mutate(d, -.data$v))
#-- labels-pronoun-3
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, {stop("x")})); show(f({stop("x")})); show(f(.data$v + "a")); show(f(z={v+"a"})); show(mutate(d, z={v+"a"}))
#-- labels-pronoun-4
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z=.data[[stop("oops")]])); nn<-"zz"; show(mutate(d, z=.data[[nn]])); show(f(z=.data[[nn]])); show(f(.data[[nn]])); show(mutate(d, .data$zz))
#-- labels-pronoun-5
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
k<-0; h<-function(...) summarise(d, ...); h(a=sum(.data[[{k<<-k+1;"v"}]])); k
#-- labels-pronoun-6
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(mutate(d, v > 1 & v < 100000000000 & v < 200000000000 & v < 300000000000 & v < 4000000)); names(mutate(d, v*1000000000000+v*2000000000000+v*3000000000+v*4000)); names(mutate(d, pmax(v,1000000000000+v,2000000000000+v,3000000000+v,40000+1))); 
#-- labels-pronoun-7
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(mutate(d, v*1000000000000+v*2000000000000+v*3000000000+v)); names(mutate(d, v*1000000000000+v*2000000000000+v*3000000000+v*4)); names(mutate(d, v*1000000000000+v*2000000000000+v*3000000000+v*44))
#-- labels-pronoun-8
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(mutate(d, !(v > 1000000000000 & v < 100000000000 & v < 200000000000 & v < 30000))); names(mutate(d, (v > 1000000000000 & v < 100000000000 & v < 200000000000 & v < 30000)))
#-- labels-pronoun-9
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(mutate(d, .data$v)); names(count(d, .data$v)); names(count(d, .data[["v"]])); names(group_by(d, .data$v)); group_vars(group_by(d, .data$v)); names(summarise(d, .data$v[1])); show(names(summarise(group_by(d,v), .data$v)))
#-- labels-pronoun-10
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(names(tibble(a=1, .data$a))); show(names(tibble(a=1:2, .data[["a"]])))
#-- labels-pronoun-11
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
d9<-data.frame(v=1:2,w=3:4); names(select(d9, "w")); h<-function(...) select(d9, ...); names(h(w)); names(h(-v)); names(h(x=w)); names(h(c(w,v)))
#-- labels-long-1
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z = "a" + v + 1111111111 + 1111111111 + 1111111111 + 1111111111 + 1111111111 + 1111111111 + 1111111111))
#-- labels-long-2
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, abs("a" + v + 1111111111 + 1111111111 + 1111111111 + 1111111111 + 1111111111 + 1111111111 + 1111111111)))
#-- labels-long-3
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, `a b` = 1, `a b` + "a")); show(mutate(d, `a b` = 1, `c d`)); show(mutate(d, zz)); show(mutate(d, `a b`="a"+1))
#-- labels-long-4
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(filter(d, {stop("x")})); show(filter(d, .data[["zz"]] > 1)); show(filter(d, `c d` > 1)); show(filter(d, zz)); show(summarise(d, {stop("x")})); show(summarise(d, a = {v}))
#-- labels-long-5
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
v <- 50; f4 <- function(d, ...) mutate(d, z = sum(...)); show(f4(d, v+1)); show(f4(d, stop("x"))); f4 <- function(d, ...) mutate(d, z = {if (FALSE) sum(...); 1}); show(f4(d, stop("x")))
#-- labels-long-6
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
v <- 50; f7 <- function(d, ...) mutate(d, z = sapply(v, sum, ...)); show(f7(d, v)); show(f7(d, 1))
#-- labels-long-7
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
v <- 50; g <- function(d, k) mutate(d, z = k); show(g(d, v)); g <- function(d, k) filter(d, v == k); show(g(d, v - 49)); g <- function(d, k) summarise(d, z = mean(v) + k); show(g(d, v))
#-- forwarded-more-1
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(mutate(d, v - {1L})); names(mutate(d, v * {1L})); names(mutate(d, v / {1L})); names(mutate(d, v ^ {1L})); names(mutate(d, v & {1L})); names(mutate(d, v == {1L})); names(mutate(d, v %% {1L})); names(mutate(d, v %/% {1L})); names(mutate(d, v %in% {1L}))
#-- forwarded-more-2
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(mutate(d, v < {1L})); names(mutate(d, v >= {1L})); names(mutate(d, v != {1L})); names(mutate(d, v > {1L})); names(mutate(d, v <= {1L})); names(mutate(d, TRUE && {TRUE})); names(mutate(d, FALSE || {TRUE})); names(mutate(d, v | {1L}))
#-- forwarded-more-3
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(mutate(d, !{v})); names(mutate(d, +{v})); names(mutate(d, d$v[{1}])); names(mutate(d, d[["v"]][[{1}]])); names(mutate(d, ({v}))); names(mutate(d, abs({v})));names(mutate(d, c(a={1})))
#-- forwarded-more-4
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(mutate(d, pmax(v, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11))); names(mutate(d, pmax(v, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11, 11)))
#-- forwarded-more-5
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
names(do.call(tibble, list(integer(0)))); names(do.call(tibble, list(c(a=1L,b=2L)))); names(do.call(tibble, list(NA))); names(do.call(tibble, list(NA_character_))); names(do.call(tibble, list(c(1i,2i))))
#-- forwarded-more-6
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
g <- function(...) lapply(list(d), mutate, z = ..1); v <- 10; g(v + 1)[[1]]$z; h <- function(...) g(z = ..1); h(v + 1)[[1]]$z; h2 <- function(...) g(...); h2(v+1)[[1]]$z; h3 <- function(a, ...) lapply(list(d), mutate, z = ..2)[[1]]$z; h3(1, 2, v * 3)
#-- forwarded-more-7
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
g <- function(...) count(d, ..1); g(v); g <- function(...) group_by(d, ..1); group_vars(g(v)); g <- function(...) group_by(d, k = ..1); group_vars(g(v * 2)); g <- function(...) select(d, ..1); names(g(v))
#-- forwarded-more-8
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
g <- function(...) { list(...); mutate(d, z = ..1) }; v <- 10; g(5)$z; show(g(v)$z)
#-- forwarded-more-9
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
g <- function(k, ...) mutate(d, z = ..1); v<-10; g(1, 3)$z; show(g(1)); show(mutate(d, z = ..1))
#-- forwarded-more-10
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
h <- function(...) tally(d, ...); h(name = "v2"); k <- 0; h(name = {k <<- k + 1; "q"}); k; v <- "col"; h(name = v); s <- function(...) count(d, v, ...); sort <- TRUE; s(sort = sort)
#-- forwarded-more-11
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
d2 <- group_by(data.frame(v=1:4,g=c(1,2,1,2)),g); h <- function(...) summarise(d2, ...); v <- "drop"; group_vars(h(s = sum(v), .groups = v)); group_vars(h(s = sum(v), .groups = "keep"))
#-- forwarded-more-12
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
v <- 50; f4 <- function(d, ...) mutate(d, z = sapply(v, sum, ...)); f4(d, v); f4 <- function(d, ...) mutate(d, z = sapply(v, sum, v, ...)); f4(d, v); f4 <- function(d, ...) mutate(d, z = do.call(sum, list(...))); f4(d, v)
#-- forwarded-more-13
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z = {`a b` <- 1; `a b` + "x"})); show(mutate(d, z = sum("a"))); show(mutate(d, `q r` = stop("x"))); show(filter(d, stop("y") > 1)); show(mutate(group_by(d, v), z = stop("q")))
#-- forwarded-more-14
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, .data[["v"]] * "a")); show(mutate(d, .data[["v"]] * "a" + 1111111111 + 1111111111 + 1111111111 + 1111111111 + 1111111111))
#-- forwarded-more-15
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
mutate(d, "a"); mutate(d, NULL); mutate(d, .data$v * 2L); tibble(x = 1:2, y = .data$x, .data$x + 1L); g <- function(n) mutate(d, .data[[n]] * 2L); g("v")
#-- forwarded-more-16
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); f <- function(...) mutate(d, ...); show <- function(e) tryCatch(print(e), error=function(e) cat("ERR", conditionMessage(e), "\n"))
d %>% mutate(. , w = 2) %>% mutate(nrow(.)); d %>% mutate(z = nrow(.)); d %>% filter(v > nrow(.) - 1)
#-- error-call-1
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); show <- function(e) tryCatch(e, error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z = log("a")))
#-- error-call-2
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); show <- function(e) tryCatch(e, error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z = d[["q"]][[3]]))
#-- error-call-3
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); show <- function(e) tryCatch(e, error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z = v[[5]]))
#-- error-call-4
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); show <- function(e) tryCatch(e, error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z = -"a"))
#-- error-call-5
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); show <- function(e) tryCatch(e, error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z = !"a"))
#-- error-call-6
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); show <- function(e) tryCatch(e, error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z = "a" %% 2))
#-- error-call-7
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); show <- function(e) tryCatch(e, error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z = ("a" + 1)))
#-- error-call-8
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); show <- function(e) tryCatch(e, error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z = if ("x") 1))
#-- error-call-9
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); show <- function(e) tryCatch(e, error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z = if (NA) 1))
#-- error-call-10
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); show <- function(e) tryCatch(e, error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z = rep(1:2, times = -1)))
#-- error-call-11
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); show <- function(e) tryCatch(e, error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z = matrix(1:4, 2) %*% 1:3))
#-- error-call-12
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); show <- function(e) tryCatch(e, error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z = nosuch(1)))
#-- error-call-13
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); show <- function(e) tryCatch(e, error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z = mean()))
#-- error-call-14
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); show <- function(e) tryCatch(e, error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z = v[1, 2]))
#-- error-call-15
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); show <- function(e) tryCatch(e, error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z = sum(1, "a", 1111111111, 1111111111, 1111111111, 1111111111, 1111111111, 1111111111)))
#-- error-call-16
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); show <- function(e) tryCatch(e, error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z = "a" & TRUE))
#-- error-call-18
library(dplyr, warn.conflicts = FALSE); d <- data.frame(v=1:2); show <- function(e) tryCatch(e, error=function(e) cat("ERR", conditionMessage(e), "\n"))
show(mutate(d, z = "a" + 1111111111 * (1111111111 + 1111111111 + 1111111111 + 1111111111 + 1111111111)))
#-- injection-refused
library(dplyr, warn.conflicts = FALSE)
k <- 2; mutate(data.frame(v = 1:2), w = !!k)
#-- embrace-refused
library(dplyr, warn.conflicts = FALSE)
f <- function(x) mutate(data.frame(v = 1:2), z = {{ x }}); f(v * 2)
#-- with-callback-inside-a-verb
library(dplyr, warn.conflicts = FALSE)
l <- list(data.frame(v = 1:2), data.frame(w = 1)); v <- 10; d <- data.frame(v = c(100, 200))
mutate(d, z = sapply(l, with, sum(v))); summarise(d, z = sum(sapply(l, with, sum(v))))
