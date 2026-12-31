import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// scripts/bun-entry.cjs on Windows: the program ends with the process that started it. Its rules, with a stand-in for the
// system's calls (the calls themselves: scripts/test-bun-exe.mjs, on Windows).
const text = readFileSync(join(__dirname, "..", "..", "scripts", "bun-entry.cjs"), "utf8");
const part = text.slice(text.indexOf("const open = "), text.indexOf("if (isMainThread) {"));
const BEGAN = 134113536000000000n;

/** what it does with a system where: the starter is opened or not, began at `time` (null: can't be read), and each look says */
function follow(sys: { opens?: boolean; time?: bigint | null; says?: (number | Error)[]; none?: boolean }, outer = `4321:${BEGAN}`) {
  const did: string[] = [];
  let tick: (() => void) | null = null;
  const k = {
    OpenProcess: (_: number, __: number, pid: number) => (did.push(`open ${pid}`), sys.opens === false ? null : 99),
    GetProcessTimes: (_: number, t: BigUint64Array) => (sys.time === null ? 0 : ((t[0] = sys.time ?? BEGAN), 1)),
    WaitForSingleObject: (h: number) => { assert.equal(h, 99); const s = sys.says!.shift()!; if (s instanceof Error) throw s; return s; },
  };
  const process = { pid: 7, kill: (pid: number, sig: string) => did.push(`end ${pid} ${sig}`), stderr: { write: (s: string) => did.push("said " + s.length) } };
  const make = new Function("process", "system", "setInterval", "clearInterval", part + "\nreturn endWith;");
  make(process, () => { if (sys.none) throw new Error("no kernel32"); return k; }, (f: () => void) => ((tick = f), { unref() {} }), () => { tick = null; })(outer);
  return { did, tick: () => tick?.(), watching: () => tick !== null };
}
const ON = 0x102, OVER = 0, END = "end 7 SIGKILL";

test("the starter there: it goes on, and ends when the starter has", () => {
  const f = follow({ says: [ON, ON, OVER] });
  f.tick();
  assert.deepEqual(f.did, ["open 4321"]);
  f.tick();
  assert.deepEqual(f.did, ["open 4321", END]);
});

test("the starter over already, or its number another process's: it ends at once", () => {
  assert.deepEqual(follow({ opens: false }).did, ["open 4321", END]);
  assert.deepEqual(follow({ time: BEGAN + 1n, says: [ON] }).did, ["open 4321", END]);
  assert.equal(follow({ says: [OVER] }).did.at(-1), END);
});

test("a starter whose time can't be read is no other process: it goes on, and ends with it", () => {
  const f = follow({ time: null, says: [ON, OVER] });
  assert.ok(f.watching() && !f.did.includes(END));
  f.tick();
  assert.equal(f.did.at(-1), END);
});

test("a system that can't be asked: it goes on, and says a failed look once", () => {
  assert.deepEqual(follow({ none: true }).did, []);
  const f = follow({ says: [ON, new Error("no")] });
  f.tick();
  assert.ok(!f.watching() && !f.did.includes(END));
  assert.equal(f.did.filter((d) => d.startsWith("said")).length, 1);
  const g = follow({ says: [0xffffffff] });
  assert.ok(!g.watching() && !g.did.includes(END));
});

test("the program it starts gets this one's number and time, or neither: never what stood in the environment", () => {
  const main = text.slice(text.indexOf("if (isMainThread) {"), text.indexOf("//PARTS"));
  const given = (system: () => unknown) => {
    let env: Record<string, string> = {};
    const process = { pid: 7, platform: "win32", execPath: "sagebrush.exe", argv: ["", ""], env: { SAGEBRUSH_OUTER_PROCESS: "1:2", HOME: "h" }, on() {}, exit() { throw new Error("over"); } };
    const make = new Function("process", "require", "isMainThread", "KEY", "OUTER", "system", "open", "begun", "holdThree", main);
    assert.throws(() => make(process, () => ({ spawnSync: (_: string, __: string[], o: any) => ((env = o.env), { status: 0 }) }), true, "BUN_JSC_useTailCalls", "SAGEBRUSH_OUTER_PROCESS", system, () => 99, () => String(BEGAN), () => []), /over/);
    return env;
  };
  assert.deepEqual(given(() => ({})), { HOME: "h", BUN_JSC_useTailCalls: "0", SAGEBRUSH_OUTER_PROCESS: `7:${BEGAN}` });
  assert.deepEqual(given(() => { throw new Error("no kernel32"); }), { HOME: "h", BUN_JSC_useTailCalls: "0" });
});
