// ci: web-sync.10 order=40
// test-harness.mjs's startCloud, as sync-client's two-device cases use it:
// one account, two sessions (two devices), the Worker reached over its real
// local port; a batch from one device, pulled by the other. And makeSocket's
// s.claims, in send order when two asks claim at once (#6512; a fake socket).
//
//   node web/cloud/sync/test-harness-smoke.mjs
import { makeSocket, startCloud } from "./test-harness.mjs";

const ACCOUNT = "abababab-0001-4aba-8aba-abababab0001";
let count = 0, failures = 0;
function ok(cond, what) {
  count++;
  if (!cond) {
    failures++;
    console.log("FAIL", what);
  }
}

// ---- #6512: two asks at once on one socket, the first one's claim answered only after the second's: s.claims is in
// send order, and a claim not yet answered is there already, answer undefined. `expireA`: A's first claim is answered
// "this call expired; send again", and its resend comes after B's.
for (const expireA of [false, true]) {
  const listeners = [], sent = [];
  let releaseA = null;
  const reply = (m) => listeners.forEach((f) => f({ data: JSON.stringify(m) }));
  const ws = {
    accept() {},
    addEventListener(t, f) { if (t === "message") listeners.push(f); },
    send(d) {
      const m = JSON.parse(d);
      sent.push(m);
      if (m.t === "doc_claim" && m.client === "A" && !releaseA) {
        releaseA = () => reply(expireA ? { t: "error", req: m.req, code: "busy", detail: { message: "this call expired; send again" } } : { t: "ack", req: m.req });
        return;
      }
      setTimeout(() => reply({ t: "ack", req: m.req }), 0);
    },
  };
  const s = await makeSocket(async () => ({ status: 101, webSocket: ws }), "http://fake", (id) => id.split("-")[0])("cookie");
  const aP = s.ask({ t: "batch", doc: "d", epoch: 0, patches: [{ id: "A-1" }] });
  // (answer strictly undefined, not null: null is a claim answered by nothing in time, a finished one)
  const pending = s.claims.map((c) => ({ req: c.req, client: c.client, answered: "answer" in c && c.answer !== undefined, answer: String(c.answer) }));
  const b = await s.ask({ t: "batch", doc: "d", epoch: 0, patches: [{ id: "B-1" }] });
  releaseA();
  const a = await aP;
  const claimsSent = sent.filter((m) => m.t === "doc_claim").map((m) => [m.req, m.client]);
  const got = s.claims.map((c) => [c.req, c.client, c.answer?.t]);
  const want = claimsSent.map(([r, c], i) => [r, c, expireA && i === 0 ? "error" : "ack"]);
  ok(a?.t === "ack" && b?.t === "ack", `#6512${expireA ? " (A's claim expired)" : ""}: both batches answered: ${JSON.stringify([a, b])}`);
  ok(pending.length === 1 && pending[0].req === 1 && pending[0].client === "A" && !pending[0].answered && pending[0].answer === "undefined", "#6512: a claim sent, not yet answered, is in s.claims, answer undefined: " + JSON.stringify(pending));
  ok(claimsSent.length === (expireA ? 3 : 2) && JSON.stringify(got) === JSON.stringify(want), `#6512${expireA ? " (A's claim expired)" : ""}: s.claims in send order ${JSON.stringify(claimsSent)}: ${JSON.stringify(got)}`);
}

const h = await startCloud({ accounts: [ACCOUNT] });
try {
  ok(/^http:\/\/127\.0\.0\.1:\d+$/.test(h.url), "url: the Worker's local origin: " + h.url);
  const c1 = await h.signIn(ACCOUNT), c2 = await h.signIn(ACCOUNT);
  ok(typeof c1 === "string" && c1.startsWith("__Host-sb_session=") && typeof c2 === "string" && c1 !== c2, "signIn: a new session's cookie for each device");
  const en = await h.enable(c1);
  ok(en.status === 200, "enable: " + en.status);
  // (over the network, as a page's proxied request comes: the same origin rule)
  const st = await fetch(h.url + "/api/sync/v1/status", { headers: { cookie: c2, origin: h.url } });
  ok(st.status === 200, "status over the local port, the second device's session: " + st.status);
  const s1 = await h.socket(c1), s2 = await h.socket(c2);
  ok(s1.status === 101 && s2.status === 101, "an account socket for each device");
  // (device ids are 8 to 64 of [0-9A-Za-z_-], protocol.ts DEVICE)
  for (const [s, device] of [[s1, "smoke-device-one"], [s2, "smoke-device-two"]]) {
    s.send({ t: "hello", v: 3, device, name: "smoke", index_after: 0 });
    const w = await s.next((m) => m.t === "welcome" || m.t === "error");
    ok(w?.t === "welcome", "hello: welcome for " + device + ": " + JSON.stringify(w));
  }
  const doc = "abcdef012345", id = (1).toString(36).padStart(11, "0") + "_clientSMK1";
  const body = Buffer.from('{"patch":1}');
  const a = await s1.ask({ t: "batch", doc, epoch: 1, kind: "notebook", patches: [{ cseq: 1, id, parents: [], size: body.length }], body: body.toString("base64") });
  ok(a?.t === "ack" && a.batch?.new === 1, "a batch from the first device: " + JSON.stringify(a));
  const p = await s2.ask({ t: "pull", doc, epoch: 1, after: 0, limit: 100 });
  ok(p?.t === "batches" && p.items?.length === 1 && p.items[0].patches?.[0]?.id === id, "the second device pulls it: " + JSON.stringify(p)?.slice(0, 300));
  s1.ws.close();
  s2.ws.close();
} finally {
  await h.stop();
}
console.log(`${count - failures}/${count} passed`);
if (failures) process.exit(1);
