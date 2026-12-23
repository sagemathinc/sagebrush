# Rill corpus: regular expressions that Rill's own matcher runs (R 4.5.3): the longest match among several, perl's first
# one, and patterns that would take a backtracking engine too long. Each case runs in a fresh R session; its recorded
# output is test_805.out.json (run.py --regen).
#-- follow-longest
sub("a?(ab)?", "-", "ab"); gsub("(a|ab)(c|bcd)", "-", "xabcdabc"); sub("a|ab|abc", "<>", "xabcd"); sub("(a|b)*abb", "-", "ababbabbc"); gsub("x*|b", "-", "abxxc")
#-- follow-regexpr
regexpr("(a|b)*abb", c("xababbz", "ab", NA, "")); gregexpr("foo|foobar", "foobar foo food")
#-- follow-regmatches
x <- "red redder reddest"; regmatches(x, gregexpr("red|redder|reddest", x)); regmatches(x, gregexpr("red|redder|reddest", x, perl = TRUE))
#-- follow-first-perl
sub("a|ab", "-", "abc", perl = TRUE); gsub("(?:a+b?)+?c", "-", "aabacac", perl = TRUE); sub("(?:a|ab)(?:c|bcd)?", "<>", "abcd", perl = TRUE)
#-- follow-runaway
s <- strrep("a", 30000); grepl("(a+)+$", c(s, paste0(s, "b"))); nchar(gsub("(a|b|ab)*c", "", paste0(strrep("ab", 20000), "c"))); nchar(gsub("(a*)*b", "", paste0(s, "b", s)))
#-- follow-anchors
sub("^(a|ab)*$", "-", c("aab", "abb", "")); gsub("(a|ab)*$", "-", "xab"); grepl("(\\w+\\s?)+$", c("one two  three!", "one two three"), perl = TRUE); sub("(?:a|b\n?)+$", "-", "ab\n", perl = TRUE)
#-- follow-strsplit
strsplit(c("a1b22c", "x"), "(1|2|22)"); strsplit("a, b,c ;d", "( |,|;|, )+")
#-- follow-words
w <- c("cat", "category", "dog", "do", "a"); x <- "a category of dogs do cats"; gsub(paste(w, collapse = "|"), "_", x); lengths(regmatches(x, gregexpr(paste(w, collapse = "|"), x)))
#-- follow-unicode
sub("é|éa", "-", "xéab"); regexpr("(é|a)+b", "xéaéb"); gsub("[é-ü]+|a", ".", "aéüb")
#-- follow-ignore-case
gsub("foo|foobar", "-", "FooBar foo", ignore.case = TRUE)
#-- follow-boundary
sub("\\b(do|dog)\\b", "-", "dogs dog do"); grepl("\\<(do|dog)+\\>", c("dodog", "dogx"))
#-- follow-perl-gives-up
grepl("(\\w+\\s?)+$", c(paste0(strrep("word ", 40), "! ab"), "ab"), perl = TRUE)
#-- follow-rest-of-text
# (after a match "^" doesn't hold: the second "ab" here stays)
gsub("^(a|ab)|b(c|cd)", "-", "abbcdab"); gsub("^(a|ab)+", "-", c("ababab", "aba", "xab", "")); gsub("(^|b)(a|ab)", "-", "abaabab"); gsub("^(a|ab)*", "-", "abxab")
gsub("^(a|ab)|b(c|cd)", "-", "abbcdab", perl = TRUE); gsub("(?:^a|\\bb+)+c?", "-", "aabbc b", perl = TRUE); unlist(gregexpr("^(a|ab)|(b|bc)", "abab"))
#-- follow-first-start-passed-over
# (R's default dialect here passes over the match that starts first, "bc", for "ccc" one further on; perl = TRUE doesn't)
sub("(b|c|cc)(b|c|cc)", "-", "bccc"); regexpr("(b|c|cc)(b|c|cc)", "bccc")
#-- follow-first-start-kept
sub("(b|c|cc)(b|c|cc)", "-", "bccc", perl = TRUE); sub("(b|c|cc)(b|c|cc)", "-", "bc"); sub("(b|c)(b|c)", "-", "bccc")
