// ci: web-sync.10 order=40
// test-harness.mjs's startCloud, as sync-client's two-device cases use it:
// one account, two sessions (two devices), the Worker reached over its real
// local port; a batch from one device, pulled by the other.
//
//   node web/cloud/sync/test-harness-smoke.mjs
import { startCloud } from "./test-harness.mjs";

const ACCOUNT = "abababab-0001-4aba-8aba-abababab0001";
let count = 0, failures = 0;
function ok(cond, what) {
  count++;
  if (!cond) {
    failures++;
    console.log("FAIL", what);
  }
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
