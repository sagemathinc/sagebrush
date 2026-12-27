// verbose printing: vprint, vprintf and vtime print when their flag is set
f := function(x)
  print "called", x;
  return x;
end function;
vprint User1: f(1);
vprintf User1: "%o\n", f(2);
if true then vprint User1: "nested"; end if;
IsVerbose("User1"), GetVerbose("User1");
SetVerbose("User1", 1);
IsVerbose("User1"), GetVerbose("User1");
vprint User1: "a", 1, [1, 2];
vprint User1: f(1);
vprintf User1: "%o %o\n", 1, [2, 3];
vprint User1, 1: "one";
vprint User1, 2: "two";
vprintf User1, 2: "two\n";
vprint User2: "another flag";
for i in [1..3] do
  vprint User1: i;
  vprintf User1: "%o,", i;
end for;
g := function(n)
  vprint User1: "in g", n;
  vprintf User1: "%o\n", n^2;
  if n eq 1 then
    vprint User1: "last";
  else
    vprint User2: "not last";
  end if;
  return n;
end function;
g(1) + g(2);
p := procedure(~a)
  vprint User1: a;
  a +:= 1;
end procedure;
a := 1;
p(~a);
a;
SetVerbose("LLL", 2);
vprint LLL, 2: "level 2";
vprint LLL, 3: "level 3";
IsVerbose("LLL"), IsVerbose("LLL", 2);
IsVerbose("LLL", 3), GetVerbose("LLL");
SetVerbose("LLL", false);
SetVerbose("User2", true);
GetVerbose("LLL"), GetVerbose("User2");
vprint User2: "true is 1";
n := 0;
while n lt 2 do
  n +:= 1;
  if n eq 1 then
    vprint User1: "go on";
    continue;
  end if;
  vprint User1: "end";
end while;
try
  vprint User1: 1 div (n - 2);
catch e
  vprint User1: "caught";
end try;
SetVerbose("User1", 0);
vprint User1: "off";
vtime User1: b := f(3);
b;
// errors
vprint Nope: 1;
vprintf Nope: "z";
vtime Nope: b := 4;
vprint User1, 1/2: 1;
vprint User1, -1: 1;
SetVerbose("Nope", 1);
SetVerbose("User1", 5);
SetVerbose("User1", -1);
SetVerbose("User1", 1/2);
SetVerbose("User1");
GetVerbose("Nope");
GetVerbose(1);
IsVerbose("Nope");
IsVerbose("User1", -1);
SetVerbose("User1", 1);
vprintf User1: 5;
vprintf User1: "%o %o\n", 1;
vprintf := 3;
vtime;
vprint User1;
vprint User1:;
vprint "User1": 1;
