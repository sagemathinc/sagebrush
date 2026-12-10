# Base graphics, par()'s save and restore (Q7, design/rill.md A5): par() and par(no.readonly = TRUE) whole, in R's
# order, with the values derived from the layout, the margins and the plot (fig, fin, pin, plt, omd, mfg, cxy, xaxp,
# yaxp); and par(op) restoring them, as scripts do (op <- par(no.readonly = TRUE); ...; par(op), and on.exit(par(op))
# in a function), on Rscript's device (R 4.5.3). Each case runs in a fresh R session; its recorded output is
# test_3.out.json (run.py --regen).
#-- par-all-names
p <- par(); print(length(p)); print(names(p))
#-- par-no-readonly-names
q <- par(no.readonly = TRUE); print(length(q)); a <- names(par()); print(a[!(a %in% names(q))]); print(names(q)[1:6])
#-- par-all-values
p <- par(); for (n in names(p)) cat(n, format(p[[n]]), "\n")
#-- par-derived-fresh
print(par(c("fig", "fin", "pin", "plt", "omd", "mfg", "cxy", "xaxp", "yaxp")))
#-- par-no-readonly-false
print(length(par(no.readonly = FALSE)))
#-- par-no-readonly-visible
par(no.readonly = TRUE)$mfrow
#-- par-derived-layout
par(mfrow = c(2, 2), mar = c(1, 1, 1, 1))
print(par(c("fig", "fin", "pin", "plt", "mfg", "cxy", "page")))
plot(1:10)
print(par(c("fig", "mfg", "xaxp", "yaxp", "usr", "cxy", "page")))
plot(1:3)
print(par(c("fig", "mfg", "xaxp", "cxy")))
#-- par-derived-mfcol
par(mfcol = c(3, 2)); print(par(c("fig", "mfg", "fin", "cex")))
plot(1:2); plot(1:2); print(par(c("fig", "mfg", "xaxp", "yaxp")))
#-- par-derived-oma
par(oma = c(0, 0, 2, 0), mfrow = c(1, 2)); print(par(c("fig", "fin", "pin", "plt", "omd", "mfg")))
#-- par-restore-idiom
op <- par(no.readonly = TRUE)
par(mfrow = c(2, 2), mar = c(1, 1, 1, 1))
plot(1:10); plot(1:3)
par(op)
print(par(c("mfrow", "mfcol", "mfg", "fig", "fin", "pin", "plt", "mar", "mai", "cex", "mex", "usr", "xaxp", "page")))
plot(5:9); print(par(c("mfg", "usr", "xaxp", "yaxp", "page")))
#-- par-restore-old-values
op <- par(no.readonly = TRUE)
par(mfrow = c(2, 2), mar = c(1, 1, 1, 1)); plot(1:10); plot(1:3)
old <- par(op)
print(all(names(old) == names(op))); print(length(old))
print(old[c("fig", "fin", "mfcol", "mfg", "mfrow", "pin", "plt", "cex", "mar", "usr", "xaxp")])
#-- par-restore-invisible
op <- par(no.readonly = TRUE); par(mfrow = c(1, 2)); par(op); cat("done\n")
#-- par-restore-oma
op <- par(no.readonly = TRUE)
par(oma = c(0, 0, 2, 0), mfrow = c(1, 2)); plot(1:10)
old <- par(op)
print(old[c("fin", "pin", "plt", "usr", "xaxp", "omi", "oma")])
print(par(c("fig", "fin", "pin", "plt", "omd", "oma", "omi", "mfg", "mfrow", "usr")))
#-- par-restore-saved-in-layout
par(mfrow = c(2, 2)); plot(1:3)
op <- par(no.readonly = TRUE)
par(mfrow = c(1, 3)); plot(1:4)
old <- par(op)
print(old[c("fig", "fin", "mfcol", "mfg", "mfrow", "pin", "plt", "cex")])
print(par(c("fig", "fin", "mfg", "mfrow", "cex", "page", "usr", "mai")))
plot(1:5); print(par(c("fig", "mfg", "page")))
#-- par-restore-on-exit
f <- function() {
  op <- par(no.readonly = TRUE)
  on.exit(par(op))
  par(mfrow = c(1, 3), mar = c(2, 2, 1, 1))
  plot(1:3)
  par("mfrow")
}
print(f()); print(par(c("mfrow", "mar", "cex", "mfg", "page")))
#-- par-restore-on-exit-error
f <- function() {
  op <- par(no.readonly = TRUE); on.exit(par(op))
  par(mfrow = c(2, 1), mex = 2)
  stop("boom")
}
tryCatch(f(), error = function(e) cat("caught:", conditionMessage(e), "\n"))
print(par(c("mfrow", "mex", "mar", "mai")))
#-- par-oldpar-mar
oldpar <- par(mar = c(1, 1, 1, 1)); print(par(c("mar", "mai", "pin", "plt"))); par(oldpar)
print(par(c("mar", "mai", "pin", "plt")))
#-- par-oldpar-twice
o1 <- par(mfrow = c(3, 1)); o2 <- par(mar = c(2, 2, 2, 2)); par(o2); par(o1); print(par(c("mfrow", "mar", "cex")))
#-- par-restore-same
op <- par(no.readonly = TRUE); old <- par(op); print(all(names(old) == names(op))); print(old$mfrow); print(old$plt)
#-- par-restore-after-dev-off
op <- par(no.readonly = TRUE); plot(1:3); invisible(dev.off()); par(op); print(par(c("mfrow", "usr", "page")))
#-- par-fig-whole
par(mfrow = c(2, 2)); plot(1:3)
a <- par(fig = c(0, 1, 0, 1)); print(a)
print(par(c("fig", "fin", "mfg", "mfrow", "page", "cex", "usr", "xaxp")))
plot(1:2); print(par(c("fig", "mfg", "page", "usr")))
#-- par-ylbias
x <- par(ylbias = 0.2); print(x); print(par("ylbias"))
#-- par-tck-na
x <- par(tck = NA); print(x); print(par("tck"))
#-- par-readonly-set
x <- par(cxy = c(1, 1)); print(x)
#-- par-derived-wrong-length
tryCatch(par(fin = 1), error = function(e) cat("error:", conditionMessage(e), "\n"))
#-- par-restore-after-mex
par(mex = 2); op <- par(no.readonly = TRUE); par(mex = 1); par(op); print(par(c("pin", "plt", "mex", "mai")))
#-- par-restore-after-fig
par(mfrow = c(2, 2)); par(fig = c(0, 1, 0, 1)); op <- par(no.readonly = TRUE); par(op); print(par("pin"))
#-- par-restore-pty
op <- par(no.readonly = TRUE); par(pty = "s"); par(op); print(par(c("pty", "pin")))
#-- par-restore-old-mai-and-new
op <- par(no.readonly = TRUE); par(mfrow = c(2, 2), mar = rep(1, 4)); plot(1:3); old <- par(op); print(old$mai); print(old$new); print(old$cex); op <- par(no.readonly = TRUE); print(par(op)$new)
#-- par-zero-width-regions
par(mai = c(1, 3.5, 1, 3.5)); print(par("cxy")); par(mai = c(1.02, 0.82, 0.82, 0.42)); par(omi = c(0, 3.5, 0, 3.5)); print(par("plt")); print(par("pin"))
#-- par-ylbias-set
old <- par(ylbias = 0.25); print(old$ylbias); print(par("ylbias")); plot(1:3); print(1)
#-- par-fig-invalid-before-layout
tryCatch(par(fig = c(1, 0, 1, 0), mfrow = c(1, 2)), error = function(e) print(conditionMessage(e))); print(par("mfrow")); for (f in list(c(0, 1.5, 0, 1), c(-0.1, 1, 0, 1), c(0.5, 0.5, 0, 1))) tryCatch(par(fig = f), error = function(e) print(conditionMessage(e)))
#-- par-mfg-validation
for (m in list(c(1, 1, 2, 2), c(1, 1, 1, 3), c(8, 8, 2, 2), c(1, 2, 2, 2), c(NA, 1), c(1.7, 1), c(1, 1, 0, 1), c(TRUE, TRUE), 1)) tryCatch({par(mfg = m); print(par(c("mfg", "new")))}, error = function(e) cat("ERR", conditionMessage(e), "\n"))
#-- par-mfg-then-layout
x <- par(mfrow = c(2, 2), mfg = c(1, 1), mfcol = c(1, 2)); print(x); print(par(c("mfg", "new", "mfrow", "fig")))
#-- par-mfg-in-layout
x <- par(mfrow = c(2, 3), mfg = c(2, 1)); print(par(c("mfg", "fig", "new"))); par(mfg = c(1, 3)); print(par("fig"))
#-- par-repeated-setters
p <- par(no.readonly = TRUE); old <- par(pin = p$pin, plt = p$plt, plt = p$plt); print(old[[2L]]); print(old[[3L]]); o <- par(mfrow = c(2, 2), mfg = c(1, 1, 2, 2), mfg = c(1, 1, 2, 2), mfrow = c(1, 1)); print(o)
#-- par-plot-region-kept
par(plt = c(0.2, 0.8, 0.2, 0.8)); print(par("mai")); par(mfrow = c(1, 1)); par(mex = 1); par(oma = c(1, 1, 1, 1)); print(par(c("plt", "pin"))); par(oma = c(0, 0, 0, 0)); plot(1:3); print(par("plt")); par(mar = c(1, 1, 1, 1)); print(par("plt")); par(pin = c(3, 2)); print(par("plt")); par(mfrow = c(2, 1)); print(par(c("pin", "plt")))
#-- par-plot-region-values
f <- function(...) tryCatch({par(...); print(par(c("plt", "pin")))}, error = function(e) cat("ERR", conditionMessage(e), "\n")); f(plt = c(0.8, 0.2, 0, 1)); f(plt = c(-0.1, 1, 0, 1)); f(plt = c(0, 1.5, 0, 1)); f(pin = c(-1, 2)); f(pin = c(0, 2)); f(pin = c(100, 100))
#-- par-square-region
par(pty = "s"); print(par(c("pin", "plt"))); par(mar = c(1, 2, 3, 4)); print(par(c("pin", "plt"))); par(mfrow = c(1, 2)); print(par(c("pin", "plt"))); par(mfrow = c(1, 1), mar = c(5.1, 4.1, 4.1, 2.1)); plot(1:3); print(par(c("pin", "plt"))); par(pty = "m"); print(par("plt"))
#-- par-tck-nan
par(tck = NaN); print(is.nan(par("tck"))); par(tck = NA); print(par("tck")); plot(1:3); print(1)
#-- par-error-keeps-earlier
tryCatch(par(mar = c(1, 1, 1, 1), mfrow = c(0, 0)), error = function(e) print(conditionMessage(e))); print(par("mar"))
