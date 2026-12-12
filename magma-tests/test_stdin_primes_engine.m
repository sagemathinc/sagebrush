// NthPrime, PrimesUpTo and PrimesInInterval: the engine's sieve and prime_pi
NthPrime(1); NthPrime(2); NthPrime(5); NthPrime(6); NthPrime(100);
NthPrime(10000); NthPrime(10^6); NthPrime(123456789);
NthPrime(455052511);
NthPrime(455052512);
NthPrime(2^70);
PrimesUpTo(1); PrimesUpTo(2); PrimesUpTo(30);
#PrimesUpTo(10^7); &+PrimesUpTo(2*10^6);
PrimesInInterval(1,1); PrimesInInterval(2,2); PrimesInInterval(8,10);
PrimesInInterval(10^12, 10^12+100);
x:=PrimesInInterval(10^7, 2*10^7); #x, x[1], x[#x];
x:=PrimesInInterval(2^20-50, 2^21+50); #x, &+x;
x:=PrimesInInterval(10^14, 10^14+3*10^6); #x, x[1], x[#x];
PrimesInInterval(562949953421311-100,562949953421311);
PrimesInInterval(562949953421312-100,562949953421312);
PrimesInInterval(10^15, 10^15+200);
NthPrime(-1);
PrimesInInterval(10,5);
PrimesUpTo(0);
PrimesInInterval(0,5);
x:=3; NthPrime(x-4);
// (integer arguments only: a rational or a boolean is Bad argument types)
NthPrime(80/2);
PrimesInInterval(10/2, 20);
PrimesUpTo(30/1);
PrimesUpTo(true);
