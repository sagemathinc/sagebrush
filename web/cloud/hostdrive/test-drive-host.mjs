// The host's part of saving a folder to the person's cloud (host/src/drive/drive.ts, its verbs): turned on by a paired
// browser, told of changes, paused, off; what it makes of the site's answers, and of others' in its place; when it saves;
// what the saving process is started with; and the packaged program doing it. What a save does is in test-drive.mjs.
//   bun web/cloud/hostdrive/test-drive-host.mjs
// ci: checks.8 order=60 runner=bun
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Drive, siteOrigin } from "../../../host/src/drive/drive.ts";
import { Pace, VolumeStore } from "../../../host/src/drive/s3.ts";
import { startHost } from "../../../host/src/main.ts";
import { ERR } from "../../../host/src/protocol.ts";
import { newDevice, pairedClient } from "../../../host/test/client.mjs";
import { check, until } from "../../../host/test/kit.mjs";
import { refusal } from "../../../host/src/drive/saver.ts";
import { startSite, startStore, workshop } from "./drive-kit.mjs";

const { ok, done } = check("drive-host");
const root = mkdtempSync(join(tmpdir(), "sbdriveh-"));
const { store, put, copyOf, same, saveIn, PASS, volumeStore } = await workshop(root);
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
    const d = new Drive({ dir: join(root, "reach-host"), host: "hostR", home, log: () => {}, times: { reach: 400 } }), from = Date.now();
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
  ok(/can't reach http:\/\/127\.0\.0\.1:1/.test(dead.error?.message ?? "") && /refused/.test(ungiven.error?.message ?? "") && (await status()).state === "off" && !existsSync(join(dir, "drive")), "turned on for a site that isn't reached, or with a grant it doesn't take: said, nothing on and nothing kept", [dead, ungiven]);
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
  ok(!JSON.stringify(await bs()).includes(acc.password) && !JSON.stringify(await bs()).includes(rg) && !JSON.stringify(B.notes).includes(rg) && !readdirSync(join(dir2)).some((n) => n === "drive"), "neither what opens it nor the grant is told, or kept there");
  const last = (await call("drive.access")).result, now = (await copyOf(vol, acc.password)).snap.time_ms;
  ok(last.at === now && (await refusedR({ at: "now" }))?.code === ERR.BAD_PARAMS, "the host tells the time inside the version it saved last", [last.at, now]);
  await B.call("drive.restore", { ...order, folder: join(home, "older"), at: last.at + 1 });
  const r0 = await until(async () => { const x = (await bs())?.restore; return x?.folder === join(home, "older") && x.state !== "running" ? x : null; }, 20_000);
  ok(r0?.state === "stopped" && r0.why === "broken" && !existsSync(join(home, "older")), "a version older than the browser knows of isn't put back", r0);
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
  // the site's answers, and others' in its place
  let answer = () => new Response(null, { status: 404 }), asked = 0;
  const web = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: () => { asked++; return answer(); } }), at = `http://127.0.0.1:${web.port}`;
  const cut = (...parts) => () => new Response(new ReadableStream({ async start(c) { for (const p of parts) { c.enqueue(new TextEncoder().encode(p)); await Bun.sleep(60); } c.close(); } }), { status: 401, headers: { "content-type": "application/json" } });
  const W = join(root, "answers"), grant = "hd_" + "a".repeat(43); put(W, "a.txt", "a\n");
  const d = new Drive({ dir: join(root, "answers-host"), host: "hostA", home: root, log: () => {}, times: { quiet: 50, gap: 50, start: 50, retry: 100, retryMost: 200 } });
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
  // this host's own copy put back into the folder that's saved: what isn't back yet is never taken for deleted
  const site = startSite(store), vol = await store.volume(), grant = site.give(vol), W = join(root, "back-in"), dir = join(root, "back-in-host"), names = ["a", "b", "c", "d"];
  const open = () => new Drive({ dir, host: "hostR", home: root, log: () => {}, disk: () => { if (full?.()) throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" }); }, times: { quiet: 50, gap: 50, start: 100, retry: 100, retryMost: 200 } });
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
    await swap(real, (await st.get("HEAD")).etag); back(); const o3 = await over();
    d.set({ paused: false });
    ok(o1.why === "broken" && o2.why === "broken" && o3.state === "done" && existsSync(join(W, "newest")), "an older version than this host saved last, by its number or by its time: not put back as its own copy, though the browser knows of none later", [o1, o2, o3]);
    rmSync(join(W, "newest")); await until(async () => (await copied()) === was && d.status().state === "saved", 10_000);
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
  const d = new Drive({ dir: join(root, "among-host"), host: "hostC", home: root, log: () => {}, restoreRate: 1e9, times: { quiet: 50, gap: 50, start: 100, retry: 100, retryMost: 200 } });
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
  const d = new Drive({ dir: join(root, "cut-host"), host: "hostC", home: root, log: () => {}, restoreRate: 1e9, times: { quiet: 50, gap: 50, start: 100, retry: 100, retryMost: 200 } });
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
  const d = new Drive({ dir: join(root, "between-host"), host: "hostW", home: root, log: () => {}, times: { quiet: 100, gap: 300, start: 100 } });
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
  const d = new Drive({ dir, host: "hostN", home: root, log: () => {}, disk: () => { if (none) throw Object.assign(new Error("ENOSPC"), { code: "ENOSPC" }); }, times: { quiet: 50, gap: 50, start: 50, retry: 200, retryMost: 300 }, saver: { command: process.execPath, args: [fake] } });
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
  const logs = [], d = new Drive({ dir: join(root, "full-host"), host: "hostN", home: root, log: (s) => logs.push(s), times: { quiet: 50, gap: 50, start: 50, retry: 60_000 }, saver: { command: process.execPath, args: [fake] } });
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
  const open = () => new Drive({ dir, host: "hostH", home: root, log: () => {}, times: { quiet: 50, gap: 50, start: 50, retry: 60_000, retryMost: 60_000 } });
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
  const d = new Drive({ dir, host: "hostS", home: root, log: () => {}, times: { quiet: 200, gap: 100, start: 100 } });
  d.on({ folder: W, site: site.url, volume: vol.volume, grant, git: false, skip: [], rate: 0 });
  await until(() => d.status().state === "saved", 20_000);
  put(W, "large.bin", randomBytes(3 << 20));
  const full = await until(() => (d.status().why === "full" ? d.status() : null), 20_000);
  const t = await small.mint(vol, { mode: "ro" }), s = new VolumeStore({ volume: vol.volume, creds: async () => t, pace: new Pace(0) });
  ok(full?.state === "stopped" && full.saved.files === 1 && !!(await s.get("HEAD")), "the place is full: it stops and says so, and the version before is there", full);
  d.close(); site.stop(); small.stop();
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
  // what the saving process is started with: nothing of the host's own environment, and none of what's secret
  const W = join(root, "env-work"), out = join(root, "started.json"), spy = join(root, "spy.mjs"), grant = "hd_" + "g".repeat(43);
  put(W, "a.txt", "a\n");
  writeFileSync(spy, `import { writeFileSync } from "node:fs"; for await (const l of console) { writeFileSync(process.argv[2], JSON.stringify({ env: process.env, argv: process.argv, job: JSON.parse(l) })); console.log(JSON.stringify({ failed: { code: "error", message: "a stand-in" } })); process.exit(0); }`);
  process.env.HOST_OWN_SECRET = "not for it";
  const said = [], d = new Drive({ dir: join(root, "env-host"), host: "hostE", home: root, log: (t) => said.push(t), times: { quiet: 100, gap: 100, start: 100 }, saver: { command: process.execPath, args: [spy, out] } });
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
