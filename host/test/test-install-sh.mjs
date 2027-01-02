// The one-line installer (host/install.sh) against a local release folder: the release keys (the active key, or the
// recovery key's statement: a rollover, a revocation), the manifest's signature (OpenSSL 3) and expiry, the executable
// bound to the manifest's own entry for this platform (sha256 and size), redirects kept to HTTPS, then `sagebrush-host
// install --update-url B --channel C` (the manifest's channel) with the person's options; and what it says in a container. The keys are the test's own,
// filled in as a release fills them.
//   bun host/test/test-install-sh.mjs
// ci: checks.1 order=69 runner=bun
import { generateKeyPairSync, createHash } from "node:crypto";
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { installScript } from "../release/install-sh.ts";
import { FORMAT, KEYS_FORMAT, signManifest } from "../src/release/upgrade.ts";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("install-sh");
const keyOf = () => { const { privateKey, publicKey } = generateKeyPairSync("ed25519"); return { privateKey, raw: Buffer.from(publicKey.export({ format: "jwk" }).x, "base64url").toString("base64") }; };
const K = keyOf(), K2 = keyOf(), R = keyOf(), OTHER = keyOf();
const src = readFileSync(new URL("../install.sh", import.meta.url), "utf8");
const home = tempHome("sbinst-");
const script = join(home, "install.sh"), bare = join(home, "bare.sh");
// (the script as on a computer with these: a container's marks and the folder a running systemd makes are the test's own, so
//  no row depends on what runs the test, which may be a container)
const on = (name, { marks = [], booted = false } = {}) => {
  const d = join(home, name), f = join(home, `${name}.sh`);
  mkdirSync(d);
  for (const m of marks) writeFileSync(join(d, m), "");
  if (booted) mkdirSync(join(d, "system"));
  let t = installScript({ active: K.raw, recovery: R.raw }, src);
  for (const [at, to] of [[" /.dockerenv ", "docker"], [" /run/.containerenv ", "podman"], [" /run/systemd/system ", "system"]]) {
    if (t.split(at).length !== 2) throw new Error(`install.sh doesn't look at${at}once`);
    t = t.replace(at, () => ` '${join(d, to)}' `);
  }
  writeFileSync(f, t);
  return f;
};
writeFileSync(script, readFileSync(on("ordinary", { booted: true }), "utf8"));
writeFileSync(bare, src);
const arch = { x64: "x64", arm64: "arm64" }[process.arch], plat = `${process.platform}-${arch}`, E = `sagebrush-host-${plat}`;
const stub = Buffer.from(`#!/bin/sh\necho "$@" > "$HOME/install-args"\nprintf '%s' "$SB_CALLER_CWD" > "$HOME/install-cwd"\n[ -z "$STUB_SLEEP" ] || { : > running; sleep "$STUB_SLEEP"; }\n[ -z "$STUB_SAYS" ] || echo "$STUB_SAYS"\nexit "\${STUB_EXIT:-0}"\n`);
const sha = (b) => createHash("sha256").update(b).digest("hex");
const iso = (ms) => new Date(ms).toISOString().replace(/\.\d{3}Z$/, "Z");
const release = {}, redirects = {};
const publish = ({ exe = stub, files, key = K, channel = "dev", until = Date.now() + 30 * 86_400_000 } = {}) => {
  const f = files ?? { [plat]: { name: E, sha256: sha(exe), size: exe.length } };
  const m = Buffer.from(JSON.stringify({ format: FORMAT, channel, version: "0.1.4", created: iso(Date.now() - 86_400_000), valid_until: iso(until), files: f }, null, 1) + "\n");
  for (const k of Object.keys(release)) delete release[k];
  Object.assign(release, { "manifest.json": m, "manifest.sig": signManifest(m, key.privateKey) + "\n", [E]: exe });
};
const keys = (st, by = R) => { const b = Buffer.from(JSON.stringify({ format: KEYS_FORMAT, seq: 2, revoked: [], ...st }) + "\n"); release["keys.json"] = b; release["keys.sig"] = signManifest(b, by.privateKey) + "\n"; };
const srv = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(req) {
  const n = new URL(req.url).pathname.slice(1).replace(/^(dev|stable)\//, "");
  if (n in redirects) return Response.redirect(redirects[n], 302);
  return n in release ? new Response(release[n]) : new Response("no", { status: 404 });
} });
const B = `http://127.0.0.1:${srv.port}`;
// (async: the release folder is served by this same process)
const run = async (args = [], env = {}, file = script, cwd = undefined) => {
  rmSync(join(home, "install-args"), { force: true });
  const p = Bun.spawn(["sh", file, ...args], { cwd, env: { HOME: home, PATH: process.env.PATH, ...env }, stdout: "pipe", stderr: "pipe" });
  const [out, err, code] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text(), p.exited]);
  return { code, out: out + err, args: existsSync(join(home, "install-args")) ? readFileSync(join(home, "install-args"), "utf8").trim() : null };
};
publish();
let r = await run([B, "--no-start", "--relay", "wss://relay.example/x"]);
ok(r.code === 0 && /signature OK/.test(r.out) && /sha256 OK/.test(r.out), "a signed release: the signature and the sha256 check out", r.out);
ok(r.args === `install --update-url ${B} --channel dev --no-start --relay wss://relay.example/x`, "it runs install with the release URL and the person's options", r.args);
for (const [channel, at] of [["stable", ""], ["stable", "/stable"], ["dev", "/dev/"]]) {
  publish({ channel });
  r = await run([B + at]);
  ok(r.code === 0 && r.args === `install --update-url ${B}${at.replace(/\/$/, "")} --channel ${channel}`, `a ${channel} release${at ? ` in ${at}` : ""}: the host is told its channel, the one the signed manifest names`, r);
}
for (const [channel, at] of [["dev", "/stable"], ["stable", "/dev"]]) {
  publish({ channel });
  r = await run([B + at]);
  ok(r.code !== 0 && r.out.includes(`the ${channel} channel, not this folder's`) && r.args === null, `a ${channel} release served in ${at}: refused, nothing run`, r);
}
// (one folder has one way to be written: none that hides its last name)
for (const at of ["/stable//", "/stable///"]) {
  publish({ channel: "dev" });
  r = await run([B + at]);
  ok(r.code !== 0 && r.out.includes("the dev channel, not this folder's") && r.args === null, `a dev release served in ${at}: refused, nothing run`, r);
}
for (const at of ["/stable/.", "/./stable", "/x/../stable", "//stable", "/st%61ble", "/stable%2F", "/stable?x", "/stable#x"]) {
  publish({ channel: "dev" });
  r = await run([B + at]);
  ok(r.code !== 0 && /write the release URL plainly/.test(r.out) && r.args === null, `the folder written ${at}: refused, nothing run`, r);
}
// (the manifest's channel as the host reads it: signed, and still not one of the two)
{
  const raw = async (text) => { publish(); release["manifest.json"] = Buffer.from(text(release["manifest.json"].toString("utf8"))); release["manifest.sig"] = signManifest(release["manifest.json"], K.privateKey) + "\n"; return run([`${B}/stable`]); };
  const line = '"channel": "dev"';
  for (const [what, to] of [["a space in its channel", '"channel": "sta ble"'], ["a line end in its channel", '"channel": "sta\nble"'], ["another channel in a later object", `${line},\n "meta": {"channel": "stable"}`], ["another channel in an object before", `"meta": {"channel": "stable"},\n ${line}`],
    ["a channel only in another object", '"meta": {"channel": "stable"}'], ["its channel twice", `${line},\n "channel": "stable"`], ["its channel written with escapes, too", `"channel": "stable",\n "\\u0063hannel": "dev"`]]) {
    r = await raw((m) => { if (!m.includes(line)) throw new Error("the manifest isn't as this test has it"); return m.replace(line, () => to); });
    ok(r.code !== 0 && r.args === null && /(names no channel|escaped characters)/.test(r.out), `a signed manifest with ${what}: refused, nothing run`, r);
  }
  r = await raw((m) => m.replace(line, '"channel"  :\n\t"stable"'));
  ok(r.code === 0 && r.args === `install --update-url ${B}/stable --channel stable`, "(space around it is fine)", r);
}
for (const channel of [undefined, "beta"]) {
  publish({ channel: channel ?? null });
  r = await run([B]);
  ok(r.code !== 0 && /names no channel/.test(r.out) && r.args === null, `a manifest ${channel ? `for the channel ${channel}` : "with no channel"}: refused, nothing run`, r);
}
publish();
r = await run([B, "--no-start"], {}, bare);
ok(r.code !== 0 && /no release key/.test(r.out) && r.args === null, "the repository's install.sh (no keys filled in) installs nothing", r.out);
publish({ key: OTHER });
r = await run([B, "--no-start"]);
ok(r.code !== 0 && /isn't signed by an accepted release key/.test(r.out) && r.args === null, "a manifest signed by another key: refused, nothing run", r.out);
publish({ until: Date.now() - 60_000 });
r = await run([B, "--no-start"]);
ok(r.code !== 0 && /expired/.test(r.out) && r.args === null, "an expired manifest (an old release replayed, or a frozen one): refused", r.out);
// (the executable bound to this platform's own entry: another entry naming the right hash doesn't count)
const other = Buffer.from("not the stub\n");
publish({ files: { "aaa-x64": { name: E, sha256: sha(stub), size: stub.length }, [plat]: { name: E, sha256: sha(other), size: other.length } } });
r = await run([B, "--no-start"]);
ok(r.code !== 0 && /isn't the one the manifest names/.test(r.out) && r.args === null, "another platform's entry carrying this executable's sha256 doesn't count: refused", r.out);
publish({ files: { "aaa-x64": { name: E, sha256: sha(stub), size: stub.length } } });
r = await run([B, "--no-start"]);
ok(r.code !== 0 && /no executable for/.test(r.out) && r.args === null, "no entry for this platform: refused");
publish({ files: { [plat]: { name: "sagebrush-host-other", sha256: sha(stub), size: stub.length } } });
r = await run([B, "--no-start"]);
ok(r.code !== 0 && /isn't sagebrush-host/.test(r.out), "this platform's entry naming another file: refused");
// (a published release names its executables by version)
const VE = `sagebrush-host-0.1.4-${plat}`;
publish({ files: { [plat]: { name: VE, sha256: sha(stub), size: stub.length } } });
delete release[E]; release[VE] = stub;
r = await run([B, "--no-start"]);
ok(r.code === 0 && r.out.includes(`${VE}: sha256 OK`) && r.args?.startsWith("install"), "an executable named by version: installed", r.out);
for (const name of [`sagebrush-host--${plat}`, `sagebrush-host-0.1-${plat}`, `sagebrush-host-0.1.4-${plat}x`, `xsagebrush-host-0.1.4-${plat}`, "sagebrush-host-0.1.4-aaa-x64"]) {
  publish({ files: { [plat]: { name, sha256: sha(stub), size: stub.length } } });
  release[name] = stub;
  r = await run([B, "--no-start"]);
  ok(r.code !== 0 && /isn't sagebrush-host/.test(r.out) && r.args === null, `${name}: not an executable's name for this platform, refused`, r.out);
}
publish({ files: { [plat]: { name: E, sha256: sha(stub), size: stub.length + 1 } } });
r = await run([B, "--no-start"]);
ok(r.code !== 0 && /sha256 or size/.test(r.out), "the right sha256 but another size: refused");
publish();
release["manifest.sig"] = "AAAA\n";
r = await run([B, "--no-start"]);
ok(r.code !== 0 && r.args === null, "a broken signature: refused", r.out);
// (key statements by the recovery key)
publish({ key: K2 });
keys({ active: [K2.raw], revoked: [K.raw] });
r = await run([B, "--no-start"]);
ok(r.code === 0 && /signed by the recovery key/.test(r.out) && r.args?.startsWith("install"), "a rollover (the recovery key's statement: active K2) lets a K2-signed release install", r.out);
publish({ key: K });
keys({ active: [K2.raw], revoked: [K.raw] });
r = await run([B, "--no-start"]);
ok(r.code !== 0 && r.args === null, "after it, a release signed by the revoked key: refused", r.out);
publish({ key: K2 });
keys({ active: [K2.raw] }, K);
r = await run([B, "--no-start"]);
ok(r.code !== 0 && /isn't signed by the recovery key/.test(r.out) && r.args === null, "a key statement signed by anything but the recovery key: refused", r.out);
publish({ key: R });
keys({ active: [R.raw] });
r = await run([B, "--no-start"]);
ok(r.code !== 0 && /recovery key as an active key/.test(r.out) && r.args === null, "a key statement naming the recovery key as active: refused", r.out);
delete release["keys.json"]; delete release["keys.sig"];
// (redirects stay on the allowed protocols)
publish();
redirects["manifest.json"] = "file:///etc/hostname";
r = await run([B, "--no-start"]);
ok(r.code !== 0 && r.args === null, "a redirect to another protocol (file:): refused", r.out);
delete redirects["manifest.json"];
r = await run([B.replace("127.0.0.1", "example.invalid")]);
ok(r.code !== 0 && /must be https/.test(r.out), "a plain-http release URL that isn't this computer: refused");
ok(/--proto "\$PROTO" --proto-redir "\$PROTO"/.test(src) && /https:\/\/\*\) PROTO='=https'/.test(src), "an https release URL allows only https, redirects included");
r = await run([]);
ok(r.code !== 0 && /usage/.test(r.out), "no release URL: the usage");
// (in a container: said once, before anything is downloaded, and nothing named to install in there)
{
  publish();
  let asked = 0;
  const gate = Bun.serve({ hostname: "127.0.0.1", port: 0, fetch(req) { asked++; return fetch(B + new URL(req.url).pathname); } }), G = `http://127.0.0.1:${gate.port}`;
  const T = join(home, "tmp-c");
  mkdirSync(T);
  const go = async (file, args = [], env = {}) => { asked = 0; return { ...(await run([G, ...args], { TMPDIR: T, ...env }, file)), asked, left: readdirSync(T) }; };
  const said = (r) => r.code === 1 && r.args === null && r.asked === 0 && !r.left.length && r.out.split("this is a container").length === 2 && !/curl|systemd|apt/i.test(r.out);
  const plain = on("plain", { marks: ["docker"] });
  r = await go(plain);
  ok(said(r) && r.out.includes("\n  https://sagebrush.space/agents/\n"), "in a plain container: it says so once, and the page that shows the way, and downloads nothing", r);
  ok(/root/.test(r.out) === (process.getuid() === 0), "…and only root is told of root", r.out);
  ok(said(await go(on("podman", { marks: ["podman"] }))), "the same in Podman");
  ok(said(await go(on("word"), [], { container: "lxc" })), "the same where only the word in the environment says it");
  for (const site of [["--site", "https://sage.example.edu"], ["--site=https://sage.example.edu/"]]) {
    r = await go(plain, ["--relay", "wss://r.example", ...site]);
    ok(said(r) && r.out.includes("\n  https://sage.example.edu/agents/\n"), `a site's own line (${site.length === 1 ? "--site=" : "--site"}): that site's page`, r);
  }
  // (what goes on as before)
  r = await go(plain, ["--no-start"]);
  ok(r.code === 0 && r.args?.startsWith("install ") && r.asked > 0, "--no-start in a container: as ever", r);
  r = await go(on("whole", { marks: ["docker"], booted: true }));
  ok(r.code === 0 && r.args?.startsWith("install "), "a container that systemd runs: as ever", r);
  r = await go(on("other-init"));
  ok(r.code === 0 && r.args?.startsWith("install "), "no container, and no systemd: install itself says what it needs, as ever", r);
  const mac = join(home, "mac-bin");
  mkdirSync(mac);
  writeFileSync(join(mac, "uname"), `#!/bin/sh\n[ "$1" = -m ] && echo arm64 || echo Darwin\n`, { mode: 0o755 });
  r = await go(on("mac"), [], { container: "mine", PATH: `${mac}:${process.env.PATH}` });
  ok(!/this is a container/.test(r.out) && r.asked > 0, "a Mac whose shell has a variable of that name: no container", r);
  r = await go(plain, ["--start-from"]);
  ok(r.code !== 0 && !/this is a container/.test(r.out) && r.asked > 0, "--start-from in a container: as ever (test-start-from.mjs)", r);
  gate.stop(true);
}
// (no OpenSSL that checks Ed25519: a PATH without openssl)
const bin = join(home, "bin");
mkdirSync(bin, { recursive: true });
for (const t of ["sh", "curl", "uname", "sha256sum", "shasum", "cut", "grep", "mktemp", "rm", "chmod", "cat", "wc", "date", "base64", "od", "printf", "tr", "sed"]) {
  const p = Bun.which(t); if (p) symlinkSync(p, join(bin, t));
}
r = await run([B, "--no-start"], { PATH: bin });
ok(r.code === 0 && /relying on HTTPS/.test(r.out) && r.args?.startsWith("install"), "no OpenSSL: it says it relies on HTTPS for this first download, and goes on", r.out);
r = await run([B, "--no-start"], { PATH: bin, SB_REQUIRE_SIGNATURE: "1" });
ok(r.code !== 0 && /SB_REQUIRE_SIGNATURE/.test(r.out) && r.args === null, "unless SB_REQUIRE_SIGNATURE=1: then it refuses");
// (a relative --dir or --work is from the folder install.sh was run in, not its temporary one: it says which)
publish();
const callerDir = join(home, "caller"); mkdirSync(callerDir, { recursive: true });
r = await run([B, "--no-start", "--dir", "rel/host", "--work", "./project"], {}, script, callerDir);
ok(r.code === 0 && readFileSync(join(home, "install-cwd"), "utf8") === callerDir, "install runs with SB_CALLER_CWD, the folder install.sh was run in, for a relative --dir or --work", { out: r.out, cwd: existsSync(join(home, "install-cwd")) ? readFileSync(join(home, "install-cwd"), "utf8") : null });
// (it ends as install does, at once, and adds nothing of its own to what install said: no "Started", no waiting for a link)
let t0 = Date.now();
r = await run([B], { STUB_EXIT: "1", STUB_SAYS: "NOT STARTED. why" });
ok(r.code === 1 && /NOT STARTED/.test(r.out) && !/Open this link|No link yet/.test(r.out) && Date.now() - t0 < 15_000, "install didn't start the host: install.sh exits 1 too, right away", r);
t0 = Date.now();
r = await run([B, "--now"], { STUB_SAYS: "the link" });
ok(r.code === 0 && r.args === `install --update-url ${B} --channel dev --now` && r.out.trim().endsWith("the link") && Date.now() - t0 < 15_000, "started: exit 0, install's own output last (it prints the link), --now handed on", r);
// (stopped while install waits: the download goes too)
if (Bun.which("setsid")) {
  const T = join(home, "tmpdir");
  mkdirSync(T);
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"]) {
    // (a stand-in for the terminal: the signal goes to the shell and to what it runs)
    const p = Bun.spawn(["setsid", "sh", script, B, "--now"], { cwd: home, env: { HOME: home, PATH: process.env.PATH, TMPDIR: T, STUB_SLEEP: "30" }, stdout: "ignore", stderr: "ignore" });
    const there = await until(() => readdirSync(T).some((d) => existsSync(join(T, d, "running"))), 15_000);
    process.kill(-p.pid, sig);
    await p.exited;
    ok(there && p.exitCode !== 0 && readdirSync(T).length === 0, `${sig} while install runs: nothing is left in the temporary folder`, { there, code: p.exitCode, left: readdirSync(T) });
  }
}
srv.stop(true);
done();
