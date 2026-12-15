// The first triple is from Magma 2.18-5. The others use Sage 10.10
// at 100, 133 and 167 bits, rounding each log before division.
for pair in [<50,73>, <30,20>, <30,45>, <30,99>, <40,56>, <40,62>,
             <40,120>, <50,77>, <50,82>, <50,120>] do
  R := RealField(pair[1]);
  t := R!(2^(-pair[2]));
  y := Log(1+t, 1+2*t);
  print y;
  print (y - (2-t))/t^2;
  print Log(1+t);
end for;
// Below 1, the cubic term tips the log just past a rounding midpoint.
R := RealField(30);
t := R!(2^(-99));
(Log(1-t) + t)/t^2;
