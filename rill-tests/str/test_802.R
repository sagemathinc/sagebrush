# Rill corpus: regular expressions in grepl, grep, sub, gsub and strsplit, in R's default dialect and with perl = TRUE
# (R 4.5.3): what each piece of syntax means, longest and first match, groups, empty matches, invalid patterns. Each
# case runs in a fresh R session; its recorded output is test_802.out.json (run.py --regen).
#-- regex-everyday
gsub("^\\s+|\\s+$", "", "  hi there "); sub("\\.csv$", "", c("a.csv", "acsv", "a.csv.gz")); gsub("[^A-Za-z]", "", "a1 b2-C")
strsplit("a1b22c", "[0-9]+"); strsplit("one, two,three", ", *"); grepl("^[A-Za-z0-9._]+@[a-z]+\\.com$", c("a.b@c.com", "x@y"))
grep("^b", c("abc", "bcd", NA, "b")); grep("[aeiou]{2}", c("book", "cat", "sea"), value = TRUE); sub(".*/", "", "/a/b/c.txt")
#-- regex-groups
sub("(\\w+) (\\w+)", "\\2 \\1", "hello world"); gsub("(\\d{4})-(\\d{2})-(\\d{2})", "\\3/\\2/\\1", c("2020-01-31", "x"))
gsub("(.*)_(.*)", "\\2.\\1", "ab_cd_ef"); sub("(a)|(b)", "[\\1|\\2]", c("a", "b")); gsub("([a-z])", "<\\1\\1>", "ab1"); sub("(a)", "\\2\\0", "a")
#-- regex-longest
sub("Mr|Mrs", "X", "Mrs Lee"); sub("in|int|integer", "X", "integer"); sub("Mr|Mrs", "X", "Mrs Lee", perl = TRUE); sub("a?(ab)?", "X", "ab", perl = TRUE)
#-- regex-lazy
sub("<.*?>", "", "<b>bold</b>"); gsub("a.*?b", "-", "axbxbab"); sub("(.*?)-", "[\\1]", "a-b-c", perl = TRUE); sub(".+?", "-", "abc")
#-- regex-empty-matches
gsub("b*", "-", "abc"); gsub("b*", "-", "bbabb"); gsub("x*", "-", c("", "a")); gsub("^", "-", "ab"); gsub("$", "-", "ab"); gsub("b?", "-", "abb")
gsub("b*", "-", "abc", perl = TRUE); gsub("()", "-", "ab"); gsub("^|b", "-", "abb"); sub("x*", "-", "abc")
#-- regex-boundaries
gsub("\\bcat\\b", "dog", "cat catcat cat"); gsub("\\b", "-", "ab cd"); gsub("\\b", "-", "ab cd", perl = TRUE); gsub("\\<", "-", "ab  cd"); gsub("\\>", "-", "ab  cd")
gsub("\\ba", "-", "aa a"); gsub("\\ba", "-", "aa a", perl = TRUE); gsub("\\Ba", "-", "aaa"); gsub("\\Ba", "-", "aaa", perl = TRUE); grepl("\\b", c("", " ")); grepl("\\b", c("", " "), perl = TRUE)
#-- regex-line-ends
gsub(".", "-", "a\nb"); gsub(".", "-", "a\nb", perl = TRUE); gsub("a$", "-", "a\n"); gsub("a$", "-", "a\n", perl = TRUE); gsub("[^a]", "-", "a\nb"); gsub("^b", "-", "a\nb")
#-- regex-brackets
gsub("[]a]", "-", "]ab"); gsub("[^]a]", "-", "]ab"); gsub("[a-]", "-", "a-b"); gsub("[\\d]", "-", "d1\\"); gsub("[\\d]", "-", "d1\\", perl = TRUE); gsub("[a^]", "-", "a^b"); gsub("[+-9]", "-", "5a+")
gsub("[[:space:][:digit:]]", "-", "a 1b"); gsub("[^[:alnum:]_]", "-", "a_b.c"); gsub("[[:punct:]]", "", "a.b,c!"); gsub("[[]", "<", "a[1]"); gsub("[.]", "", "a.b")
#-- regex-literal-repeats
gsub("*a", "-", "*a"); gsub("a|*b", "-", "a*b"); gsub("a)", "-", "a)"); gsub("a+?", "-", "aaa"); gsub("a{2}", "-", "aaaaa"); gsub("a{2,}", "-", "aaaaa"); gsub("a{x", "-", "a{x", perl = TRUE)
#-- regex-ignore-case
gsub("a", "-", "aAb", ignore.case = TRUE); gsub("[a-c]", "-", "ABd", ignore.case = TRUE); gsub("[^a]", "-", "Ab", ignore.case = TRUE); gsub("(?i)ab", "-", "xAB"); gsub("[[:upper:]]", "-", "aB", ignore.case = TRUE); grepl("HELLO", "say hello", ignore.case = TRUE); grep("b", c("B", "a"), ignore.case = TRUE)
#-- regex-perl-case
gsub("(^|\\s)(\\w)", "\\1\\U\\2", "the quick fox", perl = TRUE); gsub("(\\w)(\\w*)", "\\U\\1\\L\\2", "hELLO wORLD", perl = TRUE); gsub("(\\w+)", "\\U\\1\\E!", "ab cd", perl = TRUE); gsub("(a)", "\\U\\1", "aa")
#-- regex-perl-lookaround
gsub("a(?=b)", "-", "abac", perl = TRUE); gsub("a(?!b)", "-", "abac", perl = TRUE); gsub("(?<=a)b", "-", "abcb", perl = TRUE); gsub("(?<!a)b", "-", "abcb", perl = TRUE); strsplit("aBcD", "(?=[A-Z])", perl = TRUE)
#-- regex-strsplit
strsplit(c("a1b", "", NA, "1a1"), "[0-9]"); strsplit("abc", "b*"); strsplit("ab", "$"); strsplit("abb", "^|b"); strsplit("abb", "^|b", perl = TRUE); strsplit(c(x = "a.b", y = "c-d"), c("\\.", "-")); strsplit("  a b", " +"); strsplit("aab", "^a")
#-- regex-na
gsub("a+", "-", c(NA, "aa")); gsub("a+", NA, c("b", "aa")); grepl("a+", c(NA, "aa")); grep("a+", c(NA, "aa")); sub(NA, "x", c("a", NA))
#-- regex-attributes
gsub("a+", "-", c(x = "aa", y = "b")); gsub("[ab]", "-", factor(c("a", "c"))); gsub("[0-9]", "#", 10:12); gsub("a.", "-", matrix(c("ab", "c"), 1)); grep("^a", c(x = "ab", y = "b"), value = TRUE)
#-- regex-unicode
gsub("[é]", "e", "été"); gsub("\\w+", "<w>", "été日本 ab"); gsub("[[:upper:]]", "-", "Éé"); gsub("[^a-z]", "", "aéb"); gsub(".", "-", "日本"); gsub("\\w", "-", "éa", perl = TRUE); strsplit("é1ñ2", "[0-9]")
#-- regex-invalid-repeat
gsub("a**", "", "a")
#-- regex-invalid-group
grepl("(a", "a")
#-- regex-invalid-bracket
strsplit("a", "[a")
#-- regex-invalid-braces
sub("a{2,1}", "", "a")
#-- regex-invalid-class
grepl("[[:foo:]]", "a")
#-- regex-invalid-range
grepl("[b-a]", "a")
#-- regex-invalid-backslash
grepl("\\", "a")
#-- regex-invalid-lookahead
grepl("(?=a)", "a")
#-- regex-invalid-perl-paren
gsub("a)", "", "a", perl = TRUE)
#-- regex-invalid-perl-repeat
gsub("*a", "", "a", perl = TRUE)
#-- regex-invalid-perl-group
grepl("(a", "a", perl = TRUE)
#-- regex-invalid-unicode
grepl("(a", c("a", "é"))
#-- regex-invalid-in-function
f <- function(x) sub("[", "", x)
f("a")
#-- regex-runaway
s <- strrep("a", 40); grepl("^[a-z]+$", s); nchar(gsub("a+", "b", s)); gsub("\\s+$", "", paste0("a", strrep(" ", 1000)))
#-- regex-starts-inside
sub("\\B(a|ab)", "-", "xab"); gsub("\\B(b|bc)", "-", "abcd"); sub("\\>( |  )x*", "-", "a  b"); gsub("(^|\\s)(\\w)", "\\1<\\2>", "ab cd")
#-- regex-long-text
nchar(sub("^a", "", strrep("a", 70000))); nchar(gsub("^\\s+", "", strrep(" ", 70000))); nchar(gsub("(ab|cd)+", "x", strrep("abcd-", 50000)))
#-- regex-strsplit-reads-every-pattern
strsplit("a.b", c("[.]", "["))
#-- regex-strsplit-reads-every-pattern-empty-text
strsplit(character(0), "[")
#-- regex-invalid-perl-bracket-end
sub("[\\", "-", "ab", perl = TRUE)
#-- regex-bracket-range-from-dash
x <- c("a", "B", "-", "1", "d", "~"); grepl("[a-c--z]", x); grepl("[[:alpha:]--/]", x); grepl("[a-c---]", x); sub("[a-c--", "", x)
#-- regex-bracket-dash-ends
grepl("[a-c--]", "a")
#-- regex-bracket-negated-overlap
x <- c("a", "B", "s", "\\", "5", " ", "_"); grepl("[^[:alnum:]\\s]", x); grepl("[^a-cb]", x); grepl("[^a-zA-Z0-9]", x, ignore.case = TRUE); gsub("[^A-Za-z]", "", "a1 B2_c", ignore.case = TRUE)
#-- regex-strsplit-anchored
strsplit(c("aaxbb", "abc"), "^[a-w]*x"); strsplit("aab", "^a"); strsplit("a1b2", "^([a-z][0-9])?", perl = TRUE)
#-- regex-two-ways
gsub("^\\s+|\\s+$", "", c("  a b  ", "   ", "")); sub("(.*)=(.*)", "\\2", "a=b=c"); gsub("\\d+\\.?\\d*", "N", "1.5 and 22 or 3."); strsplit("bcx", "(b|c|cc)(b|c|cc)"); sub("(b|c|cc)(b|c|cc)", "<>", "bcx")
#-- regex-two-ways-grepl
grepl("(b|c|cc)(b|c|cc)", c("bccc", "b"))
#-- repeat-limit
e <- function(expr) tryCatch(suppressWarnings(expr), error = function(e) conditionMessage(e))
e(grepl("a{255}", strrep("a", 255)))
e(grepl("a{256}", "a"))
e(grepl("a{1,256}", "a"))
#-- regex-invalid-on-factor-all-levels
grep("(a", factor(c("a", "b")))
#-- regex-on-factor
f <- factor(c("a", "b", "a")); grep("a|c", f); grepl("a|c", f); sub("a|c", "-", f)
#-- strsplit-many-splits
strsplit(c("ak1b", "ak2b"), rep(paste0("k", 1:4097), 130), fixed = TRUE)
#-- unclassed-factor
p <- unclass(factor("a")); p[1] <- 3L; grepl(p, "3", fixed = TRUE); strsplit("132", p); u <- unclass(factor(c("a", "b"))); grepl("[1a]", u); sub("[12]", "x", u)
#-- factor-pattern
p <- factor("[a]"); grepl(p, c("a", "b")); grepl(p, "[a]", fixed = TRUE); strsplit("bab", factor("a"), fixed = TRUE)
#-- regex-on-empty-strings
grepl("^$", c("", "a", NA)); gsub("^$", "x", c("", "a")); grepl("(b|c|)$", "", perl = TRUE); sub("a*(b|)(c|)$", "-", c("aab", "", "aacb"), perl = TRUE)
#-- regex-replacement-not-ascii
gsub("[a-c]{2}", "é", "abbx"); gsub("\\w+", "é", "bb cc"); gsub("\\bb", "é", "bb cc"); gsub("B", "é", "abb", ignore.case = TRUE); sub("(b)", "\\1é", "abc", perl = TRUE)
#-- regex-factor-unused-level
f <- factor(rep("bb", 3), levels = c("bb", "é")); grepl("\\w", f); sub("b+", "x", f); grepl("B", f, ignore.case = TRUE); regexpr("b", f); regexpr("b", factor(rep("bb", 2), levels = c("bb", "b")))
#-- regex-negated-bracket-ignoring-case
x <- c("A", "a", "C", "c", "z", "_", "[", "5"); g <- function(p) grepl(p, x, ignore.case = TRUE); g("[^A-C]"); g("[^a-cB]"); g("[^X-_]"); g("[^x-~]"); g("[^[:upper:]5]"); g("[B-b]"); grepl("[^B-b]", x, ignore.case = TRUE, perl = TRUE)
#-- regex-perl-braces
e <- function(p, x = "aa") tryCatch(suppressWarnings(grepl(p, x, perl = TRUE)), error = function(e) conditionMessage(e))
e("{2}", "{2}"); e("a|{2,}"); e("({,2})"); e("{ 2 }", "{ 2 }"); e("a{2}{3}")
e("^a{\t2}$"); e("^a{ 2 , 3 }$"); e("^a{,2}$"); e("^a{,1}$"); e("^a{3,}$"); e("a{3,2}")
e("{", "{"); e("{}", "{}"); e("{,}", "{,}"); e("a{x}", "a{x}"); e("a{2x}", "a{2x}"); e("a{", "a{"); e("a{1", "a{1")
#-- regex-perl-leading-brace-error
grepl("a|{2}x", "a", perl = TRUE)
#-- regex-perl-lookbehind-longest
grepl("(?<=(?:a{255}){2})b", paste0(strrep("a", c(509, 510)), "b"), perl = TRUE)
#-- regex-invalid-back-reference
e <- function(p) tryCatch(suppressWarnings(grepl(p, "a")), error = function(e) conditionMessage(e))
e("\\1"); e("(a)\\2"); e("\\2(a)"); e("(\\2)"); e("\\1["); e("\\1("); e("\\2(a)["); e("\\1a**"); e("\\1{3,2}")
#-- regex-nested-lookaheads
n <- function(k, open, x) grepl(paste0(strrep(open, k), "b", strrep(")", k)), x, perl = TRUE); n(22, "a(?=", "a"); n(45, "(?=a", c("a", "b")); n(40, "(?!a", c("a", "b")); n(3, "a(?=", "aaab"); grepl("a.c", "abc", perl = T)
#-- regex-long-patterns
k <- function(u, n) strrep(u, n); a <- k("a", 1390); nchar(sub(a, "", k("a", 1392))); grepl(paste0("(", a, ")b"), "ab"); w <- paste(paste0(rep(letters, 20), rep(letters[1:20], each = 26)), collapse = "|"); sub(w, "-", "xzaby", perl = TRUE); grepl(w, c("zz", "xzay")); grepl(k("a", 3000), "a", fixed = TRUE); grepl(k("a", 1400), c("a", k("a", 1401)))
#-- regex-skips-first
# (R passes over the match that starts first, "bc", for "ccc", which starts inside it and ends later, here at the end)
sub("(b|c|cc)(b|c|cc)", "-", "bccc")
#-- regex-skips-first-gsub
gsub("(aab?|aca)b?", "-", c("aaab aca aaabb", "aaabaaab"))
#-- regex-skips-first-strsplit
strsplit("xaaabx", "(aab?|aca)b?")
#-- regex-skips-first-ignore-case
sub("(a{1,2}|b)a((b|A)a|a)", "-", c("Baaaa", "baaaa"), ignore.case = TRUE)
#-- regex-skips-first-middle
sub("ab+(a|b)a?", "-", "ababbac")
#-- regex-two-ways-next
# (a longer match right after the first one: R takes the first)
sub("(aab?|aca)b?", "-", "aabaabb"); gsub("(aab?|aca)b?", "-", "aabaabb"); strsplit("xaabaabbx", "(aab?|aca)b?"); sub("(aab?|aca)b?", "-", "AABaabb", ignore.case = TRUE)
#-- regex-two-ways-first
gsub("^\\s+|\\s+$", "", c("  a b  ", "", "   ", "a")); sub("a+b?a*", "-", c("xaab", "aa", "b")); gsub("a+b?a*", "-", "aba c aab"); strsplit(c(" a b ", "ab"), "^ +| +$"); gsub("^A+|a+$", "", c("aabAa", "AAA"), ignore.case = TRUE)
#-- regex-two-ways-empty
# (an empty first match)
sub("a*b?a*", "-", c("", "c", "xab")); gsub("a*b?a*", "-", c("", "ca", "xabcb")); strsplit(c("cac", ""), "a*b?a*"); sub("a*b?a*", "-", "xAB", ignore.case = TRUE)
#-- regex-odd-empty
# (R's own answers, which no rule for the longest match gives: these three are refused)
sub("\\>|[^ ]|$", "-", ""); sub("\\<(\\B-*)??\\w", "-", "c a")
#-- regex-deep-braces
sub("((x{2}y)?z)+", "-", c("xyz", "xxyz"))
#-- regex-lazy-group
sub("(.*?).", "-", c("..", "abc"))
#-- plain-pattern-long
a <- function(n, u = "a") strrep(u, n); grepl(a(2559), a(2559)); grep(a(2559), c("a", a(3000))); c(regexpr(a(1463), a(1500)))[1]; sub(a(1463), "b", a(1464)); lengths(strsplit(a(1463), a(1463)))
p <- a(32764); c(regexpr(p, p, perl = TRUE))[1]; grepl(p, p, perl = TRUE); gsub(p, "b", p, perl = TRUE); u <- a(21843, "\u00e9"); grepl(u, u, perl = TRUE)
#-- flag-in-a-variable-named-t
f <- function(T) regexpr("a", "a", useBytes = T)[1]; f(FALSE); g <- function(T, F) grepl("a.", c("a.", "ab"), fixed = T, perl = F); g(FALSE, TRUE); g(TRUE, FALSE)
T <- FALSE; grepl("A", "a", ignore.case = T); sub("a", "b", "a", useBytes = T); strsplit("a.b", ".", fixed = F)
