# Which of 50 rings hold each of some 390 elements (of the rings: constants, generators and quotients of them; and
# numbers of other kinds). Each line: the element, then the rings that it is in. Sage 10.10. DIFFERS has the pairs
# left out, "elements: rings": where the two answers differ (design/sage-deviations.md says how), or Sage gives none.
try: K = QuadraticField(5,'a'); a = K.gen()
except Exception as e: print(type(e).__name__)
t = var('t'); 
R = {}
def ring(n, f):
    try: R[n] = f()
    except Exception as e: print('NORING', n, type(e).__name__)
for n, f in (('ZZ', lambda: ZZ), ('QQ', lambda: QQ), ('GF2', lambda: GF(2)), ('GF5', lambda: GF(5)), ('GF4', lambda: GF(4,'b')), ('GF25', lambda: GF(25,'c')), ('Z6', lambda: Zmod(6)), ('RR', lambda: RR), ('CC', lambda: CC), ('RDF', lambda: RDF), ('CDF', lambda: CDF),
  ('R100', lambda: RealField(100)), ('C100', lambda: ComplexField(100)), ('RIF', lambda: RIF), ('AA', lambda: AA), ('QQbar', lambda: QQbar), ('SR', lambda: SR), ('K', lambda: K), ('OK', lambda: K.ring_of_integers()),
  ('ZZx', lambda: ZZ['x']), ('QQx', lambda: QQ['x']), ('QQt', lambda: QQ['t']), ('GF5x', lambda: GF(5)['x']), ('GF4x', lambda: GF(4,'b')['x']), ('GF5t', lambda: GF(5)['t']), ('RRx', lambda: RR['x']), ('Kx', lambda: K['x']), ('Kt', lambda: K['t']),
  ('Z6x', lambda: Zmod(6)['x']), ('ZZxy', lambda: ZZ['x,y']), ('QQxy', lambda: QQ['x,y']), ('GF5xy', lambda: GF(5)['x,y']), ('RRxy', lambda: RR['x,y']), ('Kxy', lambda: K['x,y']),
  ('FQQx', lambda: QQ['x'].fraction_field()), ('FZZx', lambda: ZZ['x'].fraction_field()), ('FGF5x', lambda: GF(5)['x'].fraction_field()), ('FQQxy', lambda: QQ['x,y'].fraction_field()), ('FGF5xy', lambda: GF(5)['x,y'].fraction_field()),
  ('PZZx', lambda: ZZ[['x']]), ('PQQx', lambda: QQ[['x']]), ('PGF5x', lambda: GF(5)[['x']]), ('LQQx', lambda: LaurentSeriesRing(QQ,'x')), ('PQQxy', lambda: PowerSeriesRing(QQ['x'],'y')), ('LPQ', lambda: LaurentSeriesRing(QQ[['x']],'y')),
  ('Zp5', lambda: Zp(5)), ('Qp5', lambda: Qp(5)), ('M2Q', lambda: MatrixSpace(QQ,2)), ('M2G5', lambda: MatrixSpace(GF(5),2)), ('M23Q', lambda: MatrixSpace(QQ,2,3))):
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
        el(n + '(1/2)', lambda: R[n](1/2))
for n in ('GF4', 'GF25', 'K', 'ZZx', 'QQx', 'QQt', 'GF5x', 'GF4x', 'GF5t', 'RRx', 'Kx', 'Kt', 'Z6x', 'ZZxy', 'QQxy', 'GF5xy', 'RRxy', 'Kxy', 'FQQx', 'FZZx', 'FGF5x', 'FQQxy', 'FGF5xy', 'PZZx', 'PQQx', 'PGF5x', 'LQQx', 'PQQxy', 'LPQ'):
    if n in R:
        el(n + '.gen', lambda: R[n].gen(0) if 'xy' in n and n != 'PQQxy' else R[n].gen())
        if n not in ('GF4', 'GF25', 'K'): el(n + '.gen^2+1', lambda: E[n + '.gen']^2+1); el(n+'.gen/2', lambda: E[n+'.gen']/2)
        if n[0] in 'FL' or n in ('QQx','ZZx','ZZxy','QQxy','GF5x','GF5xy','Kx'): el('1/'+n+'.gen', lambda: 1/E[n+'.gen']); el('1/(5*'+n+'.gen)', lambda: 1/(5*E[n+'.gen'])); el('1/(2*'+n+'.gen)', lambda: 1/(2*E[n+'.gen']))
el('QQxy.gen1', lambda: R['QQxy'].gen(1)); el('Kx(a)', lambda: R['Kx'](a)); el('Kxy(a)', lambda: R['Kxy'](a)); el('a*xK', lambda: a*R['Kx'].gen())
el('SR x', lambda: SR.var('x')); el('SR t', lambda: t); el('t^2+1', lambda: t^2+1); el('x+1.0', lambda: SR.var('x')+1.0); el('sqrt2', lambda: sqrt(2)); el('sqrt5', lambda: sqrt(5)); el('pi', lambda: pi); el('I', lambda: I); el('SR I', lambda: SR(I)); el('I*I', lambda: I*I); el('SRsqrt5*x', lambda: sqrt(5)*SR.var('x')); el('t/2', lambda: t/2); el('sqrt4', lambda: sqrt(4)); el('SR t+sqrt5', lambda: t+sqrt(5)); el('1/t', lambda: 1/t);el('sin(t)', lambda: sin(t))
el('float2', lambda: float(2)); el('float.5', lambda: float(0.5)); el('float.1', lambda: float(0.1)); el('floatnan', lambda: float('nan')); el('floatinf', lambda: float('inf')); el('RRnan', lambda: RR('NaN')); el('RDFnan', lambda: RDF('NaN')); el('R100nan', lambda: RealField(100)('NaN')); el('RRinf', lambda: RR('inf')); el('oo', lambda: oo)
el('lit1.23456789', lambda: 1.23456789); el('lit+0', lambda: 1.23456789+0); el('lit1.5', lambda: 1.5); el('1/3', lambda: 1/3); el('R100(1/3)', lambda: RealField(100)(1/3)); el('RR(1/3)', lambda: RR(1/3)); el('RR(pi)', lambda: RR(pi)); el('CC(I)', lambda: CC(I)); el('CC(1)', lambda: CC(1)); el('CDF(I)', lambda: CDF(I)); el('complex(1)', lambda: complex(1,0)); el('complex(1,1)', lambda: complex(1,1)); el('RIF(1,2)', lambda: RIF(1,2)); el('int2', lambda: int(2)); el('True', lambda: True)
el('AAs2', lambda: AA(2).sqrt()); el('QQs5', lambda: QQbar(5).sqrt()); el('QQi', lambda: QQbar(-1).sqrt()); el('a', lambda: a); el('phi', lambda: (1+a)/2); el('str1', lambda: "1"); el('list', lambda: [1]); el('None', lambda: None); el('strx', lambda: 'x'); el('M1', lambda: matrix(QQ,2,2,1)); el('M5', lambda: matrix(GF(5),2,2,[1,2,3,4])); el('v', lambda: vector(QQ,[1,2])); el('3zz', lambda: 3); el('4/2', lambda: 4/2)

DIFFERS = """
GF4(0) GF4(1) GF4(2) GF4(5) GF25(0) GF25(1) GF25(2) GF25(5) GF4.gen GF25.gen: Zp5 Qp5
CC(0) CDF(0) C100(0): LQQx LPQ M2Q
RIF(0): QQxy Kxy FQQxy LQQx LPQ M2Q
RIF(1) RIF(2) RIF(5): QQxy Kxy FQQxy
SR(0) SR(1) SR(2) SR(5) M2Q(0) SR(1/2): LQQx LPQ
QQt(0) QQt(1) QQt(2) QQt(5) Kt(0) Kt(1) Kt(2) Kt(5) QQt(1/2) 1/ZZx.gen 1/(2*ZZx.gen) 1/Kx.gen 1/(5*Kx.gen) 1/(2*Kx.gen) 1/FZZx.gen 1/(2*FZZx.gen): LQQx
GF5xy(0) GF5xy(5): SR
FGF5x(0) FGF5x(5): ZZx ZZxy M2Q
FGF5x(1) FGF5x(2): ZZx ZZxy
FQQxy(1) FQQxy(2) FQQxy(5) FQQxy(1/2) RRnan: RRx
FGF5xy(0) FGF5xy(1) FGF5xy(2) FGF5xy(5): QQ K OK ZZx ZZxy M2Q
PZZx(0): PQQxy M2Q M2G5
PZZx(1) PZZx(2) PZZx.gen PZZx.gen^2+1: FGF5x PQQxy
PZZx(5): PQQxy
PQQx(0): GF5x GF4x Z6x GF5xy FGF5x FGF5xy PZZx PGF5x PQQxy M2Q
PQQx(1) PQQx(2) PQQx(5): FGF5x FGF5xy PZZx PGF5x PQQxy
PGF5x(0) PGF5x(5): GF4 GF25 GF4x Z6x PZZx PQQx LQQx M2G5
PGF5x(1): GF4 GF25 FGF5x PZZx
PGF5x(2): GF25 FGF5x PZZx
LQQx(0): FGF5x FQQxy FGF5xy PZZx PQQx PGF5x PQQxy M2Q
LQQx(1) LQQx(2) LQQx(5): FGF5x FQQxy FGF5xy PZZx PQQx PGF5x PQQxy
PQQxy(0): FQQxy PZZx PQQx M2Q
PQQxy(1) PQQxy(2) PQQxy(5): FQQxy PZZx PQQx
LPQ(0): FGF5x FQQxy FGF5xy PZZx PQQx PQQxy M2Q
LPQ(1) LPQ(2) LPQ(5): FQQx FZZx FGF5x FQQxy FGF5xy
AA(1/2) QQbar(1/2): FZZx
PQQx(1/2): RIF RRxy FZZx FGF5x FGF5xy PGF5x PQQxy
LQQx(1/2): RIF RRx FZZx FGF5x FQQxy FGF5xy PQQx PGF5x PQQxy
RRx.gen Kx.gen Kx.gen^2+1 Kx.gen/2: LPQ
RRx.gen^2+1: ZZxy QQxy Kxy LPQ
RRx.gen/2: QQxy Kxy LPQ
FZZx.gen/2: GF5xy
FGF5x.gen FGF5x.gen^2+1 FGF5x.gen/2: ZZxy
FQQxy.gen FQQxy.gen^2+1: ZZx QQx RRx Kx
FQQxy.gen/2: QQx RRx Kx
FGF5xy.gen FGF5xy.gen^2+1 FGF5xy.gen/2: GF5x ZZxy
PZZx.gen/2 PQQx.gen/2: FZZx PGF5x PQQxy
PQQx.gen PQQx.gen^2+1: PZZx PGF5x PQQxy
PGF5x.gen PGF5x.gen^2+1 PGF5x.gen/2: FGF5x PZZx
LQQx.gen: FQQxy PZZx PQQx PGF5x LPQ
LQQx.gen^2+1: RRx FQQxy PZZx PQQx PGF5x
LQQx.gen/2: FZZx FQQxy PQQx PGF5x LPQ
1/LQQx.gen 1/(5*LQQx.gen) 1/(2*LQQx.gen): FZZx FQQxy
PQQxy.gen PQQxy.gen^2+1 PQQxy.gen/2: FQQxy
SR_x x+1.0: AA QQbar K OK Kt
SR_t t^2+1 t/2 SR_t+sqrt5 1/t: AA QQbar K OK Kx Kxy
I*I: AA K OK Kx Kt Kxy FGF5xy
SRsqrt5*x: AA QQbar K OK Kt RRxy Kxy
sin(t): Kx Kxy
oo: RIF
lit1.23456789: QQ K QQx QQt Kx Kt QQxy Kxy FQQx FQQxy LQQx LPQ M2Q
strx: GF4 GF25 CDF K OK
"""
SKIP = {}
for l in DIFFERS.split("\n"):
    es, _, rs = l.partition(": ")
    for e in es.split():
        SKIP[e] = rs.split()
NOREF = '1/(5*ZZx.gen) 1/(5*ZZxy.gen) 1/(5*QQxy.gen) 1/(5*FZZx.gen) 1/(5*FQQxy.gen)'.split()  # (its process ends there)
for e in E:
    k = e.replace(' ', '_')
    if k not in NOREF:
        print(e, '|', *[r for r in R if r not in SKIP.get(k, []) and E[e] in R[r]])
