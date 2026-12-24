#-- pipe-return-last
library(dplyr, warn.conflicts = FALSE)
h <- function(x) { x %>% return() }; h(3)
#-- pipe-return-after-a-step
library(dplyr, warn.conflicts = FALSE)
h <- function(x) x %>% sum(1) %>% return(); h(3)
#-- pipe-return-leaves-the-pipe-alone
library(dplyr, warn.conflicts = FALSE)
h <- function(x) { x %>% return(); 9 }; h(3)
#-- pipe-return-by-name-alone
library(dplyr, warn.conflicts = FALSE)
h <- function(x) { y <- x %>% return; y + 1 }; h(3); 3 %>% return()
#-- pipe-return-of-a-verb
library(dplyr, warn.conflicts = FALSE)
h <- function(d) { d %>% filter(a > 1) %>% return() }; h(data.frame(a = 1:2))
#-- pipe-return-and-on-exit
library(dplyr, warn.conflicts = FALSE)
h <- function(x) { on.exit(cat('bye\n')); x %>% return() }; h(3)
#-- pipe-return-in-loops-and-if
library(dplyr, warn.conflicts = FALSE)
h <- function(x) { for (i in 1:3) i %>% return(); if (x > 2) x %>% return(); c(1, x %>% return(), 5) }; h(3)
#-- pipe-return-in-braces-of-a-pipe
library(dplyr, warn.conflicts = FALSE)
h <- function(x) { x %>% { y <- .; y %>% return(); 4 } }; h(3)
#-- pipe-return-recursive
library(dplyr, warn.conflicts = FALSE)
h <- function(n) { if (n == 0) return(1); (n * h(n - 1)) %>% return() }; h(5)
#-- pipe-return-invisible
library(dplyr, warn.conflicts = FALSE)
h <- function(x) { x %>% invisible() %>% return() }; h(3); (h(3))
#-- pipe-return-inside-a-chain
library(dplyr, warn.conflicts = FALSE)
tryCatch(3 %>% return() %>% sum(1), error = function(e) conditionMessage(e)); (3 %>% return()) %>% sum(1)
#-- pipe-return-in-across
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(a = 1:2); mutate(d, across(a, ~ .x %>% return())); mutate(d, across(a, function(v) { v %>% return(); 9 }))
#-- pipe-return-with-an-argument-too
library(dplyr, warn.conflicts = FALSE)
h <- function(x) { x %>% return(1) }; h(3)
