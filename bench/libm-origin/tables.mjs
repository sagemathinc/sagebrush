// Compares every number in our tables with the published files, by its bits.
//   node tables.mjs WORK      (run.mjs calls it: WORK/tables.txt is the output of tables.c)
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { load, ROOT } from "./runtime.mjs";

const work = process.argv[2];
const published = {};
for (const line of readFileSync(join(work, "tables.txt"), "utf8").trim().split("\n")) {
  const [name, ...words] = line.split(" ");
  published[name] = words;
}
const all = (...names) => names.flatMap((n) => published[n]);
const column = (j) => published["pow_log_data.tab"].filter((_, i) => i % 4 === j); // invc, (unused), logc, logctail

const word = new BigUint64Array(1), double = new Float64Array(word.buffer);
const hex = (n) => n.toString(16).padStart(16, "0");
const bits = (numbers) => Array.from(numbers, (x) => ((double[0] = x), hex(word[0])));
const halves = (u) => Array.from({ length: u.length / 2 }, (_, i) => hex((BigInt(u[2 * i]) << 32n) | BigInt(u[2 * i + 1])));

let wrong = 0, numbers = 0;
function same(name, ours, theirs) {
  let differ = 0;
  for (let i = 0; i < Math.max(ours.length, theirs.length); i++) if (ours[i] !== theirs[i]) differ++;
  numbers += theirs.length;
  wrong += differ;
  console.log(`  ${differ ? "WRONG" : "ok   "} ${name}: ${theirs.length} numbers${differ ? `, ${differ} differ` : ""}`);
}

// constants that libm.ts does not export are read from its text
const text = readFileSync(new URL("src/runtime/libm.ts", ROOT), "utf8");
function constant(name, pattern = "[^,;]+") {
  const m = new RegExp(`\\b${name} = (?:new (?:Uint32|Float64)Array\\()?(${pattern})`).exec(text);
  if (!m) throw new Error(`${name} not found in src/runtime/libm.ts`);
  return new Function("fround", `return ${m[1]}`)(Math.fround);
}
const LIST = "\\[[\\s\\S]*?\\](?=[).;])";
const E = await load("exp_data"), L = await load("log_data"), P = await load("pow_data");
console.log("src/runtime");
same("exp table", halves(E.EXP_TAB), all("exp_data.tab"));
same("exp polynomial", bits(E.EXP_POLY), all("exp_data.poly"));
same("exp and exp2 constants", bits(["INVLN2N", "NEGLN2HIN", "NEGLN2LON", "SHIFT", "EXP2_SHIFT"].map((n) => constant(n))),
  all("exp_data.invln2N", "exp_data.negln2hiN", "exp_data.negln2loN", "exp_data.shift", "exp_data.exp2_shift"));
same("exp2 polynomial", bits(constant("EXP2_POLY", LIST)), all("exp_data.exp2_poly"));
same("log constants", bits([L.LN2HI, L.LN2LO]), all("log_data.ln2hi", "log_data.ln2lo"));
same("log polynomials", bits([...L.POLY, ...L.POLY1]), all("log_data.poly", "log_data.poly1"));
same("log tables", bits([...L.TAB, ...L.TAB2]), all("log_data.tab", "log_data.tab2"));
same("pow constants", bits([P.POW_LN2HI, P.POW_LN2LO]), all("pow_log_data.ln2hi", "pow_log_data.ln2lo"));
same("pow polynomial", bits(P.POW_A), all("pow_log_data.poly"));
same("pow table", bits([...P.POW_INVC, ...P.POW_LOGC, ...P.POW_LOGCTAIL]), [...column(0), ...column(2), ...column(3)]);
same("powf table", bits(constant("POWF_TAB", LIST)), all("powf_log2_data.tab"));
same("powf polynomial", bits(constant("PA4\\]", LIST)), all("powf_log2_data.poly"));
same("powf's and expf's exp2 table", halves(constant("EXP2F_TAB", LIST)), all("exp2f_data.tab"));
same("powf's and expf's exp2 polynomial and shift", bits([...constant("EC2\\]", LIST), constant("EXP2F_SHIFT")]),
  all("exp2f_data.poly", "exp2f_data.shift_scaled"));

const single = (x) => new Uint32Array(Float32Array.of(x).buffer)[0].toString(16);
const lp = [1, 2, 3, 4, 5, 6, 7].map((i) => "Lp" + i);
const ours = [...constant("LPF", LIST), constant("LN2_HIF", "fround\\([^)]*\\)"), constant("LN2_LOF", "fround\\([^)]*\\)")];
for (const file of ["netbsd", "openbsd", "newlib"]) {
  const source = readFileSync(join(work, "bsd", file + ".c"), "utf8");
  const value = (n) => Number(new RegExp(`${n}\\s*=\\s*([\\d.e+-]+)`).exec(source)[1]);
  same(`log1pf constants (${file})`, ours.map(single), [...lp, "ln2_hi", "ln2_lo"].map(value).map(single));
}

console.log("engine/glibm");
const rust = readFileSync(new URL("engine/glibm/src/tables.rs", ROOT), "utf8");
function table(name) {
  const m = new RegExp(`\\b${name}: \\[(u32|u64); \\d+\\] = \\[([^\\]]+)\\]`).exec(rust);
  if (!m) throw new Error(`${name} not found in engine/glibm/src/tables.rs`);
  const v = m[2].split(",").map((s) => s.trim().replaceAll("_", "")).filter(Boolean);
  return m[1] === "u64" ? v.map((s) => hex(BigInt(s))) : halves(v);
}
same("exp table", table("EXP_TAB"), all("exp_data.tab"));
same("exp polynomial", table("EXP_POLY"), all("exp_data.poly"));
same("log constants", table("LOG_LN2"), all("log_data.ln2hi", "log_data.ln2lo"));
same("log polynomials", [...table("LOG_POLY"), ...table("LOG_POLY1")], all("log_data.poly", "log_data.poly1"));
same("log table", table("LOG_TAB"), all("log_data.tab"));
same("pow constants", table("POW_LN2"), all("pow_log_data.ln2hi", "pow_log_data.ln2lo"));
same("pow polynomial", table("POW_A"), all("pow_log_data.poly"));
same("pow table", [...table("POW_INVC"), ...table("POW_LOGC"), ...table("POW_LOGCTAIL")], [...column(0), ...column(2), ...column(3)]);
console.log(`${numbers} numbers compared, ${wrong} differ`);
process.exitCode = wrong ? 1 : 0;
