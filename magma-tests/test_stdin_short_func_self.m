// $$ in a func< >: the func< > itself, also nested in a named function (whose own $$ stays its own), with captures and parameters
function F(n) g := func<k | k eq 0 select 0 else $$(k-1)>; return n eq 0 select 5 else g(n); end function; print F(1);
f := func< n | n le 2 select 1 else $$(n-1) + $$(n-2) >;
print f(10);
h := func< n | n eq 0 select [] else $$(n-1) cat [n] >; print h(4);
function G(n) return func< k | k eq 0 select n else $$(k-1) + 1 >(3); end function; print G(10);
a := 7; q := func< n : s := 1 | n eq 0 select a*s else $$(n-1 : s := s+1) >; print q(2);
f := func<| $$>; print f() cmpeq f;
