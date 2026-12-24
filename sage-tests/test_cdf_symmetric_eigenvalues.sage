# eigenvalues(algorithm='symmetric') over CDF: a matrix with real entries, the empty one too
def show(f):
    try:
        print(f())
    except TypeError as e:
        print(type(e).__name__)

print(matrix(CDF, 0, 0).eigenvalues(algorithm='symmetric'), matrix(CDF, 0, 0).eigenvalues())
show(lambda: identity_matrix(CDF, 2).eigenvalues(algorithm='symmetric'))
show(lambda: matrix(CDF, 2, [1, I, -I, 1]).eigenvalues(algorithm='symmetric'))
