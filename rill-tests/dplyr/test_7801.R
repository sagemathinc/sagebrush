#-- pipe-across-l1
library(dplyr, warn.conflicts=FALSE); d <- data.frame(a = 1:2, b = 3:4, g = c("u","v"))
mutate(d, across(c(a, b), ~ .x %>% { . + 1 } %>% { . * 2 }))
#-- pipe-across-l5
library(dplyr, warn.conflicts=FALSE); d <- data.frame(a = 1:2, b = 3:4, g = c("u","v"))
mutate(d, across(c(a, b), ~ .x %>% sum(., .x)))
#-- pipe-across-l7
library(dplyr, warn.conflicts=FALSE); d <- data.frame(a = 1:2, b = 3:4, g = c("u","v"))
mutate(d, across(c(a, b), ~ .x %>% { x <- . * 2; x + . }))
#-- pipe-across-l8
library(dplyr, warn.conflicts=FALSE); d <- data.frame(a = 1:2, b = 3:4, g = c("u","v"))
x <- 5; mutate(d, across(c(a, b), ~ .x %>% { x <- . * 2; x })); x
#-- pipe-across-l12
library(dplyr, warn.conflicts=FALSE); d <- data.frame(a = 1:2, b = 3:4, g = c("u","v"))
mutate(d, across(c(a, b), ~ 3 %>% sum(.x, .)))
#-- pipe-across-l13
library(dplyr, warn.conflicts=FALSE); d <- data.frame(a = 1:2, b = 3:4, g = c("u","v"))
mutate(d, across(c(a, b), ~ 3 %>% { sum(.x) + . }))
#-- pipe-across-l16
library(dplyr, warn.conflicts=FALSE); d <- data.frame(a = 1:2, b = 3:4, g = c("u","v"))
mutate(d, across(c(a, b), ~ . + (2 %>% { . * 10 })))
#-- pipe-across-l17
library(dplyr, warn.conflicts=FALSE); d <- data.frame(a = 1:2, b = 3:4, g = c("u","v"))
mutate(d, across(c(a, b), ~ . + (2 %>% sum(.))))
#-- pipe-across-l20
library(dplyr, warn.conflicts=FALSE); d <- data.frame(a = 1:2, b = 3:4, g = c("u","v"))
mutate(d, across(c(a, b), function(x) { y <- x %>% { x <- 0; . + x }; x + y }))
#-- pipe-across-l29
library(dplyr, warn.conflicts=FALSE); d <- data.frame(a = 1:2, b = 3:4, g = c("u","v"))
d %>% { mutate(., across(c(a, b), ~ . * 2)) }
#-- pipe-across-l34
library(dplyr, warn.conflicts=FALSE); d <- data.frame(a = 1:2, b = 3:4, g = c("u","v"))
d %>% { k <- 10; mutate(., across(c(a, b), ~ .x %>% sum(k))) }
#-- pipe-across-l44
library(dplyr, warn.conflicts=FALSE); d <- data.frame(a = 1:2, b = 3:4, g = c("u","v"))
d %>% group_by(g) %>% mutate(across(c(a, b), ~ .x %>% { . / sum(.) }))
#-- pipe-across-l46
library(dplyr, warn.conflicts=FALSE); d <- data.frame(a = 1:2, b = 3:4, g = c("u","v"))
d %>% group_by(g) %>% group_map(~ .x %>% { sum(.$a) })
#-- pipe-across-l53
library(dplyr, warn.conflicts=FALSE); d <- data.frame(a = 1:2, b = 3:4, g = c("u","v"))
mutate(d, across(c(a, b), ~ b %>% { sum(., .x) }))
#-- pipe-across-l56
library(dplyr, warn.conflicts=FALSE); d <- data.frame(a = 1:2, b = 3:4, g = c("u","v"))
g <- function(d, k) d %>% mutate(across(c(a, b), ~ .x %>% { . + k })); g(d, 5)
#-- field-named-dot
library(dplyr, warn.conflicts=FALSE); d <- data.frame(a = 1:2, b = 3:4); v <- list(a = 10, . = 30)
mutate(d, across(a, ~ v$.))
#-- field-named-dot-outside-across
library(dplyr, warn.conflicts=FALSE); d <- data.frame(a = 1:2, b = 3:4); v <- list(a = 10, . = 30)
mutate(d, y = 2 %>% sum(., v$.)); v %>% { .$. }; mutate(d, across(a, function(x) 2 %>% sum(., v$.)))
