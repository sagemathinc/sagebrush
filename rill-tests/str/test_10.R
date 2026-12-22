# Rill corpus: strings, toupper and tolower of the noncharacters U+FFFE and U+FFFF, an error in R 4.5.3 naming
# the whole element, while other noncharacters map to themselves. Each case runs in a fresh R session; its
# recorded output is test_10.out.json (run.py --regen).
#-- toupper-ufffe-error
toupper("\ufffe")
#-- toupper-uffff-error
toupper("\uffff")
#-- tolower-ufffe-error
tolower("\ufffe")
#-- tolower-uffff-error
tolower("\uffff")
#-- toupper-noncharacter-inside-error
toupper("ab\uffffc")
#-- tolower-noncharacter-in-vector-error
tolower(c("A", "b\ufffe"))
#-- other-noncharacters-map-to-themselves
toupper("\ufdd0") == "\ufdd0"; tolower("\ufdef") == "\ufdef"; toupper("\U0001FFFE") == "\U0001FFFE"
toupper("\U0010FFFF") == "\U0010FFFF"; toupper(c(x = "a", y = NA))
