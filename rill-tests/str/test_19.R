# Rill corpus: the edges of plain-text patterns (R 4.5.3): the empty pattern, NA patterns and texts, and what a
# backslash in the replacement means with and without fixed = TRUE and perl = TRUE. Each case runs in a fresh R session;
# its recorded output is test_19.out.json (run.py --regen).
#-- empty-pattern-strsplit
strsplit(c("abc", NA, "", "é日"), ""); strsplit(c("abc", NA, "", "é日"), "", fixed = TRUE); strsplit(c("abc", ""), "", perl = TRUE)
#-- empty-pattern-sub-gsub
gsub("", "-", c("abc", "", NA, "é日")); sub("", "-", c("abc", "", NA, "é日"))
gsub("", "-", c("abc", "", NA, "é日"), perl = TRUE); sub("", "-", c("abc", "", NA), perl = TRUE); gsub("", "", "abc")
#-- empty-pattern-gsub-fixed
gsub("", "-", "abc", fixed = TRUE)
#-- empty-pattern-sub-fixed
sub("", "-", character(0), fixed = TRUE)
#-- empty-pattern-grep
grepl("", c("abc", NA, "")); grepl("", c("abc", NA, ""), fixed = TRUE); grep("", c("a", NA, "")); grep("", c("a", NA, ""), fixed = TRUE, value = TRUE)
#-- empty-pattern-regexpr
regexpr("", c("abc", "", NA)); regexpr("", c("abc", "", NA), fixed = TRUE); regexpr("", c("é", ""), perl = TRUE)
#-- empty-pattern-gregexpr
gregexpr("", c("abc", "", NA)); gregexpr("", c("abc", "", NA), fixed = TRUE); gregexpr("", c("abc", "", NA), perl = TRUE)
#-- empty-pattern-gregexpr-utf8
gregexpr("", c("é日", "", "ab")); gregexpr("", c("é日", "", "ab"), fixed = TRUE); gregexpr("", c("a日é😀b", "", "ab"), perl = TRUE)
#-- empty-pattern-regmatches
regmatches("abc", gregexpr("", "abc")); regmatches("abc", gregexpr("", "abc"), invert = TRUE); regmatches("abc", regexpr("", "abc"), invert = NA)
#-- na-pattern-grep
grepl(NA, c("abc", NA)); grepl(NA_character_, c("abc", NA), fixed = TRUE); grep(NA, c("abc", NA)); grep(NA, c("abc", NA), invert = TRUE)
grep(NA, c(p = "abc", q = NA), value = TRUE); grepl(NA, character(0)); grep(NA, character(0))
#-- na-pattern-sub-gsub
sub(NA, "b", c(x = "aa", y = NA)); gsub(NA, "b", c("aa", NA), fixed = TRUE); gsub(NA, NA, "NA")
#-- na-replacement
sub("a", NA, c("aa", NA, "x")); gsub("a", NA, c("aa", NA, "x"), fixed = TRUE); gsub("", NA, c("aa", NA, ""))
#-- na-split
strsplit(c("aNAb", NA), NA); strsplit(c("aNAb", NA), NA_character_, fixed = TRUE)
#-- na-pattern-regexpr
regexpr(NA, c("abc", NA))
#-- na-pattern-gregexpr-fixed
gregexpr(NA_character_, "abc", fixed = TRUE)
#-- na-text
x <- c("a", NA)
grepl("a", x); grep("a", x, invert = TRUE); sub("a", "b", x); gsub("a", "b", x, fixed = TRUE); regexpr("a", x); gregexpr("a", x)
regmatches(x, regexpr("a", x)); regmatches(x, gregexpr("a", x)); strsplit(x, "a"); strsplit(NA_character_, ",")
#-- replacement-group
gsub("a", "[\\1]", "xax"); gsub("a", "[\\1]", "xax", fixed = TRUE); gsub("a", "[\\1]", "xax", perl = TRUE); gsub("a", "\\10", "xax")
#-- replacement-backslash
gsub("a", "[\\\\]", "xax"); gsub("a", "[\\\\]", "xax", fixed = TRUE); gsub("a", "[\\\\]", "xax", perl = TRUE); gsub("a", "\\\\1", "xax")
#-- replacement-zero
gsub("a", "[\\0]", "xax"); gsub("a", "[\\0]", "xax", fixed = TRUE); sub("a", "[\\0]", "xax", perl = TRUE); gsub("", "\\0-", "abc")
#-- replacement-trailing-backslash
gsub("a", "[\\", "xax"); gsub("a", "[\\", "xax", fixed = TRUE); gsub("a", "[\\", "xax", perl = TRUE); sub("a", "\\", "xax")
#-- replacement-case
gsub("a", "\\Ub", "xax"); gsub("a", "\\Ub", "xax", perl = TRUE); gsub("a", "\\U\\1\\Ec\\Ld", "xax", perl = TRUE)
gsub("a", "\\Ub", "xax", fixed = TRUE); gsub("a", "\\u0\\l", "xax", perl = TRUE)
#-- replacement-other-escapes
gsub("a", "\\n\\.\\é", "xax"); gsub("a", "\\n\\.\\é", "xax", perl = TRUE); gsub("a", "\\n\\.", "xax", fixed = TRUE); gsub("a", "&$1", "xax")
