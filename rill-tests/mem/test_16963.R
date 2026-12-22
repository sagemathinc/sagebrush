# Witness #16963: numbers turned into strings under a large scipen build their whole text; the results of the
# reviewed programs (R 4.5.3), so the memory reservation added for them changes no output.
#-- mem-16963-levels-given
x <- seq_len(620000); r <- factor(x, levels = x)
length(r); nlevels(r); levels(r)[c(1, 620000)]; sum(as.integer(r) == x)
options(scipen = 300); u <- 1e300 * seq_len(20000); r <- factor(1e300, levels = u)
as.integer(r); nlevels(r); nchar(levels(r)[c(1, 20000)])
#-- mem-16963-paste-short-text
options(scipen = 999); x <- rep(1, 550000); r <- paste(x)
length(r); unique(r)
options(scipen = 300); x <- rep(1e300, 10000); r <- paste(x)
length(r); nchar(r[1]); substr(r[1], 1, 5)
#-- mem-16963-substr-and-sep
options(scipen = 100); x <- rep(1e100, 10000); r <- substr(x, 1, 1)
unique(r); unique(nchar(toupper(x)))
options(scipen = 999); x <- rep(1e300, 10000); r <- paste0('a', sep = x)
length(r); nchar(r[1]); substr(r[1], 1, 20); nchar(paste0(x[1], 'b'))
