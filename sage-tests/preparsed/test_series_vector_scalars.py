# Generated from ../test_series_vector_scalars.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_5 = Integer(5); _sage_const_1 = Integer(1); _sage_const_3 = Integer(3); _sage_const_2 = Integer(2); _sage_const_7 = Integer(7); _sage_const_0 = Integer(0); _sage_const_6 = Integer(6); _sage_const_4 = Integer(4)# A scalar times a vector over a series ring, where the two meet in characteristic p: a vector over QQ[[t]] has its
# entries converted, though the scalar times one of the entries is a TypeError (values from Sage 10.10)
def show(n,f):
    try: r=str(f())
    except Exception as e: r=type(e).__name__
    print(n,'|',r)
R=QQ[['t']]; t=R.gen(); Z=ZZ[['t']]; u=Z.gen(); G=GF(_sage_const_5 )[['t']]; g=G.gen()
V={'v':vector(R,[_sage_const_1 +t+O(t**_sage_const_3 ),t/_sage_const_2 ]),'v5':vector(R,[t/_sage_const_5 ,t]),'z':vector(Z,[_sage_const_1 +u+O(u**_sage_const_3 ),_sage_const_7 *u]),'g':vector(G,[g,_sage_const_1 ])}
S={'G0':GF(_sage_const_5 )(_sage_const_0 ),'G2':GF(_sage_const_5 )(_sage_const_2 ),'G7':GF(_sage_const_7 )(_sage_const_3 ),'Z6':Zmod(_sage_const_6 )(_sage_const_2 ),'F4':GF(_sage_const_4 ,'a').gen(),'g':g,'gt':GF(_sage_const_5 )['t'].gen(),'q':QQ(_sage_const_1 /_sage_const_2 ),'t':t,'u':u,'qt':QQ['t'].gen()/_sage_const_2 }
for m,v in V.items():
    for n,s in S.items():
        show('%s*%s'%(n,m),lambda:s*v); show('%s*%s'%(m,n),lambda:v*s); show('par %s*%s'%(n,m),lambda:(s*v).base_ring()); show('ent %s*%s'%(n,m),lambda:s*v[_sage_const_1 ])