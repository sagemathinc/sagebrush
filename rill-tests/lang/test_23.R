# Rill corpus: str() of calls.  Recorded on R 4.5.3.
#-- str-braces
str(quote({ a; b })); str(quote({})); str(quote({ a; { b; d }; g(1) })); str(quote({ {} })); str(quote({ "a  b" }))
str(call("{", as.name(strrep("k", 121)), 1)); str(call("{", as.name(strrep("k", 122)), 1))
str(call("{", as.name(strrep("k", 123)), 1)); str(call("{", as.name(strrep("k", 124)), 1))
#-- str-call-lines
str(quote(f({ a; b }, 2))); str(quote(f({}))); str(quote((a + b))); str(quote(((a)))); str(quote((a) + 1)); str(quote(({ a })))
str(quote(a_function(with_a_long_argument_one, with_a_long_argument_two, with_a_long_argument_three, and_four)))
#-- str-call-cut
for (n in 124:127) str(call("f", as.name(strrep("k", n)))); for (n in 127:130) str(as.name(strrep("k", n)))
#-- str-call-width
B <- function(w, n) { options(width = w); str(call("f", as.name(strrep("k", n)), quote(b))) }
B(80, 66); B(80, 67); B(60, 46); B(60, 47); B(31, 17); B(31, 18); B(30, 16); B(30, 17); B(10, 16); B(10, 17)
