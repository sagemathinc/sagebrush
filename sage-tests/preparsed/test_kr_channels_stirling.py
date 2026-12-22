# Generated from ../test_kr_channels_stirling.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_7 = Integer(7); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_5 = Integer(5); _sage_const_6 = Integer(6); _sage_const_0 = Integer(0); _sage_const_8 = Integer(8); _sage_const_16 = Integer(16); _sage_const_9 = Integer(9); _sage_const_10000 = Integer(10000); _sage_const_9999 = Integer(9999); _sage_const_3000 = Integer(3000); _sage_const_2998 = Integer(2998); _sage_const_5000 = Integer(5000); _sage_const_4999 = Integer(4999); _sage_const_60 = Integer(60); _sage_const_25 = Integer(25); _sage_const_100000 = Integer(100000); _sage_const_20 = Integer(20)# Kirillov-Reshetikhin module generators, channels, LFSR, Hamming and rank-metric arguments, Stirling numbers (audits B137, B173, B261), as Sage 10.10.


def row(f):
    try:
        print(repr(f()))
    except Exception as e:
        print(type(e).__name__)


def K(t,r,s): return crystals.KirillovReshetikhin(t,r,s)
def G(t,r,s):
    k=K(t,r,s); return (len(k.module_generators), [str(g) for g in k.module_generators], [str(g.weight()) for g in k.module_generators], str(k.module_generator()), k.cardinality())
F=GF(_sage_const_7 )

row(lambda: (G(["B",_sage_const_2 ,_sage_const_1 ],_sage_const_2 ,_sage_const_2 )))
row(lambda: ([G(["B",_sage_const_3 ,_sage_const_1 ],r,s) for r,s in [(_sage_const_1 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_1 ),(_sage_const_3 ,_sage_const_1 ),(_sage_const_3 ,_sage_const_2 )]]))
row(lambda: ([G(["C",_sage_const_2 ,_sage_const_1 ],r,s) for r,s in [(_sage_const_1 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_2 )]]))
row(lambda: ([G(["C",_sage_const_3 ,_sage_const_1 ],r,s) for r,s in [(_sage_const_1 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_1 ),(_sage_const_3 ,_sage_const_1 )]]))
row(lambda: ([G(["D",_sage_const_4 ,_sage_const_1 ],r,s) for r,s in [(_sage_const_1 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_1 ),(_sage_const_3 ,_sage_const_1 ),(_sage_const_4 ,_sage_const_1 )]]))
row(lambda: ([G(["A",_sage_const_4 ,_sage_const_2 ],r,s) for r,s in [(_sage_const_1 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_1 )]]))
row(lambda: ([G(["A",_sage_const_5 ,_sage_const_2 ],r,s) for r,s in [(_sage_const_1 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_1 ),(_sage_const_3 ,_sage_const_1 )]]))
row(lambda: ([G(["D",_sage_const_3 ,_sage_const_2 ],r,s) for r,s in [(_sage_const_1 ,_sage_const_1 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_2 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_2 )]]))
row(lambda: ([G(["A",_sage_const_3 ,_sage_const_1 ],r,s) for r,s in [(_sage_const_1 ,_sage_const_1 ),(_sage_const_2 ,_sage_const_2 )]]))
row(lambda: (G(["B",_sage_const_2 ,_sage_const_1 ],_sage_const_2 ,_sage_const_3 ), G(["B",_sage_const_2 ,_sage_const_1 ],_sage_const_1 ,_sage_const_1 ), G(["B",_sage_const_2 ,_sage_const_1 ],_sage_const_1 ,_sage_const_2 )))
row(lambda: (K(["E",_sage_const_6 ,_sage_const_1 ],_sage_const_1 ,_sage_const_2 ).cardinality(), K(["E",_sage_const_6 ,_sage_const_1 ],_sage_const_6 ,_sage_const_1 ).cardinality(), K(["E",_sage_const_6 ,_sage_const_1 ],_sage_const_6 ,_sage_const_2 ).cardinality()))
row(lambda: (K(["E",_sage_const_6 ,_sage_const_1 ],_sage_const_1 ,_sage_const_2 ).module_generator().weight(), K(["E",_sage_const_6 ,_sage_const_1 ],_sage_const_1 ,_sage_const_1 ).module_generator().weight(), K(["E",_sage_const_7 ,_sage_const_1 ],_sage_const_7 ,_sage_const_1 ).module_generator().weight()))
row(lambda: (K(["E",_sage_const_6 ,_sage_const_1 ],_sage_const_1 ,_sage_const_2 ).classical_decomposition()))
row(lambda: (K(["E",_sage_const_7 ,_sage_const_1 ],_sage_const_7 ,_sage_const_2 )))
row(lambda: (channels.StaticErrorRateChannel(VectorSpace(F,_sage_const_3 ),_sage_const_4 )))
row(lambda: (channels.StaticErrorRateChannel(VectorSpace(F,_sage_const_3 ),(_sage_const_1 ,_sage_const_4 ))))
row(lambda: (channels.StaticErrorRateChannel(VectorSpace(F,_sage_const_3 ),-_sage_const_1 )))
row(lambda: (channels.StaticErrorRateChannel(VectorSpace(F,_sage_const_3 ),(_sage_const_2 ,_sage_const_1 ))))
row(lambda: (channels.StaticErrorRateChannel(VectorSpace(F,_sage_const_3 ),_sage_const_1 /_sage_const_2 )))
row(lambda: (channels.StaticErrorRateChannel(VectorSpace(F,_sage_const_3 ),(-_sage_const_1 ,_sage_const_1 ))))
row(lambda: ([channels.ErrorErasureChannel(VectorSpace(F,_sage_const_3 ),*z).number_errors() for z in ((_sage_const_0 ,_sage_const_0 ),(_sage_const_1 ,_sage_const_2 ),((_sage_const_0 ,_sage_const_1 ),_sage_const_2 ),((_sage_const_0 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_2 )),((_sage_const_1 ,_sage_const_1 ),_sage_const_0 ))]))
row(lambda: ([channels.ErrorErasureChannel(VectorSpace(F,_sage_const_3 ),*z).number_erasures() for z in ((_sage_const_0 ,_sage_const_0 ),(_sage_const_1 ,_sage_const_2 ),((_sage_const_0 ,_sage_const_1 ),_sage_const_2 ),((_sage_const_0 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_2 )),((_sage_const_1 ,_sage_const_1 ),_sage_const_0 ))]))
row(lambda: (channels.ErrorErasureChannel(VectorSpace(F,_sage_const_3 ),_sage_const_2 ,_sage_const_2 )))
row(lambda: (channels.ErrorErasureChannel(VectorSpace(F,_sage_const_3 ),(_sage_const_0 ,_sage_const_2 ),(_sage_const_0 ,_sage_const_2 ))))
row(lambda: (channels.ErrorErasureChannel(VectorSpace(F,_sage_const_3 ),(_sage_const_0 ,_sage_const_1 ),(_sage_const_0 ,_sage_const_2 ))))
row(lambda: (channels.ErrorErasureChannel(VectorSpace(F,_sage_const_3 ),-_sage_const_1 ,_sage_const_2 )))
row(lambda: (channels.ErrorErasureChannel(VectorSpace(F,_sage_const_3 ),_sage_const_1 ,(_sage_const_1 ,_sage_const_1 ))))
row(lambda: ([lfsr_sequence([F(_sage_const_1 ),F(_sage_const_1 )],[F(_sage_const_1 ),F(_sage_const_0 )],n) for n in (-_sage_const_1 ,_sage_const_0 ,_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,-_sage_const_5 )]))
row(lambda: (lfsr_sequence([_sage_const_1 ,_sage_const_1 ],[F(_sage_const_1 ),F(_sage_const_0 )],_sage_const_3 )))
row(lambda: (lfsr_sequence([F(_sage_const_1 ),F(_sage_const_1 )],[F(_sage_const_1 )],_sage_const_3 )))
row(lambda: (lfsr_sequence([F(_sage_const_1 )],[F(_sage_const_1 ),F(_sage_const_0 )],_sage_const_3 )))
row(lambda: (lfsr_sequence([],[],_sage_const_3 )))
row(lambda: ([lfsr_autocorrelation([_sage_const_1 ,_sage_const_0 ,_sage_const_1 ],p,k) for p,k in ((_sage_const_1 ,_sage_const_0 ),(_sage_const_2 ,_sage_const_1 ),(_sage_const_3 ,_sage_const_2 ),(_sage_const_0 ,_sage_const_0 ),(-_sage_const_1 ,_sage_const_0 ))]))
row(lambda: (lfsr_autocorrelation([],_sage_const_1 ,_sage_const_0 )))
row(lambda: (codes.HammingCode(ZZ,_sage_const_2 )))
row(lambda: (codes.HammingCode(QQ,_sage_const_2 )))
row(lambda: (codes.HammingCode(GF(_sage_const_3 ),_sage_const_2 ).dimension(), codes.HammingCode(GF(_sage_const_4 ,'a'),_sage_const_2 ).dimension()))
row(lambda: (codes.HammingCode(Zmod(_sage_const_5 ),_sage_const_2 ).dimension()))
row(lambda: (codes.HammingCode(GF(_sage_const_3 ),_sage_const_0 )))
row(lambda: (codes.HammingCode(GF(_sage_const_3 ),-_sage_const_1 )))
row(lambda: (codes.HammingCode(GF(_sage_const_3 ),_sage_const_1 ).length()))
row(lambda: (codes.HammingCode(Zmod(_sage_const_6 ),_sage_const_2 )))
row(lambda: (codes.LinearRankMetricCode(matrix(GF(_sage_const_8 ,'a'),[[_sage_const_1 ]]),GF(_sage_const_3 )).extension_degree()))
row(lambda: (codes.LinearRankMetricCode(matrix(GF(_sage_const_8 ,'a'),[[_sage_const_1 ]]),GF(_sage_const_2 )).extension_degree(), codes.LinearRankMetricCode(matrix(GF(_sage_const_8 ,'a'),[[_sage_const_1 ]])).extension_degree()))
row(lambda: (codes.LinearRankMetricCode(matrix(GF(_sage_const_16 ,'a'),[[_sage_const_1 ,GF(_sage_const_16 ,'a').gen()]]),GF(_sage_const_4 )).extension_degree()))
row(lambda: (codes.LinearRankMetricCode(matrix(GF(_sage_const_16 ,'a'),[[_sage_const_1 ,GF(_sage_const_16 ,'a').gen()]]),GF(_sage_const_16 ,'a')).extension_degree()))
row(lambda: (codes.LinearRankMetricCode(matrix(GF(_sage_const_16 ,'a'),[[_sage_const_1 ]]),GF(_sage_const_8 )).extension_degree()))
row(lambda: ([[stirling_number2(n,k) for k in range(n+_sage_const_2 )] for n in range(_sage_const_9 )]))
row(lambda: (stirling_number2(_sage_const_10000 ,_sage_const_10000 ), stirling_number2(_sage_const_10000 ,_sage_const_9999 ), stirling_number2(_sage_const_3000 ,_sage_const_2998 ), stirling_number2(_sage_const_10000 ,_sage_const_1 ), stirling_number2(_sage_const_5000 ,_sage_const_2 )==_sage_const_2 **_sage_const_4999 -_sage_const_1 ))
row(lambda: (stirling_number2(_sage_const_60 ,_sage_const_25 ), stirling_number2(_sage_const_5 ,_sage_const_7 ), stirling_number2(_sage_const_0 ,_sage_const_0 ), stirling_number2(_sage_const_4 ,_sage_const_0 )))
row(lambda: (Permutations(_sage_const_100000 ,_sage_const_0 ).cardinality(), Permutations(_sage_const_100000 ,_sage_const_1 ).cardinality(), Permutations(_sage_const_5 ,_sage_const_3 ).cardinality(), Permutations(_sage_const_3 ,_sage_const_5 ).cardinality()))
row(lambda: (Permutations(_sage_const_3 ,_sage_const_0 ).list(), Permutations(_sage_const_0 ).cardinality(), Permutations(_sage_const_6 ).cardinality()))


def f():
    c=channels.ErrorErasureChannel(VectorSpace(F,_sage_const_4 ),(_sage_const_1 ,_sage_const_2 ),(_sage_const_1 ,_sage_const_1 ))
    r=[c.transmit_unsafe(vector(F,[_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 ])) for i in range(_sage_const_20 )]
    return {e.hamming_weight() for _,e in r}


row(f)