// A host's sign-in in a terminal, on the assembled host (agents/accounts.ts with term/terms.ts), and its end: signing out
// or removing one first ends the terminals still signing in to it, whichever browser's, so that none is completed after
// it. The program is a stand-in on the PATH that ignores the hang-up and signs in by itself a moment later.
//   bun host/test/test-term-signin.mjs
// ci: checks.1 order=61 runner=bun
import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { startHost } from "../src/main.ts";
import { newDevice, pairedClient } from "./client.mjs";
import { check, tempHome, until } from "./kit.mjs";

const { ok, done } = check("term-signin");
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const alive = (pid) => { try { process.kill(pid, 0); return true; } catch { return false; } };
const root = tempHome("sbtsi-"), bin = join(root, "bin"), own = join(root, "own"), dir = join(root, "state");
mkdirSync(bin); mkdirSync(own);
const STUBS = new URL("./stubs/", import.meta.url).pathname;
Object.assign(process.env, { SHELL: "/bin/sh", STUB_LOG: join(root, "stub.log"), CLAUDE_CONFIG_DIR: own });
// (signed in where its folder has a file "secret" with something in it)
writeFileSync(join(bin, "claude"), `#!/bin/sh
D="$CLAUDE_CONFIG_DIR"
case "$1 $2" in
"auth status") if [ -s "$D/secret" ]; then echo '{"loggedIn":true,"email":"person@example.com"}'; exit 0; fi; echo '{"loggedIn":false}'; exit 1;;
"auth logout") : > "$D/secret"; exit 0;;
"auth login") trap "" HUP; echo $$ >> "${root}/pids"; echo waiting; sleep 1.5; mkdir -p "$D"; echo token > "$D/secret"; exit 0;;
esac
exec ${join(STUBS, "claude")} "$@"
`, { mode: 0o755 });
const H = startHost({ dir, name: "si", work: join(root, "work"), home: root, port: 0, origins: [], site: "https://sagebrush.space/", programs: { which: (n) => (n === "claude" ? join(bin, n) : null), platform: "none-none" }, log: () => {} });
const at = { url: `ws://127.0.0.1:${H.transport.loopbackPort}/sagebrush`, hostId: H.transport.keys.id, hostKey: H.transport.keys.noise.raw };
const pair = async () => (await pairedClient({ yes: H, ...at, device: newDevice() }, { kind: "browser", code: H.pairingLink().code })).client;
const A = await pair(), B = await pair(), S = { cols: 80, rows: 24 };
const pids = () => { try { return readFileSync(join(root, "pids"), "utf8").trim().split("\n").map(Number); } catch { return []; } };
const view = async (id) => (await A.call("accounts.list", {})).result.agents.find((a) => a.agent === "claude").accounts.find((a) => a.id === id);
const open = (c, id, account) => c.call("term.open", { id, ...S, signIn: { agent: "claude", id: account } });
const exits = (c, id) => c.notes.filter((n) => n.method === "term.exit" && n.params.id === id).map((n) => n.params);
const folders = () => { try { return readdirSync(join(dir, "accounts")); } catch { return []; } };

// ================= the way it goes when nobody stops it
await A.call("accounts.add", { agent: "claude", name: "one" });
ok((await open(A, "a", "one")).result?.run && await until(() => exits(A, "a")[0]?.code === 0) && (await view("one")).signedIn === true, "left alone, the terminal signs it in, and the list says so", exits(A, "a"));

{
  const w = (way) => A.call("term.open", { id: `w${way}`, ...S, signIn: { agent: "claude", id: "one", way } }), no = await w("email"), odd = await w(5);
  ok(no.error?.data?.reason === "refused" && odd.error && !odd.result && (await w("console")).result?.run && await until(() => exits(A, "wconsole")[0]?.code === 0), "a way of the program's own is taken, another is refused", { no, odd });
}

// ================= signed out while it's being signed in again, in two browsers
{
  const n = pids().length;
  await open(A, "b", "one"); await open(B, "b", "one");
  await until(() => pids().length === n + 2);
  const r = await A.call("accounts.signout", { agent: "claude", id: "one", key: (await view("one")).key }), left = pids().slice(n).filter(alive);
  ok(r.result?.signedOut && !left.length, "signed out: what was still signing in to it, in any browser, is gone by then", { r, left });
  ok([A, B].every((c) => /signed out or removed/.test(exits(c, "b")[0]?.why ?? "")), "…and each page is told why", [exits(A, "b"), exits(B, "b")]);
  await sleep(1700);
  ok((await view("one")).signedIn === false, "…and it stays signed out");
}
// ================= removed meanwhile
{
  const n = pids().length;
  await open(B, "c", "one");
  await until(() => pids().length === n + 1);
  const had = folders(), r = await A.call("accounts.remove", { agent: "claude", id: "one", key: (await view("one")).key }), left = pids().slice(n).filter(alive);
  await sleep(1700);
  ok(r.result?.removed && had.length === 1 && !left.length && !folders().length && /signed out or removed/.test(exits(B, "c")[0]?.why ?? ""), "removed: the same, and no folder of it comes back", { r, left, now: folders() });
}
// ================= its page closed the terminal just before
{
  await A.call("accounts.add", { agent: "claude", name: "shut" });
  for (const what of ["signout", "remove"]) {
    const n = pids().length;
    await open(A, `x-${what}`, "shut"); await until(() => pids().length === n + 1);
    await A.call("term.close", { id: `x-${what}` });
    const r = await A.call(`accounts.${what}`, { agent: "claude", id: "shut", key: (await view("shut")).key }), left = pids().slice(n).filter(alive);
    await sleep(1700);
    const v = await view("shut");
    ok(!r.error && !left.length && (what === "signout" ? v.signedIn === false : !folders().length), `closed in its page, then ${what}: nothing of it goes on`, { r, left, v, now: folders() });
  }
}
// ================= one just being opened, and another sign-in's
{
  await A.call("accounts.add", { agent: "claude", name: "two" }); await A.call("accounts.add", { agent: "claude", name: "three" });
  const n = pids().length, key = (await view("two")).key;
  // (the host still looks it up as the removal comes)
  const give = H.terms.o.signIn;
  H.terms.o.signIn = async (...a) => { const run = give(...a); await sleep(300); return run; };
  const late = open(A, "d", "two");
  await sleep(50);
  H.terms.o.signIn = give;
  const r = await A.call("accounts.remove", { agent: "claude", id: "two", key });
  await open(A, "e", "three");
  await until(() => pids().length === n + 1);
  const l = await late;
  ok(r.result?.removed && l.error?.data?.reason === "gone" && pids().length === n + 1, "one the host still looks up never starts", { r, l });
  await A.call("accounts.add", { agent: "claude", name: "four" });
  await A.call("accounts.remove", { agent: "claude", id: "four", key: (await view("four")).key });
  ok(!exits(A, "e").length && await until(() => exits(A, "e")[0]?.code === 0) && (await view("three")).signedIn, "another one removed: this sign-in's terminal goes on, and signs in", exits(A, "e"));
}
A.close(); B.close();
H.stop();
await done();
