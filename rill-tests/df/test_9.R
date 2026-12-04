# Rill corpus: read.csv(text = ...) (first-hour fh-097).  Each case runs in a fresh R session; its recorded output is
# test_9.out.json (run.py --regen).
#-- csv-first-hour
df <- read.csv(text = "a,b\n1,x\n2,y")
df
str(df)
#-- csv-column-types
str(read.csv(text = "a,b,c,d\n1,1.5,TRUE,x\n2,NA,FALSE,\n3,2e3,NA,z"))
#-- csv-logical
str(read.csv(text = "x\nT\nF"))
str(read.csv(text = "x\nTRUE\nFALSE\nNA"))
#-- csv-logical-other-spellings-are-strings
str(read.csv(text = "x\nT\nF\ntrue\nfalse"))
str(read.csv(text = "x\ntrue\nfalse"))
str(read.csv(text = "x\nTrue\nFALSE"))
str(read.csv(text = "a\nTRUE\n1"))
#-- csv-integers
str(read.csv(text = "a\n01\n007"))
str(read.csv(text = "a\n+5\n-3"))
str(read.csv(text = "x\n-0\n2"))
str(read.csv(text = "x\n2147483647"))
#-- csv-integer-range
str(read.csv(text = "x\n-2147483647\n-2147483648"))
read.csv(text = "a\n2147483648\n1")$a
#-- csv-doubles
str(read.csv(text = "a\n1.0\n2"))
str(read.csv(text = "a\n.5\n5."))
str(read.csv(text = "x\n1e5\n2"))
str(read.csv(text = "x\n1e-5\n2"))
str(read.csv(text = "x\n1E5\n2"))
str(read.csv(text = "a\n0.1234567890123456789\n2"))
#-- csv-doubles-as-literals
d <- read.csv(text = "x\n0.1\n1e-300\n4.9e-324\n123456.789\n-2.5e-7")
sprintf("%.17g", d$x)
d$x == c(0.1, 1e-300, 4.9e-324, 123456.789, -2.5e-7)
#-- csv-doubles-r-inexact
d <- read.csv(text = "x\n0.00000491\n0.089687956026\n-5.63635e-5\n7.966e-23")
sprintf("%.17g", d$x)
d$x == c(4.91e-6, 0.089687956026, -5.63635e-5, 7.966e-23)
#-- csv-doubles-special
str(read.csv(text = "a\n1e400\n-Inf\nNaN\ninf"))
str(read.csv(text = "x\nNaN\n-nan"))
str(read.csv(text = "x\n-inf\nINF\ninfinity"))
#-- csv-strings
str(read.csv(text = "a\n1L\n2"))
str(read.csv(text = "x\n1d5\n2"))
str(read.csv(text = "x\n  \nb"))
str(read.csv(text = "x\na b\n c"))
read.csv(text = "x,y\n1,a\n2,b")$y
#-- csv-quotes
str(read.csv(text = "x,y\n\"a,b\",1\n\"c\"\"d\",2"))
str(read.csv(text = "a\n\"1\"\n\"2\""))
str(read.csv(text = "x,y\n\"a\nb\",1"))
#-- csv-na
str(read.csv(text = "a\nNA\nNA"))
str(read.csv(text = "x\nNA\n1.5"))
str(read.csv(text = "x\n\"NA\"\nb"))
str(read.csv(text = "x,y\n,\n,"))
#-- csv-names
str(read.csv(text = "x y,2nd,a-b,,x y\n1,2,3,4,5"))
str(read.csv(text = "if,TRUE,NA,..1,_a,.2a,a.b\n1,2,3,4,5,6,7"))
str(read.csv(text = "a,a,a.1\n1,2,3"))
names(read.csv(text = "a,a,a,a.1,a.2\n1,2,3,4,5"))
names(read.csv(text = "X,,\n1,2,3"))
#-- csv-short-records-filled
str(read.csv(text = "a,b\n1,2\n3"))
#-- csv-short-records-character-padding
str(read.csv(text = "a,b\n1,2\n3", header = FALSE))
str(read.csv(text = "a,b\nx,y\nz"))
str(read.csv(text = "a,b\nx,TRUE\nz"))
str(read.csv(text = "a,b,c\nx\ny"))
#-- csv-blank-fields
str(read.csv(text = "a\n\" \"\n2"))
str(read.csv(text = "a\n \n2"))
str(read.csv(text = "a,b\n \t,1\n2,2"))
str(read.csv(text = "a\n \nTRUE"))
str(read.csv(text = "a\n \n1.5"))
str(read.csv(text = "a\n \n "))
str(read.csv(text = "a\n\" \"\nx"))
str(read.csv(text = "a,b\n1, \n2,x"))
#-- csv-quoted-newlines-in-the-first-records
str(read.csv(text = c("\"a\nb\nc\nd\ne\nf\",x", "1,2"), header = FALSE))
str(read.csv(text = "\"x\ny\",z\n1,2"))
str(read.csv(text = "a,b\n\"1\n2\",3\n4,5"))
#-- csv-blank-lines
str(read.csv(text = "a,b\n1,2\n\n3,4\n"))
str(read.csv(text = "x,y\n1,2\n"))
nrow(read.csv(text = "x\n1\n2\n3\n4\n5\n6\n7"))
#-- csv-header-only
str(read.csv(text = "a,b"))
str(read.csv(text = "a\n\n"))
#-- csv-text-vector
str(read.csv(text = c("a,b", "1,2", "3,4")))
#-- csv-header-false
str(read.csv(text = "a,b\n1,2", header = FALSE))
#-- csv-sep
str(read.csv(text = "a;b\n1;2", sep = ";"))
#-- csv-strings-as-factors-false
str(read.csv(text = "a,b\nx,y", stringsAsFactors = FALSE))
#-- csv-no-lines
read.csv(text = "")
