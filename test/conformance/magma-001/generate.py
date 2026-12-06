"""Generate inputs only. Expected outputs are recorded by record.py from Magma."""
import json,pathlib,random
p=pathlib.Path(__file__).parent
cases=[]
def add(id,family,source):cases.append(dict(id=id,family=family,source=source))
for label,B in [('zz','Integers()'),('qq','Rationals()'),('f5','GF(5)'),('f9','GF(3,2)')]:
 for c in [0,1,-1,2,7]:
  for argname,arg in [('zero','R!0'),('one','R!1'),('generator','x'),('quadratic','x^2+x+1'),('integer','3')]:
   src=f'R<x> := PolynomialRing({B});\nf := R!({c}); v := Evaluate(f, {arg});\nif Type(v) eq RngUPolElt then print Type(v), Parent(v) eq R, v; else print Type(v), v; end if;'
   add(f'M001-eval-{label}-c{c}-{argname}','constant-evaluation',src)
# Prime-field coefficients make the invariant outputs independent of display names.
for p0,d in [(2,2),(2,3),(2,4),(3,2),(3,3),(5,2)]:
 for j in range(10):
  src=f'F<a> := GF({p0},{d});\nu := a^{j}+F!({j%p0});\nprint Trace(u), Norm(u), Coefficients(MinimalPolynomial(u)), Coefficients(CharacteristicPolynomial(u));'
  add(f'M001-ff-p{p0}-d{d}-e{j}','finite-field-invariants',src)
rng=random.Random(113701)
for label,B in [('zz','Integers()'),('qq','Rationals()'),('f5','GF(5)'),('f9','GF(3,2)')]:
 for j in range(6):
  c=rng.randint(-7,7);e=j+1
  src=f'R<x> := PolynomialRing({B});\nf := (x-1)^{e}*(x^2+({c})*x+1); g := {'(x-1)*(x+2)' if j%2==0 else 'x^2+x+2'};\nprint Coefficients(GCD(f,g));\nprint Coefficients(Derivative(f, {j}));\nprint Resultant(f,g);\nprint Discriminant(f);'
  add(f'M001-poly-{label}-deriv{j}','repeated-factor-polynomials',src)
assert len(cases)==184 and len({c['id'] for c in cases})==184
(p/'cases.json').write_text(json.dumps(cases,indent=2)+'\n')
print(len(cases))
