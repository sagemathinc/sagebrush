print(vector(RR,[0.1,0.3]) in (QQ^2).span_of_basis([[1,1],[0,1]]), vector(SR,[0,0]) in (QQ^2).subspace([]))
O = QuadraticField(-1).ring_of_integers(); print(vector(O,[1,3]) in QQ^2, vector(RR['x'],[1,3]) in (ZZ^2).span([[1,0],[0,1]]))
