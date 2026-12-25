// a range of one element prints as Magma's, as the sequence of that element
[1..1]; [2..2]; [5..5 by -1]; [3..3 by 7]; [1..2 by 5]; [-2..-2]; [2^70..2^70];
S := [1..1]; S; T := [4..4]; print S, T, [4..5];
[[1..1], [2..3]]; [[1..1]]; [* [1..1] *]; <[1..1], 2>;
{[1..1]}; {1..1}; {{1..1}}; {@ x : x in [1..1] @};
Sprint([3..3]); Sprintf("%o", [4..4]); #[3..3];
[1..3 by 2]; [1..2]; [3..1 by -2]; [1..5 by 2]; [2..3]; [1..0]; [5..1 by -4]; [5..1 by -9];
for n in [0..3] do [1..n]; end for;
for n in [1..3] do printf "%o %o\n", n, [n..3]; end for;
[ [1..k] : k in [0..3] ];
S := [1..1]; S[1]; S eq [1]; Reverse([7..7]); Universe([1..1]);
// laid out as a sequence is, past 80 columns too
[10^75..10^75]; [10^76..10^76]; printf "%o\n", [10^76..10^76]; Sprint([10^76..10^76]); [[10^76..10^76]]; <[10^76..10^76], 1>;
