// A literal zero denominator at the end of input: Magma reads one token past the zero first, and the end of
// input there is its syntax error, not "Illegal zero denominator" (#1694).
print "before";
print 1/0