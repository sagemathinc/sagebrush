// a forward is defined by an assignment of a function as by function g ... end function
forward g;
f := func< n | n eq 0 select 0 else g(n-1) >;
g := func< n | n eq 0 select 1 else f(n-1) >;
f(3), g(3), f(4);
forward isodd;
iseven := function(n) if n eq 0 then return true; end if; return isodd(n-1); end function;
isodd := function(n) if n eq 0 then return false; end if; return iseven(n-1); end function;
iseven(10), isodd(10), iseven(7);
forward p;
q := procedure(n) if n gt 0 then print n; p(n-1); end if; end procedure;
p := procedure(n) if n gt 0 then print "p", n; q(n-1); end if; end procedure;
q(4);
// its first definition only
forward g; f := function(n) return g(n); end function;
g := func< n | n+1 >; f(1);
g := func< n | n+2 >; f(1), g(1);
// by a variable's value, in a multiple assignment, in an if or a loop, or several
forward g; f := function(n) return g(n); end function; h := func< n | n+1 >; g := h; f(1);
forward g; f := function(n) return g(n); end function; g, h := Explode([func< n | n+1 >, func< n | n >]); f(1);
forward g; f := function(n) return g(n); end function; if 1 eq 1 then g := func< n | n*7 >; end if; f(2);
forward g; f := function(n) return g(n); end function; for i in [1..2] do g := func< n | n*7 >; end for; f(2);
forward g, h; f := function(n) return g(n) + h(n); end function; g := func< n | n >; h := func< n | 10*n >; f(2);
// in a function
w := function(n)
  forward b;
  a := function(n) if n eq 0 then return "a"; end if; return b(n-1); end function;
  b := function(n) if n eq 0 then return "b"; end if; return a(n-1); end function;
  return a(n);
end function;
w(3), w(4);
// a function's own variable of that name does not define it
forward g; f := function(n) return g(n); end function;
k := function() g := func< n | n*7 >; return g(1); end function;
k();
g := func< n | n+5 >;
f(2);
// only a function defines it
forward g; g := 5;
g := func< n | n >;
g := 6; g;
