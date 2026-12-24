#-- pipe-formula-g1
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% aggregate(p ~ k, data = ., FUN = sum)
#-- pipe-formula-g2
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% aggregate(. ~ k, data = ., FUN = mean)
#-- pipe-formula-g3
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% aggregate(cbind(p, q) ~ k, data = ., FUN = sum)
#-- pipe-formula-g5
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% model.frame(log(p) ~ q + k, data = .)
#-- pipe-formula-g10
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% { v <- .$p * 2; aggregate(v ~ k, data = ., FUN = sum) }
#-- pipe-formula-g11
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% { v <- .$p * 2; model.frame(v ~ q, data = .) }
#-- pipe-formula-g26
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
h <- function(x) x * 3; d %>% aggregate(h(p) ~ k, data = ., FUN = sum); d %>% { h <- function(x) x; aggregate(h(p) ~ k, data = ., FUN = sum) }
#-- pipe-formula-g12
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
v <- c(1,1,1,1); f <- v ~ k; d %>% { v <- .$p * 2; aggregate(f, data = ., FUN = sum) }
#-- pipe-formula-h3
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% { model.frame(.$p ~ .$k) }
#-- pipe-formula-h6
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
f <- p ~ k; d %>% model.frame(f, data = .)
#-- pipe-formula-h8
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% { p <- .$p; k <- .$k; model.frame(p ~ k) }
#-- pipe-formula-h9
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% { p <- .$p; k <- .$k; model.matrix(~ k) }
#-- pipe-formula-h10
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% { p <- .$p; k <- .$k; d %>% { model.frame(p ~ k) } }
#-- pipe-formula-h11
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
p <- 5:8; d %>% { model.frame(p ~ q, data = .[c("q")]) }
#-- pipe-formula-h17
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% model.matrix(p ~ k, data = .) %>% dim
#-- pipe-formula-h18
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% model.matrix(~ k, data = .)
#-- pipe-formula-h19
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% model.matrix(~ k + q, .) %>% colnames
#-- pipe-formula-h21
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% aggregate(. ~ k, ., mean)
#-- pipe-formula-h22
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% aggregate(cbind(p, q) ~ k, ., mean) %>% names
#-- pipe-formula-h23
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% aggregate(p ~ k, ., sum) %>% aggregate(p ~ k, ., sum) %>% nrow
#-- pipe-formula-h25
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% subset(p > 1) %>% aggregate(p ~ k, data = ., FUN = sum)
#-- pipe-formula-h26
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% { f <- p ~ k; environment(f) } %>% ls
#-- pipe-formula-h29
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
f <- p ~ k; d %>% { identical(f, p ~ k) }
#-- pipe-formula-h33
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% { poly2 <- function(x) x^2; model.frame(log(p) ~ poly2(q), data = .) }
#-- pipe-formula-h34
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% { p <- .$q; aggregate(p ~ k, data = ., FUN = sum) }
#-- pipe-formula-h36
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
s <- 3; d %>% { aggregate(p * s ~ k, data = ., FUN = sum) }
#-- pipe-formula-h37
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
f <- p * s ~ k; s <- 3; d %>% aggregate(f, data = ., FUN = sum)
#-- pipe-formula-h50
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
p <- 9:12; d %>% { p <- 1:4; f <- formula("p ~ q"); model.frame(f, data = .["q"]) }
#-- pipe-formula-h2
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
f <- .$p ~ .$k; . <- data.frame(p = 9:10, k = c("u","v")); d %>% { model.frame(f) }
#-- pipe-formula-h14
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% { w <- .$p; f <<- w ~ q }; w <- 11:14; model.frame(f, data = d)
#-- pipe-formula-i1
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
f <- . ~ k; d %>% aggregate(f, data = ., FUN = sum)
#-- pipe-formula-i3
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
f <- p ~ .; d %>% model.frame(f, data = .)
#-- pipe-formula-i5
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
f <- cbind(p, q) ~ k; d %>% aggregate(f, data = ., FUN = sum)
#-- pipe-formula-i8
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% { f <- p ~ k; d %>% aggregate(f, data = ., FUN = sum) }
#-- pipe-formula-i10
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% { w <- .$p; f <- w ~ k; d %>% model.frame(f, data = .) }
#-- pipe-formula-i14
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
f <- ~ .; d %>% model.matrix(f, data = .) %>% dim
#-- pipe-formula-i15
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% model.matrix(~ ., data = .) %>% dim
#-- pipe-formula-i16
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% model.frame(~ ., data = .)
#-- pipe-formula-i22
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
w <- 11:14; d %>% { w <- 1:4; rm(w); f <- w ~ q; model.frame(f, data = .) }
#-- pipe-formula-i23
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% { w <- 1:4; f <- w ~ q; w <- 5:8; model.frame(f, data = .) }
#-- pipe-formula-j4
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
f <- p ~ . - k; d %>% model.matrix(f, data = .)
#-- pipe-formula-j5
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
f <- p ~ log(q) + .; d %>% model.frame(f, .)
#-- pipe-formula-j10
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
f <- terms(p ~ ., data = d); d %>% model.frame(f, .)
#-- pipe-formula-j12
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% { f <- terms(p ~ q); model.frame(f, .) }
#-- pipe-formula-j13
library(dplyr, warn.conflicts=FALSE); d <- data.frame(p = c(1,2,3,5), q = c(4,6,8,1), k = c("a","b","a","b"))
d %>% { p <- 1:4; f <- terms(p ~ q); model.frame(f, .["q"]) }
