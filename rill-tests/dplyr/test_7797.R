#-- pipe-env-c29
library(dplyr, warn.conflicts = FALSE)
f <- function(...) 4 %>% { c(., ...) }; f(1,2)
#-- pipe-env-c31
library(dplyr, warn.conflicts = FALSE)
1:3 %>% { . * 2 } %>% sum(.) %>% { . -> q; q }
#-- pipe-env-c32
library(dplyr, warn.conflicts = FALSE)
4 %>% { warning("w"); 1 }
#-- pipe-env-d1
library(dplyr, warn.conflicts = FALSE)
4 %>% c({stop("no")})
#-- pipe-env-d2
library(dplyr, warn.conflicts = FALSE)
4 %>% c({y <- 1; stop("no")})
#-- pipe-env-d3
library(dplyr, warn.conflicts = FALSE)
x <- 1:2; x %>% data.frame()
#-- pipe-env-d4
library(dplyr, warn.conflicts = FALSE)
x <- 1:2; x %>% data.frame(b=3:4)
#-- pipe-env-d5
library(dplyr, warn.conflicts = FALSE)
f <- function(x, y) c(deparse(substitute(x)), deparse(substitute(y))); a <- 4; a %>% f(3); a %>% f(3, .); a %>% f(. + 1); a %>% f
#-- pipe-env-d6
library(dplyr, warn.conflicts = FALSE)
f <- function(x) match.call(); a <- 4; a %>% f; a %>% f()
#-- pipe-env-d10
library(dplyr, warn.conflicts = FALSE)
a <- 4; a %>% cbind(b=2)
#-- pipe-env-d11
library(dplyr, warn.conflicts = FALSE)
c(a=1) %>% list(z=3) %>% str
#-- pipe-env-d12
library(dplyr, warn.conflicts = FALSE)
4 %>% {}
#-- pipe-env-d13
library(dplyr, warn.conflicts = FALSE)
4 %>% { .; 5 }
#-- pipe-env-d14
library(dplyr, warn.conflicts = FALSE)
stop("e") %>% { 5 }
#-- pipe-env-d15
library(dplyr, warn.conflicts = FALSE)
stop("e") %>% { 5; . }
#-- pipe-env-d16
library(dplyr, warn.conflicts = FALSE)
c("b","a","b") %>% table()
#-- pipe-env-d17
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(g=c("b","a","b")); d$g %>% table()
#-- pipe-env-d18
library(dplyr, warn.conflicts = FALSE)
d <- data.frame(v=1:4,u=c(2,1,4,3)); d %>% lm(v ~ u, data=.)
#-- pipe-env-d22
library(dplyr, warn.conflicts = FALSE)
f <- function() 1; f %>% is.function; mean %>% class
#-- pipe-env-d23
library(dplyr, warn.conflicts = FALSE)
x <- c(b=2); x %>% tibble(y=1); x %>% data.frame(y=1)
#-- pipe-env-d25
library(dplyr, warn.conflicts = FALSE)
g <- function(x, ...) UseMethod("g"); g.foo <- function(x, ...) "foo"; structure(1, class="foo") %>% g; structure(list(1), class="foo") %>% g(2)
#-- pipe-env-g1
library(dplyr, warn.conflicts = FALSE)
f <- function(x) { s <- substitute(x); c(class(s), identical(s, quote(.)), is.name(s), as.character(s)) }; 4 %>% f
#-- pipe-env-g3
library(dplyr, warn.conflicts = FALSE)
f <- function(...) { m <- substitute(list(...)); print(m); sapply(m, class) }; 4 %>% f(3, z=.)
#-- pipe-env-g5
library(dplyr, warn.conflicts = FALSE)
f <- function(x, ...) g(x, ...); g <- function(y, ...) deparse(substitute(y)); 4 %>% f; h <- function(...) g(...); 4 %>% h; 4 %>% h(2, .)
#-- pipe-env-g7
library(dplyr, warn.conflicts = FALSE)
c("a","b") %>% factor %>% levels %>% paste0("x") %>% nchar
#-- pipe-env-g9
library(dplyr, warn.conflicts = FALSE)
list(a=1,b="x") %>% str; 1:3 %>% rbind(4:6); 1:3 %>% matrix(1) %>% rbind(9)
#-- pipe-env-g14
library(dplyr, warn.conflicts = FALSE)
x <- c(3,4); x %>% cbind(., 1); x %>% data.frame(a=., b=. * 2); x %>% list(.) %>% names
#-- pipe-env-g15
library(dplyr, warn.conflicts = FALSE)
c("a","b","a") %>% table(c(1,1,2)); mtcars$cyl %>% table() %>% names; mtcars %>% with(table(cyl))
#-- pipe-env-h1
library(dplyr, warn.conflicts = FALSE)
4 %>% (function(x) x + 1); 4 %>% (sqrt); f <- list(g=function(x) x * 2); 4 %>% (f$g)
#-- pipe-env-h4
library(dplyr, warn.conflicts = FALSE)
4:6 %>% .[2]; list(a=5) %>% .$a; list(a=5) %>% .[["a"]]; 4:6 %>% `[`(2)
#-- pipe-env-h5
library(dplyr, warn.conflicts = FALSE)
3 %>% (function(x) { y <- x; y + 1 })
#-- pipe-env-h7
library(dplyr, warn.conflicts = FALSE)
data.frame(a=1:3) %>% .$a %>% sum; data.frame(a=1:3) %>% .[.$a > 1, , drop=FALSE]
#-- pipe-env-h8
library(dplyr, warn.conflicts = FALSE)
5 %>% `+`(1); 5 %>% `-`; 5 %>% -.
#-- pipe-env-h10
library(dplyr, warn.conflicts = FALSE)
4 %>% "sqrt"()
#-- pipe-env-h11
library(dplyr, warn.conflicts = FALSE)
f <- function(n) if (n == 0) 0 else (n - 1) %>% f; f(50)
#-- pipe-env-h12
library(dplyr, warn.conflicts = FALSE)
s <- 0; for (i in 1:5) s <- s %>% { . + i }; s; r <- sapply(1:3, function(i) i %>% { . * 2 } %>% sum(1)); r
#-- pipe-env-h13
library(dplyr, warn.conflicts = FALSE)
h <- function(d, ...) d %>% { mutate(., ...) }; h(data.frame(a=1:2), b=a*2)
#-- pipe-env-h14
library(dplyr, warn.conflicts = FALSE)
data.frame(a=1:4,g=c(1,1,2,2)) %>% group_by(g) %>% { print(class(.)); summarise(., m=mean(a)) }
#-- pipe-env-h15
library(dplyr, warn.conflicts = FALSE)
g <- function() parent.frame(); e <- 4 %>% { g() }; ls(e, all.names=TRUE)
#-- pipe-env-h16
library(dplyr, warn.conflicts = FALSE)
f <- function() { 4 %>% { local({ z <- .; z + 1 }) } }; f(); 4 %>% { eval(quote(. + 1)) }; 4 %>% { get(".") }
#-- pipe-env-h17
library(dplyr, warn.conflicts = FALSE)
4 %>% { switch("a", a = . + 1, b = 0) }; 4 %>% { while (TRUE) break; . }; 4 %>% { repeat { . <- . + 1; if (. > 9) break }; . }
#-- pipe-env-h18
library(dplyr, warn.conflicts = FALSE)
x <- 1; x %>% { x <- 5; f <- function() x; f() + . }; x
