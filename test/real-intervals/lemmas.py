# Machine check of the gap lemmas A (sum) and R (relative diameter) of design/real-complex/intervals.md with exact Fractions.
from fractions import Fraction as F
from math import ceil
def ru(q,p):
    e=q.numerator.bit_length()-q.denominator.bit_length()-p-1
    while q/F(2)**e>2**p: e+=1
    return ceil(q/F(2)**e)*F(2)**e
def top(x): # floor(log2(x))
    k=x.numerator.bit_length()-x.denominator.bit_length()
    return k if F(2)**k<=x else k-1
n=0
for p in range(1,6):
    for big in range(1,129):
        L=top(F(big)); c=min(0,L-p-2)
        for j in range(1,5):
            for i in range(1,17):
                small=F(i,17)*F(2)**c/2**(j-1)
                if big-small<=0: continue
                for sg in (1,-1):
                    assert ru(big+sg*small,p)==ru(big+sg*F(2)**(c-1),p); n+=1
print("lemma A:",n,"cases"); n=0
for p in range(1,7):
    for mx in range(1,65):
        for j in range(0,5):
            for i in range(1,33):
                mn=F(i)/F(2)**(j+p+7)
                if top(F(mx))-top(mn)<p+2: continue
                assert ru(2*(mx-mn)/(mx+mn),p)==2
                assert ru(2*(mx+mn)/(mx-mn),p)==2+F(2)**(2-p); n+=1
print("lemma R:",n,"cases")
