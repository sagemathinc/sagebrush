// Any host suite with the switch on:  BUN_OPTIONS="--preload=$PWD/host/test/keeper/with-keepers.mjs" KEEPER=<sb-keeper> bun host/test/test-x.mjs
// Every Chats made, in whichever process, has its Claude Code under keepers, in a folder "run" beside its chats', as a
// host has it. What's another by design is taken out, so that what's left to fail is worth a look (WHOLE=1: it's left in):
// a program that's idle as its host stops ends with it (else what a suite sets for the next program isn't read).
// Rows that say what becomes of a turn that runs as its host ends know from KEPT that here it goes on ("on").
// POWER=1: every start of a host is another start of the computer, as after a power cut: no agent and no keeper lives, and
// what's in "run" is an earlier start's (KEPT is "cut"). Then a turn that ran is cut off, as it is without keepers; but a host
// that stops, or updates, still leaves it alone, so that it's only the next one that says so. A suite whose agents outlive
// their hosts starts those with SAME_BOOT=1: they come back in the same start of the computer.
import { spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import fs from "node:fs";
import { dirname } from "node:path";
// (a copy of a host's folder, which suites make to have it as it was at some moment: without the keepers' sockets, which can't
//  be copied. Its agents are the first one's, and the host on the copy knows that)
globalThis.copyOfHost = (a, b, o = {}) => fs.cpSync(a, b, { ...o, filter: (x, y) => { try { if (fs.lstatSync(x).isSocket()) return false; } catch { return false; } return o.filter?.(x, y) ?? true; } });

/** For a suite's rows: what the host starts of Claude Code is left alone as it ends, and goes on ("on"), or is gone by the next
 *  start ("cut"). Undefined: it ends with the host, as ever. */
globalThis.KEPT = process.env.KEEPER ? (process.env.POWER ? "cut" : "on") : undefined;
// (a suite that ends a program itself knows it from onProcess, which a real host is never told of these: it would have the next
//  one end them. So here, and only for a suite's own Chats, never those of a host it starts, what runs is looked for)
globalThis.tellRuns = (root, tell) => {
  const on = new Map(), look = () => {
    const now = new Map();
    for (const d of fs.existsSync(root) ? fs.readdirSync(root) : []) try { if (!fs.existsSync(`${root}/${d}/ended`)) { const p = Number(fs.readFileSync(`${root}/${d}/agent`, "utf8").split(" ")[0]); if (p > 1) now.set(d, p); } } catch {}
    for (const [d, p] of on) if (!now.has(d)) { on.delete(d); tell(p, false); }
    for (const [d, p] of now) if (!on.has(d)) { on.set(d, p); tell(p, true); }
  };
  setInterval(look, 3).unref();
};

/** (none where their folder can't be made, as main.ts has it) */
globalThis.keepersOr = (root, open) => { try { return open(root); } catch (e) { if (fs.existsSync(root)) throw e; } };

const boots = new Map();
globalThis.bootOf = (root) => boots.get(root) ?? "none";
globalThis.powerCut = (root) => {
  boots.set(root, randomBytes(8).toString("hex"));
  for (const d of fs.existsSync(root) ? fs.readdirSync(root) : []) {
    const at = `${root}/${d}/`, first = (f, k) => { try { return Number(fs.readFileSync(at + f, "utf8").split(" ")[k]) || 0; } catch { return 0; } };
    let about; try { about = JSON.parse(fs.readFileSync(`${at}about`, "utf8")); if (fs.existsSync(`${at}ended`) || about.of.ino !== String(fs.statSync(dirname(root), { bigint: true }).ino)) continue; } catch { continue; }
    for (const p of [first("began", 2), first("agent", 0)]) if (p > 1) for (const x of [-p, p]) try { process.kill(x, "SIGKILL"); } catch {}
    spawnSync(process.env.KEEPER, ["end", `SB_KEEPER=${about.mark}`], { timeout: 20_000 });
  }
};

const { KEEPER, WHOLE, SAME_BOOT } = process.env, POWER = !SAME_BOOT && process.env.POWER, src = new URL("../../src/", import.meta.url).pathname;
/** (in chats.ts) where its runs are */
const ROOT = '(/\\/chats$/.test(o.dir) ? o.dir.replace(/chats$/, "run") : `${o.dir}.run`)';
const put = (text, from, to) => { if (!text.includes(from)) throw new Error(`the source isn't as this knows it: ${from}`); return text.replaceAll(from, to); };
if (KEEPER) Bun.plugin({ name: "keepers", setup(b) {
  b.onLoad({ filter: /\/host\/test\/[^/]+\.mjs$/ }, async ({ path }) => ({ contents: (await Bun.file(path).text()).replace(/\bcpSync\(/g, "copyOfHost("), loader: "js" }));
  b.onLoad({ filter: /\/host\/src\/chats\/chats\.ts$/ }, async ({ path }) => {
    const at = "constructor(private o: ChatsOptions) {\n";
    const text = put(await Bun.file(path).text(), at, `${at}${POWER ? `    globalThis.powerCut(${ROOT});\n` : ""}    o = this.o = { ...o, claude: { ...o.claude, keepers: o.claude.keepers ?? globalThis.keepersOr(${ROOT}, (root) => openKeepers({ root, keeper: process.env.KEEPER!, hostVersion: "test", log: o.log })) } };\n    if (/\\/host\\/test\\//.test(Bun.main) && process.argv.length < 3 && o.claude.onProcess) globalThis.tellRuns(${ROOT}, o.claude.onProcess);\n`);
    return { contents: (POWER ? put(put(text, "kept: bootNow()", `kept: globalThis.bootOf(${ROOT.replaceAll("o.dir", "this.o.dir")})`), "last.kept === bootNow()", `last.kept === globalThis.bootOf(${ROOT.replaceAll("o.dir", "this.o.dir")})`).replace("last.kept !== bootNow()", `last.kept !== globalThis.bootOf(${ROOT.replaceAll("o.dir", "this.o.dir")})`) : text).replace(/^import /m, `import { openKeepers } from ${JSON.stringify(`${src}keeper/run.ts`)};\nimport `), loader: "ts" };
  });
  if (POWER) b.onLoad({ filter: /\/host\/src\/keeper\/run\.ts$/ }, async ({ path }) => ({ loader: "ts", contents: put(put(await Bun.file(path).text(), "boot: bootNow()", "boot: globalThis.bootOf(k.root)"), "this.head.boot !== bootNow()", "this.head.boot !== globalThis.bootOf(this.k.root)") }));
  if (!WHOLE) b.onLoad({ filter: /\/host\/src\/agents\/claude\.ts$/ }, async ({ path }) => {
    const text = put(await Bun.file(path).text(), "    for (const all of this.runs.values()) for (const r of all) r.leave();\n", "    for (const me of [...this.all]) if (me.run && !(me.owner && !me.owner.ended)) me.run.kill();\n    for (const all of this.runs.values()) for (const r of all) r.leave();\n");
    return { contents: text, loader: "ts" };
  });
} });
