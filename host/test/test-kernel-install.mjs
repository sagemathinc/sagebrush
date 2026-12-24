// The sagebrush program installed by the host for notebooks (host/src/kernels/program.ts, kernel.install), over the real
// transport, from a stand-in release address: offered when there's none, begun only by the person's yes, checked against
// its pinned size and SHA-256 before anything runs it, and in the host's own folder only.
//   bun host/test/test-kernel-install.mjs      (REAL=1: also the pinned release itself, about 37 MB downloaded)
// ci: checks.1 order=89 runner=bun
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { sagebrushCommand } from "../src/kernels/kernels.ts";
import { notebookProgram, ownCopy } from "../src/kernels/program.ts";
import PINNED from "../src/kernels/program.json";
import { startHost } from "../src/main.ts";
import { ERR } from "../src/protocol.ts";
import { ownEntries } from "../src/release/own.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { fakeRelease } from "./fake-release.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("kernel-install");
const root = tempHome("sbkinst-"), home = join(root, "home"), dir = join(home, ".sagebrush-host"), nb = join(home, "work", "a.ipynb");
mkdirSync(join(home, "work"), { recursive: true });
const STUBS = new URL("./stubs/", import.meta.url).pathname, R = await fakeRelease();
const ran = join(root, "ran");
const program = (v) => `#!/bin/sh\necho "$1" >> '${ran}'\n[ "$1" = --version ] && { echo "sagebrush ${v}"; exit 0; }\nexec '${process.execPath}' '${join(STUBS, "sagebrush")}' "$@"\n`;
const pin = R.put("9.8.7", program("9.8.7"));
const H = startHost({ dir, name: "Box", work: join(home, "work"), home, port: 0, origins: [], site: "https://sagebrush.space/", given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, kernels: { command: () => sagebrushCommand(dir, {}, () => null, home), program: pin }, log: () => {} });
const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
const page = async (kind = "browser") => (await pairedClient({ ...at, device: newDevice() }, { kind, code: H.pairingLink().code })).client;
const A = await page();

const no = await A.call("kernel.start", { id: "k", path: nb });
ok(no.error?.data?.reason === "no_program" && no.error.data.offer?.version === "9.8.7" && no.error.data.offer.size === pin.pinned.files[Object.keys(pin.pinned.files)[0]].size, "without the program: no_program, with what the host can install", no);
ok((await A.call("kernel.install", {})).result?.state === "none" && (await A.call("kernel.install", { start: false })).result?.state === "none" && !R.asked.length, "asking how it goes begins nothing");
ok((await A.call("kernel.install", { start: "yes" })).error?.code === ERR.BAD_PARAMS, "start is true or false");
ok((await (await page("cli")).call("kernel.install", { start: true })).error?.code === ERR.NOT_ALLOWED && !R.asked.length, "only the person's browser can begin it");
const both = await Promise.all([A.call("kernel.install", { start: true }), A.call("kernel.install", { start: true })]);
ok(both.every((r) => r.result?.state === "installing"), "begun with start: true", both);
const over = async () => { let r; await until(async () => (r = (await A.call("kernel.install", {})).result)?.state !== "installing", 10_000); return r; };
const got = await over();
ok(got?.state === "installed" && got.got === got.size && R.asked.length === 1, "downloaded once, and installed", [got, R.asked]);
ok(ownCopy(dir) === join(dir, "agents", "sagebrush-9.8.7", "sagebrush") && readdirSync(join(dir, "agents")).join() === "sagebrush-9.8.7" && readdirSync(join(dir, "agents", "sagebrush-9.8.7")).join() === "sagebrush", "in the host's own folder, nothing left over", readdirSync(join(dir, "agents")));
ok(ownEntries(dir).own.includes(join(dir, "agents")) && !existsSync(join(home, ".local")), "a folder uninstall knows, and nothing of the person's touched", ownEntries(dir).other);
const s = await A.call("kernel.start", { id: "k", path: nb });
await A.call("kernel.send", { id: "k", m: { id: 1, code: "echo hello" } });
ok(!s.error && !!(await until(() => A.notes.some((m) => m.params?.m?.text === "hello"), 8000)), "a notebook runs with it", s);
await A.call("kernel.install", { start: true });
ok(R.asked.length === 1, "once it's there it isn't downloaded again");
H.stop();

// what isn't the pinned program is never run, and nothing of it stays
const tries = async (o, d = mkdtempSync(join(root, "d-"))) => { const p = notebookProgram({ dir: d, log: () => {}, ...o }); writeFileSync(ran, ""); p.install(true); await until(() => p.install(false).state !== "installing", 10_000); return { ...p.install(false), left: existsSync(join(d, "agents")) ? readdirSync(join(d, "agents")) : [], ran: readFileSync(ran, "utf8"), p }; };
let r = await tries(R.put("1.0.1", program("1.0.1"), (b) => { const c = Buffer.from(b); c[c.length >> 1] ^= 1; return c; }));
ok(r.state === "failed" && /sha256/.test(r.error) && !r.ran && !r.left.length, "one byte changed: refused by its SHA-256, never run", r);
r = await tries(R.put("1.0.2", program("1.0.2"), (b) => Buffer.concat([b, b])));
ok(r.state === "failed" && !r.ran && !r.left.length, "larger than its pin: refused, never run", r);
r = await tries(R.put("1.0.3", program("1.0.4")));
ok(r.state === "failed" && /doesn't run here/.test(r.error) && !r.left.length, "a program that says another version: not installed", r);
r = await tries(R.put("1.0.6", `#!/bin/sh\necho "sagebrush needs 1.0.6 of its library" >&2\necho "other 1.0.6"\n`));
ok(r.state === "failed" && /doesn't run here/.test(r.error) && !r.left.length, "one that only mentions the version: not installed", r);

// what's at its place already
{
  const v = R.put("2.0.0", program("2.0.0")), at2 = (d) => join(d, "agents", "sagebrush-2.0.0"), fresh = () => { const d = mkdtempSync(join(root, "p-")); mkdirSync(join(d, "agents"), { recursive: true }); return d; };
  let d = fresh(); mkdirSync(at2(d)); writeFileSync(join(at2(d), "notes.txt"), "mine"); writeFileSync(join(at2(d), "sagebrush"), "x");
  let n = R.asked.length; r = await tries(v, d);
  ok(r.state === "failed" && /something else at .*sagebrush-2\.0\.0: move it/.test(r.error) && readFileSync(join(at2(d), "notes.txt"), "utf8") === "mine" && R.asked.length === n, "a folder there with something else in it: said, left as it is, and nothing downloaded", r);
  ok(ownEntries(d).other.includes(at2(d)), "…and not uninstall's to remove");
  d = fresh(); writeFileSync(at2(d), "a file"); r = await tries(v, d);
  ok(r.state === "failed" && readFileSync(at2(d), "utf8") === "a file", "a file there: left as it is", r);
  d = fresh(); const away = fresh(); writeFileSync(join(away, "sagebrush"), "theirs"); symlinkSync(away, at2(d)); r = await tries(v, d);
  ok(r.state === "failed" && readFileSync(join(away, "sagebrush"), "utf8") === "theirs" && ownEntries(d).other.includes(at2(d)), "a link there: what it leads to is left as it is", r);
  d = fresh(); mkdirSync(at2(d)); writeFileSync(join(at2(d), "sagebrush"), "#!/bin/sh\n"); chmodSync(join(at2(d), "sagebrush"), 0o600);
  ok(ownCopy(d) === null && sagebrushCommand(d, {}, () => "/usr/bin/sagebrush")?.[0] === "/usr/bin/sagebrush" && notebookProgram({ dir: d, log: () => {}, ...v }).install(false).state === "none", "a copy that can't be run isn't the program: the PATH's is used");
  r = await tries(v, d);
  ok(r.state === "installed" && ownCopy(d) === join(at2(d), "sagebrush"), "…and installing puts a good one in its place", r);
  // left when the host ended while it was installing
  d = fresh(); const part = join(d, "agents", ".install-sagebrush-12-1700000000000"), kept = join(d, "agents", ".install-sagebrush-12-1700000000001"), others = [".install-claude-1", "sagebrush-2.0.0.backup"];
  mkdirSync(part); writeFileSync(join(part, "sagebrush.xz.part"), "half"); mkdirSync(kept); writeFileSync(join(kept, "other.txt"), "mine");
  for (const o of others) mkdirSync(join(d, "agents", o));
  notebookProgram({ dir: d, log: () => {}, ...v });
  ok(!existsSync(part) && readFileSync(join(kept, "other.txt"), "utf8") === "mine" && others.every((o) => existsSync(join(d, "agents", o))), "a half-done install is cleared at the next start, and nothing else", readdirSync(join(d, "agents")));
  ok(ownEntries(d).other.includes(join(d, "agents", "sagebrush-2.0.0.backup")), "a folder with a name like it isn't uninstall's to remove");
}
r = await tries({ ...R.put("1.0.5", program("1.0.5")), url: `${R.url}/none` });
ok(r.state === "failed" && /404/.test(r.error), "not at its address: said", r);
r.p.install(true);
ok(r.p.install(false).state === "installing", "…and begun again when the person tries again");
await until(() => r.p.install(false).state !== "installing", 10_000);
ok(notebookProgram({ dir: root, log: () => {}, platform: "plan9-mips" }).offer() === null && notebookProgram({ dir: root, log: () => {}, platform: "plan9-mips" }).install(true) === null, "a computer it isn't built for: nothing offered");
ok(["linux-x64", "linux-arm64", "darwin-arm64", "darwin-x64"].every((k) => { const f = PINNED.files[k]; return f && /^[0-9a-f]{64}$/.test(f.sha256) && f.size > 1e7 && f.size < 1e8 && f.name.endsWith(".xz"); }), "the pinned release has Linux and macOS, on both processors");

if (process.env.REAL) {
  const d = mkdtempSync(join(root, "real-")), p = notebookProgram({ dir: d, log: console.log });
  p.install(true);
  await until(() => p.install(false).state !== "installing", 100_000);
  ok(p.install(false).state === "installed" && !!ownCopy(d), "REAL: the pinned release installs", p.install(false));
}
R.close();
done();
