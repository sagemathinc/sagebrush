// Log(b, x) for every pair b, x in [2..18] at four precisions, from live
// Magma 2.18-5 (each equals the field quotient Log(x)/Log(b)).
for p in [3, 5, 10, 30] do
  R := RealField(p);
  for b in [2..18] do
    for x in [2..18] do
      print p, b, x, Log(R!b, R!x);
    end for;
  end for;
end for;
