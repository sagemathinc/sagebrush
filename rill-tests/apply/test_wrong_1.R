# Rill corpus: wrong answers once given silently: a factor's shortened levels line, apply()'s simplification, the labels
# of Reduce()'s and do.call()'s calls, and print()'s right and quote.
#-- levels-shortened
factor(1:26); factor(1:17); factor(1:23); factor(1:24); factor(month.name); factor(state.name)[1:3]
#-- levels-shortened-ordered
factor(month.abb, levels = month.abb, ordered = TRUE); factor(1:12, ordered = TRUE); factor(1:15, ordered = TRUE)
#-- levels-shortened-widths
f <- factor(1:26)
options(width = 60); f; options(width = 40); f; options(width = 20); f; options(width = 120); f
#-- levels-shortened-last-left-out
options(width = 20)
factor(1:3, ordered = TRUE); factor(c("a long level", "b")); factor("one level wider than the line")
#-- levels-shortened-width-argument
print(factor(1:30), width = 40); print(factor(letters, ordered = TRUE), width = 120)
#-- levels-shortened-escapes
options(width = 40); x <- c("a\nb", "q\"x", "\u4e2d\u6587", "\u00e9", "dddd", "eeeeee", "fffff", "g"); factor(x, levels = x)
#-- levels-shortened-empty-named-matrix
factor(character(0), levels = 1:60); setNames(factor(letters), LETTERS); options(width = 30); outer(1, 1:12, "factor")
