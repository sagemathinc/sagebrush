// Independent arithmetic: this checker never invokes the target's multiplication.
import assert from "node:assert/strict";
type Q = [bigint, bigint];
type M = { shape: number[]; entries: string[] };
const gcd = (a: bigint, b: bigint): bigint => b === 0n ? (a < 0n ? -a : a) : gcd(b, a % b);
function q(n: bigint, d = 1n): Q {
  assert.notEqual(d, 0n);
  if (d < 0n) { n = -n; d = -d; }
  const g = gcd(n, d); return [n / g, d / g];
}
function parse(s: string): Q {
  assert.match(s, /^-?\d+(?:\/\d+)?$/, "exact scalar syntax");
  const [n, d] = s.split("/"); return q(BigInt(n), d === undefined ? 1n : BigInt(d));
}
const plus = (a: Q, b: Q) => q(a[0]*b[1] + b[0]*a[1], a[1]*b[1]);
const times = (a: Q, b: Q) => q(a[0]*b[0], a[1]*b[1]);
function equal(a: Q, b: Q, p: bigint): boolean {
  const cross = a[0]*b[1] - b[0]*a[1];
  if (p === 0n) return cross === 0n;
  assert.notEqual(a[1] % p, 0n); assert.notEqual(b[1] % p, 0n);
  return cross % p === 0n;
}
function checkProduct(a: M, b: M, rhs: M, p: bigint): void {
  const [m, k] = a.shape, [k2, n] = b.shape;
  for (const v of [...a.shape, ...b.shape, ...rhs.shape]) assert.ok(Number.isSafeInteger(v) && v >= 0);
  assert.equal(k, k2); assert.deepEqual(rhs.shape, [m,n]);
  assert.equal(a.entries.length,m*k); assert.equal(b.entries.length,k*n); assert.equal(rhs.entries.length,m*n);
  const av = a.entries.map(parse), bv = b.entries.map(parse), rv = rhs.entries.map(parse);
  for (let i=0;i<m;i++) for (let j=0;j<n;j++) {
    let sum: Q = [0n,1n];
    for (let t=0;t<k;t++) sum = plus(sum,times(av[i*k+t],bv[t*n+j]));
    assert.ok(equal(sum,rv[i*n+j],p), `independent solve equation failed at (${i},${j})`);
  }
}
export function canonicalSolves(c: any, observation: any): any {
  const out = JSON.parse(JSON.stringify(observation));
  if (!out.value || !["solve","inconsistent"].includes(c.operation)) return out;
  const [m,n] = c.shape;
  const a: M = {shape: [m,n], entries: c.entries.map(String)};
  let rhs: Record<string,M>;
  if (c.operation === "solve") rhs = c.solve_rhs;
  else {
    const v = c.rhs.map(String);
    rhs = {right_vector:{shape:[m,1],entries:v},left_vector:{shape:[1,m],entries:v},
      right_matrix:{shape:[m,2],entries:v.flatMap((x:string)=>[x,"0"])},
      left_matrix:{shape:[2,m],entries:[...v,...v.map(()=>"0")]}};
  }
  const at: M = {shape:[n,m],entries:Array.from({length:m*n},(_,i)=>a.entries[(i%m)*n+Math.floor(i/m)])};
  const p = c.ring.startsWith("GF(") ? BigInt(c.ring.slice(3,-1)) : 0n;
  for (const name of ["right_vector","left_vector","right_matrix","left_matrix"]) {
    const value = out.value[name]?.value;
    if (!value) continue;
    const left = name.startsWith("left");
    const matrix = name.endsWith("matrix");
    const coefficient = left && c.operation === "inconsistent" ? at : a;
    const shape = matrix ? value.shape : left ? [1,value.length] : [value.length,1];
    assert.equal(shape.length,2); assert.ok(Array.isArray(value.entries));
    const x: M = {shape, entries:value.entries};
    if (left) checkProduct(x,coefficient,rhs[name],p);
    else checkProduct(coefficient,x,rhs[name],p);
    delete value.entries; value.equation = true;
  }
  return out;
}
