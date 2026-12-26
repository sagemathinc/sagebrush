// The host's part of saving a folder to the person's cloud (host/src/drive/drive.ts, its verbs): turned on by a paired
// browser, told of changes, paused, off; what it makes of the site's answers, and of others' in its place; when it saves;
// what the saving process is started with; and the packaged program doing it. What a save does is in test-drive.mjs.
//   bun web/cloud/hostdrive/test-drive-host.mjs
// ci: checks.2 order=60 runner=bun
import { randomBytes } from "node:crypto";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Drive, siteOrigin } from "../../../host/src/drive/drive.ts";
import { Pace, VolumeStore } from "../../../host/src/drive/s3.ts";
import { startHost } from "../../../host/src/main.ts";
import { ERR } from "../../../host/src/protocol.ts";
import { newDevice, pairedClient } from "../../../host/test/client.mjs";
import { check, until } from "../../../host/test/kit.mjs";
import { startSite, startStore, workshop } from "./drive-kit.mjs";

const { ok, done } = check("drive-host");
const root = mkdtempSync(join(tmpdir(), "sbdriveh-"));
const { store, put, copyOf, same } = await workshop(root);
{
  const home = join(root, "home"), dir = join(home, ".sagebrush-host"), W = join(home, "work"), logs = [];
  mkdirSync(home); put(W, "one.txt", "one\n");
  const STUBS = new URL("../../../host/test/stubs/", import.meta.url).pathname;
  const times = { quiet: 300, gap: 200, longest: 2000, retry: 300, retryMost: 600, start: 300 };
  const start = () => startHost({ dir, name: "Test Box", work: W, home, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, drive: { times }, log: (s) => logs.push(s) });
  let H = start();
  const dev = newDevice();
  const connect = async (first) => (await pairedClient({ url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw, device: dev }, { kind: "browser", ...(first ? { code: H.pairingLink().code } : {}) })).client;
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
  writeFileSync(fake, `for await (const l of console) { console.log(JSON.stringify({ done: { snapshot: "x", generation: 1, time: 5, files: 3, bytes: 3, left: { big: 0, bigBytes: 0, other: 0, unreadable: 0, folders: 0, names: [] }, again: false, folders: [], steps: 0 } })); process.exit(0); }`);
  const d = new Drive({ dir, host: "hostN", home: root, log: () => {}, times: { quiet: 50, gap: 50, start: 50, retry: 200, retryMost: 300 }, saver: { command: process.execPath, args: [fake] } });
  d.on({ folder: W, site: "http://127.0.0.1:1", volume: "v_x", grant: "hd_" + "n".repeat(43), git: false, skip: [], rate: 0 });
  chmodSync(join(dir, "drive"), 0o500);
  const said = await until(() => (d.status().state === "stopped" ? d.status() : null), 10_000);
  chmodSync(join(dir, "drive"), 0o700);
  ok(said?.why === "error" && !said.saved && (await until(() => d.status().saved?.files === 3 && d.status().state === "saved", 10_000)), "what a save did can't be written down: said, and tried again", [said, d.status()]);
  d.close();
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
