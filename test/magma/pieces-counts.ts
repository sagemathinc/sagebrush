import { spawnSync } from "node:child_process";
import { test, assert, CLI, WALL } from "./_shared";

function session(input: string) {
  const r = spawnSync(process.execPath, [CLI, "--magma"], {
    input: input + "\n", encoding: "utf8", timeout: WALL(60000),
  });
  assert.equal(r.status, 0, r.stderr);
  return r.stdout;
}

test("counting numbers: partition order, empty sum and counts", () => {
  const text = session(`Partitions(0);
Partitions(3);
[ #Partitions(n) eq NumberOfPartitions(n) : n in [1..8] ];
NumberOfPartitions(12);`);
  assert.equal(text, "[\n    []\n]\n[\n    [ 3 ],\n    [ 2, 1 ],\n    [ 1, 1, 1 ]\n]\n" +
    "[ true, true, true, true, true, true, true, true ]\n77\n");
});

test("counting numbers: signed falling factorial and partitions of a set", () => {
  const text = session(`[ StirlingFirst(5,k) : k in [1..6] ];
[ StirlingSecond(5,k) : k in [1..5] ];
&+[ StirlingSecond(8,k) : k in [1..8] ] eq Bell(8);
Bell(7);`);
  assert.equal(text, "[ 24, -50, 35, -10, 1, 0 ]\n[ 1, 15, 25, 10, 1 ]\ntrue\n877\n");
});

test("counting numbers: exact rational sums and Bernoulli recurrence", () => {
  const text = session(`Bernoulli(6);
BernoulliNumber(10);
Bernoulli(13);
1 - 9/2 + &+[ Binomial(9,j)*BernoulliNumber(j) : j in [2..8] ];
HarmonicNumber(6);
HarmonicNumber(73)-HarmonicNumber(72);`);
  assert.equal(text, "1/42\n5/66\n0\n0\n49/20\n1/73\n");
});

test("counting numbers: multinomial coefficients and Catalan recurrence", () => {
  const text = session(`Multinomial(7,[2,0,3,2]);
Multinomial(7,[4,3]) eq Binomial(7,3);
Catalan(7);
102 * Catalan(101) eq 402 * Catalan(100);`);
  assert.equal(text, "210\ntrue\n429\ntrue\n");
});

test("counting numbers: fixed lengths preserve partition order", () => {
  const text = session(`Partitions(6,3);
[ #Partitions(6,k) : k in [0..7] ];
#Partitions(0,0) eq #Partitions(0);`);
  assert.equal(text, "[\n    [ 4, 1, 1 ],\n    [ 3, 2, 1 ],\n    [ 2, 2, 2 ]\n]\n" +
    "[ 0, 1, 3, 3, 2, 1, 1, 0 ]\ntrue\n");
});

test("counting numbers: descents exhaust the permutations", () => {
  const text = session(`[ EulerianNumber(5,k) : k in [-1..5] ];
EulerianNumber(0,0);
&+[ EulerianNumber(22,k) : k in [0..21] ] eq Factorial(22);`);
  assert.equal(text, "[ 0, 1, 26, 66, 26, 1, 0 ]\n1\ntrue\n");
});

test("counting numbers: empty sets and the first Bernoulli coefficients", () => {
  const text = session(`NumberOfPartitions(0) + Bell(0) + Catalan(0);
StirlingFirst(0,0) + StirlingSecond(0,0);
StirlingFirst(7,0) + StirlingSecond(7,0) + StirlingSecond(7,9);
Bernoulli(0) + 2*Bernoulli(1);
BernoulliNumber(0) + 2*BernoulliNumber(1);
BernoulliNumber(-6);`);
  assert.equal(text, "3\n2\n0\n0\n0\n0\n");
});

test("counting numbers: wrong types, invalid totals and unsupported forms are distinguished", () => {
  const text = session(`StirlingFirst(7);
EulerianNumber(7);
BernoulliNumber(8/2);
HarmonicNumber(3/2);
Bell(GF(7)!3);
Partitions([8]);
NumberOfPartitions(7.0);
Multinomial(6,[2,4/1]);
NumberOfPartitions(-5);
Partitions(-4);
StirlingSecond(4,-2);
HarmonicNumber(0);
Multinomial(6,[4,3]);
Multinomial(6,[1,2]);
Multinomial(6,[]);
Multinomial(6,[-1,7]);
Multinomial(7,[7]);`).replace(/\s+/g, " ");
  for (const name of ["StirlingFirst", "EulerianNumber", "BernoulliNumber", "HarmonicNumber",
                      "Bell", "Partitions", "NumberOfPartitions", "Multinomial"]) {
    assert.ok(text.includes("Runtime error in '" + name + "': Bad argument types"), text);
  }
  for (const name of ["NumberOfPartitions", "Partitions", "StirlingSecond"]) {
    assert.ok(text.includes("Runtime error in '" + name + "': Use a nonnegative integer"), text);
  }
  assert.match(text, /Runtime error in 'HarmonicNumber': Use a positive index/);
  for (const reason of ["The counts exceed", "The counts fall short", "Supply a nonempty", "Use nonnegative"]) {
    assert.ok(text.includes("Runtime error in 'Multinomial': " + reason), text);
  }
  assert.match(text, /Runtime error in 'Multinomial': [^:]*not supported yet/);
});
