# Rill corpus: the line between by()'s groups at several widths, as R 4.5.3 prints it (group.py).
#-- by-rule-width
for (w in c(10, 40, 77, 78, 79, 80, 82, 83, 133)) { options(width = w); print(by(data.frame(x = 1:4), list(g = c("a", "a", "b", "b")), function(d) sum(d$x))) }
