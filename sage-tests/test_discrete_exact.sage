# Rows whose answer differs from Sage 10.9 on purpose (an exception by its type), each with its reason. The expected output
# is this file's own; the values follow from the argument given.
import sys
sys.tracebacklimit = int(0)

def T(n, f):
    try:
        print(n, f())
    except Exception as e:
        print(n, type(e).__name__)

# lfsr_autocorrelation is C(k) = (1/p) sum L_i L_(i+k), i from 0 to p - 1 and i + k mod p: C(-k) = C(k), on substituting
# i -> i - k. Sage reads L[-1] from the end of L, and is right only if len(L) == p and by luck otherwise:
# [1, 0, 1] at 1: (1*0 + 0*1 + 1*1)/3; [1, ..., 5] at 1: (2 + 6 + 12 + 20 + 5)/5.
T(1, lambda: [lfsr_autocorrelation([1,0,1],3,k) for k in (1,-1,2,-2)])
T(2, lambda: [lfsr_autocorrelation([1,2,3,4,5],5,k) for k in (1,-1,4,-4,6)])
T(3, lambda: [lfsr_autocorrelation([1,2,3,4,5],3,k) for k in (1,2,-1,-2,3,0)])
# A shift by 1/2 is no shift (Sage cuts it to 0).
T(4, lambda: lfsr_autocorrelation([1,0,1],3,1/2))
T(5, lambda: lfsr_autocorrelation([1,0,1],3,1.5))
# 4/2 is the integer 2 where a count is asked for; NumPy's integers are integers.
T(6, lambda: Permutations(4/2).list())
T(7, lambda: [channels.StaticErrorRateChannel(VectorSpace(GF(7),3),4/2).number_errors(), channels.ErrorErasureChannel(VectorSpace(GF(7),3),4/2,0).number_errors()])
def f():
    import numpy as np
    n = np.int64(3)
    return Permutations(n).cardinality(), Subsets(n).cardinality(), Combinations(n,2).list(), Partitions(n).list(), Compositions(n).cardinality()
T(8, f)
# No number of errors is 1/2, within a pair either.
T(9, lambda: channels.StaticErrorRateChannel(VectorSpace(GF(7),3),(1/2,1)))
T(10, lambda: channels.StaticErrorRateChannel(VectorSpace(GF(7),3),(1,1.5)))
T(11, lambda: channels.ErrorErasureChannel(VectorSpace(GF(7),3),(0,1/2),0))
# A length of 1/2 or 1.5 is no length.
T(12, lambda: Partitions(5,length=1/2))
T(13, lambda: Combinations(3,1/2))
T(14, lambda: Combinations(3,1.5))
# Kirillov-Reshetikhin crystals B^{r,s} have s >= 0 integral, in every type.
T(15, lambda: crystals.KirillovReshetikhin(["B",2,1],1,-1))
T(16, lambda: crystals.KirillovReshetikhin(["C",2,1],1,-1))
T(17, lambda: crystals.KirillovReshetikhin(["E",6,1],1,-1))
T(18, lambda: crystals.KirillovReshetikhin(["A",2,1],1,1/2))
T(19, lambda: crystals.KirillovReshetikhin(["A",2,1],1,None))
# The partitions of n into 3 parts are the nearest integer to n^2/12, those into 2 parts n//2.
T(20, lambda: [Partitions(10^20,length=3).cardinality() == (10^40 + 6)//12, Partitions(10^20,length=2).cardinality() == 10^20//2])
# Those without a part 1 are p(n) - p(n - 1); those into k >= n - k parts, p(n - k) (each part less 1).
T(21, lambda: Partitions(10^4,min_part=2).cardinality() == number_of_partitions(10^4) - number_of_partitions(9999))
T(22, lambda: Partitions(10^4,length=5000).cardinality() == number_of_partitions(5000))
# The parts from 1 to b of partitions of n into at most k parts and those with k and b exchanged are as many (conjugation).
T(23, lambda: all(Partitions(n,max_length=k,max_part=b).cardinality() == Partitions(n,max_length=b,max_part=k).cardinality() for n in (17,40) for k in range(1,12) for b in range(1,12)))
# One field made twice: a value is converted by its coefficients (no coercion, as in Sage, whose conversion is a TypeError).
T(24, lambda: GF(9,'a',impl='pari_ffelt')(GF(9,'a').gen()))
