# Generated from ../test_permgroup_cayley.sage by Sage's preparser (run_cpython.py --regen).
_sage_const_0 = Integer(0); _sage_const_2 = Integer(2); _sage_const_3 = Integer(3); _sage_const_4 = Integer(4); _sage_const_1 = Integer(1); _sage_const_12 = Integer(12); _sage_const_5 = Integer(5)# Sage 10.10's answers: each row names what it covers.
import sys
sys.tracebacklimit = _sage_const_0 

def row(name, evaluate):
    try:
        print(name + ':', evaluate())
    except Exception as error:
        print(name + ':', type(error).__name__)

def as_sets(groups):
    return sorted(sorted(str(g) for g in group) for group in groups)

S2 = SymmetricGroup(_sage_const_2 ); S3 = SymmetricGroup(_sage_const_3 ); S4 = SymmetricGroup(_sage_const_4 ); D4 = DihedralGroup(_sage_const_4 )
def edges(graph): return sorted(str(e) for e in graph.edges(sort=False))
a, b, c, r = S3('(1,2)'), S3('(1,3)'), S3('(2,3)'), S3('(1,2,3)')

row('two-sided S2', lambda: (S2.cayley_graph(side='twosided').size(), S2.cayley_graph(side='twosided').edge_label(S2.one(), S2('(1,2)'))))
row('two-sided S3', lambda: edges(S3.cayley_graph(side='twosided')))
row('two-sided S3, simple', lambda: edges(S3.cayley_graph(side='twosided', simple=True)))
row('two-sided S4', lambda: edges(S4.cayley_graph(side='twosided')))
row('two-sided, a dictionary of generators', lambda: edges(S3.cayley_graph(side='twosided', generators={'z': a, 'y': b, 'x': r})))
row('two-sided, coinciding edges keep the last generator', lambda: edges(S3.cayley_graph(side='twosided', generators=[b, a, c])))
row('two-sided, the same in another order', lambda: edges(S3.cayley_graph(side='twosided', generators=[c, a, b])))
row('two-sided, coinciding sides keep the right one', lambda: edges(KleinFourGroup().cayley_graph(side='twosided', generators=[(_sage_const_1 ,_sage_const_2 ),(_sage_const_3 ,_sage_const_4 )])))
row('two-sided D4', lambda: edges(D4.cayley_graph(side='twosided', generators=[D4('(1,2,3,4)'), D4('(2,4)')])))
row('two-sided A4', lambda: edges(AlternatingGroup(_sage_const_4 ).cayley_graph(side='twosided', generators=[AlternatingGroup(_sage_const_4 )('(1,2,3)'), AlternatingGroup(_sage_const_4 )('(2,3,4)')])))
row('two-sided, the identity as a generator', lambda: S3.cayley_graph(side='twosided', generators=[S3.one()]))
row('two-sided, the identity, simple', lambda: S3.cayley_graph(side='twosided', generators=[S3.one()], simple=True).size())
row('no elements', lambda: S3.cayley_graph(elements=[]).order())
row('one element', lambda: S3.cayley_graph(elements=[S3.one()]).size())
row('two elements', lambda: edges(S3.cayley_graph(elements=[S3.one(), a])))
row('elements of S4', lambda: edges(S4.cayley_graph(elements=[S4('(1,2)'), S4('(1,2,3)'), S4.one(), S4('(2,3)')])))
row('a repeated element', lambda: S4.cayley_graph(elements=[S4('(1,2)'), S4('(1,2)'), S4.one()]).order())
row('all the elements, on the left', lambda: S3.cayley_graph(elements=S3, side='left').size())
row('elements, two-sided', lambda: S3.cayley_graph(side='twosided', elements=[S3.one(), a, r]).size())
row('elements outside the group', lambda: edges(S3.cayley_graph(elements=[S4('(1,4)'), S4('(1,4)(2,3)')])))
row('elements of a large group', lambda: SymmetricGroup(_sage_const_12 ).cayley_graph(elements=[SymmetricGroup(_sage_const_12 ).one(), SymmetricGroup(_sage_const_12 )('(1,2)')]).size())
row('an integer as an element', lambda: S3.cayley_graph(elements=[_sage_const_5 ]))
row('unknown side', lambda: S3.cayley_graph(side='diagonal'))

