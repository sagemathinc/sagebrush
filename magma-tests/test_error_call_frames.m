// A runtime error in a user function in a file (#1739): the frames, then "In file" for the body line; a
// function never named is [file:line].
h := function(u)
  return u div 0;
end function;
Ls := [func< x | h(x) >];
print "before";
Ls[1](3);
print "after";
