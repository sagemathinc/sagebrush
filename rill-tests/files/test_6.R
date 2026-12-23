# The order the file functions evaluate their arguments in; readers open while the file is written; ends of files; removal
# (R-80 family #9).

#-- order-write-lines
p <- tempfile(); writeLines(c("1 2", "3 4"), p); q <- tempfile()
L <- function(n, v) { cat(n, ""); v }
t <- function(what, e) { cat(what, ": ", sep = ""); r <- tryCatch(suppressWarnings(e), error = function(e) cat("ERR", conditionMessage(e))); cat("\n") }
t("wl", writeLines(sep = L("sep", "\n"), con = L("con", q), text = L("text", "a")))
t("wl bad text", writeLines(sep = L("sep", "\n"), con = L("con", q), text = L("text", 1)))
t("wl bad con", writeLines(sep = L("sep", "\n"), con = L("con", 1), text = L("text", "a")))

#-- order-read-lines
p <- tempfile(); writeLines(c("1 2", "3 4"), p); q <- tempfile()
L <- function(n, v) { cat(n, ""); v }
t <- function(what, e) { cat(what, ": ", sep = ""); r <- tryCatch(suppressWarnings(e), error = function(e) cat("ERR", conditionMessage(e))); cat("\n") }
t("rl", readLines(warn = L("warn", TRUE), ok = L("ok", TRUE), n = L("n", 1L), con = L("con", p)))
t("rl conn", readLines(warn = L("warn", TRUE), ok = L("ok", TRUE), n = L("n", 1L), con = L("con", textConnection("a"))))
t("rl bad", readLines(warn = L("warn", TRUE), ok = L("ok", TRUE), n = L("n", 1L), con = L("con", "/nonexist/x")))

#-- order-scan
p <- tempfile(); writeLines(c("1 2", "3 4"), p); q <- tempfile()
L <- function(n, v) { cat(n, ""); v }
t <- function(what, e) { cat(what, ": ", sep = ""); r <- tryCatch(suppressWarnings(e), error = function(e) cat("ERR", conditionMessage(e))); cat("\n") }
t("scan file", scan(quiet = L("quiet", TRUE), na.strings = L("na", "NA"), nlines = L("nlines", 0), skip = L("skip", 0), sep = L("sep", ""), nmax = L("nmax", -1), what = L("what", double()), file = L("file", p)))
t("scan file n", scan(quiet = L("quiet", TRUE), na.strings = L("na", "NA"), nlines = L("nlines", 0), skip = L("skip", 0), sep = L("sep", ""), n = L("n", 1), what = L("what", double()), file = L("file", p)))
t("scan text", scan(quiet = L("quiet", TRUE), na.strings = L("na", "NA"), nlines = L("nlines", 0), skip = L("skip", 0), sep = L("sep", ""), nmax = L("nmax", -1), what = L("what", double()), text = L("text", "1 2")))
t("scan text n", scan(quiet = L("quiet", TRUE), na.strings = L("na", "NA"), nlines = L("nlines", 0), skip = L("skip", 0), sep = L("sep", ""), n = L("n", 1), what = L("what", double()), text = L("text", "1 2")))
t("scan text file", scan(quiet = L("quiet", TRUE), sep = L("sep", ""), text = L("text", "1 2"), file = L("file", p)))
t("scan con", scan(quiet = L("quiet", TRUE), na.strings = L("na", "NA"), nlines = L("nlines", 0), skip = L("skip", 0), sep = L("sep", ""), nmax = L("nmax", -1), what = L("what", double()), file = L("file", textConnection("1 2"))))
t("scan n nmax", scan(n = L("n", 1), nmax = L("nmax", 1), text = L("text", "1 2"), what = L("what", 1), sep = L("sep", ""), quiet = L("quiet", TRUE)))
t("scan n nmax file", scan(n = L("n", 1), nmax = L("nmax", 1), file = L("file", p), what = L("what", 1), quiet = L("quiet", TRUE)))
t("scan bad sep", scan(quiet = L("quiet", TRUE), na.strings = L("na", "NA"), nlines = L("nlines", 0), skip = L("skip", 0), sep = L("sep", 1), nmax = L("nmax", -1), what = L("what", double()), text = L("text", "1 2")))
t("scan bad sep file", scan(quiet = L("quiet", TRUE), na.strings = L("na", "NA"), nlines = L("nlines", 0), skip = L("skip", 0), sep = L("sep", 1), nmax = L("nmax", -1), what = L("what", double()), file = L("file", p)))
t("scan bad na", scan(quiet = L("quiet", TRUE), na.strings = L("na", 1), nlines = L("nlines", 0), skip = L("skip", 0), sep = L("sep", ""), what = L("what", double()), text = L("text", "1 2")))
t("scan bad what", scan(quiet = L("quiet", TRUE), na.strings = L("na", "NA"), nlines = L("nlines", 0), skip = L("skip", 0), sep = L("sep", ""), what = L("what", NULL), text = L("text", "1 2")))
t("scan bad file", scan(quiet = L("quiet", TRUE), sep = L("sep", ""), nmax = L("nmax", 1), what = L("what", 1), file = L("file", 1)))
t("scan missing file", scan(quiet = L("quiet", TRUE), sep = L("sep", ""), nmax = L("nmax", 1), what = L("what", 1), file = L("file", "/nonexist/x")))
t("scan bad text", scan(quiet = L("quiet", TRUE), sep = L("sep", ""), nmax = L("nmax", 1), what = L("what", 1), text = L("text", 1)))
t("scan bad n", scan(quiet = L("quiet", TRUE), sep = L("sep", ""), n = L("n", "1"), what = L("what", 1), text = L("text", "1")))
t("scan enc", scan(quiet = L("quiet", TRUE), encoding = L("enc", "unknown"), fileEncoding = L("fenc", ""), text = L("text", "1")))
t("scan encf", scan(quiet = L("quiet", TRUE), encoding = L("enc", "unknown"), fileEncoding = L("fenc", ""), file = L("file", p)))

#-- order-cat
p <- tempfile(); writeLines(c("1 2", "3 4"), p); q <- tempfile()
L <- function(n, v) { cat(n, ""); v }
t <- function(what, e) { cat(what, ": ", sep = ""); r <- tryCatch(suppressWarnings(e), error = function(e) cat("ERR", conditionMessage(e))); cat("\n") }
t("cat", cat(append = L("append", FALSE), sep = L("sep", " "), file = L("file", ""), L("a", "A"), L("b", "B")))
t("cat f", cat(append = L("append", FALSE), sep = L("sep", " "), file = L("file", q), L("a", "A"), L("b", "B")))
t("cat nofile", cat(append = L("append", FALSE), sep = L("sep", " "), L("a", "A")))
t("cat con", { k <- file(q, "w"); cat(append = L("append", FALSE), sep = L("sep", " "), file = L("file", k), L("a", "A")); close(k) })

#-- order-file-unlink
p <- tempfile(); writeLines(c("1 2", "3 4"), p); q <- tempfile()
L <- function(n, v) { cat(n, ""); v }
t <- function(what, e) { cat(what, ": ", sep = ""); r <- tryCatch(suppressWarnings(e), error = function(e) cat("ERR", conditionMessage(e))); cat("\n") }
t("file", close(file(open = L("open", "r"), description = L("desc", p))))
t("file enc", close(file(encoding = L("enc", "native.enc"), open = L("open", "r"), description = L("desc", p))))
t("unlink", unlink(recursive = L("rec", FALSE), x = L("x", q)))
t("tc", close(textConnection(open = L("open", "r"), object = L("obj", "a"))))

#-- write-lines-text-before-con
p<-tempfile(); q<-tempfile(); old<-p; writeLines("keep",old); writeLines(con=p,text={p<-q;"new"}); readLines(old); file.exists(q)

#-- write-lines-invalid-text
p<-tempfile(); writeLines("keep",p); tryCatch(writeLines(1,{unlink(p);p}),error=function(e) conditionMessage(e)); file.exists(p)

#-- scan-limits-order
k<-1; scan(nmax=k,text={k<-2;"1 2"}); k<-1; scan(text={k<-2;"1 2"},n=k)
p<-tempfile(); writeLines("keep",p); tryCatch(scan(text={unlink(p);"1 2"},n=1,nmax=1),error=function(e) conditionMessage(e)); file.exists(p)

#-- cat-append-after
x<-"A"; cat(x,append={x<-"B";TRUE}); p<-tempfile(); x<-"A"; cat(sep={x<-"B";"-"},x,file=p); readLines(p,warn=FALSE)
g <- file(p, "w"); x <- "A"; cat(x, append={x<-"B";TRUE}, file = g); close(g); readLines(p, warn = FALSE)

#-- scan-unused-text
one <- tempfile(); writeLines(c("1", "2"), one)
scan(one, text = stop("unused")); k<-1; readLines(n=k,con={k<-2;textConnection(c("a","b"))})

#-- write-order-forwarded
p <- tempfile()
f <- function(...) writeLines(...); f(con = p, sep = "!\n", "z"); readLines(p); do.call(cat, list("a", file = p, "b")); readLines(p, warn = FALSE)
f <- function(...) scan(...); f(text = "1 2", quiet = TRUE); f(text = "a b", what = "", quiet = TRUE); do.call("scan", list(n = 1, text = "4 5", quiet = TRUE))

#-- read-options-user-functions
one <- tempfile(); writeLines(c("1", "2"), one)
cat<-function() 0; scan(one,what=cat()); writeLines<-function() 1; readLines(one,n=writeLines())

#-- open-reader-sees-writes
p <- tempfile(); s <- function(x) cat(x, sep = "|", "\n"); rl <- function(...) s(readLines(..., warn = FALSE))
cat("1 unread, replaced: "); writeLines("old", p); f <- file(p, "r"); writeLines("new", p); rl(f); close(f)
cat("2 eof, append: "); writeLines("old", p); f <- file(p, "r"); rl(f); cat("more\n", file = p, append = TRUE); rl(f); close(f)
cat("3 part read, append: "); writeLines(c("a", "b"), p); f <- file(p, "r"); rl(f, 1); cat("c\n", file = p, append = TRUE); rl(f); close(f)
cat("4 part read, replaced longer: "); writeLines(c("a", "b"), p); f <- file(p, "r"); rl(f, 1); writeLines(c("X", "Y", "Z"), p); rl(f); close(f)
cat("5 part read, replaced shorter: "); writeLines(c("a", "b"), p); f <- file(p, "r"); rl(f, 1); writeLines("Q", p); rl(f); rl(f); close(f)
cat("6 eof, replaced longer: "); writeLines("ab", p); f <- file(p, "r"); rl(f); writeLines("wxyz", p); rl(f); close(f)
cat("7 incomplete unread + append: "); cat("a\nb", file = p); f <- file(p, "r"); rl(f, 1); cat("c\n", file = p, append = TRUE); rl(f); close(f)
cat("8 incomplete read + append: "); cat("a\nb", file = p); f <- file(p, "r"); rl(f); cat("c\nd\n", file = p, append = TRUE); rl(f); close(f)
cat("9 unread, removed: "); writeLines("old", p); f <- file(p, "r"); invisible(file.remove(p)); writeLines("new", p); rl(f); close(f)
cat("10 scan part, append: "); cat("1 2\n3 4\n", file = p); f <- file(p, "r"); s(scan(f, n = 1, quiet = TRUE)); cat("5\n", file = p, append = TRUE); s(scan(f, quiet = TRUE)); close(f)
cat("11 scan eof, append: "); cat("1 2\n", file = p); f <- file(p, "r"); s(scan(f, quiet = TRUE)); cat("5\n", file = p, append = TRUE); s(scan(f, quiet = TRUE)); close(f)
cat("12 empty, append: "); cat("", file = p); f <- file(p, "r"); rl(f); cat("5\n", file = p, append = TRUE); rl(f); close(f)
cat("15 zero lines read: "); writeLines("old", p); f <- file(p, "r"); rl(f, 0); writeLines("new", p); rl(f); close(f)
cat("16 cr: "); cat("a\rb\r", file = p); f <- file(p, "r"); rl(f, 1); rl(f); cat("\nc\n", file = p, append = TRUE); rl(f); close(f)

#-- open-reader-buffer
p <- tempfile(); s <- function(x) cat(x, sep = "|", "\n"); rl <- function(...) s(readLines(..., warn = FALSE))
for (n in c(4000, 4095, 4096)) { cat("14 big", n, ": "); L <- c("first", strrep("x", n - 12), "last"); writeLines(L, p); f <- file(p, "r"); readLines(f, 1); writeLines(c("FIRST", strrep("Y", n - 12), "LAST"), p); r <- readLines(f); cat(length(r), substr(r, 1, 1), nchar(r), r[length(r)], sum(strsplit(r[1], "")[[1]] == "x"), "\n"); close(f) }

#-- end-of-file-sep
p <- tempfile(); s <- function(x) cat(x, sep = "|", "\n"); rl <- function(...) s(readLines(..., warn = FALSE))
eofs <- function(txt, sep, n, tc) { cat("E", nchar(txt), n, tc, ": "); if (tc) f <- textConnection(txt); if (!tc) { cat(txt, file = p); f <- file(p, "r") }; s(tryCatch(scan(f, what = "", sep = sep, n = n, quiet = TRUE), error = function(e) "ERR")); r <- readLines(f, warn = FALSE); cat(length(r), "[", paste(r, collapse = "|"), "]\n"); close(f) }
for (tc in c(FALSE, TRUE)) for (x in c("1,", "1,\n", "1,2", "1,2,", "1,,", "1", "1\n", "1,\n2\n")) for (n in 1:2) eofs(x, ",", n, tc)

#-- end-of-file-white
p <- tempfile(); s <- function(x) cat(x, sep = "|", "\n"); rl <- function(...) s(readLines(..., warn = FALSE))
eofs <- function(txt, sep, n, tc) { cat("E", nchar(txt), n, tc, ": "); if (tc) f <- textConnection(txt); if (!tc) { cat(txt, file = p); f <- file(p, "r") }; s(tryCatch(scan(f, what = "", sep = sep, n = n, quiet = TRUE), error = function(e) "ERR")); r <- readLines(f, warn = FALSE); cat(length(r), "[", paste(r, collapse = "|"), "]\n"); close(f) }
for (tc in c(FALSE, TRUE)) for (x in c("1 ", "1 \n", "1", "1 2", "1 2 ", "1\t")) for (n in 1:2) eofs(x, "", n, tc)

#-- remove-missing-names
pa <- tempfile(); pb <- tempfile(); mk <- function() for (f in c(pa, pb)) writeLines(f, f); ls <- function() cat(file.exists(c(pa, pb)), "\n")
E <- function(e) tryCatch(e, error = function(e) cat("ERR", conditionMessage(e), "\n"))
mk(); file.remove(pa, NULL); ls(); mk(); file.remove(NULL, pa, pb); ls(); mk(); file.remove(pa, NA_character_); ls()
mk(); file.remove(NA_character_, pa); ls(); E(file.remove(NULL)); E(file.remove()); file.remove(character(0)); E(file.remove(NA)); E(file.remove(1)); mk(); file.remove(pa, NA); ls()
mk(); file.remove(c(x = pa)); E(file.remove(factor(pb))); ls()

#-- close-after-failed-open
pa <- tempfile(); pb <- tempfile(); mk <- function() for (f in c(pa, pb)) writeLines(f, f); ls <- function() cat(file.exists(c(pa, pb)), "\n")
f <- file("/no/such/x"); tryCatch(suppressWarnings(writeLines("x", f)), error = function(e) cat(conditionMessage(e), "\n")); print(close(f))
f <- file("/no/such/x"); tryCatch(suppressWarnings(cat("x", file = f)), error = function(e) cat(conditionMessage(e), "\n")); print(close(f))
f <- file("/no/such/x"); tryCatch(suppressWarnings(readLines(f)), error = function(e) cat(conditionMessage(e), "\n")); print(close(f))
f <- file(pa); writeLines("x", f); tryCatch(suppressWarnings(writeLines(1, f)), error = function(e) cat(conditionMessage(e), "\n")); print(close(f))

#-- remove-changed-while-read
p <- tempfile(); cat("1", file = p); f <- file(p, "r"); cat("\u00e9", file = p, append = TRUE); invisible(file.remove(p)); writeLines("other", p); readLines(f, warn = FALSE); readLines(f); close(f)

#-- open-reader-changed-twice
p <- tempfile(); cat("\n\n", file = p); f <- file(p, "r"); scan(f, "", quiet = TRUE, nlines = 1); writeLines("ax y1 x y", p); readLines(f, 1); cat("x yzzx y ", file = p); scan(f, "", quiet = TRUE, nlines = 1); close(f)
cat("\n2 3\n2 3", file = p); f <- file(p, "r"); readLines(f, warn = FALSE); cat("x y \n2 3\ne", file = p, append = TRUE); scan(f, "", quiet = TRUE, n = 1); cat("\n\n1e", file = p, append = TRUE); scan(f, "", quiet = TRUE, n = 2); scan(f, "", quiet = TRUE, nlines = 1); close(f)

#-- open-reader-line-joined-then-read
p <- tempfile(); cat("a\nb", file = p); f <- file(p, "r"); readLines(f, 1); cat("c\nd\n", file = p, append = TRUE); readLines(f, 1); cat("e\n", file = p, append = TRUE); readLines(f); close(f)
cat("2,1", file = p); f <- file(p, "r"); scan(f, "", n = 1, sep = ",", quiet = TRUE); cat(",21\n,21", file = p, append = TRUE); scan(f, "", n = 2, sep = ",", quiet = TRUE); cat(",", file = p); cat("1", file = p, append = TRUE); readLines(f, 1, warn = FALSE); close(f)

#-- open-reader-after-separator
p <- tempfile(); cat("12\n\n,", file = p); f <- file(p, "r"); readLines(f, 2); cat("\n,,\n\n\n\n", file = p); cat("\n,", file = p, append = TRUE); scan(f, "", n = 1, sep = ",", quiet = TRUE); cat("2\n\n,\n1\n", file = p); readLines(f, warn = FALSE); close(f)
cat("1 ", file = p); f <- file(p, "r"); readLines(f, 0); cat("2 3\n", file = p, append = TRUE); scan(f, "", n = 1, quiet = TRUE); cat("4\n", file = p, append = TRUE); readLines(f); close(f)

#-- write-through-the-temporary-directory
d <- tempdir(); p <- paste0(d, "/../", basename(d), "/a"); cat("x\n", file = p); cat("y\n", file = paste0(d, "//./a"), append = TRUE); readLines(paste0(d, "/a")); file.exists(p, paste0(d, "/.//a"))

#-- quoted-field-backslashes
s <- function(...) { r <- scan(..., what = "", quiet = TRUE); cat(length(r), paste0("<", r, ">"), "\n") }
s(text = '"a\\\\" b'); s(text = '"C:\\dir\\\\" "x\\"y" z'); s(text = '"a\\\\\\" b" c'); s(text = '"a\\\\"" b'); s(text = "'a\\\\' \"b\\'\" c")
p <- tempfile(); for (x in c('"a\\', '"a\\\\', '"\\', "'a b\\", '"a\n\\', '"a\\"\\', 'b "\\', 'a\\')) { cat(x, file = p); suppressWarnings(s(p)) }
cat('"\\', file = p); suppressWarnings(scan(p, list("", ""), quiet = TRUE))

#-- cat-after-read-keeps-the-file
E <- function(e) tryCatch(e, error = function(e) cat("ERR", conditionMessage(e), "\n")); p <- tempfile(); s <- function() cat("[", if (file.exists(p)) readLines(p) else "none", "]\n")
new <- function() { writeLines(c("keep", "me"), p); file(p) }
f <- new(); E(readLines(f)); E(cat("c\n", file = f)); s(); E(cat("a\n", file = f, append = TRUE)); s(); E(readLines(f, 1)); E(writeLines("w", f)); s(); E(cat("c\n", file = f)); s(); E(scan(f, "", quiet = TRUE)); E(cat("d\n", file = f)); s(); close(f)
f <- new(); E(readLines(f, 0)); E(cat("c\n", file = f)); s(); close(f); f <- new(); E(readLines(f, 9, ok = FALSE)); E(cat("c\n", file = f)); s(); close(f)
f <- new(); E(scan(f, quiet = TRUE)); E(cat("c\n", file = f)); s(); close(f)

#-- cat-after-failed-read
E <- function(e) tryCatch(suppressWarnings(e), error = function(e) cat("ERR", conditionMessage(e), "\n")); p <- tempfile(); s <- function() cat("[", if (file.exists(p)) readLines(p) else "none", "]\n")
f <- file(p); E(readLines(f)); E(cat("c\n", file = f)); s(); E(readLines(f)); unlink(p); E(readLines(f)); E(cat("d\n", file = f)); s(); E(writeLines("w", f)); s(); unlink(p); E(scan(f, quiet = TRUE)); E(cat("d\n", file = f)); s(); close(f)
f <- file(p); E(readLines(f, "x")); E(cat("c\n", file = f)); s(); close(f); f <- file(p); E(readLines(f, ok = NA)); print(is.null(close(f))); f <- file("/no/such/x"); E(readLines(f, "x")); close(f)
f <- file(p, "w"); E(readLines(f, "x")); E(readLines(f, ok = NA)); E(readLines(f)); close(f); E(readLines(f, "x"))
