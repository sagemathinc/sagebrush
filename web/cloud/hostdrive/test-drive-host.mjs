// The host's part of saving a folder to the person's cloud (host/src/drive/drive.ts, its verbs): turned on by a paired
// browser, told of changes, paused, off; what it makes of the site's answers, and of others' in its place; when it saves;
// what the saving process is started with; and the packaged program doing it. What a save does is in test-drive.mjs.
//   bun web/cloud/hostdrive/test-drive-host.mjs
// ci: checks.8 order=60 runner=bun
import { createHash, createHmac, randomBytes } from "node:crypto";
import { appendFileSync, chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { openAbout } from "../../../host/src/drive/about.ts";
import { Drive, RATE_DEFAULT, RESTORE_RATE, siteOrigin } from "../../../host/src/drive/drive.ts";
import { Pace, VolumeStore } from "../../../host/src/drive/s3.ts";
import { startHost } from "../../../host/src/main.ts";
import { ERR } from "../../../host/src/protocol.ts";
import { newDevice, pairedClient } from "../../../host/test/client.mjs";
import { check, until } from "../../../host/test/kit.mjs";
import { refusal } from "../../../host/src/drive/saver.ts";
import { readingWords, roomOf, roomSize, roomWords, tightWords } from "../../workspace/cloud-room.ts";
import { startSite, startStore, workshop } from "./drive-kit.mjs";

const { ok, done } = check("drive-host");
const root = mkdtempSync(join(tmpdir(), "sbdriveh-"));
const { store, put, copyOf, same, saveIn, PASS, volumeStore } = await workshop(root);
/** What a host's own folder `drive` holds (folders too) besides the note of how much room the disk has, which the host makes as it starts; and which files there, that note among them, have one of `words` in them. Both [] where nothing of saving folders is kept */
const keptBy = (dir, words) => {
  const at = join(dir, "drive"), all = existsSync(at) ? readdirSync(at, { recursive: true }).map(String) : [], file = (n) => statSync(join(at, n)).isFile();
  return { besides: all.filter((n) => n !== "disk-free.json" || !file(n)), told: all.filter((n) => file(n) && words.some((w) => w.length < 20 || readFileSync(join(at, n)).includes(w))) };
};
const nothing = (k) => !k.besides.length && !k.told.length;
{
  const home = join(root, "home"), dir = join(home, ".sagebrush-host"), W = join(home, "work"), logs = [];
  mkdirSync(home); put(W, "one.txt", "one\n");
  const STUBS = new URL("../../../host/test/stubs/", import.meta.url).pathname;
  const times = { quiet: 300, gap: 200, longest: 2000, retry: 300, retryMost: 600, start: 300 };
  const start = (at = dir) => startHost({ dir: at, name: "Test Box", work: W, home, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, drive: { times }, log: (s) => logs.push(s) });
  let H = start();
  const dev = newDevice();
  const connect = async (first, X = H) => (await pairedClient({ url: `ws://127.0.0.1:${X.transport.loopbackPort}/sagebrush`, hostId: X.transport.keys.id, hostKey: X.transport.keys.noise.raw, device: dev }, { kind: "browser", ...(first ? { code: X.pairingLink().code } : {}) })).client;
  let A = await connect(true);
  const site = startSite(store), vol = await store.volume(), grant = site.give(vol);
  const call = (m, p = {}) => A.call(m, p, 20_000), status = async () => (await call("drive.status")).result;
  const state = (s, ms = 20_000) => until(async () => { const x = await status(); return x?.state === s ? x : null; }, ms);
  ok((await status())?.state === "off" && (await call("drive.access")).error, "off until it's turned on, and there's nothing to give");
  const l = await call("drive.look", { folder: W });
  ok(l.result?.files === 1 && l.result.bytes === 4, "drive.look: how much there is, before anything", l);
  put(home, "deep/x/1.txt", "1\n");
  const two = await Promise.all([call("drive.look", { folder: join(home, "deep") }), call("drive.look", { folder: W })]);
  ok(two[1].result?.files === 1 && two[1].result.folder === W && two[0].error?.data?.reason === "conflict", "another folder asked for meanwhile: the last one is measured, the one before let go", two);
  const on = { folder: W, site: site.url, volume: vol.volume, grant };
  ok((await call("drive.on", { ...on, folder: dir })).error?.data?.reason === "denied" && (await call("drive.on", { ...on, folder: "/" })).error && (await call("drive.on", { ...on, folder: join(W, "one.txt") })).error?.data?.reason === "not_a_folder", "the host's own folder, the whole disk, a file: refused");
  symlinkSync(dir, join(home, "sneaky"));
  put(home, ".ssh/id", "KEY"); symlinkSync(join(home, ".ssh"), join(home, "keys"));
  const denied = await Promise.all([".ssh", ".sagebrush-host-private", "keys"].map((n) => call("drive.on", { ...on, folder: join(home, n) })));
  ok(denied.every((x) => x.error?.data?.reason === "denied"), "a home folder's settings, by their name or a link: refused", denied);
  ok((await call("drive.on", { ...on, folder: join(home, "sneaky") })).error?.data?.reason === "denied" && (await call("drive.on", { ...on, site: "http://example.com" })).error?.code === ERR.BAD_PARAMS && (await call("drive.on", { ...on, grant: "x" })).error?.code === ERR.BAD_PARAMS, "a link into it, a site that isn't https, a grant that isn't one: refused");
  // (the site's address may mean nothing to the host, or something else: asked before anything, and nothing half on)
  const other = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => { const p = new URL(r.url).pathname; return p.startsWith("/slow") ? Bun.sleep(30_000).then(() => new Response()) : p.startsWith("/moved") ? Response.redirect(site.url + "/api/drive/v1/token", 307) : new Response("no", { status: 401 }); } });
  const reach = async (s) => (await call("drive.reach", { site: s })).result?.reached;
  ok((await reach(site.url)) === true && (await reach("http://127.0.0.1:1")) === false && (await reach(`http://127.0.0.1:${other.port}`)) === false && (await call("drive.reach", { site: "http://example.com" })).error?.code === ERR.BAD_PARAMS, "drive.reach: the site, nothing there, another program there");
  {
    const d = new Drive({ dir: join(root, "reach-host"), host: "hostR", home, log: () => {}, times: { away: 0, reach: 400 } }), from = Date.now();
    ok((await d.reach(`http://127.0.0.1:${other.port}/slow`)) === false && Date.now() - from < 3000 && (await d.reach(`http://127.0.0.1:${other.port}/moved`)) === false, "…one that doesn't answer is given a few seconds, and one that sends it elsewhere isn't the site");
    // (a site's answer that would have the host send to this computer's own ports)
    const real = globalThis.fetch, answer = (endpoint) => { globalThis.fetch = async () => Response.json({ accessKeyId: "a", secretAccessKey: "s", bucket: "b", region: "auto", expires: Date.now() + 1e6, endpoint }); };
    const taken = async (site, endpoint) => { answer(endpoint); try { return "creds" in (await d.credsFrom(site, grant)); } finally { globalThis.fetch = real; } };
    const got = []; for (const e of ["http://localhost:9000", "https://localhost./x", "https://127.0.0.2", "http://[::1]:9000", "https://[::ffff:127.0.0.1]"]) got.push(await taken("https://site.example", e));
    ok(got.every((x) => x === false) && await taken("https://site.example", "https://store.example") && await taken("http://localhost:8080", "http://127.0.0.1:9000"), "a site elsewhere can't name this computer as its store; one on this computer can", got);
    ok(siteOrigin("http://127.a.example") === null && siteOrigin("http://127.0.0.1:8080") !== null && !(await taken("https://127.a.example", "http://127.0.0.1:9000")), "…and a name that only starts like this computer's address isn't it");
    d.close();
  }
  const dead = await call("drive.on", { ...on, site: "http://127.0.0.1:1" }), ungiven = await call("drive.on", { ...on, grant: "hd_" + "z".repeat(43) });
  const k1 = keptBy(dir, [on.grant, "z".repeat(43)]);
  ok(/can't reach http:\/\/127\.0\.0\.1:1/.test(dead.error?.message ?? "") && /refused/.test(ungiven.error?.message ?? "") && (await status()).state === "off" && (await status()).on === false && nothing(k1), "turned on for a site that isn't reached, or with a grant it doesn't take: said, nothing on and nothing kept", [dead, ungiven, k1]);
  other.stop(true);
  await call("drive.on", on);
  const s1 = await state("saved");
  const acc = (await call("drive.access")).result;
  ok(s1?.saved?.files === 1 && acc?.password?.length === 43 && same((await copyOf(vol, acc.password)).files, { "one.txt": "one\n" }), "turned on: saved, and a paired browser gets what opens it", s1);
  ok(!JSON.stringify(s1).includes(acc.password) && !JSON.stringify(s1).includes(grant) && !JSON.stringify(A.notes).includes(grant) && !logs.join("\n").includes(grant) && !logs.join("\n").includes(acc.password) && !JSON.stringify(A.notes).includes(acc.password), "neither the grant nor the password is in a status, a notification or the log");
  ok((statSync(join(dir, "drive", "drive.json")).mode & 0o777) === 0o600 && (statSync(join(dir, "drive")).mode & 0o777) === 0o700, "what's kept is the host's alone");
  ok(A.notes.some((n) => n.method === "drive.changed" && n.params.state === "saving"), "clients are told as it goes");
  mkdirSync(join(W, "sub")); writeFileSync(join(W, "sub", "two.txt"), "two\n");
  await until(async () => (await status()).saved?.files === 2, 20_000);
  writeFileSync(join(W, "sub", "two.txt"), "two, again\n");
  const got = await until(async () => { const c = await copyOf(vol, acc.password); return c.files["sub/two.txt"]?.toString() === "two, again\n"; }, 20_000, 300);
  ok(got, "a change is saved by itself, in a folder made since too");

  ok((await call("drive.on", { ...on, site: "http://127.0.0.1:1", volume: "v_other" })).error && (await status()).volume === vol.volume && (await status()).on, "another site that isn't reached: what was on goes on");

  // paused, and on again
  await call("drive.set", { paused: true });
  writeFileSync(join(W, "three.txt"), "three\n");
  await Bun.sleep(1500);
  ok((await status()).state === "paused" && !(await copyOf(vol, acc.password)).files["three.txt"], "paused: nothing is saved");
  await call("drive.set", { paused: false });
  ok(await until(async () => (await copyOf(vol, acc.password)).files["three.txt"], 20_000, 300), "on again: what changed meanwhile is");

  // the site down, then back
  site.down = true;
  // (credentials are for one save: the next asks again)
  writeFileSync(join(W, "four.txt"), "four\n");
  ok(await state("offline"), "the site can't be reached: said, and tried again");
  site.down = false;
  ok(await until(async () => (await status()).saved?.files === 4 && (await status()).state === "saved", 20_000), "and saved once it's back");

  // stopped and started again: goes on, with what changed while it was off
  A.close(); H.stop();
  writeFileSync(join(W, "five.txt"), "five\n");
  H = start(); A = await connect(false);
  ok(await until(async () => (await status())?.saved?.files === 5, 20_000), "the host started again: what changed while it was off is saved");
  ok((await call("drive.access")).result?.password === acc.password, "with the same password");

  // something else answers in the site's place: its access isn't taken as ended
  site.odd = 403;
  writeFileSync(join(W, "five.txt"), "five, again\n");
  ok((await state("offline")) && (await status()).on, "a proxy's or a sign-in page's no: not the site's, and it's tried again");
  site.odd = 0;
  ok(await until(async () => (await status()).state === "saved", 20_000), "and saved once the site is back");
  {
    const front = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => new Response("<html>not found</html>", { status: 404 }) }), t = await store.mint(vol, { mode: "ro" });
    const s = new VolumeStore({ volume: vol.volume, creds: async () => ({ ...t, endpoint: `http://127.0.0.1:${front.port}` }), pace: new Pace(0) });
    const threw = (p) => p.then(() => null, (e) => e.status);
    ok((await threw(s.get("HEAD"))) === 404 && (await threw(s.names("repo/keys/"))) === 404, "another program's 404 at the store's address isn't \"there's none\"");
    front.stop(true);
  }

  // the grant ended by the site
  site.grants.delete(grant);
  writeFileSync(join(W, "six.txt"), "six\n");
  const e = await state("stopped");
  ok(e?.why === "ended", "the site ended its access: it stops, and says so", e);
  const g2 = site.give(vol);
  await call("drive.on", { ...on, grant: g2 });
  ok(await until(async () => (await status()).saved?.files === 6, 20_000) && (await call("drive.access")).result?.password === acc.password, "turned on again with a new grant: the same copy goes on");
  const o = (await call("drive.off")).result;
  ok(o?.state === "off" && !readFileSync(join(dir, "drive", "drive.json"), "utf8").includes(g2) && (await call("drive.access")).result?.password === acc.password, "off: the grant is gone from the host, what opens the copy isn't");
  writeFileSync(join(W, "seven.txt"), "seven\n"); await Bun.sleep(1200);
  ok(!(await copyOf(vol, acc.password)).files["seven.txt"] && (await call("drive.save")).error, "and nothing more is saved");

  // ---- a copy put back, by the verb: on another host, with a grant to read it
  const dir2 = join(home, ".second-host"), B0 = start(dir2), B = await connect(true, B0);
  const into = join(home, "work back"), rg = site.giveRead(vol), order = { folder: into, site: site.url, volume: vol.volume, grant: rg, password: acc.password, generation: 1 };
  const refusedR = async (o) => (await B.call("drive.restore", { ...order, ...o })).error;
  ok((await refusedR({ folder: dir2 }))?.data?.reason === "denied" && (await refusedR({ folder: join(dir2, "x") }))?.data?.reason === "denied" && (await refusedR({ folder: "/" })) && (await refusedR({ folder: join(home, ".config", "x") }))?.data?.reason === "denied" && !existsSync(join(home, ".config")) && (await refusedR({ grant: g2 }))?.code === ERR.BAD_PARAMS && (await refusedR({ password: "" }))?.code === ERR.BAD_PARAMS && (await refusedR({ site: "http://example.com" }))?.code === ERR.BAD_PARAMS, "a copy put into the host's own folder, with a grant to write, without its password, from a site that isn't https: refused");
  await B.call("drive.restore", order);
  const bs = async () => (await B.call("drive.status", {})).result;
  const r1 = await until(async () => { const x = (await bs())?.restore; return x && x.state !== "running" ? x : null; }, 20_000);
  ok(r1?.state === "done" && r1.done.files === 6 && r1.done.settings === 0 && readFileSync(join(into, "sub", "two.txt"), "utf8") === "two, again\n" && (await bs()).on === false, "a copy put back on another host: its files are there, and nothing is saved from there unasked", r1);
  const k2 = keptBy(dir2, [acc.password, rg]);
  ok(!JSON.stringify(await bs()).includes(acc.password) && !JSON.stringify(await bs()).includes(rg) && !JSON.stringify(B.notes).includes(rg) && (await bs()).on === false && nothing(k2), "neither what opens it nor the grant is told, or kept there", k2);
  const last = (await call("drive.access")).result, now = (await copyOf(vol, acc.password)).snap.time_ms;
  ok(last.at === now && (await refusedR({ at: "now" }))?.code === ERR.BAD_PARAMS, "the host tells the time inside the version it saved last", [last.at, now]);
  await B.call("drive.restore", { ...order, folder: join(home, "older"), at: last.at + 1 });
  const r0 = await until(async () => { const x = (await bs())?.restore; return x?.folder === join(home, "older") && x.state !== "running" ? x : null; }, 20_000);
  ok(r0?.state === "stopped" && r0.why === "older" && typeof r0.asks?.snapshot === "string" && !existsSync(join(home, "older")), "a version older than the browser knows of isn't put back, and which one it is, is said", r0);
  // (the most it's put back at is a limit, whatever is asked for)
  const rates = [];
  for (const rate of [0, 10_000_000, 5_000_001, 1000, -1, 1.5, "fast"]) rates.push((await refusedR({ rate, folder: join(home, "fast") }))?.code);
  ok(rates.every((c) => c === ERR.BAD_PARAMS) && !existsSync(join(home, "fast")), "no limit, or a higher one than 5 MB a second, asked for: refused", rates);
  site.grants.delete(rg);
  await B.call("drive.restore", { ...order, folder: join(home, "again") });
  const r2 = await until(async () => { const x = (await bs())?.restore; return x && x.state !== "running" ? x : null; }, 20_000);
  ok(r2?.state === "stopped" && r2.why === "ended", "the grant ended: it stops, and says so", r2);
  B.close(); B0.stop();
  A.close(); H.stop(); site.stop();
}
{
  // turned on with `seal`: nothing is sent before a browser says that what opens the copy is kept for the account
  const home = join(root, "wait-home"), dir = join(home, ".sagebrush-host"), W = join(home, "work"), logs = [];
  mkdirSync(home); put(W, "one.txt", "one\n");
  // (each start of the saving process is written down before it does anything)
  const CUT = "W" + "a".repeat(78) + "😀", mark = join(root, "wait-began"), began = () => existsSync(mark), saver = { command: "/bin/sh", args: ["-c", 'echo began >> "$1"; exec "$2" "$3"', "saver", mark, process.execPath, new URL("../../../host/src/drive/saver.ts", import.meta.url).pathname] };
  const start = () => startHost({ dir, name: CUT, work: W, home, port: 0, origins: [], site: "https://sagebrush.space/", given: {}, drive: { times: { quiet: 50, gap: 50, longest: 200, retry: 50, retryMost: 100, start: 50, every: 200, unwatched: 200 }, saver }, log: (s) => logs.push(s) });
  let H = start(), A;
  const dev = newDevice(), connect = async (first) => (await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: dev }, { kind: "browser", ...(first ? { code: H.pairingLink().code } : {}) })).client;
  A = await connect(true);
  const site = startSite(store), vol = await store.volume(), on = { folder: W, site: site.url, volume: vol.volume, grant: site.give(vol) };
  const call = (m, p = {}) => A.call(m, p, 20_000), status = async () => (await call("drive.status")).result;
  // (nothing there: no HEAD, and nothing of a repository)
  const sent = async () => { const s = await volumeStore(vol, "ro"); return [(await s.get("HEAD").catch(() => null)) !== null, (await s.names("repo/keys/")).length]; };
  const still = async () => { await Bun.sleep(700); const x = await status(); return x.on && x.state === "stopped" && x.why === "seal" && x.saved === null && !began() && site.minted === 0 && J(await sent()) === "[false,0]"; };
  const J = JSON.stringify;
  ok((await status()).seals === true && (await call("drive.on", { ...on, seal: "yes" })).error?.code === ERR.BAD_PARAMS, "a host says that it can wait");
  const first = (await call("drive.on", { ...on, seal: true })).result, acc = (await call("drive.access")).result;
  ok(first?.state === "stopped" && first.why === "seal" && acc?.password?.length === 43 && (await still()), "turned on to wait: what opens the copy is there for the browser, nothing is sent, and no access to write is asked for", [first, site.minted, await sent()]);
  const file = () => JSON.parse(readFileSync(join(dir, "drive", "drive.json"), "utf8")).data.drive;
  ok(file().grant === null && file().waits?.grant === on.grant, "while it waits, its file has no grant to save with, but beside that the one it'll have", Object.keys(file()));
  writeFileSync(join(W, "two.txt"), "two\n");
  const save = [await call("drive.save"), await call("drive.save", { emptied: true })];
  await call("drive.set", { paused: true });
  const paused = await status();
  await call("drive.set", { paused: false }); await call("drive.set", { rate: 0 });
  ok(save.every((x) => x.error?.data?.reason === "conflict") && paused.state === "paused" && (await still()), "not by a change, nor when asked to save, nor after a pause", save);
  A.close(); H.stop(); H = start(); A = await connect(false);
  ok(await still(), "nor after the host was started again", await status());
  await call("drive.on", on);
  ok((await still()) && (await call("drive.access")).result?.password === acc.password, "nor as it's turned on again without a word of it: the same copy, and it waits", await status());
  const others = [await call("drive.sealed", { volume: "v_other" }), await call("drive.sealed", {})];
  ok(others[0].error?.data?.reason === "conflict" && others[1].error?.code === ERR.BAD_PARAMS && (await still()), "another copy's word doesn't count", others);
  const nowhere = await call("drive.on", { ...on, site: "http://127.0.0.1:1", seal: true });
  ok(/can't reach/.test(nowhere.error?.message ?? "") && (await still()), "a site that isn't reached: said, and what waits goes on waiting", nowhere);
  // (by now the site has forgotten the grant that nobody used)
  site.grants.delete(on.grant);
  const newer = site.give(vol), odd = await call("drive.sealed", { volume: vol.volume, grant: "x" });
  ok(odd.error?.code === ERR.BAD_PARAMS && (await still()), "a grant that isn't one", odd);
  // (…turned off meanwhile: nothing of the grant is left, and what opens the copy stays the same)
  await call("drive.off");
  const off = file(), kept = (await call("drive.access")).result?.password;
  await call("drive.on", { ...on, seal: true });
  ok(!J(off).includes(on.grant) && off.password === acc.password && kept === acc.password && (await call("drive.access")).result?.password === acc.password && (await still()), "turned off and on again: the same password opens the copy, the grant was forgotten, and it waits", Object.keys(off));
  // (said with the grant that's gone: the save ends for it, and the newer one begins it again)
  await call("drive.sealed", { volume: vol.volume });
  const ended = await until(async () => { const x = await status(); return x.why === "ended" ? x : null; }, 20_000), nosave = J(await sent());
  // (…and with a file as an earlier version wrote it: the grant in its place, and only that it waits)
  A.close(); H.stop();
  { const p = join(dir, "drive", "drive.json"), f = JSON.parse(readFileSync(p, "utf8")); f.data.drive = { ...f.data.drive, grant: on.grant, waits: true }; writeFileSync(p, JSON.stringify(f)); }
  H = start(); A = await connect(false);
  await Bun.sleep(700);
  const old = [(await status()).why === "seal", (await call("drive.sealed", { volume: vol.volume })).result?.why ?? null, !!(await until(async () => (await status()).why === "ended", 20_000)), file().waits === undefined];
  ok(J(old) === "[true,null,true,true]", "a file that an earlier version wrote: it waits, and then its own grant is asked with", old);
  const go = await call("drive.sealed", { volume: vol.volume, grant: newer });
  ok(ended?.saved === null && nosave === "[false,0]" && file().grant === newer && file().waits === undefined, "a grant the site has forgotten: it stops, nothing is sent, and a newer one is taken", [ended, nosave]);
  ok(go.result?.on && go.result.why === undefined && (await until(async () => (await status()).saved?.files === 2, 20_000)) && same((await copyOf(vol, acc.password)).files, { "one.txt": "one\n", "two.txt": "two\n" }) && began() && J(await sent()) === "[true,1]", "its own does, with a newer grant: the first save, opened by what was sealed", go);
  const { openAbout } = await import("../../../host/src/drive/about.ts"), head = (await copyOf(vol, acc.password)).head, about = await openAbout(acc.password, { host: H.transport.keys.id, snapshot: head.snapshot }, head.about).catch((e) => String(e));
  ok(about?.name === CUT.slice(0, 79) + "\ufffd", "a computer's name cut short in the middle of a character is still text", about?.name ?? about);
  await until(async () => (await status()).state === "saved", 20_000);
  const twice = await call("drive.sealed", { volume: vol.volume });
  A.close(); H.stop(); H = start(); A = await connect(false);
  writeFileSync(join(W, "three.txt"), "three\n");
  ok(twice.result?.on === true && !twice.result.why && (await until(async () => (await status()).saved?.files === 3, 20_000)), "said twice, and the host started again: it goes on saving", twice);
  await call("drive.off");
  ok((await call("drive.sealed", { volume: vol.volume })).error?.data?.reason === "not_found" && !logs.join("\n").includes(acc.password), "turned off: nothing to begin", await status());
  A.close(); H.stop(); site.stop();
}
{
  // the site's answers, and others' in its place
  let answer = () => new Response(null, { status: 404 }), asked = 0;
  const web = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => { asked++; return answer(); } }), at = `http://127.0.0.1:${web.port}`;
  const cut = (...parts) => () => new Response(new ReadableStream({ async start(c) { for (const p of parts) { c.enqueue(new TextEncoder().encode(p)); await Bun.sleep(60); } c.close(); } }), { status: 401, headers: { "content-type": "application/json" } });
  const W = join(root, "answers"), grant = "hd_" + "a".repeat(43); put(W, "a.txt", "a\n");
  const d = new Drive({ dir: join(root, "answers-host"), host: "hostA", home: root, log: () => {}, times: { away: 0, quiet: 50, gap: 50, start: 50, retry: 100, retryMost: 200 } });
  answer = cut('{"error":"no such', ' grant"}');
  ok((await d.reach(at)) === true, "the site's refusal in two pieces is its refusal");
  answer = () => new Response("<html>no such grant for this page</html>", { status: 401 });
  ok((await d.reach(at)) === false && (await d.credsFrom(at, grant)).refused?.code === "site", "a page that has its words isn't: nothing ends by it");
  const odd = [];
  for (const body of ["null", "7", "[]", '"x"', "{", "{}"]) { answer = () => new Response(body); odd.push((await d.credsFrom(at, grant)).refused?.code); }
  ok(odd.every((c) => c === "site"), "an answer that's no credentials: said, never thrown", odd);
  // (in a save: it's tried again)
  answer = () => new Response("null");
  d.on({ folder: W, site: at, volume: "v_answers", grant, git: false, skip: [], rate: 0 });
  asked = 0;
  ok(await until(() => d.status().state === "offline" && asked >= 2, 15_000), "and in a save, it's tried again", [d.status(), asked]);
  // (the account has no plan now: only the site's own word for it says so, the grant stays, and it's tried again by itself)
  const only = () => Response.json({ error: "reading only", room: { max: 0, used: 5, reading_only: true } }, { status: 503 }), codes = [];
  for (const a of [() => new Response("reading_only", { status: 503 }), () => Response.json({ room: { max: 0 } }, { status: 503 }), () => Response.json({ reading_only: true }, { status: 503 }), () => Response.json({ room: { max: 0, reading_only: true } }, { status: 500 }), () => Response.json({ room: { max: 0, reading_only: "yes" } }, { status: 503 })]) { answer = a; codes.push((await d.credsFrom(at, grant)).refused?.code); }
  ok(codes.length === 5 && codes.every((c) => c === "site"), "another refusal, or a page with such words, isn't the end of a plan", codes);
  answer = only;
  ok(await until(() => d.status().why === "reading", 15_000) && d.status().state === "stopped" && d.status().on === true, "no plan now: it stops, says why, and stays on", d.status());
  asked = 0;
  ok(await until(() => asked >= 2, 15_000) && readFileSync(join(W, "a.txt"), "utf8") === "a\n", "…and asks again by itself, so what has changed is saved once there's a plan again; the folder is as it was", asked);
  const grantKept = JSON.parse(readFileSync(join(root, "answers-host", "drive", "drive.json"), "utf8")).drive?.grant ?? JSON.parse(readFileSync(join(root, "answers-host", "drive", "drive.json"), "utf8")).data?.drive?.grant;
  ok(grantKept === grant, "…with the grant it had");
  ok(/no plan now/.test((await d.turnOn({ folder: W, site: at, volume: "v_answers", grant, git: false, skip: [], rate: 0 }).then(() => null, (e) => e))?.message ?? ""), "turned on without a plan: refused, and why");
  answer = () => new Response("null");
  ok(await until(() => d.status().state === "offline", 15_000), "the site says something else: that's what is said then", d.status());
  // (turned off while the site was still thinking about turning it on)
  d.off();
  let go; answer = () => new Promise((r) => { go = () => r(Response.json({ accessKeyId: "a", secretAccessKey: "s", bucket: "b", region: "auto", expires: Date.now() / 1000 + 3600, endpoint: at })); });
  const on = d.turnOn({ folder: W, site: at, volume: "v_answers", grant, git: false, skip: [], rate: 0 }).then(() => null, (e) => e);
  await until(() => !!go, 5000);
  d.off(); go();
  ok(/asked for since/.test((await on)?.message ?? "") && d.status().state === "off", "turned off while it was being turned on: off", d.status());
  // (another volume: its own lists go, and nothing else that's in that folder)
  const kept = join(root, "answers-host", "drive"), id = "ab".repeat(32);
  mkdirSync(join(kept, "cache"), { recursive: true });
  for (const n of ["notes.txt", "cache/mine.txt", `cache/${id}`, "saved.sqlite"]) writeFileSync(join(kept, n), "x");
  d.on({ folder: W, site: at, volume: "v_other", grant, git: false, skip: [], rate: 0 });
  ok(existsSync(join(kept, "notes.txt")) && existsSync(join(kept, "cache", "mine.txt")) && !existsSync(join(kept, "cache", id)) && !existsSync(join(kept, "saved.sqlite")), "another volume: only its own files of the one before are removed");
  d.close(); go?.(); web.stop(true);
}
{
  // the room an account has, as the page says it
  const GB = 1e9, r = roomOf({ max: 5 * GB, used: 3 * GB, parts: { files: GB, computers: 2 * GB, links: 0 }, more: 1 });
  ok(roomWords(r) === "3 GB of your 5 GB in Cloud are used: My files 1 GB, computers' folders 2 GB, shared links 0 B." && r.more === undefined, "the room: how much is used, and by what", roomWords(r));
  ok(roomWords(roomOf({ max: 5 * GB, used: GB, parts: { links: GB } })) === "1 GB of your 5 GB in Cloud are used: shared links 1 GB. Each shared link keeps its own copy.", "links: that each has a copy of its own is said beside their number");
  const some = roomWords(roomOf({ max: 5 * GB, used: 3 * GB, parts: { files: GB, computers: null, links: -1 } })), none = roomWords(roomOf({ max: 5 * GB, used: null }));
  ok(some === "3 GB of your 5 GB in Cloud are used: My files 1 GB." && none === "Your room in Cloud is 5 GB. How much of it is used isn't known right now.", "a number that isn't known isn't shown, and is never a 0", [some, none]);
  const sizes = [0, 999, 1000, 4096, 999_499, 1e6, 268_435_456, 999_499_999, 1e9, 1.25e9, 93.2e9, 100e9, 1234.5e9].map(roomSize);
  ok(sizes.join() === "0 B,999 B,1 KB,4.1 KB,999 KB,1 MB,268 MB,999 MB,1 GB,1.25 GB,93.2 GB,100 GB,1,235 GB", "sizes as a plan counts them: 100 GB are 100 GB", sizes);
  ok(roomWords(roomOf({ max: 256 * 2 ** 20, used: 3 * GB, parts: { computers: 3 * GB }, reading_only: true })) === "You have 3 GB in Cloud: computers' folders 3 GB.", "without a plan: what's there, not a part of a room that isn't");
  ok([null, 7, "x", [], {}, { max: "5" }, { max: -1 }, { max: 1.5 }].every((v) => roomOf(v) === undefined) && !("reading_only" in roomOf({ max: 1, reading_only: 1 })), "an answer without a room, or one that isn't understood: nothing is said of it");
  ok(tightWords(r, 2 * GB, 0) === "" && /There's 2 GB left/.test(tightWords(r, 2 * GB + 1, 0)) && tightWords(r, 3 * GB, GB) === "" && tightWords(r, 9 * GB, undefined) === "" && tightWords(roomOf({ max: 1 }), 9 * GB, 0) === "", "a folder larger than what's left, its own copy counted off: said; where a number is missing, nothing is");
  const a = readingWords(roomOf({ max: 0, reading_only: true }), "lab box", true, true), b = readingWords(roomOf({ max: 0, reading_only: true, ended: 1790000000 }), "lab box", false, false);
  ok(a === "Your account has no plan now, so nothing new is saved. You can still open the saved copy, restore it or delete it. What changes on lab box stays there, and is saved by itself once you have a plan again." && b.startsWith("Your plan ended on September ") && !/copy|lab box/.test(b), "without a plan: what stays, what isn't saved, and what happens once there's one again", [a, b]);
  ok(![a, b].some((x) => /\bdays?\b|will be (deleted|removed)/.test(x)), "…and no number of days, and no date of a deletion, is named");
}
{
  // this host's own copy put back into the folder that's saved: what isn't back yet is never taken for deleted
  const site = startSite(store), vol = await store.volume(), grant = site.give(vol), W = join(root, "back-in"), dir = join(root, "back-in-host"), names = ["a", "b", "c", "d"];
  const open = () => new Drive({ dir, host: "hostR", home: root, log: () => {}, disk: () => { if (full?.()) throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" }); }, times: { away: 0, quiet: 50, gap: 50, start: 100, retry: 100, retryMost: 200 } });
  let d = open(), full = null;
  mkdirSync(W);
  // (each file in a save of its own, so each is fetched by itself)
  for (const [i, n] of names.entries()) {
    put(W, n, randomBytes(100_000));
    if (!i) d.on({ folder: W, site: site.url, volume: vol.volume, grant, git: false, skip: [], rate: 0 });
    await until(() => d.status().saved?.files === i + 1 && d.status().state === "saved", 15_000);
  }
  const { password } = d.access(), was = Object.keys((await copyOf(vol, password)).files).sort().join(), text = readFileSync(join(W, "a"));
  const back = (o = {}) => d.restore({ folder: W, site: site.url, volume: vol.volume, grant: site.giveRead(vol), password, generation: 1, rate: 0, ...o });
  const over = () => until(() => d.status().restore?.state !== "running" && d.status().restore, 20_000);
  const lost = () => { for (const n of names) rmSync(join(W, n), { force: true }); };
  const some = () => { const n = names.filter((x) => existsSync(join(W, x))).length; return n > 0 && n < 4 ? n : 0; };
  // (asked for, as the folder isn't whole: from then on nothing is saved, also when it never began)
  back({ grant: "hr_" + "x".repeat(43) });
  const r0 = await over(); await Bun.sleep(500);
  ok(was === "a,b,c,d" && r0.why === "ended" && d.status().state === "stopped" && d.status().why === "restore", "a copy that never began to come back: nothing is saved from the folder till it's back", [was, r0, d.status()]);
  back(); await over();
  ok(await until(() => d.status().state === "saved", 5000), "…and it is once it's all there", d.status());
  // (files gone, a restore asked for and stopped in the same breath; and the host stopped before it began)
  const copied = async () => Object.keys((await copyOf(vol, password)).files).sort().join();
  rmSync(join(W, "a")); rmSync(join(W, "b")); back(); d.restoreStop();
  await Bun.sleep(1200);
  const stopped = [d.status().why, await copied()];
  d.saveNow(true); await until(async () => (await copied()) === "c,d", 10_000);
  put(W, "a", text); put(W, "b", randomBytes(100_000)); await until(async () => (await copied()) === was && d.status().state === "saved", 10_000);
  rmSync(join(W, "a")); back(); d.close(); d = open();
  await Bun.sleep(1200);
  const again = [d.status().why, await copied()];
  ok([stopped, again].every(([w, c]) => w === "restore" && c === was), "stopped, or the host itself, before the first file came: the copy keeps every file", [stopped, again]);
  back(); await over(); await until(() => d.status().state === "saved", 5000);
  {
    // (a file where a saved folder was: that folder's files aren't back)
    put(W, "in/x", "x\n"); await until(async () => (await copied()) === "a,b,c,d,in/x" && d.status().state === "saved", 10_000);
    d.set({ paused: true }); rmSync(join(W, "in"), { recursive: true }); writeFileSync(join(W, "in"), "a file\n"); back(); d.set({ paused: false });
    const r = await over(); await Bun.sleep(800);
    const held = [r?.done?.missing, d.status().why, await copied()];
    rmSync(join(W, "in")); back(); await over();
    ok(held.join("|") === "1|restore|a,b,c,d,in/x" && (await until(() => d.status().state === "saved", 10_000)) && readFileSync(join(W, "in/x"), "utf8") === "x\n", "a file where a folder of the copy was: the copy keeps what was in it, till it's back", [held, d.status()]);
    rmSync(join(W, "in"), { recursive: true }); await until(async () => (await copied()) === was && d.status().state === "saved", 10_000);
  }
  {
    // (the site gives an older version than the one this host saved last, and the browser knows of no other)
    const st = await volumeStore(vol), top = await st.get("HEAD"), first = JSON.parse(new TextDecoder().decode(top.body));
    put(W, "newest", "n\n"); await until(async () => (await copied()).includes("newest") && d.status().state === "saved", 10_000);
    const at = await st.get("HEAD"), swap = (h, etag) => st.swap("HEAD", new TextEncoder().encode(JSON.stringify(h)), etag), real = JSON.parse(new TextDecoder().decode(at.body));
    d.set({ paused: true }); rmSync(join(W, "newest"));
    await swap({ ...real, generation: real.generation - 1 }, at.etag); back(); const o1 = await over();
    await swap({ ...first, generation: real.generation }, (await st.get("HEAD")).etag); back(); const o2 = await over();
    // (the person says so of that one: into a new folder, or an empty one, and not among other files; by its name alone)
    const fresh = join(root, "older-new"), bare = join(root, "older-empty"), used = join(root, "older-used"), into = async (folder, older = first.snapshot) => { try { back({ folder, older }); } catch (e) { return e.reason ?? e.code; } return over(); };
    mkdirSync(bare); put(used, "mine", "m\n");
    const p1 = await into(fresh), p2 = await into(bare), p3 = await into(used), p4 = await into(join(root, "older-other"), real.snapshot), its = (f) => (existsSync(f) ? readdirSync(f).sort().join() : null);
    ok(p1?.state === "done" && p2?.state === "done" && its(fresh) === was && its(bare) === was && readFileSync(join(fresh, "a")).equals(readFileSync(join(W, "a"))), "the older version put back all the same, as the person says so: into a new folder, and into an empty one", [p1, p2, its(fresh), its(bare)]);
    ok(p3 === "conflict" && its(used) === "mine" && p4?.why === "moved" && !its(join(root, "older-other")), "…not into a folder with something in it, and no other version than the one it was said of", [p3, its(used), p4]);
    await swap(real, (await st.get("HEAD")).etag); back(); const o3 = await over();
    d.set({ paused: false });
    ok(o1.state === "done" && o2.why === "older" && o2.asks?.snapshot === first.snapshot && o2.asks.volume === vol.volume && typeof o2.asks.time === "number" && o3.state === "done" && existsSync(join(W, "newest")), "an older version than this host saved last, by the time inside it and whatever its number is: not put back as its own copy, though the browser knows of none later; which one it is, is said", [o1, o2, o3]);
    rmSync(join(W, "newest")); await until(async () => (await copied()) === was && d.status().state === "saved", 10_000);
  }
  {
    // (the host's clock was a day ahead at its last save; then the host is started again, with the clock right and an earlier version in the store)
    const file = join(dir, "drive", "drive.json"), st = await volumeStore(vol), seen = JSON.parse(readFileSync(file, "utf8")), k = seen.drive ?? seen.data.drive;
    const kept = k.saved.at === (await copyOf(vol, password)).snap.time_ms, ahead = Date.now() + 86_400_000;
    d.close(); k.saved.at = ahead; writeFileSync(file, JSON.stringify(seen)); d = open();
    put(W, "later", "l\n"); await until(async () => (await copied()).includes("later") && d.status().state === "saved", 10_000);
    const head = JSON.parse(new TextDecoder().decode((await st.get("HEAD")).body)), says = await openAbout(password, { host: "hostR", snapshot: head.snapshot }, head.about);
    const t1 = (await copyOf(vol, password)).snap.time_ms, ends = JSON.parse(readFileSync(file, "utf8")), k2 = ends.drive ?? ends.data.drive;
    ok(kept && t1 === ahead + 1 && k2.saved.at === t1 && k2.saved.snapshot === JSON.parse(new TextDecoder().decode((await st.get("HEAD")).body)).snapshot, "the host's own last save is remembered when it's started again: the next version's time is later than that, whatever the clock says", [kept, t1 - ahead, k2.saved]);
    ok(Number.isSafeInteger(t1) && says?.at === t1 && k2.saved.at === t1 && d.access().at === t1 && says.generation === k2.saved.generation, "a version's time is one number: inside the version, in what's sealed beside it, and in what the host remembers and tells a browser", [t1, says, k2.saved, d.access().at]);
    rmSync(join(W, "later")); await until(async () => (await copied()) === was && d.status().state === "saved", 10_000);
  }
  lost(); back({ rate: 50_000 });
  const during = await until(() => some() && d.status(), 20_000);
  d.restoreStop();
  await Bun.sleep(1500);
  const held = d.status(), left = some(), inCopy = Object.keys((await copyOf(vol, password)).files).sort().join();
  ok(during?.state === "stopped" && during.why === "restore" && during.restore.state === "running" && left && held.why === "restore" && !held.restore && inCopy === was, "stopped half way: nothing is saved from the folder, and the copy still has every file", [during, held, left, inCopy]);
  ok(readdirSync(W).every((n) => names.includes(n)), "and no half-written file is left", readdirSync(W));
  d.close(); d = open();
  let no = null; try { d.saveNow(false); } catch (e) { no = e.reason; }
  // (turned on again for this very copy: it isn't back for that)
  const anew = d.on({ folder: W, site: site.url, volume: vol.volume, grant: site.give(vol), git: false, skip: [], rate: 0 }).why;
  back({ grant: "hr_" + "x".repeat(43) }); await over();
  await Bun.sleep(800);
  ok(no === "conflict" && anew === "restore" && d.status().why === "restore" && Object.keys((await copyOf(vol, password)).files).length === 4, "the host started again, asked to save, turned on again, a second try that never began: the same", [no, anew, d.status()]);
  back();
  const r1 = await over(), after = await until(() => d.status().state === "saved" && d.status(), 10_000);
  ok(r1.state === "done" && r1.done.files + r1.done.had === 4 && r1.done.missing === 0 && after && readFileSync(join(W, "a")).equals(text) && Object.keys((await copyOf(vol, password)).files).sort().join() === was, "the rest put back: whole, and saving goes on", [r1, after]);
  put(W, "e", "e\n");
  ok(await until(async () => (await copyOf(vol, password)).files.e, 10_000), "with what's new");
  // (the rest isn't wanted: said by the person)
  lost(); rmSync(join(W, "e")); back({ rate: 50_000 });
  await until(some, 20_000);
  let busy = null; try { d.saveNow(true); } catch (e) { busy = e.reason; }
  d.restoreStop(); await Bun.sleep(300);
  const n = some(); d.saveNow(true);
  ok(busy === "conflict" && n && (await until(async () => Object.keys((await copyOf(vol, password)).files).length === n, 10_000)), "the rest isn't wanted: saved as it is, once the person says so", [busy, n, Object.keys((await copyOf(vol, password)).files)]);
  {
    // (all there, and that's written down, but maybe not on the disk: saving waits. And what's asked for next is written
    //  down anew, whichever of the two the disk has)
    await until(() => d.status().state === "saved", 10_000);
    const all = Object.keys((await copyOf(vol, password)).files).sort().join(), one = all.split(",")[0], bytes = readFileSync(join(W, one));
    let n = 0; full = () => ++n === 2; back();
    const w = await over(), waits = [n, w?.state, w?.why, d.status().state, d.status().why]; full = null;
    rmSync(join(W, one)); back({ grant: "hr_" + "x".repeat(43) }); await over(); d.close(); d = open(); await Bun.sleep(800);
    const after = [d.status().why, Object.keys((await copyOf(vol, password)).files).sort().join() === all];
    back(); await over();
    ok(waits.join() === "2,stopped,room,stopped,restore" && after.join() === "restore,true" && (await until(() => d.status().state === "saved", 10_000)) && readFileSync(join(W, one)).equals(bytes), "back whole, but not for certain on the disk: said to have stopped, and saving waits, also after a next try that's cut off", [waits, after, d.status()]);
  }
  if (process.getuid?.() !== 0) {
    // (all there, but that can't be written down in the host's own folder: not said to be done, and saving waits)
    await until(() => d.status().state === "saved", 10_000);
    back({ rate: 50_000 }); chmodSync(join(dir, "drive"), 0o500);
    const w = await over(); chmodSync(join(dir, "drive"), 0o700);
    const waits = [w?.state, w?.why, d.status().why]; back(); await over();
    ok(waits.join() === "stopped,error,restore" && (await until(() => d.status().state === "saved", 10_000)), "back whole, but that can't be written down: said to have stopped, and saving waits till another time", [waits, d.status()]);
    // (one that can't be written isn't back)
    mkdirSync(join(W, "sub")); put(W, "sub/y", "y\n");
    await until(async () => (await copyOf(vol, password)).files["sub/y"] && d.status().state === "saved", 10_000);
    rmSync(join(W, "sub", "y")); chmodSync(join(W, "sub"), 0o555); back();
    const r = await over(); await Bun.sleep(800);
    const why = d.status().why, there = !!(await copyOf(vol, password)).files["sub/y"];
    chmodSync(join(W, "sub"), 0o755); back(); await over();
    ok(r.state === "done" && r.done.missing === 1 && why === "restore" && there && (await until(() => d.status().state === "saved", 10_000)) && existsSync(join(W, "sub", "y")), "a file that couldn't be put back: the copy keeps it, and saving waits till it's there", [r, why, there, d.status()]);
  }
  // (while a save is on its way: that one ends, for what it finds may be half a copy)
  d.set({ rate: 20_000 }); put(W, "g", randomBytes(200_000));
  const going = await until(() => d.status().state === "saving" && d.status().progress, 10_000);
  back({ rate: 50_000 });
  const ended = d.status().state; await over(); d.set({ rate: 0 });
  ok(going && ended === "stopped" && (await until(async () => (await copyOf(vol, password)).files.g && d.status().state === "saved", 10_000)), "put back while a save is on its way: that one ends at once, and saving goes on after", [going, ended, d.status()]);
  rmSync(join(W, "g")); await until(async () => !(await copyOf(vol, password)).files.g && d.status().state === "saved", 10_000);
  // (into another folder: that has nothing to do with what's saved)
  put(W, "slow", randomBytes(200_000)); await until(async () => (await copyOf(vol, password)).files.slow && d.status().state === "saved", 10_000);
  back({ folder: join(root, "back-elsewhere"), rate: 10_000 });
  put(W, "f", "f\n");
  const meanwhile = await until(async () => (await copyOf(vol, password)).files.f && d.status(), 10_000);
  ok(meanwhile?.restore?.state === "running", "put back into another folder: the one that's saved goes on being saved meanwhile", meanwhile);
  d.close(); site.stop();
}
{
  // many files, stopped among them, and killed: what's there is whole, and another time goes on from it; what the person
  // changed or wrote meanwhile stays
  const site = startSite(store), vol = await store.volume(), src = join(root, "among-src"), N = 3000, text = (i) => `${i} `.repeat(200);
  for (let i = 0; i < N; i++) put(src, `d/f${i}`, text(i));
  await saveIn(vol, src);
  const d = new Drive({ dir: join(root, "among-host"), host: "hostC", home: root, log: () => {}, restoreRate: 1e9, times: { away: 0, quiet: 50, gap: 50, start: 100, retry: 100, retryMost: 200 } });
  for (const how of ["stopped", "killed"]) {
    const T = join(root, `among-${how}`), at = (i) => join(T, `d/f${i}`), names = () => { try { return readdirSync(join(T, "d")); } catch { return []; } };
    const back = () => d.restore({ folder: T, site: site.url, volume: vol.volume, grant: site.giveRead(vol), password: PASS, generation: 1, rate: 0 });
    back();
    const c = d.putter, gone = new Promise((r) => c.once("exit", r));
    for (const end = Date.now() + 30_000; names().length < 100 && Date.now() < end; ) await new Promise((r) => setImmediate(r));
    if (how === "stopped") d.restoreStop(); else c.kill("SIGKILL");
    await gone; await until(() => !d.putter, 5000);
    const there = names().filter((n) => n.startsWith("f")).map((n) => Number(n.slice(1))), beside = names().length - there.length, whole = there.every((i) => readFileSync(at(i), "utf8") === text(i));
    ok(there.length >= 80 && there.length < N && whole && (how === "stopped" ? beside === 0 : beside <= 10), `${how} among many files: each is whole or isn't there`, [there.length, beside, whole]);
    const has = there[0], lacks = Array.from({ length: N }, (_, i) => i).find((i) => !there.includes(i));
    writeFileSync(at(has), "changed\n"); writeFileSync(at(lacks), "mine\n");
    back();
    const r = await until(() => d.status().restore?.state === "done" && d.status().restore.done, 60_000);
    const right = Array.from({ length: N }, (_, i) => i).filter((i) => readFileSync(at(i), "utf8") === (i === has ? "changed\n" : i === lacks ? "mine\n" : text(i))).length;
    ok(r?.kept === 2 && r.missing === 0 && r.had === there.length - 1 && r.files === N - there.length - 1 && right === N, "…and another time goes on from there, and leaves what the person changed or wrote meanwhile", [r, there.length, right]);
  }
  d.close(); site.stop();
}
{
  // stopped in the middle of a file: that one is finished first, so the folder has whole files and nothing else. Killed there,
  // as when the machine loses its power: its name has nothing, never half of it, and another time brings it whole
  const site = startSite(store), vol = await store.volume(), src = join(root, "cut-src"), bytes = randomBytes(60 << 20);
  put(src, "large", bytes); await saveIn(vol, src);
  const d = new Drive({ dir: join(root, "cut-host"), host: "hostC", home: root, log: () => {}, restoreRate: 1e9, times: { away: 0, quiet: 50, gap: 50, start: 100, retry: 100, retryMost: 200 } });
  for (const how of ["stopped", "killed"]) {
    const T = join(root, `cut-${how}`), name = join(T, "large"), half = () => readdirSync(T).find((n) => /^\.sb-[0-9a-f]{12}\.restoring$/.test(n));
    mkdirSync(T);
    const back = () => d.restore({ folder: T, site: site.url, volume: vol.volume, grant: site.giveRead(vol), password: PASS, generation: 1, rate: 0 });
    back();
    const c = d.putter, gone = new Promise((r) => c.once("exit", r));
    // (watched without a pause: a file is written in a few hundredths of a second)
    let begun = false;
    for (const end = Date.now() + 30_000; !begun && Date.now() < end; ) { await new Promise((r) => setImmediate(r)); for (const e = Date.now() + 5; !begun && Date.now() < e; ) begun = !!half(); }
    const none = !existsSync(name);
    if (how === "stopped") d.restoreStop(); else c.kill("SIGKILL");
    await gone;
    const names = readdirSync(T), whole = existsSync(name) && readFileSync(name).equals(bytes);
    if (how === "stopped") ok(begun && none && whole && names.join() === "large", "stopped in the middle of a file: it's finished first, and no half-written one is left", [begun, none, whole, names]);
    else ok(begun && none && !names.includes("large"), "killed in the middle of a file: nothing under its name", [begun, none, names]);
    await until(() => !d.putter, 5000);
    back(); await until(() => d.status().restore?.state === "done", 30_000);
    ok(readFileSync(name).equals(bytes) && (await d.status().restore.done.missing) === 0, `${how}, then put back again: whole`, d.status().restore);
  }
  d.close(); site.stop();
}
{
  // (a file made after the first save walked the folder, and before anything watched it)
  const site = startSite(store), vol = await store.volume(), grant = site.give(vol), W = join(root, "between"); put(W, "one.txt", "one\n");
  const d = new Drive({ dir: join(root, "between-host"), host: "hostW", home: root, log: () => {}, times: { away: 0, quiet: 100, gap: 300, start: 100 } });
  site.slow = 1500;
  d.on({ folder: W, site: site.url, volume: vol.volume, grant, git: false, skip: [], rate: 0 });
  await until(() => site.asked, 10_000);
  put(W, "two.txt", "two\n"); site.slow = 0;
  const first = await until(() => d.status().saved, 15_000), state = d.status().state;
  ok(first?.files === 1 && state === "saved" && (await until(() => d.status().saved.files === 2, 10_000)), "a file made between the first look and the watch is saved soon after, by itself", [first, state, d.status()]);
  d.close(); site.stop();
}
if (process.getuid?.() !== 0) {
  // (the host's own folder can't be written when a save ends)
  const W = join(root, "shut-work"), dir = join(root, "shut-host"), fake = join(root, "fake.mjs"); put(W, "a.txt", "a\n");
  writeFileSync(fake, `for await (const l of console) { console.log(JSON.stringify((await import("node:fs")).existsSync(import.meta.path + ".room") ? { failed: { code: "room", message: "no room" } } : { done: { snapshot: "x", generation: 1, time: 5, files: 3, bytes: 3, left: { big: 0, bigBytes: 0, other: 0, unreadable: 0, folders: 0, names: [] }, again: false, folders: [], steps: 0 } })); process.exit(0); }`);
  let none = false;
  const d = new Drive({ dir, host: "hostN", home: root, log: () => {}, disk: () => { if (none) throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" }); }, times: { away: 0, quiet: 50, gap: 50, start: 50, retry: 200, retryMost: 300 }, saver: { command: process.execPath, args: [fake] } });
  d.on({ folder: W, site: "http://127.0.0.1:1", volume: "v_x", grant: "hd_" + "n".repeat(43), git: false, skip: [], rate: 0 });
  chmodSync(join(dir, "drive"), 0o500);
  const said = await until(() => (d.status().state === "stopped" ? d.status() : null), 10_000);
  chmodSync(join(dir, "drive"), 0o700);
  ok(said?.why === "error" && !said.saved && (await until(() => d.status().saved?.files === 3 && d.status().state === "saved", 10_000)), "what a save did can't be written down: said, and tried again", [said, d.status()]);
  const said2 = ["ENOSPC", "EDQUOT", "SQLITE_FULL", "EIO"].map((code) => refusal(Object.assign(new Error("x"), { code })).code).join();
  ok(said2 === "room,room,room,error", "no room, told apart from the disk's other errors", said2);
  // (the saving process says that computer's disk is full: said, and tried again)
  writeFileSync(fake + ".room", "x");
  put(W, "b.txt", "b\n"); d.saveNow(false);
  const room = await until(() => (d.status().why === "room" ? d.status() : null), 10_000);
  rmSync(fake + ".room");
  ok(room?.state === "stopped" && (await until(() => d.status().state === "saved", 10_000)), "no room on the host's own disk: said as that, and tried again", [room, d.status()]);
  // (the folder is saved, and there's no room to write that down here)
  none = true; d.saveNow(false);
  const unsaid = await until(() => (d.status().state === "stopped" ? d.status() : null), 10_000);
  none = false;
  ok(unsaid?.why === "room" && (await until(() => d.status().state === "saved", 10_000)), "no room for the host's own record of a save: said as that, and tried again", [unsaid, d.status()]);
  d.close();
}
{
  // (a save that ends for folders with too many files, and the counting after it, as the saving process is asked and answers)
  const W = join(root, "full-work"), out = join(root, "looks.jsonl"), fake = join(root, "full.mjs"), full = [{ path: "frames", files: 350_000 }]; put(W, "a.txt", "a\n"); put(root, "full-other/a.txt", "a\n");
  writeFileSync(fake, `import { appendFileSync } from "node:fs"; for await (const l of console) { const o = JSON.parse(l); if (o.look) appendFileSync(${JSON.stringify(out)}, JSON.stringify(o.look.stopped ?? null) + "\\n"); console.log(JSON.stringify(o.look ? { done: { files: 1, stopped: null } } : { failed: { code: "many", message: "too many files in one folder", full: ${JSON.stringify(full)} } })); process.exit(0); }`);
  const logs = [], d = new Drive({ dir: join(root, "full-host"), host: "hostN", home: root, log: (s) => logs.push(s), times: { away: 0, quiet: 50, gap: 50, start: 50, retry: 60_000 }, saver: { command: process.execPath, args: [fake] } });
  d.on({ folder: W, site: "http://127.0.0.1:1", volume: "v_x", grant: "hd_" + "n".repeat(43), git: false, skip: [], rate: 0 });
  const said = await until(() => (d.status().state === "stopped" ? d.status() : null), 10_000);
  await d.look({ folder: W, git: false, skip: [] }); await d.look({ folder: join(root, "full-other"), git: false, skip: [] });
  const asked = readFileSync(out, "utf8").trim().split("\n");
  ok(said?.why === "many" && JSON.stringify(said.full) === JSON.stringify(full) && asked[0] === JSON.stringify(full) && asked[1] === "null" && logs.length > 0 && !logs.join().includes("frames"), "a save that stops for a folder with too many files: the status names it, and that folder counted again is told of it, no other", [said, asked]);
  d.close();
}
{
  // the place has versions and no HEAD: a host says so and leaves it, also one started again; with HEAD there it goes on
  const site = startSite(store), vol = await store.volume(), grant = site.give(vol), W = join(root, "nohead-work"), dir = join(root, "nohead-host"), data = join(root, "store", "data");
  put(W, "a.txt", "a\n");
  const open = () => new Drive({ dir, host: "hostH", home: root, log: () => {}, times: { away: 0, quiet: 50, gap: 50, start: 50, retry: 60_000, retryMost: 60_000 } });
  let d = open();
  d.on({ folder: W, site: site.url, volume: vol.volume, grant, git: false, skip: [], rate: 0 });
  await until(() => d.status().state === "saved", 20_000);
  const its = () => readdirSync(data, { recursive: true }).filter((p) => p.includes(vol.volume) && /\/(HEAD~$|repo\/)/.test(decodeURIComponent(p)) && statSync(join(data, p)).isFile()).sort(), was = its(), at = join(data, was.find((p) => decodeURIComponent(p).endsWith("/HEAD~"))), bytes = readFileSync(at);
  rmSync(at); put(W, "b.txt", "b\n"); d.saveNow(false);
  const stopped = () => until(() => (d.status().state === "stopped" ? d.status().why : null), 20_000), one = await stopped();
  d.close(); d = open(); const two = await stopped(), left = its();
  writeFileSync(at, bytes); d.saveNow(false);
  ok(one === "broken" && two === "broken" && left.length === was.length - 1 && left.every((p) => was.includes(p)) && (await until(() => d.status().state === "saved", 20_000)) && d.status().saved.files === 2, "a place with versions and no HEAD: the host stops, says so and writes nothing there", [one, two, was.length, left.length, d.status()]);
  // (its copy removed just as a save, or one that puts it back, has been given access: it reads what's half gone)
  const ends = [], rg = site.giveRead(vol), password = d.access().password;
  for (const [end, start, says] of [
    [() => { site.down = true; }, () => d.saveNow(false), stopped],
    [() => site.grants.delete(grant), () => d.saveNow(false), stopped],
    [() => site.grants.delete(rg), () => d.restore({ folder: join(root, "nohead-back"), site: site.url, volume: vol.volume, grant: rg, password, generation: 0, rate: 0 }), () => until(() => (d.status().restore?.state === "stopped" ? d.status().restore.why : null), 20_000)],
  ]) {
    site.given = () => { site.given = null; rmSync(at); end(); };
    start(); ends.push(await says());
    site.down = false; writeFileSync(at, bytes);
    if (ends.length === 1) { d.saveNow(false); await until(() => d.status().state === "saved", 20_000); }
  }
  ok(ends.join() === "broken,ended,ended", "a copy that's being removed as it's read: the host says that its access has ended; that it can't be read, if the site can't be asked", ends);
  d.close(); site.stop();
}
{
  // a place with little room: it stops there, and what was saved stays
  const small = await startStore(join(root, "small"), { SB_STORE_QUOTA_BYTES: "2000000" }), site = startSite(small), vol = await small.volume(), grant = site.give(vol);
  const dir = join(root, "small-host"), W = join(root, "small-work");
  put(W, "ok.txt", "ok\n");
  const d = new Drive({ dir, host: "hostS", home: root, log: () => {}, times: { away: 0, quiet: 200, gap: 100, start: 100 } });
  d.on({ folder: W, site: site.url, volume: vol.volume, grant, git: false, skip: [], rate: 0 });
  await until(() => d.status().state === "saved", 20_000);
  put(W, "large.bin", randomBytes(3 << 20));
  const full = await until(() => (d.status().why === "full" ? d.status() : null), 20_000);
  const t = await small.mint(vol, { mode: "ro" }), s = new VolumeStore({ volume: vol.volume, creds: async () => t, pace: new Pace(0) });
  ok(full?.state === "stopped" && full.saved.files === 1 && !!(await s.get("HEAD")), "the place is full: it stops and says so, and the version before is there", full);
  d.close(); site.stop(); small.stop();
}
{
  // the account's room given in parts: the next one is asked for in the middle of a save; none left; and an older site
  const key = join(root, "parts.key"), secret = randomBytes(32);
  writeFileSync(key, secret, { mode: 0o600 });
  const big = await startStore(join(root, "parts"), {}, ["--admin-key-file", key]), vol = await big.volume();
  const budget = async (b) => { const t = String(Math.floor(Date.now() / 1000)), body = JSON.stringify({ volume: vol.volume, ...(b === undefined ? {} : { b }) }); const r = await fetch(`${big.url}/v1/budget`, { method: "POST", body, headers: { "x-sb-time": t, authorization: `SBAdmin ${createHmac("sha256", secret).update(`sb-admin-budget\n${t}\n${createHash("sha256").update(body).digest("hex")}`).digest("base64url")}` } }); if (!r.ok) throw new Error(`the budget: ${r.status} ${await r.text()}`); return r.json(); };
  const MB = 1e6, MARGIN = 2 * MB, site = { room: 0, part: 4 * MB, whose: "account", parts: true, asked: [], given: [], on: [] };
  const web = Bun.serve({ port: 0, hostname: "127.0.0.1", async fetch(req) {
    const body = await req.json(); site.asked.push(body); site.on.push(d.status());
    const has = (await budget()).stored.bytes, may = Math.max(0, Math.min(site.part, site.room - has));
    if (site.parts) await budget(has + may + MARGIN);
    const access = await big.mint(vol);
    if (site.parts) site.given.push(may);
    return Response.json({ ...access, ...(site.parts ? { may_add: may, ...(may ? {} : { full: site.whose }) } : {}) });
  } });
  const dir = join(root, "parts-host"), W = join(root, "parts-work"), said = [], grant = "hd_" + "p".repeat(43), at = `http://127.0.0.1:${web.port}`;
  // (one file for each step of a save: each is as large as a step)
  const files = (n, from = 0) => { for (let i = from; i < from + n; i++) put(W, `f${i}.bin`, randomBytes(3 * MB)); };
  const spy = join(root, "parts-saver.ts"); // (steps of 3 MB, else as it is)
  writeFileSync(spy, readFileSync(new URL("../../../host/src/drive/saver.ts", import.meta.url), "utf8").replaceAll('from "./', `from "${new URL("../../../host/src/drive/", import.meta.url).pathname}`).replace('import("./core-module.ts")', `import("${new URL("../../../host/src/drive/core-module.ts", import.meta.url).pathname}")`).replace("mayAdd:", "step: { bytes: 3_000_000 }, mayAdd:"));
  const open = () => new Drive({ dir, host: "hostP", home: root, log: () => {}, changed: (s) => said.push(s), times: { away: 0, quiet: 200, gap: 100, start: 100, retry: 100, retryMost: 1500, full: 600_000 }, saver: { command: process.execPath, args: [spy] } });
  let d = open();
  const names = async () => Object.keys((await copyOf(vol, d.access().password, big)).files).sort().join();
  files(4); site.room = 40 * MB;
  d.on({ folder: W, site: at, volume: vol.volume, grant, git: false, skip: [], rate: 0 });
  await until(() => d.status().state === "saved" || d.status().state === "stopped", 30_000);
  ok(d.status().state === "saved" && d.status().saved.files === 4 && !d.status().mixed && site.given.length >= 3 && site.asked.every((b) => b.parts === true), "12 MB of new files with 4 MB of room at a time: the next part is asked for at once, and one save has it all", [d.status(), site.given]);
  // (as it is when the next part is asked for: the host tells of a change twice a second at most, and a fast computer is done by then)
  ok(!site.on[0].mixed && site.on.slice(1).some((s) => s.mixed && s.state === "saving") && !JSON.parse(readFileSync(join(dir, "drive", "drive.json"), "utf8")).drive?.mixed, "…on the way it's known that the copy isn't finished, and at the end that it is");
  // (no part left, in the middle)
  site.room = (await budget()).stored.bytes + 5 * MB; site.given.length = 0; said.length = 0;
  files(3, 4);
  await until(() => d.status().why === "full", 30_000);
  const cut = d.status(), n1 = site.given.length;
  ok(cut.state === "stopped" && cut.whose === "account" && cut.mixed === true && cut.saved.files === 4, "no room left in the middle of a save: it stops, says why, and that the copy isn't finished", cut);
  const has = await names();
  ok(["f0.bin", "f1.bin", "f2.bin", "f3.bin"].every((f) => has.includes(f)) && /f[456]\.bin/.test(has) && !["f4.bin", "f5.bin", "f6.bin"].every((f) => has.includes(f)), "…the copy opens whole, with a part of what's new", has);
  d.close(); d = open();
  ok(d.status().mixed === true, "…and the host started again still knows it");
  await until(() => d.status().why === "full", 30_000);
  said.length = 0; const b1 = (await budget()).stored.bytes; await until(() => site.given.length > n1 + 4 && d.status().why === "full", 20_000);
  ok(d.status().why === "full" && (await budget()).stored.bytes === b1 && !said.some((s) => s.progress), "none left: it asks again by itself, in minutes and not in hours, and doesn't begin to send meanwhile", [d.status(), site.given, said.filter((s) => s.progress).length]);
  // (the person's own limit)
  site.whose = "computer"; await until(() => d.status().whose === "computer", 20_000);
  ok(d.status().whose === "computer", "the person's own limit for this computer: known as that", d.status());
  // (only taking away)
  const five = [4, 5, 6].filter((i) => !has.includes(`f${i}.bin`)).map((i) => `f${i}.bin`);
  for (const f of [...five, "f0.bin"]) rmSync(join(W, f));
  await until(() => d.status().state === "saved" && d.status().saved.files < 7 && !d.status().mixed, 30_000);
  ok(d.status().state === "saved" && !d.status().mixed && !(await names()).includes("f0.bin"), "with no room at all, a save that only takes away goes through", d.status());
  // (tidied up with no room: a name changed and a file deleted, beside a new note and a file that was changed as it moved)
  renameSync(join(W, "f1.bin"), join(W, "other.bin")); rmSync(join(W, "f2.bin")); put(W, "note.txt", "new\n");
  renameSync(join(W, "f3.bin"), join(W, "g3.bin")); appendFileSync(join(W, "g3.bin"), "more");
  await until(() => d.status().why === "full" && d.status().mixed, 30_000);
  const tidy = (await names()).split(",");
  ok(d.status().why === "full" && d.status().mixed && tidy.includes("other.bin") && !tidy.includes("f1.bin") && !tidy.includes("f2.bin"), "with no room, a new name and a deletion are saved beside what has to wait, and it still says that it's full", [d.status(), tidy]);
  ok(tidy.includes("f3.bin") && !tidy.includes("g3.bin") && !tidy.includes("note.txt"), "…and what was saved of a file that waits under another name stays", tidy);
  // (room again)
  site.room = (await budget()).stored.bytes + 40 * MB; files(2, 10);
  await until(() => d.status().state === "saved" && d.status().saved.files === 8 - five.length, 30_000);
  ok(d.status().state === "saved" && !d.status().mixed, "room again: saved", d.status());
  // (an older site: no parts, so what stops there is the store's own limit, and it waits as before)
  site.parts = false; await budget((await budget()).stored.bytes + MB); files(1, 20);
  await until(() => d.status().why === "full", 30_000);
  const older = d.status(), n2 = site.asked.length; await Bun.sleep(3000);
  ok(older.why === "full" && older.whose === undefined && site.asked.length === n2, "a site that gives no parts: full, and asked again only after hours", [older, site.asked.length - n2]);
  d.close(); web.stop(true); big.stop();
}
{
  // what comes in keeps to the rate, also when each object comes in one piece
  const vol = await store.volume(), rw = await store.mint(vol), all = (o) => new VolumeStore({ volume: vol.volume, creds: async () => rw, pace: new Pace(0), ...o }), keys = Array.from({ length: 15 }, (_, i) => `repo/p${i}`);
  for (const k of keys) await all().create(k, randomBytes(10_000));
  const s = all({ inPace: new Pace(100_000) }), t0 = Date.now();
  for (const k of keys) await s.get(k);
  ok(Date.now() - t0 >= 1380, "the pace of a copy put back: 150 kB in small objects at 100 kB/s waits for all but the last", Date.now() - t0);
}
{
  // files deleted by hand: the status asks, the person's word is kept until a save has done it, also over a restart
  const vol = await store.volume(), dir = join(root, "gone-host"), W = join(root, "gone-work"), grant = "hd_" + "o".repeat(43); let up = true;
  const web = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: async () => (up ? Response.json(await store.mint(vol)) : new Response("no", { status: 502 })) });
  for (let i = 0; i < 6; i++) put(W, `big/f${i}.txt`, `file ${i}`);
  put(W, "a.txt", "a"); put(W, "b.txt", "b");
  // (its "day" is half a second)
  const open = () => new Drive({ dir, host: "hostG", home: root, log: () => {}, times: { away: 500, quiet: 100, gap: 100, start: 100, every: 300, unwatched: 300, retry: 100, retryMost: 300 } });
  let d = open();
  const names = async () => Object.keys((await copyOf(vol, d.access().password)).files).sort().join(), whole = "a.txt,b.txt,big/f0.txt,big/f1.txt,big/f2.txt,big/f3.txt,big/f4.txt,big/f5.txt", fails = (f) => { try { f(); return ""; } catch (e) { return String(e.reason ?? e.code ?? e.message); } };
  d.on({ folder: W, site: `http://127.0.0.1:${web.port}`, volume: vol.volume, grant, git: false, skip: [], rate: 0 });
  await until(() => d.status().state === "saved", 20_000);
  rmSync(join(W, "big"), { recursive: true });
  await until(() => d.status().away?.asks, 20_000);
  const q = d.status().away;
  ok(q.asks.files === 6 && q.asks.folders[0].path === "big" && !q.answered && (await names()) === whole, "a folder deleted by hand: the host's status asks, and the copy has it", q);
  ok(fails(() => d.answer({ keep: false, n: q.n - 1 })) === "conflict" && fails(() => d.answer({ keep: false, kept: true })) === "conflict" && !d.status().away.answered, "an answer to another question than the one that's open isn't taken", d.status().away);
  up = false; d.answer({ keep: true, n: q.n });
  ok(d.status().away.answered === true, "answered while the site can't be reached: known as answered");
  d.close(); d = open();
  ok(d.status().away.answered === true && d.status().away.n === q.n, "…also after a restart", d.status().away);
  up = true; d.saveNow(false);
  await until(() => d.status().away?.kept, 20_000); await until(() => d.status().state === "saved", 20_000);
  ok(d.status().away.kept.files === 6 && !d.status().away.asks && !d.status().away.answered && (await names()) === whole, "kept in Cloud: it stays in the copy, and nobody is asked again", d.status().away);
  d.answer({ keep: false, kept: true });
  await until(() => !d.status().away && d.status().state === "saved", 20_000);
  ok(!d.status().away && (await names()) === "a.txt,b.txt", "and out of the copy when the person says that later", [d.status().away, await names()]);
  // (empty on purpose, said by the person: at once)
  rmSync(join(W, "a.txt")); rmSync(join(W, "b.txt"));
  await until(() => d.status().why === "empty", 20_000);
  d.saveNow(true); await until(() => d.status().state === "saved" && d.status().saved.files === 0, 20_000);
  ok(d.status().saved.files === 0 && !d.status().away, "an empty folder saved as it is, by the person's word: nothing more is asked", d.status());
  d.close(); web.stop(true);
}
{
  // "save it empty" is said once: it ends with the first look, however that save ends, and by itself when no look comes for long
  const W = join(root, "word-work"), out = join(root, "word.jsonl"), fake = join(root, "word.mjs"); put(W, "a.txt", "a\n");
  writeFileSync(fake, `import { appendFileSync, existsSync } from "node:fs"; for await (const l of console) { const { job } = JSON.parse(l); appendFileSync(${JSON.stringify(out)}, JSON.stringify([job.emptied, job.goes, job.asked]) + "\\n"); if (existsSync(import.meta.path + ".off")) console.log(JSON.stringify({ failed: { code: "site", message: "offline", status: 502 } })); else { console.log(JSON.stringify({ away: { kept: { files: 1, bytes: 1, folders: [] } } })); console.log(JSON.stringify({ failed: { code: "QuotaExceeded", message: "full", status: 403 } })); } process.exit(0); }`);
  const d = new Drive({ dir: join(root, "word-host"), host: "hostN", home: root, log: () => {}, times: { away: 500, goes: 1500, quiet: 50, gap: 50, start: 50, retry: 60_000, retryMost: 60_000, full: 60_000 }, saver: { command: process.execPath, args: [fake] } });
  const orders = () => { try { return readFileSync(out, "utf8").trim().split("\n"); } catch { return []; } }, next = async (f) => { const n = orders().length; f(); await until(() => orders().length > n && d.status().state !== "saving", 10_000); return orders().at(-1); };
  const first = await next(() => d.on({ folder: W, site: "http://127.0.0.1:1", volume: "v_x", grant: "hd_" + "n".repeat(43), git: false, skip: [], rate: 0 }));
  const said = await next(() => d.saveNow(true)), then = await next(() => d.saveNow(false));
  ok(first === "[false,false,false]" && said === "[true,true,true]" && then === "[true,false,true]", "what's gone goes at once in the save it was said for, and in none after it, also when that one ends for want of room", [first, said, then]);
  writeFileSync(fake + ".off", "");
  const off = await next(() => d.saveNow(true)), soon = await next(() => d.saveNow(false));
  await new Promise((r) => setTimeout(r, 1600));
  const late = await next(() => d.saveNow(false));
  ok(off === "[true,true,true]" && soon === "[true,true,true]" && late === "[true,false,true]", "said while there's no network: it holds for a while, not for whatever is gone much later", [off, soon, late]);
  d.close();
}
{
  // how fast (drive/line.ts): what the person asked for goes as fast as the line allows, what goes by itself is quiet, and a rate
  // of their own is that one
  const got = join(root, "way.txt"), fake = join(root, "way.mjs"), W = join(root, "way-work"); put(W, "a.txt", "a\n"); writeFileSync(got, "");
  // (a save that is over once a file named go is there, and fails when that says so)
  writeFileSync(fake, `import { appendFileSync, existsSync, readFileSync, rmSync } from "node:fs"; let b = ""; process.stdin.on("data", (d) => { b += d; for (let i; (i = b.indexOf("\\n")) >= 0; b = b.slice(i + 1)) { const m = JSON.parse(b.slice(0, i)); appendFileSync(${JSON.stringify(got)}, (m.hurry ? "hurry" : m.gently ? "gently" : (m.way ?? "none") + " " + m.rate) + "\\n"); } });
setInterval(() => { if (!existsSync(${JSON.stringify(got + ".go")})) return; const no = readFileSync(${JSON.stringify(got + ".go")}, "utf8") === "fail"; rmSync(${JSON.stringify(got + ".go")}); process.stdout.write(JSON.stringify(no ? { failed: { message: "no line", status: 0 } } : { done: { time: 1, files: 1, bytes: 2, left: {}, folders: [], generation: 1 } }) + "\\n", () => process.exit(0)); }, 10);`);
  const d = new Drive({ dir: join(root, "way-host"), host: "hostW", home: root, log: () => {}, times: { quiet: 50, gap: 50, start: 50, retry: 50 }, saver: { command: process.execPath, args: [fake] } });
  const said = () => readFileSync(got, "utf8").trim().split("\n"), begun = (n) => until(() => said().filter(Boolean).length >= n, 20_000), go = async (how = "") => { writeFileSync(got + ".part", how); renameSync(got + ".part", got + ".go"); await until(() => !existsSync(got + ".go"), 20_000); };
  d.on({ folder: W, site: "http://127.0.0.1:1", volume: "v_way", grant: "hd_" + "w".repeat(43), git: false, skip: [], rate: RATE_DEFAULT });
  await begun(1); await go(); await until(() => d.status().state !== "saving", 20_000);
  d.heard(); await begun(2); d.saveNow(false); await begun(3); await go(); await begun(4); await go(); await until(() => d.status().state !== "saving", 20_000);
  d.saveNow(false); await begun(5); await go("fail"); await begun(6); await go(); await until(() => d.status().state !== "saving", 20_000);
  d.set({ rate: 70_000 }); await begun(7);
  const B = join(root, "way-back"), back = (rate) => d.restore({ folder: B, site: "http://127.0.0.1:1", volume: "v_other", grant: "hr_" + "w".repeat(43), password: "p".repeat(43), generation: 1, rate });
  const none = (() => { try { d.restoreGently(); return "no word"; } catch (e) { return e.reason; } })();
  back(RESTORE_RATE); await begun(8); const hard = d.status().restore, soft = d.restoreGently().restore; await begun(9); d.restoreStop(); await until(() => d.status().restore?.state !== "running", 20_000); back(80_000); await begun(10); const plain = d.restoreGently().restore; d.restoreStop(); d.close();
  const all = said();
  ok(JSON.stringify(all) === JSON.stringify(["wait 1000000", "quiet 1000000", "hurry", "wait 1000000", "wait 1000000", "quiet 1000000", "none 70000", "all 5000000", "gently", "none 80000"]) && none === "conflict" && hard?.gentle === false && soft?.gentle === true && plain && !("gentle" in plain), "how fast: what the person asked for, what goes by itself, one they begin to wait for, one tried again after a failure, a rate of their own, and a copy put back: with no brake, gently once they say so, or at a rate of their own", [all, none, hard, soft, plain]);
}
{
  // what the saving process is started with: nothing of the host's own environment, and none of what's secret
  const W = join(root, "env-work"), out = join(root, "started.json"), spy = join(root, "spy.mjs"), grant = "hd_" + "g".repeat(43);
  put(W, "a.txt", "a\n");
  writeFileSync(spy, `import { writeFileSync } from "node:fs"; for await (const l of console) { writeFileSync(process.argv[2], JSON.stringify({ env: process.env, argv: process.argv, job: JSON.parse(l) })); console.log(JSON.stringify({ failed: { code: "error", message: "a stand-in" } })); process.exit(0); }`);
  process.env.HOST_OWN_SECRET = "not for it";
  const said = [], d = new Drive({ dir: join(root, "env-host"), host: "hostE", home: root, log: (t) => said.push(t), times: { away: 0, quiet: 100, gap: 100, start: 100 }, saver: { command: process.execPath, args: [spy, out] } });
  d.on({ folder: W, site: "http://127.0.0.1:1", volume: "v_x", grant, git: false, skip: [], rate: 0 });
  await until(() => d.status().state === "stopped", 10_000);
  const st = JSON.parse(readFileSync(out, "utf8")), pass = d.access().password, open = JSON.stringify([st.env, st.argv, said, d.status()]);
  ok(st.job.job.password === pass && !open.includes(pass) && !open.includes(grant) && !JSON.stringify(st.job).includes(grant) && !("HOST_OWN_SECRET" in st.env), "the saving process: its password by its input only; not in its arguments, its environment, a log line or the status", [Object.keys(st.env), said]);
  delete process.env.HOST_OWN_SECRET;
  d.close();
}
{
  // the packaged program: the core is in it, and it saves by itself
  const { buildHost } = await import("../../../host/build.ts"), { platformKey } = await import("../../../host/src/release/upgrade.ts");
  const key = randomBytes(32).toString("base64"), [exe] = buildHost({ out: join(root, "exe"), targets: [platformKey()], keys: { active: key, recovery: "" } });
  const W = join(root, "exe-work"), site = startSite(store), vol = await store.volume();
  put(W, "a.txt", "packaged\n");
  const d = new Drive({ dir: join(root, "exe-host"), host: "hostX", home: root, log: () => {}, saver: { command: exe, args: ["drive-saver"] } });
  d.on({ folder: W, site: site.url, volume: vol.volume, grant: site.give(vol), git: false, skip: [], rate: 0 });
  await until(() => d.status().saved || d.status().state === "stopped", 30_000);
  ok(d.status().saved?.files === 1 && same((await copyOf(vol, d.access().password)).files, { "a.txt": "packaged\n" }), "the packaged program saves the same way", d.status());
  d.close(); site.stop();
}
done();
