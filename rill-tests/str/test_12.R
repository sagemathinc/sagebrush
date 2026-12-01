# Rill corpus: strings, sprintf() formats R 4.5.3 refuses (a % with no conversion letter after it, "unrecognised
# format specification" naming the rest of the format) and its warning for arguments no format uses. Each case runs
# in a fresh R session; its recorded output is test_12.out.json (run.py --regen).
#-- sprintf-lone-percent-error
sprintf("%")
#-- sprintf-trailing-percent-error
sprintf("100%")
#-- sprintf-percent-after-conversion-error
sprintf("%d %", 1L)
#-- sprintf-dot-no-letter-error
sprintf("%.")
#-- sprintf-flagged-percent-error
sprintf("%05%")
#-- sprintf-width-percent-error
sprintf("%5%")
#-- sprintf-width-no-letter-error
sprintf("abc%5.")
#-- sprintf-unknown-letter-error
sprintf("%q")
#-- sprintf-unknown-letter-rest-error
sprintf("%5.2q", 1)
#-- sprintf-unsupported-c-error
sprintf("%c", 1L)
#-- sprintf-unsupported-u-error
sprintf("%u", 1L)
#-- sprintf-odd-percent-run-error
sprintf("%%%", 1)
#-- sprintf-percent-pairs
sprintf("%%"); sprintf("%%%d", 1L); sprintf("%d%%", 5L); sprintf("%%d"); sprintf("a%%b%%c")
#-- sprintf-bad-in-second-element-error
sprintf(c("%d", "%"), 1:2)
#-- sprintf-earlier-element-errs-first
sprintf(c("%d", "%q"), "a")
#-- sprintf-earlier-conversion-errs-first
sprintf("%d %q", "a")
#-- sprintf-too-few-before-unrecognised
sprintf("%d %q")
#-- sprintf-unrecognised-zero-length
sprintf("%", integer(0)); sprintf("%q", character(0))
#-- sprintf-one-unused-warning
sprintf("%d", 1L, 2L)
#-- sprintf-many-unused-warning
sprintf("%s", "a", 1, 2, 3)
#-- sprintf-no-conversion-unused-warning
sprintf("x", 1)
#-- sprintf-percent-pair-unused-warning
sprintf("%%", 1)
#-- sprintf-unused-recycled-warning
sprintf("%s", 1:3, 4:6)
#-- sprintf-unused-several-formats-warning
sprintf(c("x", "y", "z"), 1, 2)
#-- sprintf-unused-longest-format-counts
sprintf(c("%d", "%d %d"), 1L, 2L); sprintf(c("%s", "%s %s"), "a", "b", "c")
#-- sprintf-unused-na-format-warning
sprintf(NA_character_, 1L)
#-- sprintf-unused-na-in-vector-warning
sprintf(c(NA, "%d"), 1L, 2L)
#-- sprintf-unused-zero-length-silent
sprintf("x", 1, integer(0)); sprintf("x", integer(0))
#-- sprintf-error-before-unused-warning
sprintf("%d", "a", 1)
#-- sprintf-unrecognised-before-later-shortage
sprintf(c("%", "%d"))
#-- sprintf-type-error-before-shortage
sprintf("%d %d", "a")
#-- sprintf-shortage-after-valid-conversion
sprintf("%s %d", "a")
#-- sprintf-shortage-in-later-element
sprintf(c("%d", "%d %d"), 1:2)
#-- sprintf-shortage-before-later-unrecognised
sprintf(c("%d %d", "%"), 1L)
#-- sprintf-shortage-na-format-first
sprintf(c(NA, "%d"))
#-- sprintf-shortage-zero-length
sprintf("%d %d", integer(0))
#-- sprintf-unknown-before-later-shortage
sprintf(c("%q", "%s"))
#-- sprintf-unrecognised-before-two-shortages
sprintf(c("%", "%d %d"), 1L)
#-- sprintf-type-error-before-unrecognised
sprintf("%d %", "a")
#-- sprintf-unrecognised-before-later-refused
sprintf(c("%", "%q%d"), 1L)
#-- sprintf-shortage-before-later-refused
sprintf("%d %q%d")
#-- sprintf-coercion-warning-before-error
sprintf("%d %", -2147483648)
#-- sprintf-zero-length-complex
sprintf("%d", complex(0)); sprintf("%s", "a", complex(0))
#-- sprintf-coercion-and-unused-warnings
sprintf("%d", -2147483648, 1)
#-- sprintf-unused-warnings-before-error
{sprintf("x", 1); sprintf("y", 2); unknown_name}
#-- sprintf-long-unused-warning-truncated
x <- sprintf(sprintf("%1100s%%d", "x"), 1L, 2L); nchar(x)
#-- sprintf-unused-warning-at-1000-bytes
x <- sprintf(sprintf("%964s%%d", "x"), 1L, 2L); x <- sprintf(sprintf("%965s%%d", "x"), 1L, 2L)
#-- sprintf-unused-warning-truncated-multibyte
x <- paste(rep("é", 500), collapse = ""); invisible(sprintf(x, 1))
#-- sprintf-unused-warning-truncated-three-byte
x <- paste0("ab", paste(rep("€", 400), collapse = "")); invisible(sprintf(x, 1)); y <- paste0("a", paste(rep("€", 400), collapse = "")); invisible(sprintf(y, 1))
#-- sprintf-unused-warning-format-with-newline
x <- paste0("a\n", sprintf("%60s", "b")); sprintf(x, 1); y <- paste0(sprintf("%60s", "b"), "\na"); sprintf(y, 1)
#-- sprintf-unused-warnings-format-with-newline
x <- paste0("a\n", sprintf("%60s", "b")); {sprintf(x, 1); sprintf("x", 1)}; y <- paste0(sprintf("%60s", "b"), "\na"); {sprintf(y, 1); sprintf("x", 1)}
