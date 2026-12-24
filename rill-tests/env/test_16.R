# The order of an environment's names, unsorted: arbitrary in R where the environment is hashed, here the order they were made.
#-- list2env-100
for (n in c(99, 100)) {l <- setNames(as.list(seq_len(n)), paste0("v", seq_len(n))); cat(n, ls(list2env(l), sorted = FALSE), "\n")}
#-- as-environment-100
for (n in c(99, 100)) {l <- setNames(as.list(seq_len(n)), paste0("v", seq_len(n))); cat(n, ls(as.environment(l), sorted = FALSE), "\n")}
#-- list2env-101
l <- setNames(as.list(1:101), paste0("v", 1:101)); cat(ls(list2env(l), sorted = FALSE), "\n"); cat(ls(as.environment(l), sorted = FALSE), "\n")
#-- list2env-hash
l <- list(b = 1, zz = 2, a = 3); names(list2env(l, hash = TRUE)); names(list2env(l, hash = FALSE))
#-- order-after-rm
e <- new.env(); for (v in c("q", "a", "zz", "b")) assign(v, v, envir = e); rm("a", envir = e); names(e); e$a <- 1; e$q <- 2; names(e); unlist(eapply(e, is.numeric))
#-- order-global-after-rm
b <- 1; zz <- 2; a <- 3; rm(b); b <- 4; ls(sorted = FALSE); names(as.list(globalenv()))
#-- order-attached
l <- setNames(as.list(1:30), paste0("v", 1:30)); attach(l, name = "here"); ls("here", sorted = FALSE); rm("v3", pos = "here"); names(as.environment("here"))
#-- attached-twice
l <- list(b = 1, a = 2, b = 3); attach(l); e <- as.environment("l"); as.list(e)$b; unlist(as.list(e, sorted = TRUE)); eapply(e, function(v, ...) v * 2)$b; b; with(as.list(e), b)
x <- as.list(e); detach("l"); attach(x); b; rm(b, pos = "x"); b; d <- data.frame(a = 1:2, a = 3:4, check.names = FALSE); attach(d); as.list(as.environment("d"))$a; get("a", "d")
l <- list(b = 1, b = 2, b = 3); attach(l); rm(b, pos = "l"); unname(unlist(as.list(as.environment("l")))); assign("b", 9, pos = "l"); unname(unlist(as.list(as.environment("l"))))
#-- attached-again
l <- list(b = 1, b = 2, b = 3, a = 0); e <- attach(l); attach(e, name = "two"); get("b", "two"); b; sort(names(as.environment("two"))); rm(b, pos = "l"); attach(e, name = "three"); get("b", "three")
l <- list(b = 1, b = 2, a = 0); e <- attach(l, name = "m"); assign("b", 7, envir = e); attach(e, name = "four"); get("b", "four"); rm(b, pos = "m"); rm(b, pos = "m"); assign("b", 8, envir = e); attach(e, name = "five"); get("b", "five")
#-- order-attached-made-again
l <- list(b = 1, b = 2, a = 0); attach(l); rm(b, pos = 2); rm(b, pos = 2); assign("b", 9, pos = 2); ls(2, sorted = FALSE)
l <- list(a = 0, b = 1, b = 2); attach(l); rm(a, pos = 2); assign("a", 9, pos = 2); ls(2, sorted = FALSE)
#-- sorted
l <- setNames(as.list(1:130), paste0("v", 1:130)); e <- list2env(l); identical(ls(e), sort(names(e))); identical(as.list(e, sorted = TRUE), l[ls(e)]); identical(sort(names(eapply(e, sqrt))), ls(e)); rm(v7, envir = e); identical(ls(e), sort(ls(e, sorted = FALSE)))
