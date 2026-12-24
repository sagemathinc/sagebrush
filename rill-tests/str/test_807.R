# Rill corpus: str() of a list with calls that take more than one line, or are longer than one.  Recorded on R 4.5.3.
#-- list-call-braces
str(list(quote({ a; b }), 1)); str(list(p = quote({ a; b }), q = quote(f(x)), r = list(quote({}))))
str(list(quote(f({ a; b })), quote((a)), quote(f({}))))
#-- list-call-lines
str(list(quote(a_function(with_a_long_argument_one, with_a_long_argument_two, with_a_long_argument_three, and_four))))
str(list(k = quote(f(kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk, b))))
str(list(k = quote(f(kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk, b))))
str(list(quote(f(kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk))))
str(list(quote(f(kkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkkk))))
