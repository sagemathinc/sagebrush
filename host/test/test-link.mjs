// The host's link keys (host/src/link/keys.ts) and the channel (host/src/link/channel.mjs): keys made once, kept in a
// versioned state file at mode 0600 (the folder 0700), the prototype's file migrated with the same keys (so the same
// relay id), a newer file refused; the channel on master's Noise core: a round trip, chunks, a tampered or replayed
// message killing it, and the receiver's own size limit.
//   bun host/test/test-link.mjs
// ci: checks.1 order=58 runner=bun
import { chmodSync, mkdirSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { generateKeyPairSync } from "node:crypto";
import { join } from "node:path";
import { makeNoise } from "../../web/workspace/fleet/channel/noise-core.mjs";
import { nobleCrypto, x25519GenerateNoble } from "../../web/workspace/fleet/channel/crypto-noble.mjs";
import { CHUNK, initiate, prologue, respond } from "../src/link/channel.mjs";
import { loadKeys } from "../src/link/keys.ts";
import { b64u, idOf, registerText, verifySig } from "../src/relay/wire.ts";
import { check, tempHome } from "./kit.mjs";

const { ok, done } = check("link");
const home = tempHome();
const mode = (p) => statSync(p).mode & 0o777;

// ---- keys
{
  const dir = join(home, "state");
  const logs = [];
  const k = loadKeys(dir, (l) => logs.push(l));
  const f = join(dir, "host-keys.json");
  const j = JSON.parse(readFileSync(f, "utf8"));
  ok(j.v === 1 && Object.keys(j.data).sort().join() === "created,noise,sign" && mode(f) === 0o600 && mode(dir) === 0o700, "made once: a versioned state file ({v: 1, data}), mode 0600, in a folder at 0700", { v: j.v, mode: mode(f).toString(8) });
  ok(/^[a-z2-7]{26}$/.test(k.id) && k.id === idOf(k.signPub) && k.noise.raw.length === 32, "the relay id is the signing key's; the Noise key is X25519");
  ok(verifySig(k.signPub, registerText("wss://r", "n"), k.sign(registerText("wss://r", "n"))), "it signs as its public key says");
  const k2 = loadKeys(dir);
  ok(k2.id === k.id && b64u(k2.noise.raw) === b64u(k.noise.raw), "read again: the same keys");
  chmodSync(f, 0o644);
  loadKeys(dir, (l) => logs.push(l));
  ok(mode(f) === 0o600 && logs.some((l) => /made private/.test(l)), "a copy readable by others is made 0600 again, and that's said");
  writeFileSync(f, JSON.stringify({ v: 2, data: {} }));
  let e = null; try { loadKeys(dir); } catch (x) { e = x; }
  ok(e && /newer Sagebrush/.test(e.message), "a newer host's keys file: refused, left as it is", e?.message);
}
{
  // (the prototype's file: {sign, noise}, each PKCS #8 DER in base64)
  const dir = join(home, "proto");
  const ed = generateKeyPairSync("ed25519"), x = generateKeyPairSync("x25519");
  const der = (k) => k.export({ format: "der", type: "pkcs8" }).toString("base64");
  mkdirSync(dir, { mode: 0o700 });
  writeFileSync(join(dir, "host-keys.json"), JSON.stringify({ sign: der(ed.privateKey), noise: der(x.privateKey) }), { mode: 0o600 });
  const k = loadKeys(dir);
  const raw = (pub) => new Uint8Array(Buffer.from(pub.export({ format: "jwk" }).x, "base64url"));
  ok(k.id === idOf(raw(ed.publicKey)) && b64u(k.noise.raw) === b64u(raw(x.publicKey)), "the prototype's keys file: migrated with the same keys, so the same relay id and Noise key");
  const j = JSON.parse(readFileSync(join(dir, "host-keys.json"), "utf8"));
  ok(j.v === 1 && mode(join(dir, "host-keys.json")) === 0o600, "…and written back at version 1, 0600");
  writeFileSync(join(dir, "host-keys.json"), JSON.stringify({ sign: "AAAA", noise: "BBBB" }));
  let e = null; try { loadKeys(dir); } catch (x2) { e = x2; }
  ok(e && /couldn't be migrated/.test(e.message), "a prototype file that isn't keys: refused", e?.message);
  writeFileSync(join(dir, "host-keys.json"), JSON.stringify({ sign: der(x.privateKey), noise: der(ed.privateKey) }));
  let e7 = null; try { loadKeys(dir); } catch (x2) { e7 = x2; }
  ok(e7 && /isn't the prototype's PKCS #8 form/.test(e7.message), "a prototype file with its keys swapped (an X25519 key as the signing key): refused, never read as the other kind", e7?.message);
}

// ---- the channel
{
  const noise = makeNoise(nobleCrypto);
  const host = x25519GenerateNoble(), dev = x25519GenerateNoble();
  const i = initiate(noise, { s: dev, rs: host.raw, hostId: "h1" });
  const r = respond(noise, { s: host, hostId: "h1" }, i.message);
  const c = i.finish(r.message);
  ok(b64u(r.rs) === b64u(dev.raw), "the host learns the device's key from message 1");
  const big = "a" + "é".repeat(CHUNK + 1); // (2 bytes each: three pieces, one cut inside a character)
  const pieces = c.seal(big);
  let got = null; for (const p of pieces) got = r.channel.open(p) ?? got;
  ok(pieces.length === 3 && got === big, "a text over one chunk: sent in pieces, whole at the other end");
  const back = r.channel.seal("hi");
  ok(c.open(back[0]) === "hi", "and the other way");
  let e = null; try { respond(noise, { s: host, hostId: "h2" }, initiate(noise, { s: dev, rs: host.raw, hostId: "h1" }).message); } catch (x) { e = x; }
  ok(e, "a handshake for another host id (the prologue) fails");
  let e2 = null; try { respond(noise, { s: x25519GenerateNoble(), hostId: "h1" }, initiate(noise, { s: dev, rs: host.raw, hostId: "h1" }).message); } catch (x) { e2 = x; }
  ok(e2, "a handshake meant for another host's key fails (no one in the path stands in for the host)");
  const m1 = c.seal("one")[0], m2 = c.seal("two")[0];
  ok(r.channel.open(m1) === "one", "(in order)");
  let e3 = null; try { r.channel.open(m1); } catch (x) { e3 = x; }
  let e4 = null; try { r.channel.open(m2); } catch (x) { e4 = x; }
  ok(e3 && e4, "a replayed message kills the channel, for good (the next real one is refused too)");
  const i2 = initiate(noise, { s: dev, rs: host.raw, hostId: "h1" });
  const r2 = respond(noise, { s: host, hostId: "h1" }, i2.message);
  const c2 = i2.finish(r2.message);
  r2.channel.setLimit(100);
  ok(r2.channel.open(c2.seal("x".repeat(100))[0]) === "x".repeat(100), "a text at the receiver's limit: taken");
  let e5 = null; try { r2.channel.open(c2.seal("x".repeat(101))[0]); } catch (x) { e5 = x; }
  ok(e5 && /over 100 bytes/.test(e5.message), "a text over the receiver's own limit: refused, and the channel ends", e5?.message);
  const i3 = initiate(noise, { s: dev, rs: host.raw, hostId: "h1" });
  const r3 = respond(noise, { s: host, hostId: "h1" }, i3.message);
  const c3 = i3.finish(r3.message);
  const t = c3.seal("secret")[0]; t[t.length - 1] ^= 1;
  let e6 = null; try { r3.channel.open(t); } catch (x) { e6 = x; }
  ok(e6, "a tampered message is refused");
  // (a piece whose flag byte is neither 0 nor 1, properly encrypted: refused)
  const hs = noise.initiator({ s: dev, rs: host.raw, prologue: prologue("h1"), suite: "aesgcm" });
  const r4 = respond(noise, { s: host, hostId: "h1" }, hs.writeMessage1(new Uint8Array(0)));
  const { send } = hs.readMessage2(r4.message);
  let e8 = null; try { r4.channel.open(send.encrypt(new Uint8Array(0), new Uint8Array([2, 104, 105]))); } catch (x) { e8 = x; }
  ok(e8 && /bad piece/.test(e8.message), "a piece with a flag byte other than 0 or 1: refused", e8?.message);
}
done();
