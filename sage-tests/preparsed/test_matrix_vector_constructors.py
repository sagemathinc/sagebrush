# Generated from ../test_matrix_vector_constructors.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_0p5 = RealNumber('0.5'); _sage_const_3 = Integer(3); _sage_const_7 = Integer(7); _sage_const_8 = Integer(8); _sage_const_14 = Integer(14); _sage_const_10 = Integer(10); _sage_const_6 = Integer(6); _sage_const_4 = Integer(4); _sage_const_0 = Integer(0); _sage_const_4194305 = Integer(4194305)# Sage 10.10: infer the common parent before converting any entries.
def show(label, make):
    try:
        value = make()
        entries = value.list()
        print(label, value.base_ring(), [str(entry) for entry in entries],
              all(parent(entry) is value.base_ring() for entry in entries))
    except Exception as err:
        print(label, type(err).__name__)

for label, entries in [
    ("integral RDF", [RDF(_sage_const_1 )]),
    ("mixed RDF", [ZZ(_sage_const_2 ), RDF(_sage_const_0p5 ), QQ(_sage_const_1 )/_sage_const_3 ]),
    ("RDF special", [RDF("-0.0"), RDF("inf"), RDF("nan")]),
    ("RDF first", [RDF(_sage_const_1 ), RR(_sage_const_2 )]),
    ("RR first", [RR(_sage_const_2 ), RDF(_sage_const_1 )]),
    ("RDF with CDF", [RDF(_sage_const_1 ), CDF(_sage_const_2 , _sage_const_3 )]),
    ("RDF with QQbar", [RDF(_sage_const_1 ), QQbar(_sage_const_2 )]),
    ("RDF with SR", [RDF(_sage_const_1 ), SR(_sage_const_2 )]),
    ("incompatible residues", [GF(_sage_const_7 )(_sage_const_2 ), Zmod(_sage_const_8 )(_sage_const_3 )]),
    ("incompatible residues reversed", [Zmod(_sage_const_8 )(_sage_const_3 ), GF(_sage_const_7 )(_sage_const_2 )]),
    ("incompatible rational", [GF(_sage_const_7 )(_sage_const_2 ), QQ(_sage_const_1 )]),
    ("incompatible RDF", [RDF(_sage_const_1 ), GF(_sage_const_7 )(_sage_const_2 )]),
    ("compatible residues", [Zmod(_sage_const_14 )(_sage_const_10 ), GF(_sage_const_7 )(_sage_const_2 )]),
    ("modular gcd", [Zmod(_sage_const_6 )(_sage_const_3 ), Zmod(_sage_const_8 )(_sage_const_3 )]),
    ("modular extension", [Zmod(_sage_const_4 )(_sage_const_3 ), GF(_sage_const_4 , 'a').gen()]),
]:
    show("matrix " + label, lambda: matrix([entries]))
    show("vector " + label, lambda: vector(iter(entries)))

show("RDF dimensions and flat data", lambda: matrix(_sage_const_1 , _sage_const_2 , [RDF(_sage_const_1 ), _sage_const_2 ]))
show("RDF dimensions and scalar", lambda: matrix(_sage_const_2 , _sage_const_2 , RDF(_sage_const_1 )))
show("RDF iterator rows", lambda: matrix(iter([[RDF(_sage_const_1 ), _sage_const_2 ]])))
show("RDF dictionary", lambda: matrix({(_sage_const_0 , _sage_const_1 ): RDF(_sage_const_1 )}))
show("RDF and SR dictionary", lambda: matrix({(_sage_const_0 , _sage_const_0 ): RDF(_sage_const_1 ), (_sage_const_0 , _sage_const_1 ): SR(_sage_const_2 )}))
show("RDF copy matrix", lambda: matrix(matrix(RDF, _sage_const_0 , _sage_const_3 )))
show("RDF copy vector", lambda: vector(vector(RDF, [])))

# Empty rows and vector-space metadata do not allocate n entries.
n = _sage_const_4194305
for m in (n - _sage_const_1 , n):
    print(matrix(QQ, _sage_const_0 , m).dimensions(), matrix(GF(_sage_const_7 ), _sage_const_0 , m).dimensions())
    print(VectorSpace(QQ, m).dimension(), VectorSpace(GF(_sage_const_7 ), m).dimension())
print(matrix(QQ, _sage_const_3 , _sage_const_0 ).dimensions())

# A one-per-row flat sequence is treated as row data by Sage.
for ring in (QQ, GF(_sage_const_7 ), RDF):
    for label, m, n, entries in [
        ("one per row", _sage_const_1 , _sage_const_2 , [_sage_const_1 ]),
        ("two scalar rows", _sage_const_2 , _sage_const_2 , (_sage_const_1 , _sage_const_2 )),
        ("short flat", _sage_const_2 , _sage_const_2 , [_sage_const_1 , _sage_const_2 , _sage_const_3 ]),
        ("short nested", _sage_const_2 , _sage_const_2 , [[_sage_const_1 , _sage_const_2 ]]),
        ("short iterator", _sage_const_1 , _sage_const_2 , iter([_sage_const_1 ])),
        ("empty flat", _sage_const_1 , _sage_const_1 , []),
        ("long flat", _sage_const_1 , _sage_const_1 , [_sage_const_1 , _sage_const_2 ]),
        ("valid column", _sage_const_2 , _sage_const_1 , [_sage_const_1 , _sage_const_2 ]),
        ("valid iterator", _sage_const_1 , _sage_const_2 , iter([_sage_const_1 , _sage_const_2 ])),
    ]:
        show(label, lambda: matrix(ring, m, n, entries))

# Successful reference values for the separately budgeted vector cases.
show("vector allowance reference", lambda: vector(GF(_sage_const_7 ), [_sage_const_0 , _sage_const_1 ]))
show("iterator allowance reference", lambda: vector(GF(_sage_const_7 ), iter([_sage_const_0 , _sage_const_1 ])))