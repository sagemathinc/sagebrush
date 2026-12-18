# Recording-only public Sage APIs; never executed by the target harness.
from sage.all import *
import json

def payload(A):
    return {'shape': [int(A.nrows()),int(A.ncols())], 'entries': [str(v) for v in A.list()]}

for c in json.loads(CASES_JSON):
    if c['operation'] != 'solve':
        continue
    R = {'ZZ': ZZ, 'QQ': QQ, 'GF(2)': GF(2), 'GF(5)': GF(5), 'GF(7)': GF(7)}[c['ring']]
    m,n = c['shape']
    A = matrix(R,m,n,c['entries'])
    x = matrix(R,n,1,[i+1 for i in range(n)])
    y = matrix(R,1,m,[i+1 for i in range(m)])
    X = matrix(R,n,2,[i+1 for i in range(n*2)])
    Y = matrix(R,2,m,[i+1 for i in range(2*m)])
    print(json.dumps([c['id'],dict(right_vector=payload(A*x),left_vector=payload(y*A),right_matrix=payload(A*X),left_matrix=payload(Y*A))],sort_keys=True,separators=(',',':')))
