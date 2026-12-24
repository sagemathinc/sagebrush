#-- pipe-dot-in-function
library(dplyr, warn.conflicts = FALSE)
5 %>% sum(sapply(1:2, function(v) v + .))
f <- function(k) k %>% c(sapply(1:2, function(v) v * .), .)
f(3)
g <- 5 %>% (function(x) function(y) x + y)
g(1)
h <- 5 %>% list(function(y) y * .)
h[[2]](4)
#-- pipe-dot-in-function-of-that-name
library(dplyr, warn.conflicts = FALSE)
5 %>% sum(sapply(1:2, function(.) . + 1))
5 %>% c(sapply(1:2, function(v) v %>% sum(., 1)), .)
#-- pipe-dot-in-function-in-verb
library(dplyr, warn.conflicts = FALSE)
mutate(data.frame(a = 1:3), z = a %>% sapply(1:3, function(i, w) w[i] * 2, .))
mutate(data.frame(a = 1:3), z = a %>% rev() %>% c(sapply(0:0, function(i) sum(.) + i)[0], .))
