// ci: web-sync.1 order=17
// The relay's admission (POST /api/fleet/v1/relay/admit) through the mirrored core's handleControl, the handler the
// fleet Worker mounts for it, over an in-memory store that follows worker.mjs's contract: no Worker route serves it
// yet, so this is the core's half, as the page's mirror has it. Each app open is issued its relay token by
// handleAppToken, each control call is signed as the relay signs it, and each answer is checked with the relay's own
// verifier. The rows: the admit request's suite reaches the core and comes back in the answer (chachapoly by default,
// aesgcm when named), a suite that isn't the record's is refused, and a record signed by a bound key (a bind entry in
// the fleet's chain) is admitted under its root device, until an unbind ends it.
//   node web/cloud/fleet/test-fleet-relay-admit.mjs
import { readFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import * as core from "../../workspace/fleet/core/index.mjs";

const here = dirname(fileURLToPath(import.meta.url));
core.useCrypto(core.webCrypto());
const SCHEMAS = { "fleet.schema.json": JSON.parse(readFileSync(join(here, "../../workspace/fleet/fleet.schema.json"), "utf8")), "reasons.json": JSON.parse(readFileSync(join(here, "../../workspace/fleet/reasons.json"), "utf8")) };
core.useSchemas((n) => SCHEMAS[n]);

let failures = 0, count = 0;
const ok = (c, what, detail) => { count++; if (!c) { failures++; console.log("FAIL", what, detail === undefined ? "" : JSON.stringify(detail).slice(0, 400)); } };
const AUD = "https://dev.sagebrush.space";
const NOW = 1_800_000_000_000, DAY = 24 * 3600_000;
const CONTROL_KEY = new Uint8Array(32).map((_, i) => i + 3);
const text = (b) => new TextDecoder().decode(b);
const nonce = () => core.b64(core.random(16));
let seedN = 1;
const key = () => core.keyFromSeed(new Uint8Array(32).fill(seedN++));
const { b64, enc, seal, newId, canonText } = core;

// ---- one fleet, its genesis by device N, one host at gen 3 and one agent with the browser
const fleet = newId(), host = newId(), agent = newId(), account = "acct-1", accountSession = "sess-1";
const N = await key(), nId = newId(), recovery = await key(), H = await key();
const sN = { kind: "device", id: nId, alg: "ed25519", key: N.key };
const genesis = await seal("sb.device-chain.v1", sN, { fleet, aud: AUD, seq: 0, prev: "", op: "genesis", at_ms: 1, auth_time_ms: 1,
  device: { id: nId, alg: "ed25519", key: b64(N.raw), name: "mac", tier: "native" }, recovery_key: { alg: "ed25519", key: b64(recovery.raw) } }, N);
const plain = (await core.applyChainEntry(null, genesis, { aud: AUD, fleet })).state;
// (a binding of N's channel-sign key C, then its unbind: three chain states)
const C = await key(), bindingId = newId();
const bind = await seal("sb.device-chain.v1", sN, { fleet, aud: AUD, seq: 1, prev: plain.head, op: "bind", at_ms: NOW - DAY, auth_time_ms: NOW - DAY, binding: bindingId,
  device: nId, bound: [{ purpose: "channel-sign", alg: "ed25519", key: b64(C.raw) }], not_after_ms: NOW + 7 * DAY, request: b64(new Uint8Array(32).fill(3)) }, N);
const bound = (await core.applyChainEntry(plain, bind, { aud: AUD, fleet })).state;
const unbind = await seal("sb.device-chain.v1", sN, { fleet, aud: AUD, seq: 2, prev: bound.head, op: "unbind", at_ms: NOW, auth_time_ms: NOW, binding: bindingId }, N);
const unbound = (await core.applyChainEntry(bound, unbind, { aud: AUD, fleet })).state;
ok(bound.bindings.get(bindingId)?.seq_ended === null && unbound.bindings.get(bindingId)?.seq_ended === 2 && plain.bindings.size === 0,
  "B-0: the bind entry is applied (live at seq 1) and the unbind ends it (at seq 2)", [bound.bindings.get(bindingId)?.seq_ended, unbound.bindings.get(bindingId)?.seq_ended]);

// ---- the store, in memory, as worker.mjs's contract names it; `chain` is the fleet's current chain state
const st = { chain: plain, rows: new Map(), calls: new Set(), counts: new Map() };
const ctx = {
  aud: AUD, now: NOW, controlKey: CONTROL_KEY,
  requestSession: { account, account_session: accountSession },
  session: async (a, s) => (a === account && s === accountSession ? { expires_ms: NOW + 3_600_000 } : null),
  accountOf: async (f) => (f === fleet ? account : null),
  chain: async (f) => (f === fleet ? st.chain : null),
  host: async (h) => (h === host ? { fleet, sign_key: H.raw, gen: 3, revoked: false, grant_not_after_ms: null } : null),
  agent: async (h, a) => (h === host && a === agent ? { browser: true, revoked: false } : null),
  epochs: async () => ({ account: 1, agent: 2, host: 3 }),
  feed: async (since) => ({ cursor: since + 1, at_ms: NOW, more: false, agents: [], accounts: [], hosts: [] }),
  consumeCallId: async (id) => (st.calls.has(id) ? false : (st.calls.add(id), true)),
  tokens: {
    put: async (k, row) => (st.rows.has(k) ? false : (st.rows.set(k, row), true)),
    take: async (k) => { const r = st.rows.get(k) ?? null; st.rows.delete(k); return r; },
  },
  bucket: async (k, limit) => { const c = (st.counts.get(k) ?? 0) + 1; st.counts.set(k, c); return c <= limit; },
};

/** A browser-session record's body for one open (its suite, when given, in the record), signed by N, or by C as bound. */
const session = async (extra = {}, signer = "device") => {
  const body = { fleet, aud: AUD, at_ms: NOW - 1000, not_before_ms: NOW - 1000, not_after_ms: NOW + 600_000, session: newId(), host, agent,
    browser_gen: 1, host_gen: 3, chain_seq: 0, app_session_pub: b64(new Uint8Array(32).fill(9)), account_origins_manifest_sha256: b64(new Uint8Array(32).fill(1)),
    exceptions_sha256: b64(new Uint8Array(32).fill(2)), ...extra };
  const record = signer === "bound" ? await seal("sb.browser-session.v1", { kind: "bound", id: bindingId, alg: "ed25519", key: C.key }, body, C) : await seal("sb.browser-session.v1", sN, body, N);
  return { body, record };
};
const openFields = (s) => ({ fleet, session: s.body.session, agent, browser_gen: s.body.browser_gen, host_gen: 3, resume_n: 0 });

/** The app's token (handleAppToken), then the relay's admit call (handleControl), its answer verified as the relay does. */
async function admit(s, extra = {}) {
  const request = nonce();
  const issued = await core.handleAppToken({ method: "POST", target: core.APP_TOKEN_ROUTE, body: core.appTokenRequest({ ...openFields(s), host, request }) }, ctx);
  if (issued.status !== 200) return { status: issued.status, issue: text(issued.body) };
  const { token } = JSON.parse(text(issued.body));
  const sent = { v: 1, kind: "app", target: core.openTarget({ role: "app", ...openFields(s) }), record: b64(s.record), request, token, ...extra };
  const body = enc(canonText(sent));
  const header = await core.signControlRequest({ key: CONTROL_KEY, method: "POST", target: core.ADMIT_ROUTE, body, ts: NOW, id: nonce() });
  const r = await core.handleControl({ method: "POST", target: core.ADMIT_ROUTE, headers: { [core.AUTH_HEADER]: header }, body }, ctx);
  if (r.status !== 200) return { status: r.status, sent };
  const call = await core.verifyControlRequest({ header, method: "POST", target: core.ADMIT_ROUTE, body }, { key: CONTROL_KEY, now: NOW });
  const value = await core.verifyControlAnswer({ header: r.headers[core.ANSWER_HEADER], status: r.status, body: r.body }, { key: CONTROL_KEY, call, answer: "admit" });
  return { status: 200, value, sent };
}
const code = (r) => (r.status === 200 && r.value.result === "refused" ? r.value.code : r.value?.result ?? r.status);

try {
  // ---- the suite, through the admit request and back in the answer
  {
    const r = await admit(await session());
    ok(r.status === 200 && r.value.result === "ok" && r.value.role === "app" && r.value.suite === "chachapoly" && !("suite" in r.sent),
      "S-1: an app open naming no suite, a record naming none: admitted, the answer says chachapoly", r);
  }
  {
    const r = await admit(await session({ suite: "aesgcm" }), { suite: "aesgcm" });
    ok(r.status === 200 && r.value.result === "ok" && r.value.suite === "aesgcm" && r.value.signer === nId && r.sent.suite === "aesgcm",
      "S-2: an aesgcm app open of an aesgcm record: the request's suite reaches the core, and the answer carries suite aesgcm", r);
  }
  {
    const r = await admit(await session({ suite: "chachapoly" }), { suite: "chachapoly" });
    ok(code(r) === "ok" && r.value.suite === "chachapoly", "S-3: chachapoly named in both: admitted, the answer says chachapoly", r);
  }
  {
    const cases = [
      ["an aesgcm open of a record naming no suite", await session(), { suite: "aesgcm" }],
      ["an aesgcm open of a chachapoly record", await session({ suite: "chachapoly" }), { suite: "aesgcm" }],
      ["no suite named (chachapoly), an aesgcm record", await session({ suite: "aesgcm" }), {}],
    ];
    for (const [what, s, extra] of cases) { const r = await admit(s, extra); ok(code(r) === "bad_form", `S-4: refused bad_form: ${what}`, r); }
    // (a suite outside the two: the request's own closed schema refuses it, a bad_form answer, nothing admitted)
    for (const bad of ["aes", "AESGCM", ""]) { const r = await admit(await session({ suite: "aesgcm" }), { suite: bad }); ok(code(r) === "bad_form", `S-5: a request naming suite ${JSON.stringify(bad)} is refused bad_form`, r); }
  }

  // ---- a record signed by a bound key: admitted through its binding in the fleet's chain, as its root device
  {
    st.chain = bound;
    const r = await admit(await session({ suite: "aesgcm" }, "bound"), { suite: "aesgcm" });
    ok(r.status === 200 && r.value.result === "ok" && r.value.role === "app" && r.value.signer === nId && r.value.suite === "aesgcm" && r.value.chain_seq === 0,
      "B-1: a bound-key record (aesgcm) with its bind entry in the chain: admitted, the signer its root device, the answer's suite aesgcm", r);
    const d = await admit(await session());
    ok(code(d) === "ok" && d.value.signer === nId && d.value.suite === "chachapoly", "B-2: a device record under the same chain, as before", d);
    const m = await admit(await session({ suite: "aesgcm" }, "bound"), {});
    ok(code(m) === "bad_form", "B-3: a bound aesgcm record opened as chachapoly is refused bad_form", m);
    st.chain = unbound;
    const u = await admit(await session({ suite: "aesgcm" }, "bound"), { suite: "aesgcm" });
    ok(code(u) === "device_removed", "B-4: after the unbind, the bound record is refused device_removed", u);
    st.chain = plain;
    const n = await admit(await session({ suite: "aesgcm" }, "bound"), { suite: "aesgcm" });
    ok(code(n) === "device_unknown", "B-5: a chain without the binding: the bound record is refused device_unknown", n);
  }
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
}
console.log(failures ? `${failures} of ${count} FAILED` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
