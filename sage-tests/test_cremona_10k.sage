# Sage 10.10. Include the range endpoints and every curve number.
for lab in ['5077a1', '5077a', '9999b1', '1001a1', '1001b3', '1050a8',
            '1502b2', '1728ba1', '2002b4', '2520e5', '3045e6', '3570v7',
            '4080be8', '4502b2', '5040bc7', '5502c2', '6006bd6', '6510r5',
            '7007c4', '7502a3', '8001d2', '8670e8', '9006c3', '9555e7', '9999m1',
            '5077', '05077A01', '1728AA1', '1001b2', '1008i3', '1089j2', '1342c2']:
    E = EllipticCurve(lab)
    print(E)
    print(E.a_invariants(), E.conductor(), E.rank(), E.torsion_order(), E.cremona_label(), E.label())
    C = E.isogeny_class()
    print(C, [F.label() for F in C])
for a in [[0,0,1,-7,6], [0,0,8,-112,384], [0,0,1,-471,-3911]]:
    E = EllipticCurve(a)
    print(E.conductor(), E.cremona_label(), E.rank(), E.torsion_order())
for lab in ['11z1', '11z', '1000a1', '1001a2', '9998z1', '9999b2', '10000a1', '10001a1', '99999a1', '5077AB1', '5077a!']:
    try:
        EllipticCurve(lab)
    except Exception as err:
        print(type(err).__name__, str(err))
