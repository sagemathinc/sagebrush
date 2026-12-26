#!/usr/bin/env node
// The preview's grids and pgfmath values against TeX Live's, recorded in sets/*.json (see README.md).
//
//   node bench/latex/sweeps/sweep.mjs ENGINE [--sets a,b]            each set's values from ENGINE (a folder holding
//                                                                   tikz.mjs, such as web/latex/engine), as JSON
//   node bench/latex/sweeps/sweep.mjs --base ENGINE --head ENGINE [--also ENGINE ...] [--sets a,b]
//                                                                   the gate: per set, how many agree with TeX Live
//                                                                   for each engine, and the cases the base gets
//                                                                   right and the head gets wrong; exit 1 if any
import { readdirSync, readFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const SETS = join(dirname(fileURLToPath(import.meta.url)), "sets");

export function loadSets(only) {
  const names = readdirSync(SETS).filter((f) => f.endsWith(".json")).map((f) => f.slice(0, -5)).sort();
  for (const n of only ?? []) if (!names.includes(n)) throw new Error(`no set ${n}: the sets are ${names.join(", ")}`);
  return names.filter((n) => !only || only.includes(n)).map((name) => ({ name, ...JSON.parse(readFileSync(join(SETS, name + ".json"), "utf8")) }));
}

// (a decimal as TeX reads it into scaled points: its fraction to the nearest 2^-16, from up to 17 digits; \the of a
//  dimension, as pgfmath prints its result, reads back to the same sp)
export function texSp(text) {
  let t = String(text).trim();
  const neg = t.startsWith("-");
  if (neg) t = t.slice(1);
  const [ip, fp = ""] = t.split(".");
  let a = 0;
  for (const d of fp.slice(0, 17).split("").reverse()) a = Math.trunc((a + Number(d) * 131072) / 10);
  const v = Number(ip || "0") * 65536 + Math.trunc((a + 1) / 2);
  return neg ? -v : v;
}

// One engine's result for each case of a set: a grid's line count, or a value in sp; "ERR" when it refuses
export async function run(engine, set) {
  const mod = await import(pathToFileURL(join(resolve(engine), "tikz.mjs")).href);
  if (set.kind === "grid") {
    const opts = () => ({ problem() {}, colors: {}, idn: 0 });
    return set.cases.map((c) => {
      try {
        const svg = mod.renderTikz(c, {}, opts());
        return [...svg.matchAll(/<path d="([^"]*)"/g)].reduce((n, m) => n + (m[1].match(/L/g) || []).length, 0);
      } catch { return "ERR"; }
    });
  }
  return set.cases.map((c) => { try { return Math.round(mod.evalMath(c).v * 65536); } catch { return "ERR"; } });
}

// TeX Live's result, in the same form as run's
export const texOf = (set) => (set.kind === "grid" ? set.tex : set.tex.map(texSp));

// Whether a result is TeX Live's, as the set compares: line counts and sp exactly; "floor-ceil", the floor and the
// ceiling of the value (a lossy division's last digit aside)
export function agrees(set, got, tex) {
  if (got === "ERR") return false;
  if (set.compare !== "floor-ceil") return got === tex;
  return Math.floor(got / 65536) === Math.floor(tex / 65536) && Math.ceil(got / 65536) === Math.ceil(tex / 65536);
}

async function main(argv) {
  const opt = (k) => (argv.includes(k) ? argv[argv.indexOf(k) + 1] : undefined);
  const only = opt("--sets")?.split(",");
  const sets = loadSets(only);
  const base = opt("--base"), head = opt("--head");
  if (!base && !head) {
    const engine = argv.find((a, i) => !a.startsWith("--") && argv[i - 1] !== "--sets");
    if (!engine) { console.error("usage: sweep.mjs ENGINE | --base ENGINE --head ENGINE [--also ENGINE] [--sets a,b]"); return 2; }
    const out = {};
    for (const s of sets) out[s.name] = await run(engine, s);
    console.log(JSON.stringify(out));
    return 0;
  }
  if (!base || !head) { console.error("the gate needs both --base and --head"); return 2; }
  const also = argv.flatMap((a, i) => (argv[i - 1] === "--also" ? [a] : []));
  const engines = [["base", base], ["head", head], ...also.map((e, i) => [`also${i + 1}`, e])];
  let total = 0;
  for (const s of sets) {
    const tex = texOf(s);
    const got = {};
    for (const [k, e] of engines) got[k] = await run(e, s);
    const ok = (k) => got[k].filter((g, i) => agrees(s, g, tex[i])).length;
    const lost = s.cases.flatMap((c, i) => (agrees(s, got.base[i], tex[i]) && !agrees(s, got.head[i], tex[i]) ? [[c, tex[i], got.base[i], got.head[i]]] : []));
    total += lost.length;
    console.log(`${s.name}: ${s.cases.length}; agree with TeX Live: ${engines.map(([k]) => `${k} ${ok(k)}`).join(", ")}; base right, head wrong: ${lost.length}`);
    for (const [c, t, b, h] of lost.slice(0, 5)) console.log(`    ${c}    TeX Live ${t}, base ${b}, head ${h}`);
  }
  console.log(`base right, head wrong: ${total}`);
  return total ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) process.exit(await main(process.argv.slice(2)));
