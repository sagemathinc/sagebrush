// A recursion through a long chain whose operands hold ":=" in a string (Codex on #1882): the chain keeps the
// nested form it had, as one with a call among its operands does, so f(300) goes as deep as before.
function f(n)
    return n eq 0 select "" else ("a:=" cat $$(n-1) cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "" cat "");
end function;
print #f(300);
