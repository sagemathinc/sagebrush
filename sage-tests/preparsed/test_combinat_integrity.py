# Generated from ../test_combinat_integrity.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_5 = Integer(5); _sage_const_2p0 = RealNumber('2.0'); _sage_const_4 = Integer(4); _sage_const_0p5 = RealNumber('0.5'); _sage_const_9 = Integer(9); _sage_const_40 = Integer(40); _sage_const_41 = Integer(41); _sage_const_44 = Integer(44); _sage_const_1p5 = RealNumber('1.5'); _sage_const_997 = Integer(997); _sage_const_1000 = Integer(1000); _sage_const_7 = Integer(7); _sage_const_10 = Integer(10); _sage_const_2p5 = RealNumber('2.5'); _sage_const_3p0 = RealNumber('3.0'); _sage_const_21 = Integer(21); _sage_const_1p0 = RealNumber('1.0'); _sage_const_8 = Integer(8); _sage_const_2048 = Integer(2048); _sage_const_54 = Integer(54); _sage_const_10p5 = RealNumber('10.5'); _sage_const_3p5 = RealNumber('3.5'); _sage_const_100 = Integer(100); _sage_const_39 = Integer(39); _sage_const_12 = Integer(12); _sage_const_16777217 = Integer(16777217); _sage_const_24 = Integer(24); _sage_const_16777216 = Integer(16777216); _sage_const_25 = Integer(25); _sage_const_53 = Integer(53); _sage_const_60 = Integer(60); _sage_const_6 = Integer(6); _sage_const_11 = Integer(11); _sage_const_18 = Integer(18); _sage_const_65537 = Integer(65537); _sage_const_64 = Integer(64); _sage_const_30 = Integer(30); _sage_const_70 = Integer(70); _sage_const_350001 = Integer(350001); _sage_const_400 = Integer(400); _sage_const_235 = Integer(235); _sage_const_35 = Integer(35); _sage_const_66 = Integer(66); _sage_const_80 = Integer(80); _sage_const_257 = Integer(257); _sage_const_999999 = Integer(999999); _sage_const_16 = Integer(16); _sage_const_55 = Integer(55)# Combinatorics and permutation groups against Sage: Catalan numbers, the
# order and membership of Subsets, partitions and compositions, words,
# equality with plain lists and tuples, permutation calls and cycles,
# enumeration near a thousand parts, tableaux, binomials, and permutation
# groups across degrees.

def show(f):
    try:
        print(f())
    except Exception as e:
        print(type(e).__name__, e)

# Catalan numbers
print([catalan_number(n) for n in [-_sage_const_3 , -_sage_const_2 , -_sage_const_1 , _sage_const_0 , _sage_const_1 , _sage_const_5 , _sage_const_2p0 , _sage_const_4 /_sage_const_2 , True]], parent(catalan_number(-_sage_const_1 )), parent(catalan_number(_sage_const_3 )))
show(lambda: catalan_number(_sage_const_1 /_sage_const_2 ))
show(lambda: catalan_number(_sage_const_0p5 ))

# Subsets: the given order, and only sets as members
print(Subsets([_sage_const_2 , _sage_const_1 ], _sage_const_1 ).list(), Subsets([_sage_const_2 , _sage_const_1 ]).list(), Subsets([_sage_const_3 , _sage_const_1 , _sage_const_2 , _sage_const_1 ]).list())
print(Subsets([_sage_const_3 , _sage_const_1 , _sage_const_2 ]), Subsets([_sage_const_2 , _sage_const_1 ], _sage_const_1 ), Subsets(_sage_const_3 , _sage_const_2 ).list())
print([x in Subsets([_sage_const_1 , _sage_const_2 ]) for x in [[], [_sage_const_1 ], Set([_sage_const_1 ]), Set([]), {_sage_const_1 }, (_sage_const_1 ,), frozenset([_sage_const_1 ]), Set([_sage_const_3 ])]])
print([x in Subsets([]) for x in [[], Set([]), (), set()]], Set([]) in Subsets([_sage_const_1 ], _sage_const_1 ))

# partitions and compositions: membership
print([x in Partitions(_sage_const_0 ) for x in [[], (), iter([]), Partition([]), [_sage_const_0 ]]])
print([x in Partitions(_sage_const_3 ) for x in [[_sage_const_2 , _sage_const_1 ], (_sage_const_2 , _sage_const_1 ), [_sage_const_2 , _sage_const_1 , _sage_const_0 ], [_sage_const_1 , _sage_const_2 ], iter([_sage_const_2 , _sage_const_1 ]), Partition([_sage_const_2 , _sage_const_1 ]), [_sage_const_3 , _sage_const_0 , _sage_const_0 ]]])
print([x in Compositions(_sage_const_0 ) for x in [[], [_sage_const_0 ], [_sage_const_0 , _sage_const_0 ], ()]])
print([x in Compositions(_sage_const_3 ) for x in [[_sage_const_1 , _sage_const_2 ], [_sage_const_1 , _sage_const_0 , _sage_const_2 ], [_sage_const_0 , _sage_const_3 ], (_sage_const_1 , _sage_const_2 ), [_sage_const_3 ], iter([_sage_const_1 , _sage_const_2 ]), [_sage_const_4 ]]])
print(Compositions(_sage_const_4 ).list(), Compositions(_sage_const_0 ).list())

# words: slices are words; a word equals only a word
w = Word('abc')
print(repr(w[_sage_const_0 :_sage_const_1 ]), repr(w[_sage_const_1 :]), repr(w[::_sage_const_2 ]), repr(w[_sage_const_5 :_sage_const_9 ]), repr(Word([_sage_const_1 , _sage_const_2 , _sage_const_3 ])[_sage_const_1 :]), w[_sage_const_0 ])
print(Word('') == [], Word('ab') == ['a', 'b'], Word('ab') == ('a', 'b'), Word('ab') == 'ab', Word([_sage_const_1 , _sage_const_2 ]) == [_sage_const_1 , _sage_const_2 ], Word([_sage_const_1 , _sage_const_2 ]) == Word([_sage_const_1 , _sage_const_2 ]))
print(Word('a', alphabet='a'), [Word(x).is_lyndon() for x in ['', 'a', 'ab', 'ba', 'aab', 'abab', 'aba']])
show(lambda: Word('ab', alphabet='a'))
print(repr(Word('a' * _sage_const_40 )), repr(Word('a' * _sage_const_41 )), len(repr(Word('a' * _sage_const_44 ))))

# partitions and permutations equal lists, never tuples
print(Partition([_sage_const_2 , _sage_const_1 ]) == [_sage_const_2 , _sage_const_1 ], Partition([_sage_const_2 , _sage_const_1 ]) == (_sage_const_2 , _sage_const_1 ), Partition([]) == [], Partition([]) == ())
print(Permutation([_sage_const_2 , _sage_const_1 ]) == [_sage_const_2 , _sage_const_1 ], Permutation([_sage_const_2 , _sage_const_1 ]) == (_sage_const_2 , _sage_const_1 ), Permutation([]) == [], Permutation([]) == ())

# permutation calls and cycles
p = Permutation([_sage_const_2 , _sage_const_1 , _sage_const_3 ])
print(p(_sage_const_1 ), p(_sage_const_3 ))
for i in [_sage_const_0 , -_sage_const_1 , _sage_const_4 , _sage_const_2p0 , _sage_const_2 /_sage_const_1 , _sage_const_1p5 ]:
    show(lambda: p(i))
for c in [[(_sage_const_1 , _sage_const_1 )], [(_sage_const_1 , _sage_const_2 ), (_sage_const_2 , _sage_const_3 )], '(1,1)', '(1,2)(2,3)', [(_sage_const_1 , _sage_const_2 , _sage_const_1 )], [(_sage_const_0 , _sage_const_1 )]]:
    show(lambda: Permutation(c))
print(Permutation([(_sage_const_1 , _sage_const_2 )]), Permutation('(1,3)(2,4)'))

# enumeration near a thousand parts
print(Partitions(_sage_const_997 , max_part=_sage_const_1 ).cardinality(), next(iter(Combinations(_sage_const_997 , _sage_const_0 ))), len(next(iter(Permutations(_sage_const_997 )))), len(next(iter(Compositions(_sage_const_1000 )))))
print(Partitions(_sage_const_7 , max_part=_sage_const_3 ).list(), Combinations([_sage_const_1 , _sage_const_1 , _sage_const_2 , _sage_const_3 ], _sage_const_2 ).list(), Permutations([_sage_const_1 , _sage_const_1 , _sage_const_2 ]).list())

# counts
print([number_of_partitions(n) for n in [_sage_const_0 , _sage_const_5 , _sage_const_2p0 ]])
show(lambda: number_of_partitions(-_sage_const_1 ))
print(binomial(_sage_const_0p5 , _sage_const_0 ), binomial(_sage_const_0p5 , _sage_const_1 ), binomial(_sage_const_5 /_sage_const_2 , _sage_const_2 ), binomial(_sage_const_10 , _sage_const_3 ), parent(binomial(_sage_const_0p5 , _sage_const_0 )), parent(binomial(_sage_const_2p0 , _sage_const_1 )))
show(lambda: binomial(GF(_sage_const_3 )(_sage_const_1 ), _sage_const_0 ))

# tableaux
for r in [[[]], [[_sage_const_1 ], []], [[_sage_const_1 ], [_sage_const_2 , _sage_const_3 ]]]:
    show(lambda: Tableau(r))
print(Tableau([[_sage_const_1 , _sage_const_2 ], [_sage_const_3 ]]), Tableau([]))
for r in [[[_sage_const_2 , _sage_const_1 ]], [[_sage_const_1 , _sage_const_2 ], [_sage_const_3 ]], [[_sage_const_1 , _sage_const_1 ], [_sage_const_2 ]], [[_sage_const_1 ], [_sage_const_1 ]]]:
    show(lambda: Tableau(r).schuetzenberger_involution())

# permutation groups
S2, S3 = SymmetricGroup(_sage_const_2 ), SymmetricGroup(_sage_const_3 )
print([SymmetricGroup(_sage_const_1 ).is_transitive(d) for d in [[_sage_const_1 , _sage_const_1 ], [], [_sage_const_1 ]]], [S3.is_transitive(d) for d in [[_sage_const_1 , _sage_const_2 , _sage_const_3 , _sage_const_3 ], [_sage_const_1 , _sage_const_2 ], [_sage_const_3 , _sage_const_2 , _sage_const_1 ]]])
print(PermutationGroup([]).degree(), PermutationGroup([]).order(), PermutationGroup([]))
print(SymmetricGroup(_sage_const_1 ) == AlternatingGroup(_sage_const_2 ), SymmetricGroup(_sage_const_1 ) == S2, PermutationGroup([]) == SymmetricGroup(_sage_const_1 ), S2 == PermutationGroup(['(1,2)']), S2 == S3.subgroup(['(1,2)']))
print(PermutationGroupElement('()') == '()', S2('(1,2)') == '(1,2)', S2('(1,2)') == S3('(1,2)'), S2('(1,2)') == [_sage_const_2 , _sage_const_1 ])
print(SymmetricGroup(_sage_const_1 ).is_subgroup(S2), SymmetricGroup(_sage_const_1 ).is_normal(S2), S3.subgroup(['(1,2)']).is_normal(S3))
show(lambda: S2.is_normal(SymmetricGroup(_sage_const_1 )))
print(S2.is_primitive([_sage_const_1 ]), S3.is_primitive([_sage_const_1 , _sage_const_2 ]), S3.is_primitive(), S2.is_primitive([_sage_const_1 , _sage_const_2 ]))
show(lambda: PermutationGroup(['(1,2)'], domain=[_sage_const_1 ]))
show(lambda: DihedralGroup(_sage_const_0 ))
show(lambda: CyclicPermutationGroup(_sage_const_0 ))
print(DihedralGroup(_sage_const_1 ).order(), DihedralGroup(_sage_const_2 ).order(), CyclicPermutationGroup(_sage_const_1 ).order())

# named groups and blocks
K = KleinFourGroup()
print(K, list(K.gens()), PermutationGroupElement('(1,2)') in K, PermutationGroupElement('(1,2)(3,4)') in K, sorted(K.list()), K.order())
print(PermutationGroup([], domain=[_sage_const_1 , _sage_const_2 , _sage_const_3 ]).blocks_all(), PermutationGroup(['(1,2)'], domain=[_sage_const_1 , _sage_const_2 , _sage_const_3 ]).blocks_all(), PermutationGroup(['(1,2)(3,4)']).blocks_all(), SymmetricGroup(_sage_const_3 ).blocks_all(), SymmetricGroup(_sage_const_1 ).blocks_all())
print(PermutationGroup([(_sage_const_1 , _sage_const_2 )], domain=[_sage_const_1 , _sage_const_2 ]) == PermutationGroup([(_sage_const_1 , _sage_const_2 )], domain=[_sage_const_1 , _sage_const_2 , _sage_const_3 ]), SymmetricGroup(_sage_const_2 ).is_subgroup(SymmetricGroup(_sage_const_3 )), SymmetricGroup(_sage_const_2 ).is_transitive([_sage_const_1 , _sage_const_1 , _sage_const_2 ]))
show(lambda: SymmetricGroup(_sage_const_2 ).is_normal(AlternatingGroup(_sage_const_2 )))
show(lambda: PermutationGroup([(_sage_const_1 , _sage_const_3 )], domain=[_sage_const_1 , _sage_const_2 ]))

# binomials of reals with a non-integral k; words in their alphabet's
# order; tableaux with entries below 1; parts that are no integers; the
# trivial group's generators; domains with non-integral points; named
# groups' orders
print([binomial(*v) for v in [(_sage_const_0p5 , _sage_const_1p5 ), (_sage_const_2p5 , _sage_const_1p5 ), (_sage_const_0p5 , -_sage_const_1p5 ), (_sage_const_0p5 , _sage_const_2 )]])
show(lambda: binomial(_sage_const_3p0 , _sage_const_0p5 ))
show(lambda: binomial(RR('+infinity'), _sage_const_0 ))
print(Word('ba', alphabet='ba').is_lyndon(), Word('ab', alphabet='ba').is_lyndon(), Word('bba', alphabet='ba')[_sage_const_1 :].is_lyndon(), Word('aab').is_lyndon())
print(repr(Word(['ab'] * _sage_const_41 )), repr(Word([_sage_const_10 ] * _sage_const_41 )), repr(Word([_sage_const_1 , _sage_const_2 ] * _sage_const_21 )))
for r in [[[_sage_const_0 ]], [[-_sage_const_1 , _sage_const_2 ]]]:
    show(lambda: Tableau(r).schuetzenberger_involution())
print([Infinity] in Compositions(_sage_const_3 ), [_sage_const_1 , Infinity] in Compositions(_sage_const_3 ))
G0 = PermutationGroup([])
print(len(G0.gens()), G0.ngens())
G = SymmetricGroup(_sage_const_2 )
print([G.is_transitive(d) for d in [[_sage_const_1p5 , _sage_const_2p5 ], [_sage_const_1p0 , _sage_const_2p0 ], [_sage_const_1 , _sage_const_2p0 ], [_sage_const_3 ]]], [G.is_primitive(d) for d in [[_sage_const_1p5 , _sage_const_2p5 ], [_sage_const_1p0 , _sage_const_2p0 ]]])
print(CyclicPermutationGroup(_sage_const_3p0 ), CyclicPermutationGroup(_sage_const_4 /_sage_const_2 ), CyclicPermutationGroup('3'))
for n in [_sage_const_2p5 , _sage_const_3 /_sage_const_2 ]:
    show(lambda: CyclicPermutationGroup(n))
    show(lambda: DihedralGroup(n))

# binomial with a real n: the complement n - k in n's field and the shorter
# product; k = 0 is one, a NaN n too; text k refused; supplied domains of
# text, residues, floats and rationals; an integer alphabet; the repr's
# comma by the letters shown
print(binomial(RealField(_sage_const_8 )(_sage_const_2048 ), QQ(_sage_const_1 )/_sage_const_2 ), binomial(RR(_sage_const_2 )**_sage_const_54 , QQ(_sage_const_1 )/_sage_const_2 ), binomial(RR(_sage_const_2 )**_sage_const_54 , QQ(_sage_const_3 )/_sage_const_2 ), binomial(RR(_sage_const_10p5 ), QQ(_sage_const_1 )/_sage_const_2 ))
print(binomial(RR('NaN'), _sage_const_0 ), binomial(RR('NaN'), _sage_const_1 ), binomial(RR(_sage_const_3p5 ), _sage_const_2p0 ), binomial(_sage_const_3 , '2'))
for f in [lambda: binomial(RR(_sage_const_100 ), QQ(_sage_const_1 )/_sage_const_2 ), lambda: binomial(RR(_sage_const_3p5 ), '2'), lambda: binomial(RR('inf'), _sage_const_1 )]:
    show(f)
G = SymmetricGroup(_sage_const_2 )
for d in [['1', '2'], [GF(_sage_const_5 )(_sage_const_1 ), GF(_sage_const_5 )(_sage_const_2 )], [Mod(_sage_const_1 , _sage_const_7 ), Mod(_sage_const_2 , _sage_const_7 )], [_sage_const_1p0 , _sage_const_2p0 ], [QQ(_sage_const_1 ), QQ(_sage_const_2 )], [_sage_const_1 /_sage_const_2 , _sage_const_2 ]]:
    print(G.is_transitive(d), G.is_primitive(d))
print(Word([_sage_const_2 , _sage_const_3 ], alphabet=_sage_const_3 ).is_lyndon(), Word([_sage_const_1 , _sage_const_3 ], alphabet=_sage_const_3 ).is_lyndon(), Word([_sage_const_3 , _sage_const_1 , _sage_const_2 ], alphabet=_sage_const_3 )[_sage_const_1 :].is_lyndon())
show(lambda: Word([_sage_const_0 , _sage_const_1 ], alphabet=_sage_const_3 ))
for w in [['a'] * _sage_const_40  + ['bb'], ['bb'] + ['a'] * _sage_const_40 , ['a'] * _sage_const_39  + ['bb'] + ['a'], ['a'] * _sage_const_41 ]:
    print(repr(Word(w))[-_sage_const_12 :])
# binomial with an exact n: a non-integral k through n - k, else Sage's
# TypeError; integer text an Integer; a real n integral: a zero factor, the
# shorter product, the reflection; p-adic domain points; a large alphabet
for a in [(_sage_const_3 , _sage_const_3 /_sage_const_2 ), (_sage_const_3 , _sage_const_1p5 ), (_sage_const_3 , RR(_sage_const_1p5 )), (QQ(_sage_const_3 ), _sage_const_1 /_sage_const_2 ), (int(_sage_const_3 ), _sage_const_2p5 ), (_sage_const_3 , 'a'), (_sage_const_3 , '2.0')]:
    show(lambda: binomial(*a))
for a in [(_sage_const_3 , '2'), (_sage_const_3 , '0x2'), (_sage_const_3 , '_2'), (-_sage_const_3 , _sage_const_2 ), (-_sage_const_3 , '2'), (_sage_const_3 , True), (_sage_const_3 , _sage_const_2p0 ), (_sage_const_3 , RR(_sage_const_2 )), (_sage_const_3 /_sage_const_2 , _sage_const_1 /_sage_const_2 ), (_sage_const_5 /_sage_const_2 , _sage_const_1 /_sage_const_2 ), (_sage_const_1 /_sage_const_2 , _sage_const_3 /_sage_const_2 ), (_sage_const_3 , Mod(_sage_const_2 , _sage_const_5 ))]:
    r = binomial(*a)
    print(r, parent(r))
for a in [(RDF(_sage_const_16777217 ), _sage_const_16777217 ), (float(_sage_const_16777217 ), _sage_const_16777217 ), (RR(_sage_const_2 ), _sage_const_16777217 ), (RR(_sage_const_2 ), _sage_const_2 **_sage_const_24 ), (RDF(_sage_const_2 ), _sage_const_2 **_sage_const_24  + _sage_const_1 ), (float(_sage_const_2 ), _sage_const_2 **_sage_const_24  + _sage_const_1 ), (RDF(_sage_const_16777217 ), _sage_const_16777216 ), (RR(_sage_const_16777217 ), _sage_const_16777217 ), (RR(-_sage_const_2 ), _sage_const_2 **_sage_const_25 ), (RDF(-_sage_const_3 ), _sage_const_2 **_sage_const_25  + _sage_const_1 ), (float(_sage_const_2 **_sage_const_53 ), _sage_const_2 **_sage_const_53  - _sage_const_1 ), (RR(_sage_const_2 )**_sage_const_60 , _sage_const_2 **_sage_const_60  - _sage_const_2 ), (RR(_sage_const_2 ), _sage_const_3 ), (RDF(_sage_const_2 ), -_sage_const_1 )]:
    r = binomial(*a)
    print(r, 'float' if type(r) is float else parent(r))
G = SymmetricGroup(_sage_const_2 )
for d in [[Qp(_sage_const_5 )(_sage_const_6 /_sage_const_5 ), Qp(_sage_const_5 )(_sage_const_11 /_sage_const_5 )], [Zp(_sage_const_5 )(_sage_const_1 ), Zp(_sage_const_5 )(_sage_const_2 )], [Qp(_sage_const_5 )(_sage_const_1 ), Qp(_sage_const_5 )(_sage_const_2 )], [Zp(_sage_const_5 , _sage_const_3 )(_sage_const_1 ), Zp(_sage_const_5 )(_sage_const_2 , absprec=_sage_const_1 )]]:
    print(G.is_transitive(d), G.is_primitive(d))
print(Word([_sage_const_1 , _sage_const_10 **_sage_const_18 ], alphabet=_sage_const_10 **_sage_const_18 ).is_lyndon(), Word([_sage_const_10 **_sage_const_18 , _sage_const_1 ], alphabet=_sage_const_10 **_sage_const_18 ).is_lyndon(), Word([_sage_const_2 , _sage_const_3 ], alphabet=_sage_const_10 **_sage_const_18 )[_sage_const_1 :])
for w in [[_sage_const_0 ], [_sage_const_10 **_sage_const_18  + _sage_const_1 ], ['2'], [_sage_const_1p5 ]]:
    show(lambda: Word(w, alphabet=_sage_const_10 **_sage_const_18 ))
print(Word([_sage_const_1p0 , _sage_const_2 ], alphabet=_sage_const_10 **_sage_const_18 ).is_lyndon())
# the reflection for a negative integral real n with a large k, exactly;
# Sage's bound past it
for a in [(RR(-_sage_const_2 **_sage_const_12  - _sage_const_1 ), _sage_const_2 **_sage_const_25 ), (RR(-_sage_const_65537 ), _sage_const_2 **_sage_const_24 ), (RR(-_sage_const_3 ), _sage_const_2 **_sage_const_64  - _sage_const_1 ), (RR(_sage_const_2 ), _sage_const_10 **_sage_const_30 ), (RR(_sage_const_3 ), -_sage_const_2 **_sage_const_64 )]:
    r = binomial(*a)
    print(r, parent(r))
for a in [(RR(-_sage_const_3 ), _sage_const_10 **_sage_const_30 ), (RR(_sage_const_2 **_sage_const_70 ), _sage_const_2 **_sage_const_64 ), (RDF(-_sage_const_3 ), _sage_const_10 **_sage_const_30 )]:
    show(lambda: binomial(*a))
# a reflection under the work bound; k past an unsigned long first; real k
# of any precision read exactly; a rational n's parent; text k only with an
# integer n; a float's or RDF's binomial from the exact integer; residue
# letters
for a in [(RR(-_sage_const_350001 ), _sage_const_350001 ), (RDF(_sage_const_400 ), _sage_const_235 ), (float(-_sage_const_40 ), _sage_const_2 **_sage_const_35 ), (QQ(_sage_const_3 )/_sage_const_2 , _sage_const_0 )]:
    r = binomial(*a)
    print(r, 'float' if type(r) is float else parent(r))
for a in [(RR(_sage_const_2 **_sage_const_66 ), _sage_const_3 *_sage_const_2 **_sage_const_64  - _sage_const_1 ), (_sage_const_3 , RealField(_sage_const_80 )(_sage_const_1p5 )), (_sage_const_3 , RealField(_sage_const_8 )(_sage_const_1p5 )), (QQ(_sage_const_3 )/_sage_const_2 , '0x2')]:
    show(lambda: binomial(*a))
print(Word([GF(_sage_const_5 )(_sage_const_1 ), _sage_const_2 ], alphabet=_sage_const_3 ).is_lyndon())
# a real k with an exact n: the complement in k's field, then the shorter
# of d and n - d; the shorter product before the unsigned bound
for a in [(QQ(_sage_const_7 )/_sage_const_2 , RR(_sage_const_0p5 )), (QQ(_sage_const_7 )/_sage_const_2 , RR(_sage_const_1p5 )), (QQ(_sage_const_1 )/_sage_const_3 , RealField(_sage_const_80 )(_sage_const_1 )/_sage_const_3 ), (QQ(_sage_const_1 )/_sage_const_3 , RR(_sage_const_1 )/_sage_const_3 ), (QQ(_sage_const_5 )/_sage_const_2 , RR(_sage_const_2p5 )), (QQ(_sage_const_1 )/_sage_const_3 , RealField(_sage_const_80 )(_sage_const_4 )/_sage_const_3 ), (RR(_sage_const_2 )**_sage_const_64 , _sage_const_2 **_sage_const_64 ), (RDF(_sage_const_2 )**_sage_const_64 , _sage_const_2 **_sage_const_64 ), (float(_sage_const_2 **_sage_const_64 ), _sage_const_2 **_sage_const_64 )]:
    r = binomial(*a)
    print(r, 'float' if type(r) is float else parent(r))
for a in [(QQ(_sage_const_2 )/_sage_const_3 , RR(_sage_const_1 )/_sage_const_3 ), (RR(_sage_const_2 **_sage_const_66 ), _sage_const_3 *_sage_const_2 **_sage_const_64  - _sage_const_1 )]:
    show(lambda: binomial(*a))
# n - d exact: the shorter product from the exact n; RDF's infinities, int()'s errors
for a in [(_sage_const_2 **_sage_const_53  + _sage_const_1 , RR(_sage_const_0p5 )), (_sage_const_257 , RealField(_sage_const_8 )(_sage_const_0p5 )), (QQ(_sage_const_39 )/_sage_const_5 , RealField(_sage_const_4 )(-QQ(_sage_const_1 )/_sage_const_5 )), (_sage_const_999999 , RealField(_sage_const_16 )(-_sage_const_1p5 )), (_sage_const_2 **_sage_const_55  - _sage_const_1 , RR(-_sage_const_1p5 ))]:
    r = binomial(*a)
    print(r, parent(r))
for a in [(QQ(_sage_const_1 )/_sage_const_3 , RDF('+infinity')), (QQ(_sage_const_1 )/_sage_const_3 , RDF('NaN')), (QQ(_sage_const_1 )/_sage_const_3 , float('inf'))]:
    show(lambda: binomial(*a))
# merged with the same audit's other fix: a real k of another precision, an
# integral k past 2^24 through the shorter product, k = 0 in n's own ring,
# bytes for k, and a letter with no int() in a small integer alphabet
for a in [(RR(_sage_const_5 ), RealField(_sage_const_80 )(_sage_const_2 )), (RR(_sage_const_7 )/_sage_const_2 , RealField(_sage_const_80 )(_sage_const_1 )/_sage_const_2 ), (_sage_const_2 **_sage_const_25 , RR(_sage_const_2 **_sage_const_25 )), (_sage_const_2 **_sage_const_25 , RDF(_sage_const_2 **_sage_const_25  - _sage_const_1 )), (CC(_sage_const_2 ), _sage_const_0 ), (SR(_sage_const_5 ), _sage_const_0 ), (Integer(_sage_const_5 ), b'0x2')]:
    r = binomial(*a)
    print(r, parent(r))
print(Word([GF(_sage_const_4 , 'a')(_sage_const_1 )], alphabet=_sage_const_3 ))
# an integral real n from the exact integer, rounded once; a letter with no
# int() in a large integer alphabet; a bytearray k; an infinite real k
print(int(binomial(RealField(_sage_const_4 )(_sage_const_11 ), RealField(_sage_const_80 )(_sage_const_7 ))), Word([GF(_sage_const_4 , 'a')(_sage_const_1 ), Integer(_sage_const_2 )], alphabet=_sage_const_65537 ).is_lyndon())
for f in [lambda: binomial(Integer(_sage_const_5 ), bytearray(b'0x2')), lambda: binomial(RR(_sage_const_5 ), RealField(_sage_const_80 )('+infinity')), lambda: binomial(RDF(_sage_const_5 ), RealField(_sage_const_80 )('+infinity'))]:
    try:
        f()
    except Exception as e:
        print(type(e).__name__)
# p-adic letters in an integer alphabet; a nonfinite double k with a
# high-precision n
print(Word([Qp(_sage_const_5 )(_sage_const_1 ), Integer(_sage_const_2 )], alphabet=_sage_const_1000 ).is_lyndon(), Word([Zp(_sage_const_5 )(_sage_const_1 ), Integer(_sage_const_2 )], alphabet=_sage_const_1000 ).is_lyndon())
for f in [lambda: binomial(RealField(_sage_const_80 )(_sage_const_5 ), RDF('inf')), lambda: binomial(RealField(_sage_const_80 )(_sage_const_5 ), RDF('NaN'))]:
    try:
        f()
    except Exception as e:
        print(type(e).__name__)