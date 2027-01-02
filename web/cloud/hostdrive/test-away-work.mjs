// Putting a folder away with the real parts of this computer (host/src/drive/away-work.ts, away-site.ts, saver.ts): each step a process of its
// own, against the real store on a folder and a stand-in for the site that takes only what this computer signed. Made-up folders; nothing
// moves or removes the folder.
//   bun web/cloud/hostdrive/test-away-work.mjs
// ci: checks.1 order=61 runner=bun
import { execFileSync } from "node:child_process";
import { Database } from "bun:sqlite";
import { createHash, createPublicKey, generateKeyPairSync, randomBytes, sign, verify } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, truncateSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../../host/test/kit.mjs";
import { storeList } from "../../../host/src/drive/away-store.ts";
import { awayDeps, openAway } from "../../../host/src/drive/away-work.ts";
import { awayHost } from "../../../host/src/drive/away-run.ts";
import { Drive } from "../../../host/src/drive/drive.ts";
import { openedProof } from "../../../host/src/drive/opened-proof.ts";
import { restore } from "../../../host/src/drive/restore.ts";
import { awaySite } from "../../../host/src/drive/away-site.ts";
import { folderYesList, foldersYesText } from "../../../host/src/link/vouch.ts";
import { accountOf } from "../../../host/src/sessions.ts";
import { provedText } from "../../../host/src/drive/signed-proof.ts";
import { workshop } from "./drive-kit.mjs";

const { ok, done } = check("away-work");
const root = mkdtempSync(join(tmpdir(), "sbwork-")), { core, store, volumeStore } = await workshop(root);
const until = async (f, ms = 30_000) => { for (const t = Date.now(); Date.now() - t < ms; await Bun.sleep(20)) if (await f()) return true; return false; };
const sha = (b) => createHash("sha256").update(b).digest("hex"), b64u = (b) => Buffer.from(b).toString("base64url"), KEYS = generateKeyPairSync("ed25519"), MINE = generateKeyPairSync("ed25519"), BROWSER = generateKeyPairSync("ed25519"), HOST = "abcdefghijklmnopqrstuvwxyz";
const me = { pub: MINE.publicKey.export({ format: "jwk" }).x, sign: (t) => b64u(sign(null, Buffer.from(t), MINE.privateKey)) };

/** The site: `volumes` by grant, the holds, and what it answers next in place of its own (`say`) */
const CHAIN = { seq: 4, head: "c".repeat(43) };
const site = { volumes: new Map(), holds: new Map(), challenges: new Set(), row: { epoch: 3, sum: "ab".repeat(32) }, copied: true, say: null, asked: [], bad: [] };
const spki = (pub) => createPublicKey({ key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), Buffer.from(pub, "base64url")]), format: "der", type: "spki" });
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
  const what = new URL(req.url).pathname.replace("/api/drive/v1/", ""), hk = (req.headers.get("authorization") ?? "").slice(7), v = site.volumes.get(hk), b = await req.json(), json = (x, status = 200) => Response.json(x, { status });
  if (!v) return json({ error: "no such grant" }, 401);
  if (!b.sig || !site.challenges.delete(b.challenge)) { const c = `${Date.now()}.${randomBytes(32).toString("hex")}`; site.challenges.add(c); return json({ error: "sign", code: "sign", challenge: c }, 401); }
  const base = `${site.url} ${HOST} ${v.volume} ${sha(hk)}`;
  const text = what === "token" ? `sb-drive/1 access ${base} ${b.challenge}` : `sb-drive/1 held-${b.do} ${base} ${b.challenge} ${b.hold} ${b.do === "hold" ? `${b.head}${b.yes === undefined ? "" : ` ${b.yes} ${b.days}`}` : b.do === "final" ? `${b.read} ${b.sealed.epoch}:${b.sealed.sum}` : "-"}`;
  if (b.pub !== me.pub || !verify(null, Buffer.from(text), spki(b.pub), Buffer.from(b.sig, "base64url"))) { site.bad.push(text); return json({ error: "key", code: "key" }, 403); }
  const h = site.holds.get(v.volume);
  // (as the site does (hostdrive/server.ts): a copy that's held is given to be read, whatever the account pays; no other is, without a plan)
  if (what === "token" && site.unpaid && !h) return json({ error: "", room: { max: 0, reading_only: true } }, 503);
  if (what === "token") return json({ ...(await store.mint(v, { mode: h ? "ro" : "rw" })), ...(site.unpaid ? { may_add: 0, left: 0, full: "account" } : {}) });
  site.asked.push(b.do);
  const other = site.say?.(b, h, v); if (other) return other;
  const s = await volumeStore(v, "ro"), l = await storeList(s), show = () => { const m = site.holds.get(v.volume); return m ? { hold: m.hold, state: m.state } : null; };
  if (b.do === "hold") { if (l.head.etag.replaceAll('"', "") !== b.head) return json({ code: "head", error: "" }, 409); if (!h) site.holds.set(v.volume, { hold: b.hold, state: "begun" }); site.yes = [b.yes, b.days]; return json({ held: show(), ...(b.yes === undefined ? {} : { days: b.days }), ...site.days }); }
  if (b.do === "take") { if (h?.state === "final") return json({ code: "final", error: "", held: show() }, 409); site.holds.delete(v.volume); return json({ held: null }); }
  if (b.do === "look") {
    const generation = JSON.parse(new TextDecoder().decode((await s.get("HEAD")).body)).generation;
    const body = Buffer.from(["sagebrush-copy-has-folder-v2", "here", site.url, "t", "1", JSON.stringify({ folder: v.volume, head: l.head.sum, hold: b.hold, made: 1, generation, written: true, read: { sum: l.sum, files: l.files, bytes: l.bytes, from: "t" }, sealed: site.row, chain: CHAIN })].join("\n"));
    return json({ held: h ? { ...show(), ...(site.copied ? { read: { sum: l.sum, files: l.files, bytes: l.bytes, word: Buffer.concat([Buffer.from(sign(null, body, KEYS.privateKey).toString("base64") + "\n"), body]).toString("base64") } } : {}) } : null, sealed: site.row, ...site.more });
  }
  if (b.read !== l.sum) return json({ code: "copy", error: "" }, 409);
  if (b.sealed.epoch !== site.row.epoch || b.sealed.sum !== site.row.sum) return json({ code: "sealed", error: "" }, 409);
  h.state = "final"; return json({ held: show() });
} });
site.url = `http://127.0.0.1:${server.port}`; process.on("exit", () => server.stop(true));

let nth = 0;
/** a computer with a folder on it, and the person's browser */
const computer = (more = {}) => {
  const n = ++nth, dir = join(root, `host${n}`), D = join(root, `f${n}`), grants = new Map(), log = []; mkdirSync(dir); mkdirSync(D);
  const key = { pub: me.pub, sign: (t) => me.sign(t) };
  const c = { D, dir, log, grants, on: true, start() {
    c.drive = new Drive({ dir, host: HOST, key, home: join(root, "home"), log: (s) => log.push(s) });
    c.deps = awayDeps({ drive: c.drive, dir, host: HOST, key, origin: site.url, keys: [KEYS.publicKey], name: "one", home: join(root, "home"), log: (s) => log.push(s), every: 30, ...more });
    c.h = awayHost(c.deps); c.h.onEnd(() => true); c.h.goOn();
    const doing = new Set(), page = setInterval(async () => { for (const n of c.h.awayNeeds()) { const k = `${n.run}${n.what}${n.number}`; if (!c.on || doing.has(k)) continue; doing.add(k); try {
      if (n.what === "store") { const v = grants.get(n.folder) ?? { ...(await store.volume()), grant: "hd_" + b64u(randomBytes(32)) }; grants.set(n.folder, v); site.volumes.set(v.grant.replace("hd_", "hk_"), v); v.pass = (await c.h.awayStore(n.run, { volume: v.volume, grant: v.grant })).password; await c.h.awaySealed(n.run, v.volume); }
      else if (n.what === "prove") {
        // (as a new visit would: with what the account keeps, from the store alone)
        const v = grants.get(n.folder), s = await volumeStore(v, "ro"), l = await storeList(s), head = JSON.parse(new TextDecoder().decode((await s.get("HEAD")).body)), at = join(root, `seen${n.number.slice(0, 8)}`);
        await restore({ folder: at, password: v.pass, never: [], homes: [], generation: 1, whole: { version: head.snapshot } }, { store: s, core }); c.saw = readdirSync(at);
        const x = { host: n.host, volume: v.volume, snapshot: head.snapshot, head: l.head.sum, key: l.keys[0], row: site.row.sum, epoch: site.row.epoch, seq: CHAIN.seq, chain: CHAIN.head, value: readFileSync(join(at, n.sample[0]), "utf8"), signer: "dev_1" }, { host: _, ...said } = x;
        await c.h.awayProved(n.run, { ...said, sig: b64u(sign(null, Buffer.from(provedText({ ...x, account: "acc_1", number: n.number })), BROWSER.privateKey)) });
      }
      else if (n.what === "open") { const v = grants.get(n.folder), s = await volumeStore(v, "ro"), l = await storeList(s), head = JSON.parse(new TextDecoder().decode((await s.get("HEAD")).body)), sums = n.sample.map((p) => { const b = readFileSync(join(D, p)); return { size: b.length, sha256: sha(b) }; }), x = { host: n.host, volume: v.volume, snapshot: head.snapshot, head: l.head.sum, key: l.keys[0], row: site.row.sum, sums }, { host: _, ...said } = x; await c.h.awayOpened(n.run, { ...said, proof: await openedProof(v.pass, n.number, x) }); }
    } catch (e) { log.push(`browser: ${e.message}`); } } }, 20); page.unref();
    return c;
  } };
  mkdirSync(join(root, "home"), { recursive: true });
  c.put = async (agreed = [], path = D) => { const l = await c.h.awayLook(path); return (await c.h.awayPut({ path, id: l.id, leave: [], agreed, by: null, ...c.yes })).run; };
  c.is = (r) => { const s = c.h.awayStatus(r); return `${s.state},${s.waits ?? s.why ?? ""}`; };
  c.ends = async (r, what) => { await until(() => c.is(r) === what || !/^(running|waits)/.test(c.is(r))); return c.is(r) === what; };
  return c.start();
};
const tree = (d, at = "") => readdirSync(join(d, at), { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : 1)).flatMap((e) => { const p = at ? `${at}/${e.name}` : e.name; return e.isDirectory() ? [p + "/", ...tree(d, p)] : e.isSymbolicLink() ? [p + "@"] : [`${p} ${sha(readFileSync(join(d, p)))}`]; });
const fill = (D) => { mkdirSync(join(D, "sub/none"), { recursive: true }); writeFileSync(join(D, "a.txt"), "one"); writeFileSync(join(D, "sub/b.bin"), randomBytes(300_000)); symlinkSync("a.txt", join(D, "to-a")); chmodSync(join(D, "a.txt"), 0o600); utimesSync(join(D, "a.txt"), 1e9, 1e9); };

{
  const c = computer(); fill(c.D); const was = tree(c.D), r = await c.put();
  ok(await c.ends(r, "saved,"), "a folder is saved, compared, held and final, each step in a process of its own", [c.is(r), c.h.awayStatus(r), c.log]);
  const lists = () => readdirSync(root, { recursive: true }).filter((f) => /away-lists\/[0-9a-f]{32}\.sqlite$/.test(String(f))).map((f) => join(root, String(f)));
  { const l = lists(), files = l.length === 1 && new Database(l[0], { readonly: true }).query("SELECT path, size FROM files").all(), here = tree(c.D); ok(files && files.length === 2 && files.every((f) => statSync(join(c.D, f.path)).size === f.size) && (statSync(l[0]).mode & 0o777) === 0o600, "…and the list of what the copy has stays here, its owner's alone", [l, files, Object.keys(here)]); }
  const [v] = [...c.grants.values()]; ok(site.holds.get(v.volume)?.state === "final" && JSON.stringify(tree(c.D)) === JSON.stringify(was) && !site.bad.length, "it's held for good, the folder is as it was, and every request was signed as the site reads it", site.bad);
  ok(!existsSync(join(c.dir, "drive/away", [...c.grants.keys()][0])), "what was kept here for the sending is gone");
  ok(!c.log.join().includes(v.pass) && !c.log.join().includes(v.grant), "no password and no grant in the log");
  const to = join(root, "back1"), b = await c.h.awayBack({ folder: (await c.h.awayList())[0].folder, to, by: null });
  ok(await c.ends(b.run, "back,") && JSON.stringify(tree(to)) === JSON.stringify(was), "and it's brought back whole, without a browser", [c.is(b.run), c.log]);
  ok(Math.floor(statSync(to).mtimeMs) === Math.floor(statSync(c.D).mtimeMs) && statSync(to).mode === statSync(c.D).mode, "…with its own time and rights", [statSync(to).mtimeMs, statSync(c.D).mtimeMs]); ok(await until(() => !readdirSync(root).some((n) => n.startsWith(".sagebrush-opening"))), "…and nothing is left beside it");
}
{ // ---- what the site says of the account's plan
  const c = computer(); fill(c.D); const r = await c.put(); await c.ends(r, "saved,"); const id = (await c.h.awayList())[0].folder, got = [await c.h.awayPlan(id), await c.h.awayPlan("0".repeat(32))];
  for (const plan of [{ plan: true, until: null }, { plan: false, until: 1_772_000_000 }, { plan: false, until: 1_772_000_000, goes: 1_771_000_000 }, { plan: true, until: 1_772_000_000 }, { plan: false, until: "soon" }, { until: 5 }, null]) { site.more = { plan }; got.push(await c.h.awayPlan(id)); }
  site.more = {}; site.say = (b) => (b.do === "look" ? new Response("", { status: 503 }) : null); got.push(await c.h.awayPlan(id)); site.say = null;
  ok(JSON.stringify(got) === JSON.stringify([null, null, { plan: true, until: null }, { plan: false, until: 1_772_000_000_000 }, { plan: false, until: null, goes: 1_771_000_000_000 }, { plan: true, until: null }, { plan: false, until: null }, null, null, null]), "the plan as the site says it, its days in milliseconds; where it says nothing, or something else, nothing is made of it", got);
}
{
  const c = computer(); fill(c.D); site.copied = false; const r = await c.put(); await c.ends(r, "waits,copy"); const asked = site.asked.filter((x) => x === "final").length;
  writeFileSync(join(c.D, "a.txt"), "two"); site.copied = true;
  ok(await c.ends(r, "stays,changed") && !site.holds.has([...c.grants.values()][0].volume) && site.asked.filter((x) => x === "final").length === asked, "changed while it waits for the second copy: it stays, and the hold is taken back", [c.is(r), c.log]);
}
{
  const c = computer(); fill(c.D); let looks = 0, finals = 0; site.say = (b) => b.do === "look" && !looks++ ? new Response("<html>sign in</html>", { status: 200 }) : b.do !== "final" ? null : ++finals === 1 ? Response.json({ room: { reading_only: true } }, { status: 503 }) : finals === 2 ? Response.json({ held: { hold: b.hold, state: "begun" } }) : null;
  const r = await c.put(); ok(await c.ends(r, "saved,") && finals === 3, "the site can't just now, a page answers in its place, or it says that the hold is only begun: asked again, and nothing is taken for a yes", [c.is(r), finals, c.log]); site.say = null;
  const d = computer(); fill(d.D); site.say = (b) => (b.do === "final" ? Response.json({ code: "later", error: "" }, { status: 409 }) : null); const q = await d.put();
  ok(await d.ends(q, "stays,site") && !site.holds.has([...d.grants.values()][0].volume), "a site that can't hold folders yet: it stays, and the hold is taken back", [d.is(q), d.log]); site.say = null;
}
{
  // (a git worktree, its repository beside it and at work meanwhile; the test itself takes the folder away, as a person does)
  const c = computer(), G = join(root, "repo"), W = c.D, git = (at, ...a) => execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@b.c", "-c", "commit.gpgsign=false", ...a], { cwd: at, encoding: "utf8", env: { PATH: process.env.PATH, HOME: join(root, "home"), GIT_CONFIG_NOSYSTEM: "1" }, stdio: ["ignore", "pipe", "pipe"] });
  mkdirSync(G); git(G, "init", "-q", "-b", "main"); writeFileSync(join(G, "one.txt"), "1\n"); writeFileSync(join(G, "two.txt"), "2\n"); git(G, "add", "."); git(G, "commit", "-qm", "first");
  rmSync(W, { recursive: true }); git(G, "worktree", "add", "-q", "--detach", W); writeFileSync(join(W, "one.txt"), "only here\n"); git(W, "commit", "-qam", "nowhere else"); const at = git(W, "rev-parse", "HEAD");
  writeFileSync(join(W, "two.txt"), "not staged\n"); writeFileSync(join(W, "new.txt"), "staged\n"); git(W, "add", "new.txt"); writeFileSync(join(W, "loose.txt"), "nobody knows it\n"); const state = git(W, "status", "--porcelain"), was = tree(W);
  const names = (l) => [l.stops, l.asks].map((x) => x.map((s) => `${s.why}:${s.paths}`).join());
  const seen = names(await c.h.awayLook(W)), main = names(await c.h.awayLook(G)); ok(seen.join("|") === "|worktree:." && main[0].startsWith("tied:.git,") && main[1] === "", "a worktree asks for the person's word; its repository stays while it has one, open or not", [seen, main]);
  const n = await c.put(); ok(await c.ends(n, "stays,asks") && !existsSync(join(G, ".git/worktrees", W.split("/").pop(), "locked")), "without that word it stays, and nothing is written in the repository", c.is(n));
  const r = await c.put(["worktree"]); ok(await c.ends(r, "saved,") && /Sagebrush/.test(git(G, "worktree", "list", "--porcelain")), "with it it's saved, and locked in its repository, which says by whom", [c.is(r), c.log]);
  rmSync(W, { recursive: true }); git(G, "worktree", "prune", "--expire", "now"); git(G, "reflog", "expire", "--expire=now", "--all"); git(G, "gc", "-q", "--prune=now"); writeFileSync(join(G, "one.txt"), "goes on\n"); git(G, "commit", "-qam", "meanwhile");
  ok(names(await c.h.awayLook(G))[0].startsWith("tied:.git,"), "while it's away the repository goes on, and can't be put away itself");
  const f = (await c.h.awayList())[0].folder; let no = ""; try { await c.h.awayBack({ folder: f, to: join(root, "elsewhere"), by: null }); } catch (e) { no = e.message; } ok(no.includes(W) && !existsSync(join(root, "elsewhere")), "it goes back only to its own place, and that's said", no);
  const b = await c.h.awayBack({ folder: f, to: W, by: null });
  ok(await c.ends(b.run, "back,") && JSON.stringify(tree(W)) === JSON.stringify(was) && git(W, "status", "--porcelain") === state && git(W, "rev-parse", "HEAD") === at && git(W, "show", "HEAD:one.txt") === "only here\n" && git(W, "show", ":new.txt") === "staged\n", "back at its place: what wasn't committed, wasn't staged or is known to nobody, and the commit that's nowhere else, after a prune and a gc", [c.is(b.run), c.log, git(W, "status", "--porcelain"), state]);
  ok(!/locked/.test(git(G, "worktree", "list", "--porcelain")), "…and it isn't locked any more");
}
{
  const c = computer(), G = join(root, "repo2"), W = c.D, git = (at, ...a) => execFileSync("git", ["-c", "user.name=a", "-c", "user.email=a@b.c", "-c", "commit.gpgsign=false", ...a], { cwd: at, encoding: "utf8", env: { PATH: process.env.PATH, HOME: join(root, "home"), GIT_CONFIG_NOSYSTEM: "1" }, stdio: ["ignore", "pipe", "pipe"] });
  mkdirSync(G); git(G, "init", "-q", "-b", "main"); writeFileSync(join(G, "one.txt"), "1\n"); git(G, "add", "."); git(G, "commit", "-qm", "first"); rmSync(W, { recursive: true }); git(G, "worktree", "add", "-q", "--detach", W);
  // (locked by somebody else: safe already, and it stays theirs)
  git(G, "worktree", "lock", "--reason", "mine", W); site.copied = false; const q = await c.put(["worktree"]); await c.ends(q, "waits,copy"); await c.h.awayStop(q); await until(() => c.is(q) === "stays,stop"); site.copied = true; ok(/locked mine/.test(git(G, "worktree", "list", "--porcelain")), "somebody else's lock stays"); git(G, "worktree", "unlock", W);
  site.copied = false; const e = await c.put(["worktree"]); await c.ends(e, "waits,copy"); git(W, "commit", "-q", "--allow-empty", "-m", "meanwhile"); site.copied = true; ok(await c.ends(e, "stays,differs") && c.h.awayStatus(e).names.some((n) => n.startsWith(".git/")), "a commit there while it waits, with no file of the folder changed: it stays, and that's named", [c.is(e), c.h.awayStatus(e).names]);
  site.copied = false; const p = await c.put(["worktree"]); await until(() => c.is(p) === "waits,copy"); const held = /locked/.test(git(G, "worktree", "list", "--porcelain")); await c.h.awayStop(p); await until(() => c.is(p) === "stays,stop"); site.copied = true; ok(held && !/locked/.test(git(G, "worktree", "list", "--porcelain")), "stopped: our lock goes again", [held, c.is(p)]);
}
{
  // (this program ends in the middle, as for an update, and starts again)
  const c = computer(); fill(c.D); writeFileSync(join(c.D, "large.bin"), randomBytes(24 << 20)); const r = await c.put(); await until(() => c.h.awayStatus(r).step === "save" && c.grants.size); await Bun.sleep(600);
  const end = async () => { c.h.close(); c.drive.close(); await Bun.sleep(300); const was = c.is(r); c.start(); return was; };
  const one = await end(); site.copied = false; ok(await c.ends(r, "waits,copy"), "the host ends while it saves: the next one goes on by itself", [one, c.is(r), c.log]);
  const v = [...c.grants.values()][0], hold = site.holds.get(v.volume)?.hold, n = site.asked.length; await end(); site.copied = true;
  ok(await c.ends(r, "saved,") && site.holds.get(v.volume)?.hold === hold && hold && !site.asked.slice(n).includes("take"), "…and while it waits for the second copy: the hold isn't taken back, and it's the same one that becomes final", [c.is(r), hold, site.holds.get(v.volume), c.log]);
}
{
  // (stopped while a large file is on its way: at once, and nothing goes on after it)
  const c = computer(); fill(c.D); writeFileSync(join(c.D, "large.bin"), randomBytes(48 << 20)); const kids = [], aside = c.drive.aside.bind(c.drive); c.drive.aside = (o, x) => aside(o, { ...x, started: (k) => { kids.push([Object.keys(o)[0], k]); x.started?.(k); } });
  const r = await c.put(); await until(() => kids.some(([k]) => k === "job")); await Bun.sleep(700); const t = Date.now(); await c.h.awayStop(r);
  const ended = await c.ends(r, "stays,stop"), ms = Date.now() - t; await Bun.sleep(100); ok(ended && ms < 6000 && kids.every(([, k]) => k.exitCode !== null || k.signalCode !== null), "stopped while it saves: within seconds, and no process of it is left", [c.is(r), ms, kids.map(([n, k]) => [n, k.exitCode, k.signalCode])]);
}
{
  const c = computer(); fill(c.D); c.drive.close(); ok(openAway({ drive: c.drive, dir: c.dir, host: HOST, key: null, origin: site.url, name: "", home: "" }) === null, "without the second copy's key nothing of it is there");
  const kept = { never: c.drive.asideRules().never }; ok(kept.never.includes(c.dir), "the host's own folder is never one of them");
}
{
  // (the browser's part before the save, with a first small save of its own; then the page is closed)
  const c = computer({ signed: async (text, sig) => verify(null, Buffer.from(text("acc_1")), BROWSER.publicKey, Buffer.from(sig, "base64url")), chain: () => ({ base: 4, hashes: [CHAIN.head], adds: 4 }) }); fill(c.D); const was = tree(c.D), r = await c.put(); await until(() => c.h.awayStatus(r).proved); c.on = false;
  ok(await c.ends(r, "saved,") && c.saw?.join() === "sagebrush-first-save.txt" && JSON.stringify(tree(c.D)) === JSON.stringify(was), "proved with a first save that only holds the value, and saved, compared and final with no page open", [c.is(r), c.saw, c.log]);
  const to = join(root, "back9"), b = await c.h.awayBack({ folder: (await c.h.awayList())[0].folder, to, by: null }); ok(await c.ends(b.run, "back,") && JSON.stringify(tree(to)) === JSON.stringify(was), "what comes back is the folder, with nothing of the first save", [c.is(b.run), c.log]);
  // (its plan is over, and the month's most is reached: what was put away comes back all the same)
  { site.unpaid = true; const to2 = join(root, "back9-unpaid"), u = await c.h.awayBack({ folder: (await c.h.awayList())[0].folder, to: to2, by: null }), over = await c.ends(u.run, "back,"); site.unpaid = null;
    ok(over && JSON.stringify(tree(to2)) === JSON.stringify(was), "without a plan, and with no room left in the account: it comes back whole", [c.is(u.run), c.log]); }
}
{ // ---- the names in it, and one file, with the folder put away
  const c = computer(); fill(c.D); mkdirSync(join(c.D, "shut")); for (let i = 0; i < 9; i++) writeFileSync(join(c.D, "shut", `N${i}.txt`), `${i}`); chmodSync(join(c.D, "shut"), 0o500);
  const r = await c.put(), no = async (f) => f.then(() => "went on", (e) => e.message); ok(await c.ends(r, "saved,"), "a folder with one in it that takes no change is put away like any other", [c.h.awayStatus(r), c.log]); const id = (await c.h.awayList())[0].folder, to = join(root, `one${nth}`), up = () => readdirSync(root).filter((n) => n.startsWith(".sagebrush")); mkdirSync(to);
  const page = async (o) => { const l = await c.h.awayNames(id, o); return [l.names.map((n) => n.path + (n.link ? "@" : "")).join(" "), l.found, l.files, l.more]; };
  const [all, some, next] = await Promise.all([page(), page({ find: "UT/n", most: 2 }), page({ find: "UT/n", most: 2, after: "shut/N6.txt" })]);
  ok(JSON.stringify([all, some, next]) === JSON.stringify([["a.txt shut/N0.txt shut/N1.txt shut/N2.txt shut/N3.txt shut/N4.txt shut/N5.txt shut/N6.txt shut/N7.txt shut/N8.txt sub/b.bin to-a@", 12, 12, false], ["shut/N0.txt shut/N1.txt", 9, 12, true], ["shut/N7.txt shut/N8.txt", 9, 12, false]]), "its names are read from the copy, a page at a time, and by a part of the name", [all, some, next, c.log]);
  const one = (file, name) => c.h.awayFile({ folder: id, file, to: join(to, name) }); writeFileSync(join(to, "there"), "mine");
  const said = await Promise.all([one("sub/b.bin", "b"), one("shut/N3.txt", "n3")].map(no)), refused = [await no(one("a.txt", "there")), await no(one("none.txt", "x")), await no(c.h.awayFile({ folder: "0".repeat(32), file: "a.txt", to: join(to, "y") }))];
  ok(said.join() === "went on,went on" && readFileSync(join(to, "b")).equals(readFileSync(join(c.D, "sub/b.bin"))) && readFileSync(join(to, "n3"), "utf8") === "3" && readFileSync(join(to, "there"), "utf8") === "mine" && readdirSync(to).sort().join() === "b,n3,there" && !up().length, "one file comes back alone, also out of a folder that takes nothing new, and nothing else is left there", [said, readdirSync(to)]);
  ok(/lies there already/.test(refused[0]) && /isn't in the saved copy/.test(refused[1]) && /didn't put that folder away/.test(refused[2]), "over a file that's there, one the copy hasn't, a folder of another computer: refused in words", refused); chmodSync(join(c.D, "shut"), 0o700);
  symlinkSync("nowhere", join(to, "link")); mkdirSync(join(root, "home/.ssh"), { recursive: true }); const kept = join(c.dir, "drive/away"), more = [await no(one("a.txt", "link")), await no(c.h.awayFile({ folder: id, file: "a.txt", to: join(root, "home/.ssh/authorized_keys") })), await no(one("shut", "whole")), await no(one("../a.txt", "z"))];
  ok(/lies there already/.test(more[0]) && /home folder's settings/.test(more[1]) && more.slice(2).every((m) => m !== "went on") && readdirSync(to).sort().join() === "b,link,n3,there" && !readdirSync(join(root, "home/.ssh")).length && !readdirSync(kept).length, "over a link to nowhere, into the home folder's settings, a folder, a way out of it: refused, and nothing is left here", [more, readdirSync(to), readdirSync(kept)]);
  if (existsSync("/dev/shm")) { const far = mkdtempSync("/dev/shm/sbwork-"); try { const s = await no(c.h.awayFile({ folder: id, file: "a.txt", to: join(far, "a") })), st = statSync(join(far, "a")); ok(s === "went on" && readFileSync(join(far, "a"), "utf8") === "one" && (st.mode & 0o777) === 0o600 && Math.floor(st.mtimeMs) === 1e12, "onto another disk: the same file, with its rights and its time", [s, st.mode, st.mtimeMs]); } finally { rmSync(far, { recursive: true }); } }
  const half = join(to, ".sagebrush-file-0123456789ab"), not = join(to, ".sagebrush-file-0123456789ac"), own = join(to, "there"); for (const f of [half, not]) writeFileSync(f, "ha"); for (const [n, at] of [["file-abc123", half], ["file-abc124", own]]) { mkdirSync(join(kept, id, n), { recursive: true }); writeFileSync(join(kept, id, n, "beside"), at); }
  mkdirSync(join(kept, id, "file-abc123/it/shut"), { recursive: true }); chmodSync(join(kept, id, "file-abc123/it/shut"), 0o500); c.h.close(); c.start(); ok(!existsSync(join(kept, id, "file-abc123")), "what a computer was fetching when it was ended is gone once it's started again"); ok(!existsSync(half) && existsSync(not) && existsSync(own), "…and the half file beside its place that it had written down, and no other"); rmSync(not);
}
{ // ---- the days that the person was told, with the hold: through the site's own form
  const word = { id: "3c".repeat(16), days: 30 }, c = computer({ stands: async () => true, hostKey: "k".repeat(43) }); fill(c.D);
  { const by = BROWSER.publicKey.export({ format: "jwk" }).x, of = { site: site.url, account: "a".repeat(26), generation: "g".repeat(43) }, yes = [{ folder: c.D, leave: [], agreed: [] }], v = { of, host: HOST, hostKey: "k".repeat(43), id: "w0000000a", sha: "ab".repeat(32), list: sha(folderYesList(yes)), by, at: 1, yes: word.id, days: 30 }; c.yes = { signed: { by, of: accountOf(of), word: { ...word, said: { of, id: v.id, sha: v.sha, at: 1, yes, sig: b64u(sign(null, Buffer.from(foldersYesText(v)), BROWSER.privateKey)) } } } }; }
  site.bad.length = 0; const r = await c.put();
  ok(await c.ends(r, "saved,") && JSON.stringify(site.yes) === JSON.stringify([word.id, 30]) && !site.bad.length, "the yes and its days are signed with the hold, as the site reads it, and it's held for good", [c.is(r), site.yes, site.bad]);
  let say; const asked = [], S = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) { const b = await req.json(); if (!b.sig) return Response.json({ error: "sign", code: "sign", challenge: `1.${"a".repeat(64)}` }, { status: 401 }); asked.push([b.yes, b.days]); const [x, status = 200] = say(b); return Response.json(x, { status }); } });
  const A = awaySite({ origin: `http://127.0.0.1:${S.port}`, host: HOST, key: { pub: me.pub, sign: (t) => me.sign(t) } }), P = { volume: "v_x", grant: "hd_" + "A".repeat(43) }, H = "ab".repeat(16), hold = async (f, yes = word) => { say = f; return (await A.hold(P, H, '"e1"', yes ?? undefined)) ?? "held"; }, good = (more) => () => [{ held: { hold: H, state: "begun" }, ...more }], no = (code) => () => [{ code, error: "" }, 409];
  const said = [await hold(good({ days: 30 })), await hold(good({ days: 29 })), await hold(good({})), await hold(good({ days: "30" })), await hold(good({ days: null })), await hold(no("yes")), await hold(no("days")), await hold(no("unsealed")), await hold(good({}), null)]; say = no("days"); said.push(await A.final(P, H, "b2".repeat(32), { epoch: 3, sum: "a1".repeat(32) }));
  ok(said.join() === "held,days,days,days,days,yes,days,unsealed,held,days", "the site's answer: held only with just the signed days; other days, none, or in another form, and each of its own noes", said);
  ok(JSON.stringify(asked.slice(-3, -1)) === JSON.stringify([[word.id, 30], [null, null]].map((x) => x.map((y) => y ?? null))) , "…asked with both, or with neither", asked); S.stop(true);
}
done();
process.exit();
