# Kirillov-Reshetikhin module generators, channels, LFSR, Hamming and rank-metric arguments, Stirling numbers (audits B137, B173, B261), as Sage 10.10.


def row(f):
    try:
        print(repr(f()))
    except Exception as e:
        print(type(e).__name__)


def K(t,r,s): return crystals.KirillovReshetikhin(t,r,s)
def G(t,r,s):
    k=K(t,r,s); return (len(k.module_generators), [str(g) for g in k.module_generators], [str(g.weight()) for g in k.module_generators], str(k.module_generator()), k.cardinality())
F=GF(7)

row(lambda: (G(["B",2,1],2,2)))
row(lambda: ([G(["B",3,1],r,s) for r,s in [(1,1),(1,2),(2,1),(3,1),(3,2)]]))
row(lambda: ([G(["C",2,1],r,s) for r,s in [(1,1),(1,2),(2,1),(2,2)]]))
row(lambda: ([G(["C",3,1],r,s) for r,s in [(1,1),(1,2),(2,1),(3,1)]]))
row(lambda: ([G(["D",4,1],r,s) for r,s in [(1,1),(1,2),(2,1),(3,1),(4,1)]]))
row(lambda: ([G(["A",4,2],r,s) for r,s in [(1,1),(1,2),(2,1)]]))
row(lambda: ([G(["A",5,2],r,s) for r,s in [(1,1),(1,2),(2,1),(3,1)]]))
row(lambda: ([G(["D",3,2],r,s) for r,s in [(1,1),(1,2),(2,1),(2,2)]]))
row(lambda: ([G(["A",3,1],r,s) for r,s in [(1,1),(2,2)]]))
row(lambda: (G(["B",2,1],2,3), G(["B",2,1],1,1), G(["B",2,1],1,2)))
row(lambda: (K(["E",6,1],1,2).cardinality(), K(["E",6,1],6,1).cardinality(), K(["E",6,1],6,2).cardinality()))
row(lambda: (K(["E",6,1],1,2).module_generator().weight(), K(["E",6,1],1,1).module_generator().weight(), K(["E",7,1],7,1).module_generator().weight()))
row(lambda: (K(["E",6,1],1,2).classical_decomposition()))
row(lambda: (K(["E",7,1],7,2)))
row(lambda: (channels.StaticErrorRateChannel(VectorSpace(F,3),4)))
row(lambda: (channels.StaticErrorRateChannel(VectorSpace(F,3),(1,4))))
row(lambda: (channels.StaticErrorRateChannel(VectorSpace(F,3),-1)))
row(lambda: (channels.StaticErrorRateChannel(VectorSpace(F,3),(2,1))))
row(lambda: (channels.StaticErrorRateChannel(VectorSpace(F,3),1/2)))
row(lambda: (channels.StaticErrorRateChannel(VectorSpace(F,3),(-1,1))))
row(lambda: ([channels.ErrorErasureChannel(VectorSpace(F,3),*z).number_errors() for z in ((0,0),(1,2),((0,1),2),((0,1),(0,2)),((1,1),0))]))
row(lambda: ([channels.ErrorErasureChannel(VectorSpace(F,3),*z).number_erasures() for z in ((0,0),(1,2),((0,1),2),((0,1),(0,2)),((1,1),0))]))
row(lambda: (channels.ErrorErasureChannel(VectorSpace(F,3),2,2)))
row(lambda: (channels.ErrorErasureChannel(VectorSpace(F,3),(0,2),(0,2))))
row(lambda: (channels.ErrorErasureChannel(VectorSpace(F,3),(0,1),(0,2))))
row(lambda: (channels.ErrorErasureChannel(VectorSpace(F,3),-1,2)))
row(lambda: (channels.ErrorErasureChannel(VectorSpace(F,3),1,(1,1))))
row(lambda: ([lfsr_sequence([F(1),F(1)],[F(1),F(0)],n) for n in (-1,0,1,2,3,-5)]))
row(lambda: (lfsr_sequence([1,1],[F(1),F(0)],3)))
row(lambda: (lfsr_sequence([F(1),F(1)],[F(1)],3)))
row(lambda: (lfsr_sequence([F(1)],[F(1),F(0)],3)))
row(lambda: (lfsr_sequence([],[],3)))
row(lambda: ([lfsr_autocorrelation([1,0,1],p,k) for p,k in ((1,0),(2,1),(3,2),(0,0),(-1,0))]))
row(lambda: (lfsr_autocorrelation([],1,0)))
row(lambda: (codes.HammingCode(ZZ,2)))
row(lambda: (codes.HammingCode(QQ,2)))
row(lambda: (codes.HammingCode(GF(3),2).dimension(), codes.HammingCode(GF(4,'a'),2).dimension()))
row(lambda: (codes.HammingCode(Zmod(5),2).dimension()))
row(lambda: (codes.HammingCode(GF(3),0)))
row(lambda: (codes.HammingCode(GF(3),-1)))
row(lambda: (codes.HammingCode(GF(3),1).length()))
row(lambda: (codes.HammingCode(Zmod(6),2)))
row(lambda: (codes.LinearRankMetricCode(matrix(GF(8,'a'),[[1]]),GF(3)).extension_degree()))
row(lambda: (codes.LinearRankMetricCode(matrix(GF(8,'a'),[[1]]),GF(2)).extension_degree(), codes.LinearRankMetricCode(matrix(GF(8,'a'),[[1]])).extension_degree()))
row(lambda: (codes.LinearRankMetricCode(matrix(GF(16,'a'),[[1,GF(16,'a').gen()]]),GF(4)).extension_degree()))
row(lambda: (codes.LinearRankMetricCode(matrix(GF(16,'a'),[[1,GF(16,'a').gen()]]),GF(16,'a')).extension_degree()))
row(lambda: (codes.LinearRankMetricCode(matrix(GF(16,'a'),[[1]]),GF(8)).extension_degree()))
row(lambda: ([[stirling_number2(n,k) for k in range(n+2)] for n in range(9)]))
row(lambda: (stirling_number2(10000,10000), stirling_number2(10000,9999), stirling_number2(3000,2998), stirling_number2(10000,1), stirling_number2(5000,2)==2^4999-1))
row(lambda: (stirling_number2(60,25), stirling_number2(5,7), stirling_number2(0,0), stirling_number2(4,0)))
row(lambda: (Permutations(100000,0).cardinality(), Permutations(100000,1).cardinality(), Permutations(5,3).cardinality(), Permutations(3,5).cardinality()))
row(lambda: (Permutations(3,0).list(), Permutations(0).cardinality(), Permutations(6).cardinality()))


def f():
    c=channels.ErrorErasureChannel(VectorSpace(F,4),(1,2),(1,1))
    r=[c.transmit_unsafe(vector(F,[1,2,3,4])) for i in range(20)]
    return {e.hamming_weight() for _,e in r}


row(f)
