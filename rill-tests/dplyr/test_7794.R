#-- pipe-inner-dot-mutate
library(dplyr, warn.conflicts = FALSE)
mutate(data.frame(cap = c(10, 20), value = c(-1, 5)), z = cap %>% pmin(., value %>% pmax(0, .)))$z
#-- pipe-inner-dot-with
library(dplyr, warn.conflicts = FALSE)
with(data.frame(a = 1:3, b = c(4, NA, 6)), a %>% sum(b %>% sum(., na.rm = TRUE)))
#-- pipe-inner-dot-top
library(dplyr, warn.conflicts = FALSE)
a <- 1
b <- 2
a %>% c(b %>% c(9, .))
a %>% c(., b %>% c(., .), .)
a %>% c(b %>% c(3 %>% c(., .), .), .)
#-- pipe-inner-left-dot
library(dplyr, warn.conflicts = FALSE)
with(list(a = 1, b = 2), a %>% c((. + 1) %>% c(., 7), .))
1 %>% c(sum(., 4) %>% c(0, .))
#-- pipe-inner-dot-in-call
library(dplyr, warn.conflicts = FALSE)
with(list(a = 1, b = 2), a %>% c(., paste(b %>% paste(., .), .)))
#-- pipe-inner-dot-piped-verb
library(dplyr, warn.conflicts = FALSE)
data.frame(a = c(1, 7), b = c(3, 4)) %>% mutate(z = a %>% pmin(b, .), n = nrow(.))
#-- pipe-from-dot-refused
library(dplyr, warn.conflicts = FALSE)
. <- 5
f <- . %>% sum(1)
f(3)
