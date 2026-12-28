// An empty member doesn't hide the ring of the others; what has no common universe is refused (#26054).
R := Integers(5); F := GF(5); Q := Integers(10); Z := Integers(3);
{R!3} in {{}, {3}}, {R!3} in {{3}, {}}, [Q!8] in [[], [F!3]], [Q!8] in [[F!3], []], {F!3} in {{}, {3}};
{3} in {{}, {F!3}}, {} in {{}, {F!3}}, [R!4] in [[], [3]], {R!3} in {{}, {F!3}, {F!2}}, {F!3} in {{}, {R!3}};
<{R!3}, 1> in {<{}, 1>, <{3}, 1>}, [[], [R!3]] in {[[], [3]]}, [[], [R!3]] in {[[]], [[], [3]]};
{@ R!3 @} in {{@ 3 @}}, {R!3} in {{@ 3 @}}, {* R!3 *} in {{* 3 *}}, {@ F!3 @} in {{@ @}, {@ R!3 @}};
{@ 6 @} in {{F!1}}, {@ 6 @} in {{@ F!1 @}}, {6} in {{F!1}}, {@ F!1 @} in [{6}], {@ F!1 @} in [{R!1}];
A := {[], [F!3]}; B := {[]};
{[], [8]} in {A}, {[], [8]} in {A, B}, {[], [8]} in {B, A}, {[8]} in {A, B}, {[]} in {A, B};
Index([[], [3]], [R!3]), Index([[], [F!3]], [3]);
procedure ask(x, S)
  try x in S; catch e "refused"; end try;
end procedure;
ask(<R!3, 1>, {<3.0, 1>}); ask(<R!3, 1>, {<true, 1>}); ask(<F!3, 1>, {<3.0, 1>}); ask(<F!3, 1>, {<true, 1>});
ask(<R!3, 1>, {<"a", 1>}); ask(<3.0, 1>, {<F!3, 1>}); ask(<3.0, 1>, {<R!3, 1>}); ask(<3, 1>, {<3.0, 1>});
ask(<F!3, 1>, {<[F!3], 1>}); ask(<R!3, 1>, {<{3}, 1>}); ask(<{3}, 1>, {<F!3, 1>}); ask(<<3, 1>, 1>, {<R!3, 1>});
ask({Z!2}, {{}, {F!2}});
t := {}; for i in [1..40] do t := {t}; end for; // (each level looked at once)
t in {t}, {t, {}} in {{{}, t}};
