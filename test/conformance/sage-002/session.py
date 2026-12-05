# Shared black-box input program. Uses public mathematical APIs only.
from sage.all import *
import json

def capture(f):
    try:
        return {'value': f()}
    except Exception as e:
        return {'error': type(e).__name__}

def mat(A):
    return {'shape': [int(A.nrows()), int(A.ncols())], 'base': str(A.base_ring()), 'entries': [str(x) for x in A.list()]}

def ker(A, side):
    K = A.right_kernel() if side == 'right' else A.left_kernel()
    B = K.basis_matrix()
    C = B.hermite_form() if A.base_ring() == ZZ else B.echelon_form()
    return {'dimension': int(K.dimension()), 'degree': int(K.degree()), 'basis': mat(C), 'annihilates': all(x == 0 for x in (A*C.transpose()).list()) if side == 'right' else all(x == 0 for x in (C*A).list())}

def solution(A, b, side, is_matrix=False):
    X = A.solve_right(b) if side == 'right' else A.solve_left(b)
    if is_matrix:
        return {'shape': [int(X.nrows()), int(X.ncols())], 'base': str(X.base_ring()), 'entries': [str(v) for v in X.list()]}
    return {'length': int(len(X)), 'base': str(X.base_ring()), 'entries': [str(v) for v in X]}

def observation(c):
    R = {'ZZ': ZZ, 'QQ': QQ, 'GF(2)': GF(2), 'GF(5)': GF(5), 'GF(7)': GF(7)}[c['ring']]
    m,n = c['shape']
    A = matrix(R, m, n, c['entries'])
    if c['operation'] == 'empty':
        return {'matrix': mat(A), 'transpose': mat(A.transpose()), 'rank': int(A.rank()), 'right': capture(lambda: ker(A, 'right')), 'left': capture(lambda: ker(A, 'left')),
                'times_identity': mat(A*identity_matrix(R,n)), 'identity_times': mat(identity_matrix(R,m)*A)}
    if c['operation'] == 'kernels':
        return {'rank': int(A.rank()), 'right': capture(lambda: ker(A,'right')), 'left': capture(lambda: ker(A,'left'))}
    if c['operation'] == 'solve':
        rhs = c['solve_rhs']
        b = vector(R,rhs['right_vector']['entries'])
        d = vector(R,rhs['left_vector']['entries'])
        B = matrix(R,m,2,rhs['right_matrix']['entries'])
        D = matrix(R,2,n,rhs['left_matrix']['entries'])
        return {'right_vector': capture(lambda: solution(A,b,'right')), 'left_vector': capture(lambda: solution(A,d,'left')),
                'right_matrix': capture(lambda: solution(A,B,'right',True)), 'left_matrix': capture(lambda: solution(A,D,'left',True))}
    b = vector(R,c['rhs'])
    B = matrix(R,m,2,[v for t in c['rhs'] for v in [t,0]])
    return {'right_vector': capture(lambda: solution(A,b,'right')), 'left_vector': capture(lambda: solution(A.transpose(),b,'left')),
            'right_matrix': capture(lambda: solution(A,B,'right',True)), 'left_matrix': capture(lambda: solution(A.transpose(),B.transpose(),'left',True))}

for case in json.loads(CASES_JSON):
    print(json.dumps([case['id'], capture(lambda: observation(case))], sort_keys=True, separators=(',',':')))
