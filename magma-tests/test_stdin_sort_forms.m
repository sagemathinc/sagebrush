// Rewritten from public sources: Magma 2.18's printed answers.
// Sort in all its forms, ParallelSort: values, permutations (sorted[i] = S[i^p]), errors.
Sort([5, 3, 9, 1]); Sort(["pear", "fig", "Apple", ""]); Sort([1/2, -3, 2/7]); Sort([true, false, true]);
Sort([<2, "b">, <1, "z">, <2, "a">]); Sort([[2, 1], [1, 5, 0], [1, 5], [1]]); Sort([GF(7) | 5, 3, 6, 0]);
Sort([10^40 + 1, 10^40, -10^41, 0]); Sort([1.5, -2.25, 10.0^30]); Sort([]); Sort([Integers() | ]); Universe(Sort([Rationals() | 3, 1]));
Sort({@ 3, 1, 2 @}); Sort({@ "b", "a" @}, func<a, b | a lt b select 1 else -1>);
Sort([5, 3, 9, 1], func<a, b | a - b>); Sort([5, 3, 9, 1], func<a, b | b - a>);
Sort([3, 1, 2], func<a, b | (a - b)/7>); Sort([3, 1, 2], func<a, b | 0.5*(a - b)>);
S := [40, 10, 30, 20]; T, p := Sort(S, func<a, b | a - b>); T eq [S[i^p] : i in [1..4]]; Parent(p); p;
S := [40, 10, 30, 20]; Sort(~S, ~p); S; p; Sort(~S, func<a, b | b - a>, ~p); S; p;
S := [40, 10, 30, 20]; Sort(~S, func<a, b | b - a>); S; Sort(~S); S;
S := {@ 40, 10, 30 @}; Sort(~S, ~p); S; p; Sort(~S, func<a, b | b - a>, ~p); S; p;
S := []; Sort(~S, ~p); S; p; Parent(p); T, p := Sort([], func<a, b | 1>); T; p;
Sort([1..5]); Sort([9..1 by -2]); Sort([1..5], func<a, b | a - b>); Sort([1..5], func<a, b | b - a>);
S := [2^60..1 by -1]; Sort(~S); S; Sort([1..3]) cmpeq [1..3];
// a comparison function that sorts, appends and changes sequences of its own
f := function(a, b) t := [b, a]; Sort(~t); Append(~t, 0); Sort(~t, func<x, y | y - x>, ~q); return t[1] eq a select (a eq b select 0 else 1) else -1; end function;
S := [4, 2, 5, 1, 3]; Sort(~S, f, ~p); S; p; Sort([S, [9, 8]], func<a, b | Sort(a)[1] - Sort(b)[1]>);
g := function(a, b) return #Sort([1..a], f) - #Sort([1..b], f); end function; Sort([3, 1, 2], g);
h := function(a, b) t, q := Sort([a, b], func<x, y | x - y>); return Order(q) eq 2 select 1 else a - b; end function; S := [4, 2, 5, 1, 3]; Sort(~S, h, ~p); S; p;
// ParallelSort
S := [3, 1, 2]; T := ["c", "a", "b"]; ParallelSort(~S, ~T); S; T;
S := [2^59..1 by -2^57]; T := [1..4]; ParallelSort(~S, ~T); S; T; S := []; T := []; ParallelSort(~S, ~T); S; T;
S := [<2, 1>, <1, 2>]; T := [[1], [2]]; ParallelSort(~S, ~T); S; T;
// errors
Sort(3);
Sort({3, 1});
Sort([3, 1], 5);
Sort([3, 1], func<a, b | a - b>, 1);
S := [{1}, {2}]; Sort(~S);
S := [1, 2]; S[4] := 1; Sort(~S);
Sort(~never);
Sort(~never, ~q);
ParallelSort(~never, ~never2);
S := [1, 2]; T := [1]; ParallelSort(~S, ~T);
S := [{1}, {2}]; T := [1, 2]; ParallelSort(~S, ~T);
S := [1, 2]; T := {1, 2}; ParallelSort(~S, ~T);
ParallelSort([1, 2], [2, 1]);
