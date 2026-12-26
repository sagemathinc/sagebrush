import test from "node:test";
import assert from "node:assert/strict";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

// Which curve the 3D view's demo agent takes a request to be about (web/space/src/demo-agent.ts), with a stand-in for
// the space's tools: a label typed with spaces must not be answered with the current curve, or with the first of its class
// (#15084).
const source = pathToFileURL(join(__dirname, "..", "..", "web", "space", "src", "demo-agent.ts")).href;
// (a real import(): compiled to commonjs, a written one would become require)
const load = new Function("url", "return import(url)") as (url: string) => Promise<any>;

async function ask(...requests: string[]) {
  const { startDemoAgent } = await load(source);
  const ran: string[] = [];
  const tools = {
    addObject: () => "plot1", updateObject() {}, focus() {},
    async run(code: string) {
      ran.push(/EllipticCurve\('(.*?)'\)/.exec(code)![1]);
      return { out: JSON.stringify({ a: ["0", "0", "1", "-1", "0"], N: 37, rank: 1 }), displays: [{}], error: false };
    },
  };
  const agent = startDemoAgent(() => tools);
  for (const r of requests) await agent.send(r);
  return { ran, last: agent.messages.at(-1).text as string };
}

test("a label typed with spaces is that curve, never the current one", async () => {
  for (const [text, curve] of [
    ["plot 11 a 1", "11a1"], ["plot 11 a1", "11a1"], ["plot 11a 1", "11a1"], ["plot 11a 2.", "11a2"],
    ["Please plot  37\ta  1, thanks", "37a1"], ["plot 11\u00a0a\u00a01", "11a1"], ["plot 11 a 1 in 3 dimensions", "11a1"],
    ["draw 11 a 3 with 5 ticks", "11a3"], ["plot 11a 3 please", "11a3"], ["plot 11a 3 in 3 d", "11a3"], ["plot (11a 3)", "11a3"],
    ["plot 11 a 1 and 37a", "11a1"], ["plot 11 a 1, not 389a", "11a1"], ["plot 11 a 1 a 2nd time", "11a1"],
    ["switch to 11 a 2 and plot it", "11a2"], ["plot 11a 2 this time", "11a2"], ["plot 11a 2 plus its rational points", "11a2"],
    ["plot 11a 2 in 3 dimensions", "11a2"], ["plot 11 a 2 now", "11a2"],
    ["plot 11a 2 showing rational points", "11a2"], ["plot 11a 2 including rational points", "11a2"], ["plot 11 a 2 only", "11a2"],
    ["plot 11a 2 twice", "11a2"], ["plot 11a 2 rather than 389a", "11a2"], ["plot 1600 x 1", "1600x1"],
  ]) assert.deepEqual((await ask(text)).ran, [curve], text);
});

test("a number and a lone letter are refused by name, and the curve stays", async () => {
  for (const [text, named] of [["plot 11 a", "11 a"], ["plot 11 a please", "11 a"], ["plot 11 a 1.5", "11 a"], ["plot 11 A 1", "11A1"], ["plot 11.a 1", "11.a"],
    ["plot 11 a, not 389a", "11 a"], ["plot 11 a 2 times", "11 a"], ["switch to 11 a", "11 a"],
    ["plot 11 a only", "11 a"], ["plot 11 a twice", "11 a"], ["plot 11 a rather than 389a", "11 a"], ["plot 11 a nicely", "11 a"],
    ["plot 11a 2 labelling rational points", "11a 2"], ["plot 11a 2 and 3", "11a 2"],
    ["plot 11a 2 quickly", "11a 2"], ["plot 11a 2 nicely with points", "11a 2"], ["plot 11 a 2 quickly", "11 a 2"], ["plot 11a 2 3", "11a 2"]]) {
    const { ran, last } = await ask(text);
    assert.deepEqual(ran, [], text);
    assert.ok(last.includes(`can't resolve ${named}`) && last.includes("Cremona"), `${text}: ${last}`);
  }
  assert.deepEqual((await ask("plot 37a", "plot 11 a", "plot that curve")).ran, ["37a", "37a"]);
  assert.deepEqual((await ask("plot 37a", "plot 11 a, not 389a", "plot that curve")).ran, ["37a", "37a"]);
  // (out of the demo's table, but named: never the current curve)
  assert.deepEqual((await ask("plot 1600 x1", "plot 1728 ba1")).ran, ["1600x1", "1728ba1"]);
});

test("requests that name a curve as before, or none, are read as before", async () => {
  for (const [text, curve] of [
    ["plot 11a", "11a"], ["plot 37b2", "37b2"], ["draw the curve 11a, 2 colors", "11a"], ["plot 11a 2 times", "11a"], ["plot 11a in 3 d", "11a"],
    ["Please draw a plot of the elliptic curve 389a", "389a"], ["plot that curve", "389a"], ["draw it in 3 d", "389a"], ["show 5 points", "389a"],
    ["draw the curve in 3D", "389a"], ["plot it 2 times", "389a"],
    ["plot 11a 5 points", "11a"], ["draw 11a 5 rational points", "11a"], ["plot 11a, 5 points", "11a"], ["plot 11a and 37a 1", "11a"],
    ["draw it 5 a second time", "389a"], ["show the curve 2 x bigger", "389a"], ["draw a 5 x 5 plot", "389a"], ["show the curve in 4 d", "389a"],
    ["plot 11a 2 more rational points", "11a"], ["show 11a 3 complex points", "11a"], ["show 11a 3 d surface", "11a"], ["plot 11a 2 x bigger", "11a"],
    ["show 11a 2 or 3 points", "11a"], ["show 11a 2 to 5 rational points", "11a"], ["show 11a 2 very large points", "11a"],
    ["draw a 20 x20 plot", "389a"], ["draw a 20 x 20 plot", "389a"], ["draw a 1920 x 1080 picture", "389a"], ["draw it with primes up to 50 a nicer way", "389a"],
    ["plot it modulo the primes below 50 a second time", "389a"], ["plot it at prime 11 a second time", "389a"], ["plot it at 11 a 2nd time", "389a"],
    ["plot it modulo 11 a second time", "389a"], ["reduce it mod 5 a second time", "389a"], ["plot it at the primes up to 50 a bit larger", "389a"],
  ]) {
    const { ran } = await ask(text);
    assert.ok(ran.length > 0 && ran.every((c) => c === curve), `${text}: ${ran}`);
  }
});
