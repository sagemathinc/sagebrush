// The one-file program's kept engine on a real Windows (src/runtime/native-load.ts loadKept).
//   node scripts/windows-kept.mjs PROGRAM      LOCALAPPDATA: a folder of its own, where PROGRAM has started once
import { spawn, spawnSync } from "node:child_process";
import { cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync, symlinkSync, unlinkSync, utimesSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loader, peLibraries } from "./native-addon-check.mjs";

const self = fileURLToPath(import.meta.url);
if (process.argv[2] === "--start") {
  // (a start under Node: FILE, and bytes after its end, which make it another version)
  const [, , , file, more, times, top] = process.argv, { loadCarriedAddon } = await loader();
  for (let i = 0; i < +times; i++) {
    const text = +times > 1 ? String((+more + i) % 3) : more, bytes = Buffer.concat([readFileSync(file), Buffer.from(text)]);
    const r = loadCarriedAddon({ "win32-x64": { sha256: createHash("sha256").update(bytes).digest("hex") } }, () => bytes);
    if (!r.ok || typeof r.addon.engineCall !== "function") { console.log(`start ${i}: ${r.why}`); process.exit(1); }
    const day = Date.now() / 1000 - 90000;
    if (top) for (const n of readdirSync(top)) for (const f of [join(top, n, "sagebrush.node"), join(top, n)]) try { utimesSync(f, day, day); } catch {}
  }
  console.log("native");
  process.exit(0);
}
const exe = process.argv[2], all = join(process.env.LOCALAPPDATA, "sagebrush", "native"), made = mkdtempSync(join(tmpdir(), "kept-"));
let bad = 0;
const row = (name, ok, got) => { if (!ok) bad++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${ok ? "" : `: ${JSON.stringify(got)}`}`); };
// (what one said, and how it ended when that wasn't 0)
const said = (text, code) => text.trim().slice(-600) + (code === 0 ? "" : ` (exit ${code})`);
const program = () => { const r = spawnSync(exe, ["-c", "import sagebrush; print(sagebrush.engine_info())"], { encoding: "utf8", timeout: 60000 }); return said(r.stdout + r.stderr, r.status); };
const node = (...a) => { const r = spawnSync(process.execPath, ["--no-warnings", self, "--start", ...a], { encoding: "utf8", timeout: 60000 }); return said(r.stdout + r.stderr, r.status); };
const native = (s) => /'backend': 'native'/.test(s) && !s.includes("(exit ");

const first = program(), [name] = readdirSync(all), engine = join(made, "engine.node");
row("one folder, after all the starts so far", native(first) && readdirSync(all).length === 1 && readdirSync(join(all, name)).join() === "sagebrush.node", [first, readdirSync(all)]);
cpSync(join(all, name, "sagebrush.node"), engine);
// other files in the folder, and a control
const others = peLibraries(readFileSync(engine)).map((l) => l.toLowerCase()).filter((l) => !/^(kernel32|ntdll|api-ms-)/.test(l));
const add = (d) => others.forEach((l) => writeFileSync(join(d, l), "other"));
const taken = others.filter((l) => {
  const d = mkdtempSync(join(made, "one-"));
  cpSync(engine, join(d, "sagebrush.node"));
  writeFileSync(join(d, l), "other");
  return spawnSync(process.execPath, ["-e", "const m = { exports: {} }; process.dlopen(m, process.argv[1])", join(d, "sagebrush.node")], { encoding: "utf8" }).status !== 0;
});
row(`control: ${taken.length} of ${others.length}`, taken.length > 0, "");
add(join(all, name));
const second = program(), third = program(), now = readdirSync(all);
row("the program: a folder with other files in it isn't used, and one beside it does for all the next starts", native(second) && native(third) && now.length === 2 && now.includes(name), [second, third, now]);
row("nothing in it is deleted", others.every((l) => existsSync(join(all, name, l))), readdirSync(join(all, name)).length);
row("Node: a first start", node(engine, "x", "1") === "native", "");
const other = createHash("sha256").update(Buffer.concat([readFileSync(engine), Buffer.from("x")])).digest("hex");
add(join(all, other));
const n1 = node(engine, "x", "1");
row("Node: a folder with other files in it isn't used", n1 === "native" && readdirSync(all).filter((n) => n.startsWith(other)).length === 2, [n1, readdirSync(all)]);
// a link in place of the folder, and of the folder above
const away = join(made, "away");
rmSync(all, { recursive: true, force: true });
mkdirSync(away);
mkdirSync(all, { recursive: true });
symlinkSync(away, join(all, name), "junction");
const j = program();
row("the program: a link in place of the folder isn't used", native(j) && readdirSync(away).length === 0 && lstatSync(join(all, name)).isSymbolicLink(), [j, readdirSync(away), readdirSync(all)]);
const own = join(process.env.LOCALAPPDATA, "sagebrush");
renameSync(own, own + "-was");
symlinkSync(away, own, "junction");
const k = program();
row("the program: a link in place of the folder above: it says so, and has no engine", !native(k) && /is not a folder/.test(k) && readdirSync(away).length === 0, [k, readdirSync(away)]);
unlinkSync(own);
renameSync(own + "-was", own);
// eight processes, three versions, each other's files made old all the while
const ends = await Promise.all(Array.from({ length: 8 }, (_, i) => new Promise((ok) => {
  const c = spawn(process.execPath, ["--no-warnings", self, "--start", engine, String(i), "8", all]);
  let text = "";
  for (const s of [c.stdout, c.stderr]) s.on("data", (d) => (text += d));
  c.on("close", (code) => ok(said(text, code)));
})));
row("eight processes with three versions at once", ends.every((e) => e === "native"), ends);
console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exitCode = bad ? 1 : 0;
