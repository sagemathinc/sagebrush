// With the switch off nothing is another: the same scenes on the host's source before keepers and on this one, and all that
// is written (each chat's folder, whole), every byte given to the agent's program, its arguments and its environment are the
// same but for times, ids and numbers of processes.
//   bun host/test/keeper/off-same.mjs <the other tree>     (its host/test/keeper is this one's, copied)
import { mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { nap, until } from "./host-kit.mjs";

const here = new URL("../../..", import.meta.url).pathname, other = process.argv[2];
let bad = 0;
const ok = (c, what, x) => { if (!c) bad++; console.log(`${c ? "ok  " : "FAIL"} ${what}${!c && x !== undefined ? `  ${JSON.stringify(x)?.slice(0, 1500)}` : ""}`); };
/** Every id, time and number of a process by what it is, in the order they come. */
const plain = (home, chat) => { const names = new Map(); return (s) => s.replaceAll(home, "HOME").replaceAll(home.replace(/[^A-Za-z0-9]/g, "-"), "HOME").replaceAll(chat, "CHAT").replace(/req-\d+/g, "req").replace(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}|\bt[0-9a-z]{14}\b|msg\d+|\b1[78]\d{11}\b|"(?:duration_ms|at|t|size|updated|created)":[\d.]+|"(?:mark|sum|boot|in|f)":(?:"[^"]*"|\{[^}]*\})|token[^",]*|127\.0\.0\.1:\d+|\b\d{4}-\d\d-\d\dT[\d:.]+Z/g, (x) => { if (/^"|^1[78]\d{11}$|^\d{4}-|^token|^127/.test(x)) return "#"; if (!names.has(x)) names.set(x, `id${names.size}`); return names.get(x); }); };
const files = (d) => readdirSync(d).sort().flatMap((n) => { const p = join(d, n); return statSync(p).isDirectory() ? files(p) : [p]; });

async function life(tree) {
  const home = mkdtempSync(join(tmpdir(), "sbko-")), { world } = await import(join(tree, "host/test/keeper/host-kit.mjs"));
  const w = world(home, "h", "", { STUB_WHOLE: `${home}/w` });
  await w.up();
  const chat = await w.do("create", { mode: "default" }), page = () => w.do("page", { chat });
  const over = (n) => until(async () => { const p = await page(); return !p.running && p.events.filter((e) => e.params.event?.type === "turn_finished").length >= n; });
  await w.do("send", { chat, id: "m1", text: "both gate-x touch made-it" });
  await until(async () => (await page()).asks.length === 1); await nap(500);
  await w.do("send", { chat, id: "m2", text: "and this too", steer: true });
  await w.do("allow", { chat, id: (await page()).asks[0].id, r: "once" }); await nap(100);
  writeFileSync(join(home, "gate-x"), "");
  await over(1);
  for (const [n, text] of ["tool a-file", "think twice", "limit", "fail now", "exits 7", "sub task", "hello"].entries()) { await w.do("send", { chat, id: `n${n}`, text }); await over(n + 2); await nap(50); }
  await w.do("send", { chat, id: "s1", text: "slower one" }); await nap(1200); await w.do("stop", { chat }); await over(9);
  // (stopped in the middle of a turn, and started again)
  await w.do("send", { chat, id: "s2", text: "slower two" }); await nap(600); await w.leave(); await w.up(); await over(10);
  await w.do("send", { chat, id: "s3", text: "slower three" }); await nap(600); await w.kill(); await w.up(); await nap(500);
  await w.leave();
  const p = plain(home, chat), out = { argv: "", env: "", stdin: "" };
  for (const k of ["argv", "env", "stdin"]) out[k] = p(readFileSync(join(home, `w.${k}`), "utf8")).replaceAll(tree, "TREE/");
  const chats = p(files(join(w.dir, "chats")).map((f) => `== ${f.slice(w.dir.length).replace(/[a-z2-7]{16}/, "CHAT")}\n${readFileSync(f, "utf8")}`).join("\n"));
  const dirs = readdirSync(w.dir).sort().join(" ");
  rmSync(home, { recursive: true, force: true });
  return { ...out, chats, dirs };
}
const a = await life(other), b = await life(here), c = await life(here);
for (const k of Object.keys(b)) {
  const A = a[k].split("\n"), B = b[k].split("\n"), C = c[k].split("\n"), i = B.findIndex((x, n) => x !== A[n]), j = B.findIndex((x, n) => x !== C[n]);
  if (process.env.SHOW) console.log(k, B.length, "lines", b[k].length, "bytes");
  ok(A.length === B.length && i < 0, `${k}: the same as before (${B.length} lines)`, { line: i, was: A[i]?.slice(0, 500), is: B[i]?.slice(0, 500), twiceNow: j });
}
process.exit(bad ? 1 : 0);
