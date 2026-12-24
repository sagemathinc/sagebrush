# %>% in the functions of across() and in the right-hand side of another %>%: whose `.` a dot is (dplyr 1.2.1,
# magrittr 2.0.4 on R 4.5.3).
#-- dot-formula-is-the-column
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, across(c(a, b), ~ .x %>% sum(., 1)))
mutate(d, across(c(a, b), ~ . %>% sum(1, .)))
mutate(d, across(c(a, b), ~ (.x * 10) %>% sum(sum(.), 1)))
mutate(d, across(c(a, b), ~ 2 %>% sum(., 1)))
mutate(d, across(c(a, b), ~ .x %>% sum(1) %>% sum(., 2)))
mutate(d, across(c(a, b), ~ .x %>% sum(2 %>% sum(., 1))))
mutate(d, across(a, ~ b %>% sum(., 1)))
mutate(d, across(c(a, b), ~ { z <- .x * 10; z %>% sum(., 1) }))
#-- dot-formula-in-other-places
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, across(c(a, b), list(f = ~ .x %>% sum(., 1))))
summarise(d, across(c(a, b), ~ .x %>% sum(., 1)))
summarise(group_by(data.frame(k = c(1, 1, 2), a = c(1, 2, 4)), k), across(a, ~ .x %>% sum(., 1)))
filter(d, if_any(c(a, b), ~ .x %>% sum(., 1) > 15))
select(d, where(~ .x %>% sum(., 1) > 5))
#-- dot-function-of-another-name
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, across(c(a, b), function(x) x %>% sum(., 1)))
mutate(d, across(c(a, b), \(x) x %>% sum(x, .)))
mutate(d, across(c(a, b), function(x, y) x %>% sum(., 1)))
#-- dot-function-named-dot
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, across(c(a, b), function(.) sum(.) %>% sum(1)))
#-- dot-function-named-dot-at-the-left
library(dplyr, warn.conflicts = FALSE)
mutate(data.frame(a = 1:2, b = 3:4), across(c(a, b), function(.) . %>% sum(., 1)))
#-- dot-formula-called-as-it-stands
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, across(c(a, b), ~ return(.x %>% sum(., 1))))
mutate(d, across(c(a, b), ~ ..1 %>% sum(., 1)))
mutate(d, across(c(a, b), ~ if (FALSE) .y else .x %>% sum(., 1)))
mutate(d, across(c(a, b), ~ (.x + ..1) %>% sum(., 1)))
#-- dot-without-a-dot-of-its-own
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, across(c(a, b), ~ .x %>% sum(1)))
mutate(d, across(c(a, b), ~ .x %>% sum(.x, 1)))
mutate(d, across(c(a, b), ~ .x %>% `-`(mean(.))))
#-- dot-formula-error
library(dplyr, warn.conflicts = FALSE)
mutate(data.frame(a = 1:2), across(a, ~ .x %>% sum(., "z")))
#-- dot-formula-assigns-dot
library(dplyr, warn.conflicts = FALSE)
mutate(data.frame(a = 1:2), across(a, ~ { . <- 3; .x %>% sum(., 1) }))
#-- dot-formula-quotes-dot
library(dplyr, warn.conflicts = FALSE)
mutate(data.frame(a = 1:2), across(a, ~ .x %>% paste(quote(.))))
#-- dot-of-an-inner-pipe
library(dplyr, warn.conflicts = FALSE)
5 %>% sum(2 %>% sum(., 1)); 5 %>% sum(., 2 %>% sum(., 1)); 5 %>% sum((.) %>% sum(2))
c(1, 2) %>% sum(length(.) %>% sum(., 1))
#-- dot-in-a-function-inside
library(dplyr, warn.conflicts = FALSE)
5 %>% sum(sapply(1:2, function(.) . + 1))
#-- dot-alone-at-the-left
library(dplyr, warn.conflicts = FALSE)
sapply(1:2, . %>% sum(1))
#-- dot-alone-at-the-left-bound
library(dplyr, warn.conflicts = FALSE)
f <- function(.) is.function(. %>% sum(1))
f(2)
#-- dot-alone-as-across-function
library(dplyr, warn.conflicts = FALSE)
mutate(data.frame(a = 1:2, b = 3:4), across(c(a, b), . %>% sum(1)))
#-- dot-left-as-it-is-predicates
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
filter(d, !if_any(a, ~ .x %>% sum(., 1) > 5))
mutate(d, flag = if_all(c(a, b), ~ .x %>% sum(., 1) > 5)); summarise(d, flag = if_any(c(a, b), ~ .x %>% sum(., 1) > 8))
#-- dot-left-as-it-is-functions
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, z = sum(across(a, function(.) sum(.) %>% sum(., 1))))
arrange(d, across(a, function(.) if (sum(.) %>% sum(., 1) > 5) -. else .))
.x <- 10; mutate(d, across(a, function(.) sum(.) %>% sum(get(".x")))); mutate(d, across(a, function(.) sum(.) %>% sum(.x)))
#-- dot-left-as-it-is-formulas
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, across(a, ~ if (FALSE) ..3 else .x %>% sum(., 1))); mutate(d, across(a, ~ if (FALSE) ..10 else .x %>% sum(., 1)))
mutate(data.frame(. = 1:2), across(everything(), ~ 2 %>% sum(., 1)))
mutate(d, across(a, ~ sum(.) %>% sum(pick(b)$b))); mutate(data.frame(a = 1:2, pick = 3:4), across(a, ~ sum(.) %>% sum(pick)))
mutate(d, across(a, ~ { . <- . * 2; sum(.) %>% sum(1) }))
#-- dot-formula-with-the-callers-dots
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
f <- function(...) mutate(d, across(a, ~ .x %>% sum(., ...))); f(1); f(1, 5)
#-- dot-formula-with-two-sides
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
mutate(d, across(a, a ~ .x %>% sum(., 1)))
#-- dot-as-a-field-name
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2, b = 3:4)
v <- list(a = 10, .x = 20); mutate(d, across(a, ~ 2 %>% sum(., v$.)))
#-- dot-beside-a-column-named-quote
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(cost = c(3.4, 4.2), quote = c(2, 5), get = c(9, 1))
mutate(d, across(cost, ~ .x %>% round() %>% pmax(., quote))); mutate(d, across(cost, ~ .x %>% round() %>% pmax(., get)))
summarise(d, across(cost, ~ .x %>% sum(., quote)))
#-- dot-beside-a-variable-named-quote
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(cost = c(3.4, 4.2)); eval <- c(2, 5)
mutate(d, across(cost, ~ .x %>% round() %>% pmax(., eval)))
f <- function(quote) mutate(d, across(cost, ~ .x %>% round() %>% pmax(., quote))); f(c(2, 5))
