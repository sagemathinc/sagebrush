# Rill corpus: long numbers in text, with a right end and a wrong one (R 4.5.3).
#-- long-number-wrong-end
z <- strrep("0", 5000); suppressWarnings(c(as.numeric(paste0(z, "x")), as.numeric(paste0(z, ".", z, "x")), as.numeric(paste0(z, "e5x")), as.numeric(paste0(".", z, "x")), as.numeric(paste0(z, "1.5.")), as.integer(paste0(z, "7x"))))
#-- long-number-right-end
z <- strrep("0", 5000); c(as.numeric(paste0(z, "7")), as.numeric(paste0(z, "7.")), as.numeric(paste0(z, "7.5e1")), as.numeric(paste0(".", z)), as.integer(paste0("-", z, "7")), as.numeric(paste0("0x", z, "1F")))
#-- number-forms
suppressWarnings(as.numeric(c("1.", ".5", ".", "1..", "1.2.3", "1e", "1e+", "e5", "1.e2", ".5e-1", "+.5", "+-1", "1 2")))
#-- long-number-read-csv
z <- strrep("0", 5000); d <- read.csv(text = paste0("a,b,c\n", z, "x,", z, "7,", z, ".5"), stringsAsFactors = FALSE); nchar(d$a); d$b; d$c
#-- long-number-sample
z <- strrep("0", 5000); tryCatch(suppressWarnings(sample(5, paste0(z, "x"))), error = function(e, ...) conditionMessage(e)); length(sample(5, paste0(z, "3"))); length(sample(5, paste0(z, "3.")))
