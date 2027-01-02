// partitions into parts of a set and into a number of parts
#RestrictedPartitions(10000,0,{1});
#RestrictedPartitions(0,0,{1}), #RestrictedPartitions(0,{1}), #RestrictedPartitions(0,2,{1});
RestrictedPartitions(7,3,{1,2,4});
RestrictedPartitions(7,{2,3});
RestrictedPartitions(12,{3,4,6});
RestrictedPartitions(9,3,{1,3,5,7});
RestrictedPartitions(7,{2,4});
RestrictedPartitions(5,{7});
RestrictedPartitions(5,{Integers()|});
#RestrictedPartitions(60,{1,2,5,10}), #RestrictedPartitions(60,20,{1,2,5,10}), #RestrictedPartitions(61,{2,4,6});
#RestrictedPartitions(1000,{7,11}), #RestrictedPartitions(1000,100,{7,11}), #RestrictedPartitions(1000,120,{7,11});
#Partitions(100,100), #Partitions(100,99), #Partitions(100,3), #Partitions(200,196), #Partitions(30,10);
Partitions(7,3);
Partitions(6);
Partitions(8,2);
Partitions(3,5), Partitions(0,0), Partitions(0,1), Partitions(5,0), Partitions(0);
[#Partitions(n,k) : k in [0..9], n in [0..9]];
[#Partitions(n) : n in [0..25]];
&and[&+[Integers()|#Partitions(n,k) : k in [0..n]] eq #Partitions(n) : n in [0..20]];
&and[Partitions(n,k) eq RestrictedPartitions(n,k,{1..30}) : k in [0..9], n in [0..14]];
&and[Partitions(n) eq RestrictedPartitions(n,{1..30}) : n in [0..14]];
// long ranges
S := [1..10000000]; #Rotate(S,0), #Rotate(S,10000000), #Partition(S,10000000), #Partition(S,2500000);
Partition(S,5000000);
Partition(S,[1,9999999]);
Partition([10..1 by -3],2);
Partition([10..1 by -3],[3,1]);
Rotate([1..5],2), Rotate([1..5],-2), Rotate([1..5],5), Rotate([5..1 by -1],1);
// polynomials and matrices over a finite field
R<x> := PolynomialRing(GF(7)); T := [x,x+1];
Rotate(T,1);
Partition(T,1);
IsDefined(T,1), IsDefined(T,3);
Partition(T,[1,1]);
Rotate([Matrix(GF(7),1,1,[3]),Matrix(GF(7),1,1,[4])],1);
Rotate([R|],2);
