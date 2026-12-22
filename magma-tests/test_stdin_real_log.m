// Log(b, x) divides the two field logarithms (Magma 2.18-5).
R := RealField(3);
Log(R!2, R!3);
Log(R!3, R!13);
Log(R!2, R!420);
Log(R!(1/2), R!3);
// Just below and above binary midpoints. Widen the result to show every bit.
U := RealField(30);
U!Log(R!3, R!17);
U!Log(R!8, R!6);
S := RealField(5);
Log(S!2, S!9);
T := RealField(10);
Log(T!3, T!2);
Log(U!2, U!11);
// Different precisions meet in the default field before taking logarithms.
V := RealField(50);
Log(R!(2/3), V!(13/9));
Log(V!(13/9), R!(2/3));
Log(R!2, V!(1 + 2^(-110)));
