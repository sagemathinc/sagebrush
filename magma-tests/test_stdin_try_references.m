// what a procedure's references hold after an error in it, and error objects
procedure W(~a) ok := exists(a){i : i in [1] | false}; error "z"; end procedure;
W(~u); assigned u;
u := 3; W(~u); assigned u;
procedure P(~a) a := 5; error "z"; end procedure;
procedure Q(~x, ~y) P(~x); end procedure;
procedure R(~x, ~y) P(~y); end procedure;
procedure S(~x, ~y) Q(~x, ~y); end procedure;
v := 0; try Q(~v, ~v); catch e print v; end try;
v := 0; try R(~v, ~v); catch e print v; end try;
v := 0; try S(~v, ~v); catch e print v; end try;
v := 0; w := 1; try Q(~v, ~w); catch e print v, w; end try;
procedure T(~x, ~y) try P(~x); catch e x +:= y; end try; end procedure;
v := 0; T(~v, ~v); v;
// an error whose words hold the program's text, or a number past a bound
try print StringToInteger("bytes"); catch e print 42; end try;
try print StringToInteger("a \"budget\""); catch e print 42; end try;
try print NthPrime(2^70); catch e print 42, e`Object; end try;
// the error's variable in a function
function F()
  try error "abc"; catch e return assigned e, assigned e`Object; end try;
end function;
F();
function F()
  try error "abc"; catch e e`Object := "z"; return e`Object; end try;
end function;
F();
function F()
  try error "abc"; catch e f := e; f`Object := "z"; return e`Object, f`Object; end try;
end function;
F();
try error Error(true); catch e print Type(e`Object), e`Object; end try;
Type(Error(3)) eq Err; Type(Error(3)); Err; Type(Err); Err eq RngIntElt;
// a loop over a field with the name of its variable
r := rec< recformat< i > | i := [1, 2] >;
for i, j in r`i do print i, j; end for;
