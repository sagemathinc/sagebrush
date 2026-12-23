# Generated from ../test_ring_membership_grid.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_5 = Integer(5); _sage_const_2 = Integer(2); _sage_const_4 = Integer(4); _sage_const_25 = Integer(25); _sage_const_6 = Integer(6); _sage_const_100 = Integer(100); _sage_const_3 = Integer(3); _sage_const_1 = Integer(1); _sage_const_0 = Integer(0); _sage_const_1p0 = RealNumber('1.0'); _sage_const_0p5 = RealNumber('0.5'); _sage_const_0p1 = RealNumber('0.1'); _sage_const_1p23456789 = RealNumber('1.23456789'); _sage_const_1p5 = RealNumber('1.5')# Which of 43 rings hold each of some 280 elements (of 50 rings, constants and generators, and numbers of other
# kinds). Each line: the element, then the rings that it is in. Sage 10.10. (The pairs left out are in
# design/sage-deviations.md, or not decided the same way yet.)
try: K = QuadraticField(_sage_const_5 ,'a'); a = K.gen()
except Exception as e: print(type(e).__name__)
t = var('t'); 
R = {}
def ring(n, f):
    try: R[n] = f()
    except Exception as e: print('NORING', n, type(e).__name__)
for n, f in (('ZZ', lambda: ZZ), ('QQ', lambda: QQ), ('GF2', lambda: GF(_sage_const_2 )), ('GF5', lambda: GF(_sage_const_5 )), ('GF4', lambda: GF(_sage_const_4 ,'b')), ('GF25', lambda: GF(_sage_const_25 ,'c')), ('Z6', lambda: Zmod(_sage_const_6 )), ('RR', lambda: RR), ('CC', lambda: CC), ('RDF', lambda: RDF), ('CDF', lambda: CDF),
  ('R100', lambda: RealField(_sage_const_100 )), ('C100', lambda: ComplexField(_sage_const_100 )), ('RIF', lambda: RIF), ('AA', lambda: AA), ('QQbar', lambda: QQbar), ('SR', lambda: SR), ('K', lambda: K), ('OK', lambda: K.ring_of_integers()),
  ('ZZx', lambda: ZZ['x']), ('QQx', lambda: QQ['x']), ('QQt', lambda: QQ['t']), ('GF5x', lambda: GF(_sage_const_5 )['x']), ('GF4x', lambda: GF(_sage_const_4 ,'b')['x']), ('GF5t', lambda: GF(_sage_const_5 )['t']), ('RRx', lambda: RR['x']), ('Kx', lambda: K['x']), ('Kt', lambda: K['t']),
  ('Z6x', lambda: Zmod(_sage_const_6 )['x']), ('ZZxy', lambda: ZZ['x,y']), ('QQxy', lambda: QQ['x,y']), ('GF5xy', lambda: GF(_sage_const_5 )['x,y']), ('RRxy', lambda: RR['x,y']), ('Kxy', lambda: K['x,y']),
  ('FQQx', lambda: QQ['x'].fraction_field()), ('FZZx', lambda: ZZ['x'].fraction_field()), ('FGF5x', lambda: GF(_sage_const_5 )['x'].fraction_field()), ('FQQxy', lambda: QQ['x,y'].fraction_field()), ('FGF5xy', lambda: GF(_sage_const_5 )['x,y'].fraction_field()),
  ('PZZx', lambda: ZZ[['x']]), ('PQQx', lambda: QQ[['x']]), ('PGF5x', lambda: GF(_sage_const_5 )[['x']]), ('LQQx', lambda: LaurentSeriesRing(QQ,'x')), ('PQQxy', lambda: PowerSeriesRing(QQ['x'],'y')), ('LPQ', lambda: LaurentSeriesRing(QQ[['x']],'y')),
  ('Zp5', lambda: Zp(_sage_const_5 )), ('Qp5', lambda: Qp(_sage_const_5 )), ('M2Q', lambda: MatrixSpace(QQ,_sage_const_2 )), ('M2G5', lambda: MatrixSpace(GF(_sage_const_5 ),_sage_const_2 )), ('M23Q', lambda: MatrixSpace(QQ,_sage_const_2 ,_sage_const_3 ))):
    ring(n, f)
E = {}
def el(n, f):
    try: E[n] = f()
    except Exception as e: pass
base = [n for n in R if n not in ('RIF',)]
for n in R:
    for v in ('0', '1', '2', '5'):
        el(n + '(' + v + ')', lambda: R[n](int(v)))
for n in R:
    if n in ('QQ', 'RR', 'CC', 'RDF', 'CDF', 'R100', 'AA', 'QQbar', 'SR', 'K', 'QQx', 'QQt', 'RRx', 'Kx', 'QQxy', 'Kxy', 'FQQx', 'FQQxy', 'FZZx', 'PQQx', 'LQQx', 'Qp5', 'GF5', 'RIF'):
        el(n + '(1/2)', lambda: R[n](_sage_const_1 /_sage_const_2 ))
for n in ('GF4', 'GF25', 'K', 'ZZx', 'QQx', 'QQt', 'GF5x', 'GF4x', 'GF5t', 'RRx', 'Kx', 'Kt', 'Z6x', 'ZZxy', 'QQxy', 'GF5xy', 'RRxy', 'Kxy', 'FQQx', 'FZZx', 'FGF5x', 'FQQxy', 'FGF5xy', 'PZZx', 'PQQx', 'PGF5x', 'LQQx', 'PQQxy', 'LPQ'):
    if n in R:
        el(n + '.gen', lambda: R[n].gen(_sage_const_0 ) if 'xy' in n and n != 'PQQxy' else R[n].gen())
        if n not in ('GF4', 'GF25', 'K'): el(n + '.gen^2+1', lambda: E[n + '.gen']**_sage_const_2 +_sage_const_1 ); el(n+'.gen/2', lambda: E[n+'.gen']/_sage_const_2 )
        if n[_sage_const_0 ] in 'FL' or n in ('QQx','ZZx','ZZxy','QQxy','GF5x','GF5xy','Kx'): el('1/'+n+'.gen', lambda: _sage_const_1 /E[n+'.gen']); el('1/(5*'+n+'.gen)', lambda: _sage_const_1 /(_sage_const_5 *E[n+'.gen'])); el('1/(2*'+n+'.gen)', lambda: _sage_const_1 /(_sage_const_2 *E[n+'.gen']))
el('QQxy.gen1', lambda: R['QQxy'].gen(_sage_const_1 )); el('Kx(a)', lambda: R['Kx'](a)); el('Kxy(a)', lambda: R['Kxy'](a)); el('a*xK', lambda: a*R['Kx'].gen())
el('SR x', lambda: SR.var('x')); el('SR t', lambda: t); el('t^2+1', lambda: t**_sage_const_2 +_sage_const_1 ); el('x+1.0', lambda: SR.var('x')+_sage_const_1p0 ); el('sqrt2', lambda: sqrt(_sage_const_2 )); el('sqrt5', lambda: sqrt(_sage_const_5 )); el('pi', lambda: pi); el('I', lambda: I); el('SR I', lambda: SR(I)); el('I*I', lambda: I*I); el('SRsqrt5*x', lambda: sqrt(_sage_const_5 )*SR.var('x')); el('t/2', lambda: t/_sage_const_2 ); el('sqrt4', lambda: sqrt(_sage_const_4 )); el('SR t+sqrt5', lambda: t+sqrt(_sage_const_5 )); el('1/t', lambda: _sage_const_1 /t);el('sin(t)', lambda: sin(t))
el('float2', lambda: float(_sage_const_2 )); el('float.5', lambda: float(_sage_const_0p5 )); el('float.1', lambda: float(_sage_const_0p1 )); el('floatnan', lambda: float('nan')); el('floatinf', lambda: float('inf')); el('RRnan', lambda: RR('NaN')); el('RDFnan', lambda: RDF('NaN')); el('R100nan', lambda: RealField(_sage_const_100 )('NaN')); el('RRinf', lambda: RR('inf')); el('oo', lambda: oo)
el('lit1.23456789', lambda: _sage_const_1p23456789 ); el('lit+0', lambda: _sage_const_1p23456789 +_sage_const_0 ); el('lit1.5', lambda: _sage_const_1p5 ); el('1/3', lambda: _sage_const_1 /_sage_const_3 ); el('R100(1/3)', lambda: RealField(_sage_const_100 )(_sage_const_1 /_sage_const_3 )); el('RR(1/3)', lambda: RR(_sage_const_1 /_sage_const_3 )); el('RR(pi)', lambda: RR(pi)); el('CC(I)', lambda: CC(I)); el('CC(1)', lambda: CC(_sage_const_1 )); el('CDF(I)', lambda: CDF(I)); el('complex(1)', lambda: complex(_sage_const_1 ,_sage_const_0 )); el('complex(1,1)', lambda: complex(_sage_const_1 ,_sage_const_1 )); el('RIF(1,2)', lambda: RIF(_sage_const_1 ,_sage_const_2 )); el('int2', lambda: int(_sage_const_2 )); el('True', lambda: True)
el('AAs2', lambda: AA(_sage_const_2 ).sqrt()); el('QQs5', lambda: QQbar(_sage_const_5 ).sqrt()); el('QQi', lambda: QQbar(-_sage_const_1 ).sqrt()); el('a', lambda: a); el('phi', lambda: (_sage_const_1 +a)/_sage_const_2 ); el('str1', lambda: "1"); el('list', lambda: [_sage_const_1 ]); el('None', lambda: None); el('strx', lambda: 'x'); el('M1', lambda: matrix(QQ,_sage_const_2 ,_sage_const_2 ,_sage_const_1 )); el('M5', lambda: matrix(GF(_sage_const_5 ),_sage_const_2 ,_sage_const_2 ,[_sage_const_1 ,_sage_const_2 ,_sage_const_3 ,_sage_const_4 ])); el('v', lambda: vector(QQ,[_sage_const_1 ,_sage_const_2 ])); el('3zz', lambda: _sage_const_3 ); el('4/2', lambda: _sage_const_4 /_sage_const_2 )

LEFT = "1/(2*LQQx.gen) 1/(5*LQQx.gen) 1/LQQx.gen 1/t AA(1/2) C100(0) CC(0) CDF(0) FGF5x(0) FGF5x(1) FGF5x(2) FGF5x(5) FGF5x.gen FGF5x.gen/2 FGF5x.gen^2+1 FGF5xy(0) FGF5xy(1) FGF5xy(2) FGF5xy(5) FGF5xy.gen FGF5xy.gen/2 FGF5xy.gen^2+1 FQQxy(1) FQQxy(1/2) FQQxy(2) FQQxy(5) FQQxy.gen FQQxy.gen/2 FQQxy.gen^2+1 FZZx.gen/2 GF25(0) GF25(1) GF25(2) GF25(5) GF25.gen GF4(0) GF4(1) GF4(2) GF4(5) GF4.gen I*I Kx.gen Kx.gen/2 Kx.gen^2+1 LPQ(0) LPQ(1) LPQ(2) LPQ(5) LQQx(0) LQQx(1) LQQx(1/2) LQQx(2) LQQx(5) LQQx.gen LQQx.gen/2 LQQx.gen^2+1 M2Q(0) PGF5x(0) PGF5x(1) PGF5x(2) PGF5x(5) PGF5x.gen PGF5x.gen/2 PGF5x.gen^2+1 PQQx(0) PQQx(1) PQQx(1/2) PQQx(2) PQQx(5) PQQx.gen PQQx.gen/2 PQQx.gen^2+1 PQQxy(0) PQQxy(1) PQQxy(2) PQQxy(5) PZZx(0) PZZx(1) PZZx(2) PZZx(5) PZZx.gen PZZx.gen/2 PZZx.gen^2+1 QQbar(1/2) RIF(0) RIF(1) RIF(2) RIF(5) RRnan RRx.gen RRx.gen/2 RRx.gen^2+1 SR_t SR_t+sqrt5 SR_x SRsqrt5*x ZZ(0) lit+0 lit1.23456789 sin(t) strx t/2 t^2+1 x+1.0".split()
OUT = "AA FGF5x FGF5xy LQQx QQbar RIF SR".split()
for e in E:
    if e.replace(' ', '_') not in LEFT:
        print(e, '|', *[r for r in R if r not in OUT and E[e] in R[r]])