# Rill corpus: strsplit() where the pattern matches nothing at a character past U+FFFF (R 4.5.3 gives "" for that
# character in the default dialect, and the character with perl = TRUE).
#-- split-empty-own-matcher
strsplit("\U{1F600}z", "(a|aa)*"); strsplit("a\U{1F600}z", "(a|aa)*"); strsplit("\U{1F600} \U{1F601}", "(a|aa)*")
#-- split-empty
strsplit("\U{1F600}z", "x*"); strsplit("z\U{1F600}", "[0-9]*"); strsplit("aa\U{1F600}\U{1F601}", "(x|xy)?")
#-- split-empty-limit
strsplit(c("\U{10000}z", "\ufffdz", "\u4e2dz", "\u00e9z"), "x*"); strsplit(c("\U{10000}z", "\ufffdz", "\u00e9z"), "(a|aa)*")
#-- split-empty-then-match
strsplit("\U{1F600}aa\U{1F600}z", "(a|aa)*"); strsplit("\U{1F600}z\U{1F600}", "(z|zz)*")
#-- split-empty-perl
strsplit("\U{1F600}z", "x*", perl = TRUE); strsplit("a\U{1F600}z", "(a|aa)*", perl = TRUE); strsplit("\U{1F600}z", "")
