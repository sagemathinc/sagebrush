#-- pipe-across-dot-nested-across
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, z = sum(across(a, ~ .x %>% sum(., 1))))
#-- pipe-across-dot-across-column-taken
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, x = across(a, ~ .x %>% sum(., 1))$a)
#-- pipe-across-dot-across-in-parentheses
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, (across(a, ~ .x %>% sum(., 1))))
#-- pipe-across-dot-across-in-braces
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, { across(a, ~ .x %>% sum(., 1)) })
#-- pipe-across-dot-function-of-dot
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, across(a, function(.) sum(.) %>% sum(., 1)))
#-- pipe-across-dot-across-piped-on
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, across(a, ~ .x %>% sum(., 1)) %>% sum(., 1))
#-- pipe-across-dot-if-any-filter
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
d %>% filter(if_any(a, ~ .x %>% sum(., 1) > 5))
#-- pipe-across-dot-if-any-two-columns
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
filter(d, if_any(c(a, b), ~ .x %>% sum(., 1) > 15))
#-- pipe-across-dot-beside-a-field
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
v <- list(b = 40); mutate(d, across(a, ~ .x %>% sum(., v$b)))
#-- pipe-across-dot-after-another-step
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, z = sum(across(a, ~ .x %>% sum(1) %>% { . * 2 })))
#-- pipe-across-dot-group-by-across
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
group_by(d, across(a, ~ .x %>% sum(., 1)))
#-- pipe-across-dot-everyday-steps
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, across(a, ~ .x %>% round(1))); mutate(d, across(a, ~ round(.x, 1))); mutate(d, z = rowSums(across(c(a, b), ~ .x %>% round(1)))); filter(d, if_any(c(a, b), ~ .x %>% round(1) > 3))
#-- pipe-across-dot-of-braces
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, z = sum(across(a, ~ .x %>% { . * 2 }))); mutate(d, across(a, function(.) sum(.) %>% sum(1)))
#-- pipe-across-dot-predicate-not-alone
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
filter(d, !if_any(a, ~ .x %>% sum(., 1) > 5)); filter(d, if_any(a, ~ .x %>% sum(., 1) > 5) & TRUE); mutate(d, k = if_all(c(a, b), ~ .x %>% sum(., 1) > 5))
#-- pipe-across-dot-function-nested
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, z = sum(across(a, function(.) sum(.) %>% sum(., 1)))); mutate(d, (across(a, function(.) sum(.) %>% sum(., 1))))
#-- pipe-across-dot-function-of-x
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, across(a, function(x) x %>% sum(., 1))); mutate(d, across(a, function(., k = 2) sum(.) %>% sum(., k)))
#-- pipe-across-dot-called-as-it-stands
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, across(a, ~ return(.x %>% sum(., 1)))); mutate(d, across(a, ~ ..1 %>% sum(., 1))); mutate(d, across(a, ~ if (TRUE) .x %>% sum(., 1) else .y))
#-- pipe-across-dot-beside-a-call-of-get
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, across(a, ~ .x %>% sum(., get("b"))))
#-- pipe-across-dot-beside-a-column-named-get
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, get = 3:4); quote <- 5
mutate(d, across(a, ~ .x %>% sum(., get))); mutate(d, across(a, ~ .x %>% sum(., quote)))
