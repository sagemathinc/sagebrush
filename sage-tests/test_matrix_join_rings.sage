# augment and stack for every pair of 21 matrices over the rings Sagebrush has: the ring, the entries,
# and for 2 x 2 results the determinant and the square
x=polygen(QQ); K=NumberField(x^2+5,'a'); a=K.gen(); T=K.extension(polygen(K)^2-3,'b'); b=T.gen()
E2=QuadraticField(2,'r'); r=E2.gen(); R=QQ['x']; Z=ZZ['t']; t=Z.gen(); X=R.gen(); z=polygen(QQ,'z'); u=GF(4,'u').gen()
def S(m):
    # the ring by an entry: Sagebrush reports a matrix of polynomials over SR
    return "%s | %s" % (parent(m.list()[0]), m.list())
# the pairs that differ from Sage or are refused: see the deviations file
skip = """Z1 augment G2, Z1 augment Z2, Z1 augment G5, Z1 augment G4, Z1 augment G4u, Z1 augment G25, Z_1 augment G5_1,
G2 augment Q3, G2 augment Q2, G2 augment RR, G2 augment G5, G2 augment AA, G2 augment QB,
Z2 augment Q3, Z2 augment Q2, Z2 augment RR, Z2 augment G5, Z2 augment AA, Z2 augment QB,
Z1 augment Q3, Z1 augment Q2, Z1 augment RR, Z1 augment CC, Z1 augment K, Z1 augment E, Z1 augment T, Z1 augment iT, Z1 augment X, Z1 augment t, Z1 augment AA, Z1 augment QB, Z1 augment SRpi, Z1 augment
SRci, RR augment E, RR stack E, RR augment AA, RR stack AA, CC augment E, CC stack E, CC augment AA, CC stack AA, G2 augment G4, G2 augment G4u, G2
augment t, Z2 augment G2, Z2 augment G4, Z2 augment G4u, Z2 augment t, G4 augment Z1, G4 augment G2, G4 augment Z2, G4 augment t, G4u augment Z1, G4u
augment G2, G4u augment Z2, G4u augment t, E augment RR, E stack RR, E augment CC, E stack CC, E augment AA, E stack AA, E augment QB, E stack QB, E
augment SRpi, E stack SRpi, E augment SRci, E stack SRci, T augment X, T stack X, T augment t, T stack t, iT augment X, iT stack X, iT augment t, iT
stack t, X augment T, X stack T, X augment iT, X stack iT, t augment T, t stack T, t augment iT, t stack iT, AA augment RR, AA stack RR, AA augment
CC, AA stack CC, AA augment E, AA stack E, AA augment SRpi, AA stack SRpi, AA augment SRci, AA stack SRci, QB augment E, QB stack E, SRpi augment E,
SRpi stack E, SRci augment E, SRci stack E, X_1 augment iT_1, X_1 stack iT_1, X_1 augment T_1, X_1 stack T_1, X_1 stack SR_1, iT_1 augment X_1, iT_1
stack X_1, iT_1 augment t_1, iT_1 stack t_1, T_1 augment X_1, T_1 stack X_1, T_1 augment t_1, T_1 stack t_1, Z_1 augment X_1, Z_1 augment K_1, Z_1
augment iT_1, Z_1 augment T_1, Z_1 augment Q_1, Z_1 augment t_1, Z_1 augment RR_1, Z_1 augment AA_1, Z_1 augment SR_1, Z_1 augment
E_1, t_1 augment iT_1, t_1 stack iT_1, t_1 augment T_1, t_1 stack T_1, t_1 stack SR_1, RR_1 augment AA_1, RR_1 stack AA_1, RR_1 augment E_1, RR_1
stack E_1, AA_1 augment RR_1, AA_1 stack RR_1, AA_1 stack AA_1, AA_1 augment SR_1, AA_1 stack SR_1, AA_1 augment E_1, AA_1 stack E_1, SR_1 stack X_1,
SR_1 stack t_1, SR_1 stack AA_1, SR_1 stack SR_1, SR_1 augment E_1, SR_1 stack E_1, E_1 augment RR_1, E_1 stack RR_1, E_1 augment AA_1, E_1 stack
AA_1, E_1 augment SR_1, E_1 stack SR_1"""
skip = set(skip.replace("\n", " ").split(", "))
def J(n1, A, n2, B):
    for how in ('augment', 'stack'):
        k = "%s %s %s" % (n1, how, n2)
        if k in skip:
            continue
        try:
            M = getattr(A, how)(B)
            s = S(M)
            if how == 'stack' and A.ncols() == 2:
                s += ' det %s sq %s' % (M.det(), (M^2).list())
        except (TypeError, ValueError, ZeroDivisionError) as e:
            s = type(e).__name__
        print(k, '->', s)
one=[('Z1',matrix(ZZ,[[3]])),('Q3',matrix(QQ,[[1/3]])),('Q2',matrix(QQ,[[1/2]])),('RR',matrix(RR,[[2]])),('CC',matrix(CC,[[I]])),('G2',matrix(GF(2),[[1]])),('Z2',matrix(Zmod(2),[[1]])),('G5',matrix(GF(5),[[3]])),('G4',matrix(GF(4,"u"),[[1]])),('G4u',matrix(GF(4,"u"),[[u]])),('G25',matrix(GF(25,"w"),[[GF(25,"w").gen()]])),('K',matrix(K,[[a]])),('E',matrix(E2,[[r]])),('T',matrix(T,[[b]])),('iT',matrix([[b]])),('X',matrix([[X]])),('t',matrix([[5*t+10]])),('AA',matrix(AA,[[AA(2).sqrt()]])),('QB',matrix(QQbar,[[QQbar(-1).sqrt()]])),('SRpi',matrix(SR,[[pi]])),('SRci',matrix(SR,[[CC(I)]])),]
ms=one
for n1,A in ms:
    for n2,B in ms:
        if {n1,n2}<={'G4','G4u','G25'} and n1!=n2 and 'G25' in (n1,n2): continue
        J(n1,A,n2,B)
two=[('X',matrix([[X,1]])),('K',matrix(K,[[a,1]])),('iT',matrix([[b,1]])),('T',matrix(T,[[b,1]])),('Q',matrix(QQ,[[1/2,1]])),('Z',matrix(ZZ,[[3,1]])),('t',matrix([[t,1]])),('G5',matrix(GF(5),[[3,1]])),('RR',matrix(RR,[[3,1]])),('AA',matrix(AA,[[AA(2).sqrt(),1]])),('SR',matrix(SR,[[pi,1]])),('E',matrix(E2,[[r,1]]))]
ms=two
for n1,A in ms:
    for n2,B in ms: J(n1+'_1',A,n2+'_1',B)
