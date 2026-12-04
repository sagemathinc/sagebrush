# Generated from ../test_lie_crystal_p2.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_1 = Integer(1); _sage_const_2 = Integer(2); _sage_const_0 = Integer(0); _sage_const_7 = Integer(7); _sage_const_14 = Integer(14); _sage_const_15 = Integer(15); _sage_const_20 = Integer(20); _sage_const_3 = Integer(3); _sage_const_21 = Integer(21); _sage_const_22 = Integer(22); _sage_const_23 = Integer(23); _sage_const_24 = Integer(24); _sage_const_25 = Integer(25); _sage_const_26 = Integer(26); _sage_const_27 = Integer(27); _sage_const_28 = Integer(28); _sage_const_29 = Integer(29); _sage_const_30 = Integer(30); _sage_const_31 = Integer(31); _sage_const_32 = Integer(32); _sage_const_33 = Integer(33); _sage_const_34 = Integer(34)# Crystals and Lie theory regression contracts against Sage 10.10.
import sys
sys.tracebacklimit = int()

L = lambda t: RootSystem(t).weight_lattice()
E = lambda t: RootSystem(t).ambient_space()
R = lambda t: WeylCharacterRing(t, style="coroots")
K = lambda n, s: crystals.KirillovReshetikhin(["C", n, _sage_const_1 ], _sage_const_1 , s)
C = crystals.Letters("A1")

def mismatched_signature():
    T = crystals.TensorProduct(C, C)
    highest = T(C(_sage_const_2 ), C(_sage_const_1 ))
    return T.crystal_morphism({highest: T(C(_sage_const_1 ), C(_sage_const_2 ))})(highest)

def full_generators():
    T = crystals.TensorProduct(C, C)
    return T.module_generators is T, len(T.module_generators), list(T.module_generators)

def exceptional_zero(t):
    B = crystals.HighestWeight(L(t).zero())
    b = B.module_generators[_sage_const_0 ]
    return (B.cardinality(), B.module_generators, b.weight(), b.epsilon(_sage_const_1 ),
            b.phi(_sage_const_1 ), b.e(_sage_const_1 ), b.f(_sage_const_1 ))

def zero_arrows(n, s):
    return sorted((str(b), str(b.e(_sage_const_0 )), str(b.f(_sage_const_0 )), b.epsilon(_sage_const_0 ), b.phi(_sage_const_0 )) for b in K(n, s))

rows = [
    (_sage_const_7 , "B2 + C2 characters", lambda: R("B2")(_sage_const_1 , _sage_const_0 ) + R("C2")(_sage_const_1 , _sage_const_0 )),
    (_sage_const_7 , "B2 * C2 characters", lambda: R("B2")(_sage_const_1 , _sage_const_0 ) * R("C2")(_sage_const_1 , _sage_const_0 )),
    (_sage_const_7 , "A1 + A1 characters", lambda: R("A1")(_sage_const_1 ) + R("A1")(_sage_const_1 )),
    (_sage_const_14 , "A1 == B2 ambient vectors", lambda: E("A1")((_sage_const_1 , _sage_const_0 )) == E("B2")((_sage_const_1 , _sage_const_0 ))),
    (_sage_const_14 , "A1 + B2 ambient vectors", lambda: E("A1")((_sage_const_1 , _sage_const_0 )) + E("B2")((_sage_const_1 , _sage_const_0 ))),
    (_sage_const_14 , "A1 + A2 lattice weights", lambda: L("A1").fundamental_weight(_sage_const_1 ) + L("A2").fundamental_weight(_sage_const_1 )),
    (_sage_const_14 , "A1 == A1 ambient vectors", lambda: E("A1")((_sage_const_1 , _sage_const_0 )) == E("A1")((_sage_const_1 , _sage_const_0 ))),
    (_sage_const_15 , "A1 * B2 Weyl reflections", lambda: WeylGroup("A1").simple_reflection(_sage_const_1 ) * WeylGroup("B2").simple_reflection(_sage_const_2 )),
    (_sage_const_15 , "A1 * A1 Weyl reflections", lambda: WeylGroup("A1").simple_reflection(_sage_const_1 ) * WeylGroup("A1").simple_reflection(_sage_const_1 )),
    (_sage_const_20 , "negative symmetric and exterior degrees", lambda: (R("A1")(_sage_const_1 ).symmetric_power(-_sage_const_1 ), R("A1")(_sage_const_1 ).exterior_power(-_sage_const_2 ))),
    (_sage_const_20 , "zero symmetric and exterior degrees", lambda: (R("A1").zero().symmetric_power(_sage_const_0 ), (-R("A1")(_sage_const_1 )).exterior_power(_sage_const_0 ))),
    (_sage_const_20 , "noninteger symmetric degree", lambda: R("A1")(_sage_const_1 ).symmetric_power(-QQ(_sage_const_1 )/_sage_const_2 )),
    (_sage_const_20 , "noninteger exterior degree", lambda: R("A1")(_sage_const_1 ).exterior_power(QQ(_sage_const_3 )/_sage_const_2 )),
    (_sage_const_21 , "nonintegral ambient highest weight in coroot style", lambda: R("A1")([QQ(_sage_const_1 )/_sage_const_2 ]).degree()),
    (_sage_const_21 , "nonintegral coroot labels", lambda: R("A2")((QQ(_sage_const_1 )/_sage_const_2 , _sage_const_0 ))),
    (_sage_const_21 , "nonintegral ambient vector", lambda: WeylCharacterRing("A1")(E("A1")((QQ(_sage_const_1 )/_sage_const_2 , _sage_const_0 )))),
    (_sage_const_21 , "nondominant coroot labels", lambda: R("A2")(-_sage_const_2 , _sage_const_0 )),
    (_sage_const_21 , "valid half-integral B2 spin highest weight", lambda: WeylCharacterRing("B2")([QQ(_sage_const_1 )/_sage_const_2 , QQ(_sage_const_1 )/_sage_const_2 ]).degree()),
    (_sage_const_22 , "A1 letter character in B2 ring", lambda: C.character(R("B2"))),
    (_sage_const_22 , "B2 letter character in C2 ring", lambda: crystals.Letters("B2").character(R("C2"))),
    (_sage_const_22 , "A1 letter character in A1 ring", lambda: C.character(R("A1"))),
    (_sage_const_23 , "morphism with unequal weights", lambda: C.crystal_morphism({C(_sage_const_1 ): C(_sage_const_2 )})(C(_sage_const_1 ))),
    (_sage_const_23 , "morphism with unequal epsilons", mismatched_signature),
    (_sage_const_23 , "unchecked morphism", lambda: C.crystal_morphism({C(_sage_const_1 ): C(_sage_const_2 )}, check=False)(C(_sage_const_1 ))),
    (_sage_const_23 , "endomorphism of A1 letters", lambda: [C.crystal_morphism({C(_sage_const_1 ): C(_sage_const_1 )})(b) for b in C]),
    (_sage_const_23 , "morphism into A2 letters", lambda: C.crystal_morphism({C(_sage_const_1 ): crystals.Letters("A2")(_sage_const_1 )})(C(_sage_const_1 ))),
    (_sage_const_24 , "A1 LSPaths generator", lambda: crystals.HighestWeight(L("A1").fundamental_weight(_sage_const_1 ), model="LSPaths").module_generators[_sage_const_0 ]),
    (_sage_const_24 , "A2 LSPaths crystal", lambda: crystals.HighestWeight(L("A2").fundamental_weight(_sage_const_1 ), model="LSPaths").list()),
    (_sage_const_24 , "A1 Nakajima monomial crystal", lambda: crystals.HighestWeight(L("A1").fundamental_weight(_sage_const_1 ), model="NakajimaMonomials").list()),
    (_sage_const_24 , "A1 tableaux crystal", lambda: crystals.HighestWeight(L("A1").fundamental_weight(_sage_const_1 ), model="Tableaux").list()),
    (_sage_const_24 , "invalid crystal model", lambda: crystals.HighestWeight(L("A1").fundamental_weight(_sage_const_1 ), model="unknown")),
    (_sage_const_25 , "E6 trivial highest-weight crystal", lambda: exceptional_zero("E6")),
    (_sage_const_25 , "E7 trivial highest-weight crystal", lambda: exceptional_zero("E7")),
    (_sage_const_26 , "A1 reflection of a fundamental weight", lambda: L("A1").fundamental_weight(_sage_const_1 ).simple_reflection(_sage_const_1 )),
    (_sage_const_26 , "A2 reflection fixes the other fundamental weight", lambda: L("A2").fundamental_weight(_sage_const_1 ).simple_reflection(_sage_const_2 )),
    (_sage_const_26 , "B2 reflection of a fundamental weight", lambda: L("B2").fundamental_weight(_sage_const_2 ).simple_reflection(_sage_const_2 )),
    (_sage_const_26 , "A1 reflection with an invalid node", lambda: L("A1").zero().simple_reflection(_sage_const_2 )),
    (_sage_const_27 , "A1 simple root", lambda: RootSystem("A1").root_lattice().simple_root(_sage_const_1 )),
    (_sage_const_27 , "affine simple root family", lambda: RootSystem(["A", _sage_const_2 , _sage_const_1 ]).root_lattice().simple_roots()),
    (_sage_const_27 , "B2 simple root reflection", lambda: RootSystem("B2").root_lattice().simple_root(_sage_const_1 ).simple_reflection(_sage_const_2 )),
    (_sage_const_27 , "root reflection with a node outside the index set", lambda: (RootSystem("A1").root_lattice().simple_root(_sage_const_1 ).simple_reflection(_sage_const_2 ), RootSystem("B2").root_lattice().simple_root(_sage_const_1 ).simple_reflection(_sage_const_3 ))),
    (_sage_const_27 , "A2 root space division", lambda: RootSystem("A2").root_space().simple_root(_sage_const_2 )/_sage_const_2 ),
    (_sage_const_28 , "one by one Cartan determinant", lambda: CartanMatrix([[_sage_const_2 ]]).det()),
    (_sage_const_28 , "finite and singular Cartan determinants", lambda: (CartanMatrix([[_sage_const_2 , -_sage_const_1 ], [-_sage_const_2 , _sage_const_2 ]]).det(), CartanMatrix([[_sage_const_2 , -_sage_const_2 ], [-_sage_const_2 , _sage_const_2 ]]).det())),
    (_sage_const_29 , "full tensor generators", full_generators),
    (_sage_const_29 , "generated tensor generators", lambda: crystals.TensorProduct(C, C, generators=[[C(_sage_const_1 ), C(_sage_const_1 )]]).module_generators),
    (_sage_const_30 , "C1 width-two affine strings", lambda: zero_arrows(_sage_const_1 , _sage_const_2 )),
    (_sage_const_30 , "C2 one-box affine strings", lambda: zero_arrows(_sage_const_2 , _sage_const_1 )),
    (_sage_const_30 , "C2 width-two affine strings", lambda: zero_arrows(_sage_const_2 , _sage_const_2 )),
    (_sage_const_30 , "C3 width-three affine strings", lambda: zero_arrows(_sage_const_3 , _sage_const_3 )),
    (_sage_const_31 , "negative A1 shape", lambda: crystals.Tableaux("A1", shape=[-_sage_const_1 ])),
    (_sage_const_31 , "increasing A2 shape", lambda: crystals.Tableaux("A2", shape=[_sage_const_1 , _sage_const_2 ])),
    (_sage_const_31 , "negative C2 shape", lambda: crystals.Tableaux("C2", shape=[_sage_const_1 , -_sage_const_1 ])),
    (_sage_const_31 , "overheight B2 shape", lambda: crystals.Tableaux("B2", shape=[_sage_const_1 , _sage_const_1 , _sage_const_1 ])),
    (_sage_const_31 , "valid signed D3 shape", lambda: crystals.Tableaux("D3", shape=[_sage_const_2 , _sage_const_1 , -_sage_const_1 ]).cardinality()),
    (_sage_const_31 , "invalid signed D3 shape", lambda: crystals.Tableaux("D3", shape=[_sage_const_2 , _sage_const_1 , -_sage_const_2 ])),
    (_sage_const_31 , "valid B2 half-integer shape", lambda: crystals.Tableaux("B2", shape=[QQ(_sage_const_3 )/_sage_const_2 , QQ(_sage_const_1 )/_sage_const_2 ]).cardinality()),
    (_sage_const_31 , "noninteger A1 shape", lambda: crystals.Tableaux("A1", shape=[QQ(_sage_const_1 )/_sage_const_3 ])),
    (_sage_const_31 , "short C2 half-integer shape", lambda: crystals.Tableaux("C2", shape=[QQ(_sage_const_1 )/_sage_const_2 ])),
    (_sage_const_31 , "valid shape with trailing zero", lambda: crystals.Tableaux("A2", shape=[_sage_const_2 , _sage_const_0 ])),
    (_sage_const_32 , "invalid subcrystal direction", lambda: list(C.subcrystal(direction="up"))),
    (_sage_const_32 , "bounded lower and upper subcrystals", lambda: (list(C.subcrystal(generators=[C(_sage_const_1 )], direction="lower", max_depth=_sage_const_1 )), list(C.subcrystal(generators=[C(_sage_const_2 )], direction="upper", max_depth=_sage_const_0 )))),
    (_sage_const_33 , "empty index set for A1 descents", lambda: WeylGroup("A1").simple_reflection(_sage_const_1 ).descents(index_set=[])),
    (_sage_const_33 , "empty index set for A1 first descent", lambda: WeylGroup("A1").simple_reflection(_sage_const_1 ).first_descent(index_set=[])),
    (_sage_const_33 , "default and restricted A2 descents", lambda: (WeylGroup("A2").simple_reflection(_sage_const_1 ).descents(), WeylGroup("A2").simple_reflection(_sage_const_1 ).descents(index_set=[_sage_const_2 ]))),
    (_sage_const_34 , "rank zero string type", lambda: (CartanType("A0").rank(), CartanType("A0").index_set(), CartanType("A0").is_irreducible())),
    (_sage_const_34 , "rank zero list type and matrix", lambda: (CartanType(["A", _sage_const_0 ]), CartanType(["A", _sage_const_0 ]).cartan_matrix().det())),
    (_sage_const_34 , "rank zero ambient and Weyl group", lambda: (E("A0").dimension(), E("A0").roots(), WeylGroup("A0").cardinality())),
    (_sage_const_34 , "invalid affine type A0", lambda: CartanType(["A", _sage_const_0 , _sage_const_1 ])),
    (_sage_const_34 , "invalid finite type B0", lambda: CartanType(["B", _sage_const_0 ])),
]

for item, label, case in rows:
    try:
        print(item, label, "->", repr(case()))
    except Exception as error:
        print(item, label, "->", type(error).__name__, repr(str(error)))