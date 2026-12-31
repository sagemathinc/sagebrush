// End to end: the relay program (host/src/relay/main.ts, gated by a token list), a host (host/src/transport.ts) linked
// to it, and a test client pairing and calling over the Noise channel through it. A recording proxy in front of the
// relay shows that what crosses it is ciphertext only (no pairing code, no call, no answer), and the relay's own
// output has no payload, token or code. Also: an unadmitted host isn't reachable, a device paired on loopback works
// through the relay (its key is the session, not its path), and the host's state files are versioned at 0600.
//   bun host/test/test-e2e.mjs
// ci: checks.1 order=61 runner=bun
import { readFileSync, statSync } from "node:fs";
import { createConnection, createServer } from "node:net";
import { join } from "node:path";
import { tokenHash, TOKENS } from "../src/relay/admission.ts";
import { writeState } from "../src/state-file.ts";
import { startTransport } from "../src/transport.ts";
import { VerbTable } from "../src/verbs.ts";
import { keyOf, newDevice, pairedClient } from "./client.mjs";
import { check, freePort, spawnTracked, tempHome, until } from "./kit.mjs";
import { sleep, watchdog } from "./relay-kit.mjs";

const c0 = check("e2e");
const ok = watchdog(c0.ok), done = c0.done;
const home = tempHome();
const TOKEN = "e2e-token-" + crypto.randomUUID(), CLIENT_TOKEN = "e2e-client-" + crypto.randomUUID();
const MARK = "plaintext-marker-" + crypto.randomUUID();
const within = (p, ms = 5000) => Promise.race([p, sleep(ms).then(() => ({ code: "timeout" }))]);

// ---- a recording proxy in front of the relay (its public address, as a real front would be): everything that
//      crosses, both ways
const tokens = join(home, "tokens.json");
writeState(tokens, TOKENS, { tokens: [{ sha256: tokenHash(TOKEN), account: "acct-e2e" }, { sha256: tokenHash(CLIENT_TOKEN), account: "acct-client" }] });
const rport = await freePort();
const seen = [];
const proxy = createServer((c) => {
  const r = createConnection(rport, "127.0.0.1");
  c.on("data", (b) => { seen.push(Buffer.from(b)); r.write(b); });
  r.on("data", (b) => { seen.push(Buffer.from(b)); c.write(b); });
  c.on("close", () => r.destroy()); r.on("close", () => c.destroy());
  c.on("error", () => {}); r.on("error", () => {});
});
await new Promise((r) => proxy.listen(0, "127.0.0.1", r));
const pport = proxy.address().port;
const front = `ws://127.0.0.1:${pport}`;

// ---- the relay, as a program
const relayOut = [];
const relay = spawnTracked(process.execPath, [new URL("../src/relay/main.ts", import.meta.url).pathname, "--port", String(rport), "--origin", front, "--tokens", tokens], { stdio: ["ignore", "pipe", "pipe"] });
relay.stdout.on("data", (b) => relayOut.push(String(b)));
relay.stderr.on("data", (b) => relayOut.push(String(b)));
ok(await until(() => relayOut.join("").includes("listening"), 10_000), "the relay program starts, gated by its token list", relayOut.join(""));

// ---- a host linked to it, through the proxy
const verbs = new VerbTable();
verbs.register({ name: "chat.echo", params: (r) => r, handler: (p) => ({ said: `${p.text} ${MARK}` }) });
const hostLines = [];
const H = startTransport({ stateDir: join(home, "state"), verbs, host: { name: "e2e" }, relay: { url: front, token: TOKEN }, loopback: { port: await freePort(), origins: [] }, log: (l) => hostLines.push(l) });
ok(await until(() => H.link.up, 10_000), "the host registers at the relay (signed for the origin it dialed, admitted by its token)", hostLines);
const viaRelay = { url: `${front}/v1/connect?host=${H.keys.id}`, hostId: H.keys.id, hostKey: H.keys.noise.raw, token: CLIENT_TOKEN };
const viaLoop = { url: `ws://127.0.0.1:${H.loopbackPort}/sagebrush`, hostId: H.keys.id, hostKey: H.keys.noise.raw };

// ---- pairing and calls through the relay
const A = newDevice();
const { code, query } = H.pairing();
const q = new URLSearchParams(query);
ok(q.get("pair") === code && q.get("host") === H.keys.id && q.get("key") === keyOf({ raw: H.keys.noise.raw }) && q.get("relay") === front, "the pairing link's parameters: the code, the host's id and Noise key, the relay", query);
const notoken = await pairedClient({ ...viaRelay, token: "", device: newDevice() }, {});
ok(notoken.failed?.code === 4403, "a client without an admitted token: refused by the relay, before any pipe opens", notoken);
const nocode = await pairedClient({ ...viaRelay, device: newDevice() }, {});
ok(nocode.reply?.error?.data?.reason === "unknown", "through the relay, too: no code, no pairing");
const a = await pairedClient({ ...viaRelay, device: A }, { code });
ok(a.reply?.result?.paired === "new" && a.reply.result.host.id === H.keys.id, "a client pairs with the code, over Noise, through the relay", a.reply);
const echo = await a.client.call("chat.echo", { text: "hello there" });
ok(echo.result?.said === `hello there ${MARK}`, "a call and its answer, end to end", echo);
const fat = await a.client.call("chat.echo", { text: "y".repeat(200_000) });
ok(fat.result?.said?.length === 200_001 + MARK.length, "a text larger than one relay frame (in channel pieces)");
a.client.close();
await sleep(200);
const crossed = Buffer.concat(seen);
ok(crossed.length > 200_000, "(the proxy saw the traffic)", crossed.length);
ok(!crossed.includes(MARK) && !crossed.includes("hello there") && !crossed.includes(code) && !crossed.includes("chat.echo") && !crossed.includes("yyyyyyyyyyyyyyyy"), "what crosses the relay is ciphertext: no code, method, call or answer in it");
const out = relayOut.join("");
ok(!out.includes(MARK) && !out.includes(TOKEN) && !out.includes(CLIENT_TOKEN) && !out.includes(code) && !out.split("\n").filter((l) => !l.startsWith("sb-relay: listening")).join("\n").includes("127.0.0.1") && out.includes(`host ${H.keys.id} registered (account acct-e2e)`), "the relay's output (after its start line): the host id and its account; no payload, token, code or address", out);

// ---- a device paired on loopback works through the relay: the session is its key, not its path
const B = newDevice();
const b1 = await pairedClient({ yes: H, ...viaLoop, device: B }, { code: H.pairing().code, kind: "app" });
ok(b1.reply?.result?.paired === "new", "a device pairs on loopback (with the code)");
b1.client.close();
const b2 = await pairedClient({ ...viaRelay, device: B }, { kind: "app" });
ok(b2.reply?.result?.paired === "known" && (await b2.client.call("chat.echo", { text: "x" })).result, "…and works through the relay with its key alone", b2.reply);

// ---- device.remove through the relay
const a2 = await pairedClient({ ...viaRelay, device: A }, {});
const rm = await a2.client.call("device.remove", { key: keyOf(B) });
ok(rm.result?.removed === true && (await within(b2.client.closed)).code === 4403, "device.remove through the relay: the other device's live session ends at once (4403)");
const b3 = await pairedClient({ ...viaRelay, device: B }, { kind: "app" });
ok(b3.reply?.error?.data?.reason === "removed", "…and it's refused from then on");

// ---- an unadmitted host, and one that signs for another origin
const U = startTransport({ stateDir: join(home, "state-u"), verbs: new VerbTable(), host: { name: "u" }, relay: { url: front, token: "not-a-token-0123456789" }, log: () => {} });
ok(await until(() => U.link.state === "not admitted", 5000) && !U.link.up, "a host whose token isn't admitted: not registered, and it says so", U.link.state);
const u = await pairedClient({ url: `${front}/v1/connect?host=${U.keys.id}`, hostId: U.keys.id, hostKey: U.keys.noise.raw, device: newDevice(), token: CLIENT_TOKEN }, {});
ok(u.failed?.code === 4404, "…and no client reaches it", u);
U.stop();
const W = startTransport({ stateDir: join(home, "state-w"), verbs: new VerbTable(), host: { name: "w" }, relay: { url: `ws://127.0.0.1:${rport}`, token: TOKEN }, log: () => {} });
ok(await until(() => W.link.state === "refused", 5000) && !W.link.up, "a host that dialed the relay by another origin than the relay's own: its signature is refused", W.link.state);
W.stop();

// ---- the state files
for (const f of ["host-keys.json", "sessions.json"]) {
  const p = join(home, "state", f);
  const j = JSON.parse(readFileSync(p, "utf8"));
  ok(Number.isSafeInteger(j.v) && j.v >= 1 && Object.keys(j).sort().join() === "data,v" && (statSync(p).mode & 0o777) === 0o600, `${f}: a versioned state file, mode 0600`);
}
ok(!readFileSync(join(home, "state", "sessions.json"), "utf8").includes(code), "the pairing code is never written down");

H.stop(); proxy.close(); a2.client.close();
done();
