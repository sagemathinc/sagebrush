"""Generate only exact matrix inputs; record.py obtains all goldens from Sage."""
import pathlib,json
p=pathlib.Path(__file__).parent;cases=[]
rings=[('zz','ZZ'),('qq','QQ'),('f2','GF(2)'),('f5','GF(5)'),('f7','GF(7)')]
empty=[(0,0),(0,1),(0,3),(1,0),(3,0)]
kernels=[(0,3,[]),(3,0,[]),(2,3,[1,2,3,2,4,6]),(2,3,[1,0,2,0,1,3]),(3,2,[1,2,2,4,3,6]),(3,2,[1,0,0,1,1,1]),(3,3,[1,2,0,0,1,1,1,3,1])]
solves=[(0,0,[]),(0,3,[]),(3,0,[]),(1,1,[2]),(2,3,[1,0,2,0,1,3]),(3,2,[1,0,0,1,1,1]),(2,2,[1,2,2,4]),(3,3,[1,1,0,0,1,1,0,0,1]),(1,3,[2,1,3]),(3,1,[2,1,3])]
# Each inconsistent right-hand side is paired with its transposed left solve.
bad=[(2,2,[1,0,0,0],[0,1]),(2,1,[0,0],[1,0]),(3,0,[],[1,0,0]),(3,2,[1,0,0,1,0,0],[0,0,1]),(1,0,[],[1]),(2,3,[1,0,0,0,0,0],[0,1]),(1,1,[0],[1]),(3,1,[1,0,0],[0,1,0])]
for label,ring in rings:
 for i,(m,n) in enumerate(empty):cases.append({'id':f'S002-empty-{label}-{m}x{n}','family':'empty-ambient','ring':ring,'shape':[m,n],'entries':[],'operation':'empty'})
 for i,(m,n,a) in enumerate(kernels):cases.append({'id':f'S002-kernel-{label}-{i}','family':'kernel-bases','ring':ring,'shape':[m,n],'entries':a,'operation':'kernels'})
 for i,(m,n,a) in enumerate(solves):cases.append({'id':f'S002-solve-{label}-{i}','family':'consistent-solves','ring':ring,'shape':[m,n],'entries':a,'operation':'solve'})
 for i,(m,n,a,b) in enumerate(bad):cases.append({'id':f'S002-inconsistent-{label}-{i}','family':'inconsistent-solves','ring':ring,'shape':[m,n],'entries':a,'rhs':b,'operation':'inconsistent'})
def check(cases):
 # Not an assert: python -O strips those, and the generator must refuse before writing either way.
 if len(cases)!=150:raise SystemExit(f'generate.py: expected 150 cases, got {len(cases)}')
 seen=set();dups=sorted({c['id'] for c in cases if c['id'] in seen or seen.add(c['id'])})
 if dups:raise SystemExit('generate.py: duplicate case IDs: '+', '.join(dups))
if __name__=='__main__':
 check(cases);(p/'cases.json').write_text(json.dumps(cases,indent=2)+'\n');print(len(cases))
