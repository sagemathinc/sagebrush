// A runtime error inside a user function, procedure or func< > (#1739): Magma lists the calls being made,
// outermost first (name, one line per parameter with its value then, printed on one line and cut at 60
// characters), then echoes the line in the innermost body with the caret where the error happened.
h := function(u)
  return u div 0;
end function;
h(3);
g := function(a, b)
  return h(a + b);
end function;
x := g(1, 2);
z := function() return 1 div 0; end function;
z();
p := procedure(v)
  w := v[5];
end procedure;
p([1,2]);
f := func< n | n div 0 >;
f(7);
function r(n)
  if n eq 0 then return 1 div 0; end if;
  return r(n-1);
end function;
r(3);
big := function(s) return s[100]; end function;
big([1..30]);
L := function(s) return s[1000]; end function;
L([i^5 : i in [1..200]]);
t := function(s) return 1 div 0; end function;
t(&cat["x" : i in [1..60]]);
t(&cat["x" : i in [1..61]]);
t("ab\ncd");
t([ [1,2], [3,4] ]);
t(<1, "a">);
t({1,2});
t(1/3);
t(true);
t(func< x | x >);
t(GF(5));
t(GF(4));
e := function(x) error "boom", x; end function;
e(5);
a := function(x) assert x gt 10; return x; end function;
a(5);
k := function(x) return Factorization(x); end function;
k("abc");
m := function(x, y) return x + y; end function;
m(1, "a");
re := function(u) u := 7; return u div 0; end function;
re(3);
alias := re;
alias(3);
LL := [func< x | x div 0 >];
LL[1](4);
pp := procedure(~v) v := 5; w := 1 div 0; end procedure;
q := 1; pp(~q);
op := function(x : Opt := 2) return x div 0; end function;
op(1 : Opt := 5);
c := func< x, y | x div y >;
c(1, 0);
outer := function(x) inner := func< y | y div 0 >; return inner(x); end function;
outer(1);
try t(1); catch err print "caught"; end try;
w := function(x) t2 := x + 1; u2 := t2 div 0; return u2; end function;
w(1);
print "done";
