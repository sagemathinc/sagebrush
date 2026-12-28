# S(U.gen()) for series rings S over series and polynomials, and rings U of polynomials: by the names of the variables.
for K in (QQ, GF(5)):
    for A in (PowerSeriesRing(K,'z'), K['z'], K):
        for B in (PowerSeriesRing(A,'y'), LaurentSeriesRing(A,'y'), A['y']):
            for F in (PowerSeriesRing, LaurentSeriesRing):
                S = F(B,'x')
                for U in (K['z']['y'], K['y'], K['z'], ZZ['y'], K['x'], K['z']['x'], K['y']['x'], K['w'], K['y']['w'], K['z']['w'],K['w']['y'], PowerSeriesRing(K,'y'), PowerSeriesRing(K['z'],'y'), K['z,y'], K['x,y']):
                    try: r = str(S(U.gen()))
                    except Exception as e: r = type(e).__name__
                    print(S, '|', U, '|', r)
