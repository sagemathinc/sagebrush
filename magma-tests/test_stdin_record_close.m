// A record's closing > after its last field's line: in column 80 after a sequence's or set's bracket in column 79, after a backslash after an integer, rational or string there
RF := recformat< n, seq >;
t := rec< RF | n := 111111111111111111111111111111111111111111111111111111111111111111111 >; t;
t := rec< RF | n := 1111111111111111111111111111111111111111111111111111111111111111111111 >; t;
t := rec< RF | n := 11111111111111111111111111111111111111111111111111111111111111111111111 >; t;
t := rec< RF | n := "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" >; t;
t := rec< RF | n := "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" >; t;
t := rec< RF | n := "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" >; t;
t := rec< RF | seq := [ 11111111111111111111111111111, 22222222222222222222222222222 ] >; t;
t := rec< RF | seq := [ 111111111111111111111111111111, 222222222222222222222222222222 ] >; t;
t := rec< RF | seq := [ 1111111111111111111111111111111, 2222222222222222222222222222222 ] >; t;
t := rec< RF | seq := [ 11111111111111111111111111111, 22222222222222222222222222222, 3 ] >; t;
t := rec< RF | seq := [ 111111111111111111111111111111, 222222222222222222222222222222, 3 ] >; t;
t := rec< RF | seq := [ 1111111111111111111111111111111, 2222222222222222222222222222222, 3 ] >; t;
t := rec< RF | seq := { 1111111111111111111111111111111, 2222222222222222222222222222222 } >; t;
t := rec< RF | seq := < 1111111111111111111111111111111, 2222222222222222222222222222222 > >; t;
t := rec< RF | seq := [ 1111111111111111111111111111111, 2222222222222222222222222222222 ], n := 1 >; t;
t := rec< RF | seq := [ 11111111111111111111111111111111, 2222222222222222222222222222222 ] >; t;
t := rec< RF | n := "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa" >; t;
t := rec< RF | seq := [ <111111111111111111111111111111, 22222222222222222222222222222> ] >; t;
t := rec< RF | n := 1/33333333333333333333333333333333333333333333333333333333333333333333 >; t;
RF := recformat< n : Integers(), misc, seq : SeqEnum >;
t := rec< RF | seq := [ 4.7, 1.9 ], n := 51/3 >; t;
// a string ending in "]" or "}" in column 79, and a record followed by a comma: no closer in column 80
RF := recformat< n >;
t := rec< RF | n := "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa]" >; t;
t := rec< RF | n := "aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa}" >; t;
[rec<RF | n := [111111111111111111111111111111, 222222222222222222222222222222]>, rec<RF | n := [1]>];
// a record in a tuple: its closer never takes column 80
p := 11111111111111111111111111111111; q := 22222222222222222222222222222222;
<rec<RF | n := [p,q]>, 1>;
<1, rec<RF | n := [p,q]>>;
<rec<RF | n := [p,q]>>;
p := 1111111111111111111111111111111; q := 2222222222222222222222222222222;
<rec<RF | n := [p,q]>, 1>;
rec<RF | n := [p,q]>;
