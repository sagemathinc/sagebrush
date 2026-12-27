// ci: web-runner order=355 runner=bun chrome
// The fleet pages (/agents/fleet/; design agent-autonomous-pages-fleet r2.1 §4) in headless Chromium, on the agent's
// own signed fixtures: every signed object verified on the page before it is shown; the host's state an "Unverified
// report" (its source and age, closed values, stale or missing is unknown, never healthy, and never promoting a verified
// state); a fork offering only Reset this device; the fixture service only on a loopback page that asks for it; the
// pages' own code naming nothing that signs, with Reset and posting a checked entry their only writes; and Submit a
// signed entry (fleet-key app flows d1): a line the app signed, verified, shown from its typed fields, posted as is.
//   CHROME=chromium bun web/agents/fleet/test-fleet-pages.mjs
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { browser } from "../a14-cases.mjs";
import { sourceKind } from "./client.ts";
import { fleetCore } from "../../workspace/fleet/install.ts";

const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : "")); if (!c) failures++; };

// ---- the pages' own text: nothing that signs; Reset, and posting an entry the app signed, the only writes
{
  const strip = (s) => s.replace(/\/\/.*$|\/\*[\s\S]*?\*\//gm, "");
  const files = ["page.ts", "client.ts", "view.ts"].map((f) => [f, strip(readFileSync(join(here, f), "utf8"))]);
  const signing = files.flatMap(([f, s]) => (s.match(/\b(?:seal|sealAdd|sealPackage|sealCap|sign|signBytes|keyFromSeed|recoveryKey|newRecoveryCode|setupSender|hpkeSeal|makeDeviceKey|asKey|advancePin|advancePinOnChain)\b|subtle\.sign/g) ?? []).map((m) => `${f}: ${m}`));
  ok(signing.length === 0, "S-1: the pages name no signing or key-making function, and never move the pin themselves (comments aside)", signing);
  const imports = files.flatMap(([f, s]) => [...s.matchAll(/from\s+"([^"]+)"/g)].map((m) => `${f}: ${m[1]}`));
  const allowed = new Set(["page.ts: ../../workspace/fleet-verify", "page.ts: ../../workspace/fleet-device", "page.ts: ../../workspace/fleet-site-key", "page.ts: ../../auth-client/dialog", "page.ts: ./client", "page.ts: ./view"]);
  ok(imports.every((i) => allowed.has(i)), "S-2: the pages import only fleet-verify (verifying), fleet-device (the device key's reading and Reset), fleet-site-key (this browser's own key, and asking the keys page to bind it: Dec 12 path), the sign-in dialog, and each other; a pasted entry is checked by fleet-verify", imports);
  const fd = files[0][1].match(/import \{([^}]*)\} from "\.\.\/\.\.\/workspace\/fleet-device"/)?.[1].split(",").map((x) => x.trim()).sort().join();
  ok(fd === "deviceKey,resetDevice", "S-3: from fleet-device only deviceKey (read) and resetDevice (the one write)", fd);
  const writes = files.flatMap(([f, s]) => (s.match(/method:\s*"(?!GET")[A-Z]+"|localStorage\.setItem|indexedDB\.|\.put\(|\.delete\(/g) ?? []).map((m) => `${f}: ${m}`));
  // (the one POST: get()'s, taken only by postEntry, to the chain route)
  const posts = [...files[1][1].matchAll(/\bget\(f,[^;\n]*\bbytes, expect\)/g)].map((m) => m[0]);
  ok(writes.join() === 'client.ts: method: "POST"' && posts.join() === "get(f, ROUTES.chain, CAPS.posted, bytes, expect)", "S-4: one POST (an entry, to the chain route), otherwise only GET; no storage write of their own", { writes, posts });
}
// ---- the mock gate's truth table (§4)
{
  const rows = [
    ["http://127.0.0.1:8000/agents/fleet/?fixtures=1", "fixtures"], ["http://localhost:8000/agents/fleet/?fixtures=1", "fixtures"],
    ["http://127.0.0.1:8000/agents/fleet/", "service"], ["http://127.0.0.1:8000/agents/fleet/?fixtures=0", "service"],
    ["https://sagebrush.space/agents/fleet/?fixtures=1", "service"], ["https://dev.sagebrush.space/agents/fleet/?fixtures=1", "service"],
    ["http://127.0.0.2:8000/agents/fleet/?fixtures=1", "service"], ["http://localhost.example.com/agents/fleet/?fixtures=1", "service"],
  ];
  const bad = rows.filter(([u, want]) => sourceKind(new URL(u)) !== want);
  ok(bad.length === 0, `G-1: the mock gate: fixtures only on localhost or 127.0.0.1 with ?fixtures=1; the flag elsewhere is ignored (${rows.length} rows)`, bad);
}

// ---- the page, built, and a server: the page, its fixtures (the agent's own signed vectors), and no service routes
const built = await Bun.build({ entrypoints: [join(here, "page.ts")], target: "browser", format: "esm" });
if (!built.success) throw new Error("the fleet page didn't build: " + built.logs.join("\n"));
const js = await built.outputs[0].text();
const html = readFileSync(join(here, "index.html"), "utf8");
const F = JSON.parse(readFileSync(join(here, "..", "..", "workspace", "fleet", "fleet-fixtures.json"), "utf8"));
const NOW = F.now_ms, HOST = F.ids.host, AGENT = F.ids.agent;
const grant = F.objects.grants.find((c) => c.name === "a grant" && c.expect === "ok").bytes;
const ackAhead = F.objects.grant_acks.find((c) => c.name === "an ack of the current generation").bytes; // (gen 3: ahead of grant 1)
const report = (over = {}, agent = {}) => ({ host: { reported_at_ms: NOW - 1500, last_seen_ms: NOW - 1000, health: "ok", health_reasons: [], ...over }, agents: { [AGENT]: { run: "running", fences: [], lease: "live", lease_expires_at_ms: NOW + 600_000, restore: null, ...agent } } });
const hostRow = (over = {}) => ({ host: HOST, cert: F.objects.host_cert, revocation: null, grant_gen: 1, ack: ackAhead, ...over });
const base = () => ({ fleet: F.ids.fleet, aud: F.aud, now_ms: NOW, chain: F.objects.chain, hosts: [hostRow()], grants: { [HOST]: [grant] }, state: { [HOST]: report() }, ops: {} });
let fixtures = base(), jsNow = js;
// (the service's routes, when a case turns them on: the person's reads, with the chain paged 2 entries at a time)
let service = null;
const served = [];
const jsonRes = (v, status = 200) => {
  const text = typeof v === "string" ? v : JSON.stringify(v);
  // (streamed: no Content-Length, so the page has to count the bytes as they come)
  const body = service?.stream ? new ReadableStream({ start(c) { const b = new TextEncoder().encode(text); for (let i = 0; i < b.length; i += 65536) c.enqueue(b.subarray(i, i + 65536)); c.close(); } }) : text;
  return new Response(body, { status, headers: { "content-type": "application/json", "cache-control": "no-store" } });
};
function api(u) {
  const p = u.pathname, svc = service;
  served.push(p + u.search);
  if (!svc) return jsonRes({ error: "not_found" }, 404);
  if (svc.status) return jsonRes({ error: svc.error }, svc.status);
  if (p === "/api/fleet/v1/fleet") return jsonRes(svc.fleetBody ?? { fleet: F.ids.fleet, aud: F.aud });
  if (p === "/api/fleet/v1/chain") {
    const after = u.searchParams.has("after") ? Number(u.searchParams.get("after")) : -1, all = svc.chain ?? F.objects.chain, head = all.length - 1;
    const entries = all.slice(after + 1, after + 3);
    return jsonRes(svc.chainPage ? svc.chainPage(entries, head) : JSON.stringify({ entries, head }));
  }
  if (p === "/api/fleet/v1/hosts" && svc.hostsStatus) return jsonRes({ error: "unavailable" }, svc.hostsStatus);
  if (p === `/api/fleet/v1/hosts/${HOST}/state` && svc.stateBody) return jsonRes(svc.stateBody());
  if (p === "/api/fleet/v1/hosts") return jsonRes(svc.hostsBody ?? { hosts: [hostRow({ ack: null })] });
  if (p === `/api/fleet/v1/hosts/${HOST}/grants` && svc.grantsStatus) return jsonRes({ error: "rate_limited" }, svc.grantsStatus);
  if (p === `/api/fleet/v1/hosts/${HOST}/grants`) return jsonRes(svc.grantsBody ?? { grants: [grant], head: 1 });
  return jsonRes({ error: "not_found" }, 404);
}
const server = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => {
  const u = new URL(r.url), p = u.pathname;
  if (p.startsWith("/api/")) return api(u);
  if (p === "/agents/fleet/fleet.js") return new Response(jsNow, { headers: { "content-type": "text/javascript" } });
  if (p === "/agents/fleet/fixtures.json") return new Response(JSON.stringify(fixtures), { headers: { "content-type": "application/json" } });
  if (p === "/agents/fleet/") return new Response(html, { headers: { "content-type": "text/html" } });
  return new Response("not found", { status: 404 });
} });
const site = `http://127.0.0.1:${server.port}/agents/fleet/`;
const B = await browser();
const text = (P) => P.ev(`document.querySelector("#fleet").innerText`);
const open = async (P, url, until) => {
  const n = P.loads;
  await P.send("Page.navigate", { url });
  for (const t = Date.now(); P.loads === n && Date.now() - t < 10000; ) await new Promise((r) => setTimeout(r, 50));
  try { await P.until(until, 20000); } catch (e) { console.log("the page: " + JSON.stringify({ url, text: await P.ev(`document.querySelector("#fleet")?.innerText ?? null`).catch(() => "?"), errors: P.errors })); throw e; }
};
// (one tab at a time: a tab still open holds the fleet database, and the next one's delete would wait for it)
let last = null;
const fresh = async () => { if (last) await B.send("Target.closeTarget", { targetId: last.targetId }).catch(() => {}); const P = (last = await B.tab()); await open(P, site, `!!document.querySelector("#fleet")?.textContent`); await P.ev(`new Promise((ok) => { const r = indexedDB.deleteDatabase("sagebrush-fleet-v1"); r.onsuccess = r.onerror = r.onblocked = () => ok(true); })`); return P; };
const notLoading = `document.querySelector("#fleet")?.innerText && !/^Loading/.test(document.querySelector("#fleet").innerText)`;
try {
  {
    // (G-2: loopback without the flag reads the service; this server has none (404): no fleet, nothing made up)
    const P = await fresh();
    await open(P, site, notLoading);
    ok(/You have no fleet yet/.test(await text(P)), "G-2: loopback without ?fixtures=1 reads the service, which has no fleet here: \"You have no fleet yet\"", await text(P));
  }
  {
    // (G-3: the same page against the service's routes (loopback, no flag): the chain read in pages by the core's reader,
    //  then verified whole; the hosts and the grant lineage as on the fixtures)
    service = {};
    served.length = 0;
    let P = await fresh();
    await open(P, site + "#hosts", `!!document.querySelector("li.host .grant")`);
    const g = await P.ev(`document.querySelector("li.host .grant").textContent`);
    const chainReads = served.filter((x) => x.startsWith("/api/fleet/v1/chain"));
    // (the service path reads the real clock; the fixtures' grant starts in 2027, so it isn't in force yet: said, and never applied)
    ok(g === "grant 1 · not yet in force · waiting for the host" && chainReads.join() === "/api/fleet/v1/chain,/api/fleet/v1/chain?after=1,/api/fleet/v1/chain?after=3", "G-3: the service's routes: the chain read in 3 pages (from genesis, then after=1, after=3), the host and its grant verified", { g, chainReads });
    ok(served.some((x) => x === `/api/fleet/v1/hosts/${HOST}/grants`), "G-3: the grant lineage read newest first (no cursor)", served);
    service = { status: 401, error: "unauthenticated" };
    P = await fresh();
    await open(P, site, notLoading);
    ok(/^Sign in to see your fleet\.$/.test((await text(P)).trim()), "G-4: no session (401): \"Sign in to see your fleet.\"", await text(P));
    service = { chainPage: (entries, head) => JSON.stringify({ entries, extra: 1, head }) };
    P = await fresh();
    await open(P, site, notLoading);
    ok(/This device list didn't verify \(bad_form\)/.test(await text(P)), "G-5: a chain page not exactly {entries, head}: the core's reader refuses it (bad_form), nothing trusted", await text(P));
    // (the caps, reads r4: /hosts at most 256 host rows and 1,048,576 bytes, a grants page 2,000,066 bytes (CAPS.grants: the
    //  Worker's 16-grant page of up to 2 x SIGNED_MAX bytes, #2517); /fleet 4,096)
    const padTo = (v, n) => { const t = JSON.stringify(v); return t + " ".repeat(n - new TextEncoder().encode(t).length); };
    const other = (i) => (i.toString(32) + "a".repeat(26)).replace(/[^a-z2-7]/g, "b").slice(0, 25) + "a";
    // (each row its own host, with its own certificate signed by the fixtures' native device, so every live row is a
    //  verified host, not a refused one: a host refused by its certificate is drawn as li.host.refused)
    const core0 = fleetCore(), C0 = JSON.parse(F.objects.host_cert);
    const natKey = await core0.keyFromSeed(Uint8Array.from(Buffer.from(Object.values(F.keys).find((k) => k.key_id === C0.signer.key).seed, "hex")));
    const certs = [F.objects.host_cert];
    const raw = (k) => Uint8Array.from(Buffer.from(k, "base64url"));
    const certOf = async (i) => (certs[i] ??= new TextDecoder().decode(await core0.seal(C0.type, C0.signer, { ...C0.body, host: other(i), name: `box-${i}`,
      fingerprint: core0.b64(await core0.hostFingerprint(other(i), raw(C0.body.sign_key), raw(C0.body.enc_key))) }, natKey)));
    const rowsOf = async (n, over = () => ({})) => ({ hosts: await Promise.all(Array.from({ length: n }, async (_, i) => hostRow({ ack: null, grant_gen: i ? null : 1, ...(i ? { host: other(i), cert: await certOf(i) } : {}), ...over(i) }))) });
    const hostsText = async () => { const P = await fresh(); await open(P, site + "#hosts", notLoading); return P.ev(`({ t: document.querySelector("#fleet").innerText, n: document.querySelectorAll("li.host").length, verified: document.querySelectorAll("li.host:not(.refused)").length, gone: [...document.querySelectorAll("li.host .gone")].map((g) => g.textContent) })`); };
    service = { hostsBody: await rowsOf(256) };
    const c256 = await hostsText();
    service = { hostsBody: await rowsOf(257) };
    const c257 = await hostsText();
    ok(c256.n === 256 && c256.verified === 256 && /^The fleet service sent more than this page reads\. Nothing here was trusted\.$/.test(c257.t.trim()) && c257.n === 0, "C-1: 256 host rows (the service's HOST_ROWS_MAX), each with its own certificate, are listed and verified; 257 are refused, never cut to 256", { n256: c256.n, verified: c256.verified, t257: c257.t });
    // (#5732: the service caps LIVE hosts at 64 but lists every row, so 64 live hosts and the expired one a replacement
    //  took the place of are 65 rows: listed whole, every one verified, the expired one marked so, not refused as too large)
    service = { hostsBody: await rowsOf(65, (i) => (i === 64 ? { revoked: true, expired_ms: NOW - 60_000 } : {})) };
    const c65 = await hostsText();
    ok(c65.n === 65 && c65.verified === 65 && c65.gone.join() === "expired" && !/sent more than this page reads/.test(c65.t), "C-1b: 64 live hosts and 1 expired (a replacement paired at the live-host cap): all 65 listed and verified, one marked expired (#5732)", c65);
    // (C-1c: the list reads the grants of its live hosts only: 192 expired rows each naming a grant cost no reads, so
    //  the service's 120 reads a minute go to the 64 live hosts; an expired host's grant is read when it is opened)
    {
      service = { hostsBody: await rowsOf(256, (i) => ({ grant_gen: 1, ...(i < 192 ? { revoked: true, expired_ms: NOW - 60_000 } : {}) })) };
      const from = served.length;
      const c = await hostsText();
      const reads = served.slice(from).filter((x) => /\/grants/.test(x));
      ok(c.verified === 256 && c.gone.length === 192 && reads.length === 64 && !reads.some((x) => x.includes(`/hosts/${HOST}/`)), "C-1c: 64 live hosts and 192 expired ones, each naming a grant: only the 64 live hosts' grants are read", { verified: c.verified, gone: c.gone.length, reads: reads.length });
      const P = last;
      const t = await P.ev(`document.querySelector("li.host[data-host='${HOST}'] .grant").textContent`);
      const at = served.length;
      await P.ev(`(location.hash = "#host/${HOST}", true)`);
      await P.until(`/grant 1/.test(document.querySelector(".card .grant")?.textContent ?? "")`, 20000);
      const opened = served.slice(at).filter((x) => /\/grants/.test(x));
      ok(t === "its grants are read when you open this host" && opened.join() === `/api/fleet/v1/hosts/${HOST}/grants`, "C-1d: an expired host's grant, unread in the list, is read and verified when the host is opened", { t, opened });
    }
    // (C-1e: an expired host opened while the service refuses its grant read (429, its rate limit) says so, and that
    //  failure isn't kept: opened again once the service answers, its grant is read and shown, with no reload)
    {
      service = { hostsBody: await rowsOf(2, (i) => (i === 0 ? { revoked: true, expired_ms: NOW - 60_000 } : {})), grantsStatus: 429 };
      await hostsText();
      const P = last;
      await P.ev(`(location.hash = "#host/${HOST}", true)`);
      await P.until(`/couldn't be read/.test(document.querySelector(".card .grant")?.textContent ?? "")`, 20000);
      const limited = await P.ev(`document.querySelector(".card .grant").textContent`);
      await P.ev(`(location.hash = "#hosts", true)`);
      await P.until(`!!document.querySelector("li.host")`, 20000);
      service = { ...service, grantsStatus: null };
      const at = served.length;
      await P.ev(`(location.hash = "#host/${HOST}", true)`);
      let again = null;
      try { await P.until(`/grant 1/.test(document.querySelector(".card .grant")?.textContent ?? "")`, 20000); } catch {}
      again = await P.ev(`document.querySelector(".card .grant")?.textContent ?? null`);
      const reads = served.slice(at).filter((x) => /\/grants/.test(x));
      ok(limited === "its newest grants couldn't be read: not checked" && /grant 1/.test(again ?? "") && reads.join() === `/api/fleet/v1/hosts/${HOST}/grants`, "C-1e: an expired host's grant read refused (429) on opening isn't kept: opened again after, it is read and shown", { limited, again, reads });
    }
    for (const stream of [false, true]) {
      service = { stream, hostsBody: padTo({ hosts: [hostRow({ ack: null })] }, 1_048_576) };
      const exact = await hostsText();
      service = { stream, hostsBody: padTo({ hosts: [hostRow({ ack: null })] }, 1_048_577) };
      const over = await hostsText();
      ok(exact.n === 1 && /sent more than this page reads/.test(over.t) && over.n === 0, `C-2: /hosts of exactly 1,048,576 bytes is read; one byte more is refused (${stream ? "streamed, no declared length" : "declared length"})`, { exact: exact.n, over: over.t });
    }
    const grantText = async (n) => { service = { grantsBody: padTo({ grants: [grant], head: 1 }, n) }; const P = await fresh(); await open(P, site + "#hosts", `!!document.querySelector("li.host .grant")`); return P.ev(`document.querySelector("li.host .grant").textContent`); };
    const gExact = await grantText(2_000_066), gOver = await grantText(2_000_067);
    ok(gExact !== "its newest grants couldn't be read: not checked" && gOver === "its newest grants couldn't be read: not checked", "C-3: a grants page of exactly 2,000,066 bytes is read; one byte more isn't: unresolved", { gExact, gOver });
    service = { fleetBody: padTo({ fleet: F.ids.fleet, aud: F.aud }, 4097) };
    { const P = await fresh(); await open(P, site, notLoading); ok(/sent more than this page reads/.test(await text(P)), "C-4: a /fleet answer over its 4,096-byte cap is refused", await text(P)); }
    service = null;
  }
  {
    const P = await fresh();
    await open(P, site + "?fixtures=1#device", notLoading);
    const t = await text(P);
    ok(/This browser/.test(t) && /isn't one of this fleet's devices/.test(t) && /Device list checked up to entry 5 \([A-Za-z0-9_-]{8}\)/.test(t), "P-1: This device: the tier, not enrolled (no key here), and the pin at the verified chain's head", t);
    const ffp = await P.ev(`document.querySelector("#fleet-fp")?.textContent ?? null`);
    const want = F.fleet_fingerprints.find((c) => c.fleet === F.ids.fleet && c.genesis === F.objects.chain[0])?.shown;
    ok(want && ffp === want && /sagebrush-agent host pair --fleet/.test(t), "P-1: This device shows this fleet's fingerprint (the shared vector's), before any host, with how to use it", { ffp, want });
    await open(P, site + "?fixtures=1#hosts", `!!document.querySelector("li.host")`);
    const h = await P.ev(`(() => { const li = document.querySelector("li.host"); return { name: li.querySelector(".name").textContent, fp: li.querySelector(".fp").textContent, grant: li.querySelector(".grant").textContent, host: li.dataset.host }; })()`);
    ok(h.name === "lab-box" && /^[a-z2-7]{4}(-[a-z2-7]{4}){4}$/.test(h.fp) && h.host === HOST, "P-2: Hosts: the verified certificate's name and its fingerprint, recomputed (20 base32 characters in groups of 4)", h);
    ok(h.grant === "grant 1 · expires in 1 h · waiting for the host", "P-3: the verified grant (gen 1, its lifetime); its ack names gen 3, ahead of the grant, so it is refused: \"waiting for the host\", never applied", h.grant);
    await open(P, site + `?fixtures=1#host/${HOST}`, `!!document.querySelector("li.agent")`);
    const a = await P.ev(`(() => { const li = document.querySelector("li.agent"); const r = li.querySelector(".report"); return { agent: li.dataset.agent, label: r.querySelector(".report-label").textContent, src: r.querySelector(".report-src").textContent, text: r.innerText, grant: document.querySelector(".card .grant").textContent, verifiedMark: !!document.querySelector(".report .verified") }; })()`);
    ok(a.agent === AGENT && a.label === "Unverified report" && a.src === `from host ${HOST}, received just now` && /run\s+running/.test(a.text) && /lease\s+live, ends about/.test(a.text) && !a.verifiedMark, "P-4: A host: the grant's agent, its report labelled Unverified report, with its source host and age; no verified mark", a);
    ok(a.grant === "grant 1 · expires in 1 h · waiting for the host", "P-5: a fresh \"ok\" report beside it doesn't promote the grant: still \"waiting for the host\"", a.grant);
    ok(P.errors.length === 0, "no page errors", P.errors);
  }
  {
    fixtures = { ...base(), state: { [HOST]: report({ last_seen_ms: NOW - 45_000 }, { restore: "validated", run: "stopped" }) } };
    let P = await fresh();
    await open(P, site + `?fixtures=1#host/${HOST}`, `!!document.querySelector("li.agent")`);
    const t = await P.ev(`[...document.querySelectorAll(".report")].map((r) => r.innerText).join(" | ")`);
    ok(/\(stale\)/.test(t) && /health\s+unknown/.test(t) && /run\s+unknown/.test(t) && /restore\s+unknown/.test(t) && !/health\s+ok/.test(t), "P-6: a report older than 30 s: stale, and its health and the agent's fields unknown (never ok)", t);
    fixtures = { ...base(), state: {} };
    P = await fresh();
    await open(P, site + `?fixtures=1#host/${HOST}`, `!!document.querySelector("li.agent")`);
    const n = await P.ev(`document.querySelector(".report").innerText`);
    ok(/This host hasn't reported yet/.test(n) && /health\s+unknown/.test(n), "P-7: no report: \"This host hasn't reported yet\", health unknown", n);
    P = await fresh();
    fixtures = { ...base(), state: { [HOST]: report({ health: "<img src=x onerror=window.__pwned=1>", health_reasons: ["clone_detected", "x".repeat(300)] }, { run: "<b>ok</b>", fences: ["lease", "zzz"], restore: "validated" }) } };
    await open(P, site + `?fixtures=1#host/${HOST}`, `!!document.querySelector("li.agent")`);
    const u = await P.ev(`({ t: [...document.querySelectorAll(".report")].map((r) => r.innerText).join(" | "), img: document.querySelectorAll("#fleet img, #fleet b").length, pwned: !!window.__pwned })`);
    ok(/health\s+unknown/.test(u.t) && /reasons\s+clone_detected, unknown/.test(u.t) && /run\s+unknown/.test(u.t) && /fenced\s+waiting for an execution lease/.test(u.t) && /fenced\s+unknown/.test(u.t) && /restore\s+unknown/.test(u.t) && u.img === 0 && !u.pwned, "P-8: values outside their closed lists show unknown; nothing from a report becomes markup", u);
    fixtures = { ...base(), state: { [HOST]: report({}, { restore: "validated", run: "stopped", fences: ["restore"] }) } };
    P = await fresh();
    await open(P, site + `?fixtures=1#host/${HOST}`, `!!document.querySelector("li.agent")`);
    const r = await P.ev(`document.querySelector("li.agent .report").innerText`);
    ok(/restore\s+restored, waiting to resume/.test(r) && /fenced\s+restored, waiting for resume/.test(r) && (await P.ev(`document.querySelectorAll("#fleet button:not(#allow-btn)").length`)) === 0, "P-9: restored and not running: \"restored, waiting to resume\", and no action is offered (Resume is a signed flow, not here)", r);
    // (after an unknown outcome of resume-restored: a plain resume recorded running, the restore fence still holds it)
    fixtures = { ...base(), state: { [HOST]: report({}, { restore: "validated", run: "running", fences: ["restore"] }) } };
    P = await fresh();
    await open(P, site + `?fixtures=1#host/${HOST}`, `!!document.querySelector("li.agent")`);
    const r2 = await P.ev(`document.querySelector("li.agent .report").innerText`);
    ok(/restore\s+restored, waiting to resume/.test(r2) && !/restored and resumed/.test(r2), "P-9: running but the restore fence still up: \"restored, waiting to resume\", never \"restored and resumed\"", r2);
    ok(P.errors.length === 0, "no page errors (P-9)", P.errors);
  }
  {
    // (T-1..T-4, #8130: the machine card's Terminal, beside Open notebook once this browser is allowed: offered exactly
    //  when the host's verified grant turns its notebooks and terminals on (host_engine) and is in force; a click opens
    //  the hosts page's terminal route, #terminal/<host>)
    const G = (n) => F.objects.grants.find((c) => c.name === n && c.expect === "ok").bytes;
    const bound = { not_after_ms: NOW + 7 * 86_400_000 };
    const card = async (fx) => {
      fixtures = fx; const P = await fresh();
      await open(P, site + `?fixtures=1#host/${HOST}`, `!!document.querySelector("li.agent") && !!document.querySelector("#host-actions, #allow")`);
      return { P, v: await P.ev(`({ nb: !!document.querySelector("#host-actions #open-notebook"), term: document.querySelector("#host-actions #open-terminal")?.textContent ?? null, href: document.querySelector("#open-terminal")?.getAttribute("href") ?? null })`) };
    };
    const on = await card({ ...base(), binding: bound, grants: { [HOST]: [G("host_engine true")] } });
    ok(on.v.nb && on.v.term === "Terminal" && on.v.href === `#terminal/${HOST}`, "T-1: a grant turning notebooks and terminals on, this browser allowed: the card offers Terminal (#terminal/<host>) beside Open notebook", on.v);
    await on.P.ev(`(document.querySelector("#open-terminal").click(), true)`);
    await on.P.until(`location.hash === ${JSON.stringify("#terminal/" + HOST)} && !!document.querySelector("#host-terminal")`, 10000);
    ok(true, "T-2: clicking Terminal opens the hosts page's terminal on that host (#terminal/<host>, its #host-terminal view)");
    const off = await card({ ...base(), binding: bound, grants: { [HOST]: [G("host_engine false")] } });
    ok(off.v.nb && off.v.term === null, "T-3: a grant with notebooks and terminals off (host_engine false): no Terminal; Open notebook still offered", off.v);
    const none = await card({ ...base(), binding: bound });
    ok(none.v.nb && none.v.term === null, "T-3: and a plain grant (no host_engine): no Terminal", none.v);
    const late = await card({ ...base(), now_ms: NOW + 2 * 3_600_000, binding: bound, grants: { [HOST]: [G("host_engine true")] } });
    ok(late.v.term === null, "T-4: the engine grant expired (now past its not_after): no Terminal", late.v);
    const unbound = await card({ ...base(), grants: { [HOST]: [G("host_engine true")] } });
    ok(unbound.v.term === null && unbound.v.nb === false, "T-4: this browser not allowed yet: the Allow card instead, no Terminal", unbound.v);
  }
  {
    // (A-1: an answer that arrives after the person moved on is dropped: the host's report held, the person goes to Hosts)
    fixtures = base();
    const P = await fresh();
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__fleetRelease = null; window.__fleetHold = () => new Promise((r) => { window.__fleetRelease = r; });` });
    await open(P, site + `?fixtures=1#host/${HOST}`, `typeof window.__fleetRelease === "function"`);
    await P.ev(`(location.hash = "#hosts", true)`);
    await P.until(`!!document.querySelector("li.host")`, 10000);
    await P.ev(`(window.__fleetRelease(), true)`);
    await new Promise((r) => setTimeout(r, 500));
    const after = await P.ev(`({ hosts: !!document.querySelector("li.host"), agent: !!document.querySelector("li.agent"), hash: location.hash })`);
    ok(after.hosts && !after.agent && after.hash === "#hosts", "A-1: a host's report that arrives after the person went back to Hosts is dropped, not drawn", after);
  }
  {
    // (A-3: the device view's key read held; the person goes to Hosts meanwhile; the late answer isn't drawn)
    fixtures = base();
    const P = await fresh();
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__fleetRelease = null; window.__fleetHold = (what) => what === "device" ? new Promise((r) => { window.__fleetRelease = r; }) : Promise.resolve();` });
    await open(P, site + "?fixtures=1#device", `typeof window.__fleetRelease === "function"`);
    await P.ev(`(location.hash = "#hosts", true)`);
    await P.until(`!!document.querySelector("li.host")`, 10000);
    await P.ev(`(window.__fleetRelease(), true)`);
    await new Promise((r) => setTimeout(r, 500));
    const after = await P.ev(`({ hosts: !!document.querySelector("li.host"), device: /This browser/.test(document.querySelector("#fleet").innerText), hash: location.hash })`);
    ok(after.hosts && !after.device && after.hash === "#hosts", "A-3: the device view's late answer (its key read) after the person went to Hosts: dropped, not drawn", after);
  }
  {
    // (A-4: a report 29 s old when asked for, drawn 2 s later: its age is taken when drawn, so it is stale, never ok;
    //  A-5: a fresh report left on screen past its bound is read again, and shows stale)
    fixtures = { ...base(), clock: "advancing", state: { [HOST]: report({ last_seen_ms: NOW - 29_000 }) } };
    let P = await fresh();
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__fleetRelease = null; window.__fleetHold = (what) => what === "state" ? new Promise((r) => { window.__fleetRelease = r; }) : Promise.resolve();` });
    await open(P, site + `?fixtures=1#host/${HOST}`, `typeof window.__fleetRelease === "function"`);
    await new Promise((r) => setTimeout(r, 2500));
    await P.ev(`(window.__fleetRelease(), true)`);
    await P.until(`!!document.querySelector("li.agent")`, 10000);
    const h = await P.ev(`document.querySelector(".card .report").innerText`);
    ok(/\(stale\)/.test(h) && /health\s+unknown/.test(h) && !/health\s+ok/.test(h), "A-4: a report that went past 30 s while it was being read: stale when drawn, health unknown", h);
    fixtures = { ...base(), clock: "advancing", state: { [HOST]: report({ last_seen_ms: NOW - 27_000 }) } };
    P = await fresh();
    await open(P, site + `?fixtures=1#host/${HOST}`, `!!document.querySelector("li.agent")`);
    const first = await P.ev(`document.querySelector(".card .report").innerText`);
    await P.until(`/\\(stale\\)/.test(document.querySelector(".card .report")?.innerText ?? "")`, 15000);
    const later = await P.ev(`document.querySelector(".card .report").innerText`);
    ok(/health\s+ok/.test(first) && !/stale/.test(first) && /\(stale\)/.test(later) && /health\s+unknown/.test(later), "A-5: a fresh report left on screen past 30 s is read again and shows stale, health unknown", { first, later });
  }
  {
    // (A-2: this browser's storage fails: said, and nothing is shown as trusted (no pin, no host))
    fixtures = base();
    const P = await fresh();
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `indexedDB.open = () => { const r = {}; setTimeout(() => { r.error = new DOMException("refused", "UnknownError"); r.onerror?.(); }, 0); return r; };` });
    await open(P, site + "?fixtures=1#device", notLoading);
    const t = await text(P);
    ok(!(await P.ev(`!!document.querySelector("#fleet-fp")`)), "A-2: storage that fails shows no fleet fingerprint");
    ok(/couldn't save its fleet record\. Nothing was trusted\./.test(t) && !/Device list checked/.test(t), "A-2: storage that fails: \"couldn't save its fleet record. Nothing was trusted.\", and no pin shown", t);
    await open(P, site + "?fixtures=1#hosts", notLoading);
    ok(!(await P.ev(`!!document.querySelector("li.host")`)), "A-2: and no host is shown either");
  }
  {
    // (the lineage: verified in order, each against the previous VERIFIED grant; the walk stops at the first refusal)
    const older = F.objects.grants.find((c) => c.name === "an older generation" && c.expect === "stale_generation");
    const same = F.objects.grants.find((c) => c.name === "the same bytes again" && c.expect === "ok");
    let lastP = null;
    const P0class = () => lastP.ev(`!!document.querySelector("li.host .warn, li.host.refused")`);
    const line = async (fx) => { fixtures = fx; const P = (lastP = await fresh()); await open(P, site + "?fixtures=1#hosts", `!!document.querySelector("li.host .grant")`); return P.ev(`document.querySelector("li.host .grant").textContent`); };
    // (L-1: the anchor is grant 1, the newest that verifies on its own; the next one doesn't verify: the walk stops there)
    const g1 = await line({ ...base(), hosts: [hostRow({ grant_gen: 3, ack: null })], grants: { [HOST]: [grant, older.current.bytes.replace(/"gen":2/, '"gen":3')] } });
    ok(/^grant 1 · expires in 1 h · waiting for the host · a newer grant didn't verify \(\w+\)$/.test(g1), "L-1: a grant after the anchor that doesn't verify: the anchor shown, the refusal after it said, nothing after it verified", g1);
    // (L-2: an earlier grant that doesn't verify any more (as a removed device's): before the anchor, it no longer counts)
    const g2 = await line({ ...base(), hosts: [hostRow({ ack: null })], grants: { [HOST]: [grant.replace(/"at_ms":(\d)/, (m, d) => `"at_ms":${(Number(d) + 1) % 10}`), grant] } });
    ok(g2 === "grant 1 · expires in 1 h · waiting for the host · checked from grant 1; earlier grants no longer count", "L-2: history before the anchor: \"no longer counts\", said plainly, not as a refusal", g2);
    const g2c = await P0class();
    ok(g2c === false, "L-2: and the host isn't shown in a warning style", g2c);
    const g3 = await line({ ...base(), hosts: [hostRow({ ack: null })], grants: { [HOST]: "not a list" } });
    ok(g3 === "its newest grants couldn't be read: not checked", "L-3: the service names a grant but none can be read: unresolved, not \"no grant yet\"", g3);
    const g4 = await line({ ...base(), hosts: [hostRow({ grant_gen: 5, ack: null })] });
    ok(g4 === "grant 1 · expires in 1 h · waiting for the host · its newest grants couldn't be read: not checked", "L-4: the service says gen 5 but serves only up to 1: gen 1 verified, the rest unresolved", g4);
    // (the agent's lineage cases: native G1, then browser narrowings G2 and G3 under the native policy, a browser widening
    //  G4 of G3; and an ack of the first grant)
    const L = (n) => F.objects.grants.find((c) => c.name === `a lineage: ${n}`);
    const n1 = L("a browser narrowing of the native first grant"), n2 = L("a second browser narrowing, of the first narrowing"), w4 = L("a browser widening of the second narrowing");
    const ack1 = F.objects.grant_acks.find((c) => c.name === "an ack of the first grant")?.bytes;
    if (n1 && n2 && w4 && ack1) {
      const G1 = n1.current.bytes, G2 = n1.bytes, G3 = n2.bytes, G4 = w4.bytes;
      const n = await line({ ...base(), hosts: [hostRow({ grant_gen: 3, ack: null })], grants: { [HOST]: [G1, G2, G3] } });
      ok(/^grant 3 · expires in \d+ (h|min) · narrowing: waiting for the host$/.test(n), "N-1: two browser narrowings in a row under the native policy: anchored at the native G1, G2 and G3 each verified against the one before: G3, a narrowing", n);
      const w = await line({ ...base(), hosts: [hostRow({ grant_gen: 4, ack: null })], grants: { [HOST]: [G1, G2, G3, G4] } });
      ok(/^grant 3 · expires in \d+ (h|min) · narrowing: waiting for the host · a newer grant, signed by a browser device, can't be checked under your fleet's current rule that widening needs the Sagebrush app$/.test(w), "N-2: a browser widening after them: the walk stops at G3; G4 said, never verified", w);
      const a = await line({ ...base(), hosts: [hostRow({ ack: ack1 })] });
      ok(a === "grant 1 · expires in 1 h · applied", "N-3: the host's verified ack of the very grant shown: applied", a);
      const lone = await line({ ...base(), hosts: [hostRow({ grant_gen: 3, ack: null })], grants: { [HOST]: [G2, G3] } });
      ok(/^its grant didn't verify \(device_tier\)$/.test(lone), "N-4: the narrowings without the native grant they narrow: no anchor, so the current authority is refused", lone);
    } else ok(false, "the agent's fixtures carry the grant lineage and the ack of the first grant (fixtures 201)");
    const g5 = await line({ ...base(), hosts: [hostRow({ grant_gen: null, ack: null })], grants: {} });
    ok(g5 === "no grant yet", "L-5: a host with no grant: \"no grant yet\"", g5);
  }
  {
    // (R: a revocation the service names that doesn't verify fails the host closed: nothing about it shown)
    for (const [rev, what] of [["not a revocation", "text that isn't one"], [F.objects.host_cert, "another kind of object (a host certificate)"], [grant, "a grant in its place"]]) {
      fixtures = { ...base(), hosts: [hostRow({ revocation: rev })] };
      const P = await fresh();
      await open(P, site + "?fixtures=1#hosts", `!!document.querySelector("li.host")`);
      const t = await P.ev(`({ t: document.querySelector("li.host").innerText, link: !!document.querySelector("li.host a"), refused: document.querySelector("li.host").classList.contains("refused") })`);
      ok(/A revocation of this host was given but didn't verify \(\w+\)\. Nothing about this host is shown\./.test(t.t) && !/lab-box/.test(t.t) && !t.link && t.refused, `R-1: a revocation that doesn't verify (${what}): the host refused, nothing about it shown`, t);
    }
    // (GN: a host the service says is gone, with no signed revocation: a grey label, its reason in the tooltip; never
    //  the signed "revoked" mark, and nothing at all for a live host)
    const T0 = Date.UTC(2026, 11, 5, 18, 0);
    for (const [over, label, why, name] of [
      [{ revoked: true, expired_ms: T0 }, "expired", /no signed request for more than 24 hours/, "the liveness expiry"],
      [{ revoked: true, self_revocation: { gen: 1, at_ms: T0 } }, "revoked", /revoked its own pairing when it stopped/, "its own stop"],
      [{ revoked: true }, "revoked", /The fleet service says this host's pairing is revoked/, "no reason given"],
      [{ revoked: false }, null, null, "a live host"],
    ]) {
      fixtures = { ...base(), hosts: [hostRow({ ack: null, ...over })] };
      const P = await fresh();
      await open(P, site + "?fixtures=1#hosts", `!!document.querySelector("li.host .grant")`);
      const g = await P.ev(`(() => { const e = document.querySelector("li.host .gone"); return { text: e?.textContent ?? null, title: e?.title ?? null, signed: !!document.querySelector("li.host .revoked") }; })()`);
      ok(g.text === label && (why === null ? g.title === null : why.test(g.title)) && !g.signed, `GN-1: ${name}: ${label === null ? "no label" : `a grey "${label}", its reason in the tooltip`}`, g);
      if (label !== null) {
        await open(P, site + `?fixtures=1#host/${HOST}`, `!!document.querySelector(".card .grant")`);
        const c = await P.ev(`document.querySelector(".card .gone")?.textContent ?? null`);
        ok(c === label, `GN-2: ${name}: the host's card says "${label}" too`, c);
      }
    }
    // (W: a verified scope's access, exactly as the grant says it)
    const scopes = async (fx) => { fixtures = fx; const P = await fresh(); await open(P, site + `?fixtures=1#host/${HOST}`, `!!document.querySelector("li.agent")`); return P.ev(`[...document.querySelectorAll("li.agent .kv")].filter((k) => k.querySelector(".k").textContent === "workspace").map((k) => k.querySelector(".v").textContent)`); };
    const w = await scopes(base());
    ok(JSON.stringify(w) === JSON.stringify(["/Algebra (may change files)"]), "W-1: a write scope says \"may change files\"", w);
    const n1x = F.objects.grants.find((c) => c.name === "a lineage: a browser narrowing of the native first grant");
    const r = await scopes({ ...base(), hosts: [hostRow({ grant_gen: 2, ack: null })], grants: { [HOST]: [n1x.current.bytes, n1x.bytes] } });
    ok(JSON.stringify(r) === JSON.stringify(["/Algebra (read only)"]), "W-2: a read scope (the narrowing to read) says \"read only\"", r);
  }
  {
    fixtures = { ...base(), hosts: [hostRow({ cert: F.objects.host_cert.replace(/"name":"/, '"name":"x'), ack: null })] };
    const P = await fresh();
    await open(P, site + "?fixtures=1#hosts", `!!document.querySelector("li.host")`);
    const t = await text(P);
    ok(/Its certificate didn't verify \(\w+\)\. Nothing about this host is shown\./.test(t) && !/lab-box|xlab-box/.test(t) && !(await P.ev(`!!document.querySelector("li.host a")`)), "P-10: a certificate changed by a byte: refused, and nothing about the host is shown (no name, no link)", t);
  }
  {
    // ---- Submit a signed entry: entries made here with test keys, as the desktop app makes them
    const core = fleetCore();
    const K = async (n) => core.keyFromSeed(new Uint8Array(32).fill(n));
    const NAT = await K(7), BRW = await K(8), REC = await K(9), LEA = await K(10);
    const other = core.AUDIENCES.find((a) => a !== F.aud);
    const genesis = async ({ tier = "native", aud = F.aud, at = NOW, auth = at, name = "William's Mac" } = {}) => {
      const fleet = core.newId(), dev = core.newId(), key = tier === "native" ? NAT : BRW;
      const signer = { kind: "device", id: dev, alg: "ed25519", key: key.key };
      const g = await core.seal("sb.device-chain.v1", signer, { fleet, aud, seq: 0, prev: "", op: "genesis", at_ms: at, auth_time_ms: auth, device: { id: dev, alg: "ed25519", key: core.b64(key.raw), name, tier }, recovery_key: { alg: "ed25519", key: core.b64(REC.raw) } }, key);
      return { fleet, signer, key, g, st: (await core.applyChainEntry(null, g, { aud, fleet })).state };
    };
    const lease = (f, { at = NOW } = {}) => core.seal("sb.device-chain.v1", f.signer, { fleet: f.fleet, aud: F.aud, seq: 1, prev: f.st.head, op: "lease-key", at_ms: at, auth_time_ms: at, lease_key: { id: core.newId(), alg: "ed25519", key: core.b64(LEA.raw) } }, f.key);
    const line = (b) => "entry " + core.b64(b);
    const dec = (b) => new TextDecoder().decode(b);
    const paste = async (P, l) => { await P.ev(`(() => { const b = document.querySelector("#entry-line"); b.value = ${JSON.stringify(l)}; b.dispatchEvent(new Event("input")); document.querySelector("#entry-check").click(); return true; })()`); await P.until(`!!document.querySelector("#entry") || /\\S/.test(document.querySelector("#entry-msg")?.textContent ?? "") && !/Checking/.test(document.querySelector("#entry-msg").textContent)`, 10000); return P.ev(`({ entry: document.querySelector("#entry")?.innerText ?? null, msg: document.querySelector("#entry-msg").textContent, imgs: document.querySelectorAll("#entry img").length })`); };
    const posted = (P) => P.ev(`(window.__fleetPosted ?? []).map((b) => new TextDecoder().decode(b))`);
    const send = async (P) => { await P.ev(`(document.querySelector("#entry-send").click(), true)`); await P.until(`/Submitted|refused|more than|recent|changed|didn't/.test(document.querySelector("#entry-msg").textContent)`, 10000); return P.ev(`document.querySelector("#entry-msg").textContent`); };

    // (no fleet yet: the page links to Submit; a genesis is checked, shown and posted as is)
    fixtures = { aud: F.aud, now_ms: NOW, fleet: null };
    let P = await fresh();
    await open(P, site + "?fixtures=1", notLoading);
    ok(/You have no fleet yet/.test(await text(P)) && (await P.ev(`[...document.querySelectorAll("#fleet nav a")].map((a) => a.getAttribute("href")).join()`)) === "#submit", "U-1: no fleet: the page says so, and offers only Submit a signed entry");
    await open(P, site + "?fixtures=1#submit", `!!document.querySelector("#entry-line")`);
    const f1 = await genesis();
    const fp = core.showFingerprint(await core.fleetFingerprint(f1.fleet, f1.g));
    let r = await paste(P, "  " + line(f1.g) + "\n");
    ok(r.entry && /Create your fleet/.test(r.entry) && r.entry.includes(fp) && /“William's Mac”, desktop app \(native\)/.test(r.entry) && r.entry.includes(NAT.key) && r.entry.includes(REC.key), "U-2: a genesis line: shown as Create your fleet, with the fingerprint, the first device and its tier, and the device and recovery key ids", r);
    ok((await posted(P)).length === 0, "U-2: nothing is posted before Submit");
    let m = await send(P);
    ok(/Submitted: it is entry 0/.test(m) && (await posted(P)).join() === dec(f1.g), "U-3: Submit posts the entry's exact bytes, once", { m, posted: await posted(P) });

    // (refusals, nothing posted)
    P = await fresh();
    await open(P, site + "?fixtures=1#submit", `!!document.querySelector("#entry-line")`);
    const cases = [
      ["garbage", "a line that isn't one", /isn't a line from the desktop app/],
      [line(f1.g).replace("entry ", "entry  "), "a line with two spaces", /isn't a line from the desktop app/],
      [line(core.enc(dec(f1.g).replace('":', '": '))), "an entry that isn't canonical", /didn't verify \(bad_form\)/],
      [line((await genesis({ aud: other })).g), "an entry for the other site", /for another Sagebrush site/],
      [line((await genesis({ at: NOW - 6 * 60_000 })).g), "an entry made 6 minutes ago (the service's 5-minute entry time)", /made more than 5 minutes ago/],
      [line((await genesis({ at: NOW - 60_000, auth: NOW - 16 * 60_000 })).g), "an entry made now on a sign-in 16 minutes old", /no longer counts as recent/],
      [line(await lease(f1)), "a lease key without a fleet", /no fleet yet/],
      [line(core.enc(dec(f1.g).replace(/"sig":"(.)/, (x, c) => `"sig":"${c === "A" ? "B" : "A"}`))), "a signature changed", /didn't verify \(bad_signature\)/],
    ];
    for (const [l, what, want] of cases) { r = await paste(P, l); ok(!r.entry && want.test(r.msg), `U-4: refused: ${what}`, r); }
    ok((await posted(P)).length === 0, "U-4: nothing refused was posted");
    r = await paste(P, line((await genesis({ name: '<img src=x onerror="window.__xss=1">' })).g));
    ok(r.entry && r.imgs === 0 && r.entry.includes('<img src=x') && !(await P.ev(`!!window.__xss`)), "U-5: a device name is shown as text, never markup", r);

    // (a fleet: a genesis is refused; a lease key extending it, signed by its native device, is shown and posted)
    fixtures = { fleet: f1.fleet, aud: F.aud, now_ms: NOW, chain: [dec(f1.g)], hosts: [], grants: {}, state: {}, ops: {} };
    P = await fresh();
    await open(P, site + "?fixtures=1#submit", `!!document.querySelector("#entry-line")`);
    r = await paste(P, line((await genesis()).g));
    ok(!r.entry && /already have a fleet/.test(r.msg), "U-6: a person with a fleet can't submit another genesis", r);
    const l1 = await lease(f1);
    r = await paste(P, line(l1));
    const lid = JSON.parse(dec(l1)).body.lease_key.id;
    ok(r.entry && /Pin a lease key/.test(r.entry) && r.entry.includes(lid) && r.entry.includes(core.b64(LEA.raw)) && /Entry\s+1/.test(r.entry) && /desktop app \(native\)/.test(r.entry), "U-7: a lease key: its id and whole key shown for comparing, entry 1, signed by the native device", r);
    await P.ev(`(window.__fleetPostAnswer = { status: 401, body: { error: "fresh_auth_required" } }, true)`);
    m = await send(P);
    ok(/no longer counts as recent/.test(m) && !(await P.ev(`document.querySelector("#entry-send").disabled`)), "U-8: the service's fresh_auth_required is said as such, and Submit can be tried again", m);
    await P.ev(`(window.__fleetPostAnswer = { status: 409, body: { error: "session_changed" } }, true)`);
    m = await send(P);
    ok(/refused the entry/.test(m) && /login changed/.test(m) && /didn't change/.test(m) && !/Nothing was sent/.test(m) && !(await P.ev(`document.querySelector("#entry-send").disabled`)), "U-8b: the service's session_changed (409) is said as the service refusing it (the fleet didn't change), and Submit can be tried again", m);
    await P.ev(`(window.__fleetPostAnswer = undefined, window.__fleetReads = {}, true)`);
    m = await send(P);
    const sent = await posted(P);
    const reads = await P.ev(`window.__fleetReads`);
    ok(!reads.hosts && !reads.grants && (reads.chain ?? 0) <= 2, "U-9b: a Submit reads the chain again, not the hosts or their grants (a few requests, not two per host)", reads);
    ok(/Submitted: it is entry 1/.test(m) && sent.length === 3 && sent.every((x) => x === dec(l1)), "U-9: the lease key's exact bytes posted (the two refused tries and this one)", { m, sent: sent.length });

    // (a browser device's fleet: its lease key is refused, as the chain refuses it)
    const f2 = await genesis({ tier: "browser" });
    fixtures = { fleet: f2.fleet, aud: F.aud, now_ms: NOW, chain: [dec(f2.g)], hosts: [], grants: {}, state: {}, ops: {} };
    P = await fresh();
    await open(P, site + "?fixtures=1#submit", `!!document.querySelector("#entry-line")`);
    r = await paste(P, line(await lease(f2)));
    ok(!r.entry && /Only the desktop app, a signed build, can pin a lease key/.test(r.msg) && (await posted(P)).length === 0, "U-10: a lease key signed by a browser device: refused (device_tier), nothing posted", r);

    // (the session line the app signs with: shown only while the sign-in is fresh, with the account entries go to)
    fixtures = { aud: F.aud, now_ms: NOW, fleet: null, session: { account: "acct-1", reauth_ms: NOW - 60_000, now_ms: NOW, fresh_ms: 300_000 } };
    P = await fresh();
    await open(P, site + "?fixtures=1#submit", `!!document.querySelector("#session")`);
    let c = await P.ev(`({ line: document.querySelector("#session-line")?.textContent ?? null, t: document.querySelector("#session").innerText, reauth: !!document.querySelector("#reauth") })`);
    ok(c.line === `sb-session v1 ${F.aud} ${NOW - 60_000}` && /account acct-1/.test(c.t) && !c.reauth, "U-11: a fresh sign-in: the session line (this site, its reauth_ms) and the account", c);
    r = await paste(P, line((await genesis({ at: NOW - 60_000 })).g));
    ok(r.entry && !/another login/.test(r.msg) && (await P.ev(`document.querySelector("#entry-out").innerText`)).includes("acct-1"), "U-11: an entry signed with this sign-in: no warning, and where it goes is shown", r);
    r = await paste(P, line((await genesis({ at: NOW - 120_000 })).g));
    ok(!r.entry && /another login/.test(r.msg), "U-12: an entry made for another login: refused here, nothing to submit", r);
    // (the login changes between Check and Submit: another account, or a newer login of the same one. Submit doesn't read
    //  the login again (a request fewer): the post names the login it was checked for, and the service refuses it, 409)
    for (const [sess, what] of [[{ account: "acct-2", reauth_ms: NOW - 60_000, now_ms: NOW, fresh_ms: 300_000 }, "another account at the same instant"], [{ account: "acct-1", reauth_ms: NOW - 30_000, now_ms: NOW, fresh_ms: 300_000 }, "a newer login of the same account"]]) {
      await P.ev(`(window.__fleetSession = undefined, window.__fleetPostedFor = [], true)`);
      r = await paste(P, line((await genesis({ at: NOW - 60_000 })).g));
      await P.ev(`(window.__fleetSession = ${JSON.stringify(sess)}, true)`);
      m = await send(P);
      const named = await P.ev(`window.__fleetPostedFor`);
      ok(/refused the entry/.test(m) && /didn't change/.test(m) && JSON.stringify(named) === JSON.stringify([{ account: "acct-1", reauthMs: NOW - 60_000 }]), `U-14: the login changed before Submit (${what}): the post names the checked login, and the service's refusal is said`, { m, r, named });
    }
    await P.ev(`(window.__fleetSession = undefined, window.__fleetPostedFor = [], true)`);
    r = await paste(P, line((await genesis({ at: NOW - 60_000 })).g));
    m = await send(P);
    const sentFor = await P.ev(`window.__fleetPostedFor`);
    ok(/Submitted/.test(m) && JSON.stringify(sentFor) === JSON.stringify([{ account: "acct-1", reauthMs: NOW - 60_000 }]), "U-15: the POST carries the account and login the person confirmed, for the service to compare", sentFor);
    // (the login line goes when the login stops being recent, while the page stays open)
    fixtures = { aud: F.aud, now_ms: NOW, fleet: null, session: { account: "acct-1", reauth_ms: NOW - 269_000, now_ms: NOW, fresh_ms: 300_000 } };
    P = await fresh();
    await open(P, site + "?fixtures=1#submit", `!!document.querySelector("#session-line")`);
    await P.until(`!document.querySelector("#session-line") && !!document.querySelector("#reauth")`, 10000).catch(() => {});
    ok(await P.ev(`!document.querySelector("#session-line") && !!document.querySelector("#reauth")`), "U-16: the login line ages out on the open page, leaving only \"Confirm it's you\"");
    // (a late session answer never draws Submit over the view the person moved to)
    fixtures = { fleet: f1.fleet, aud: F.aud, now_ms: NOW, chain: [dec(f1.g)], hosts: [], grants: {}, state: {}, ops: {} };
    P = await fresh();
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__fleetRelease = null; window.__fleetHold = (what) => what === "session" ? new Promise((r) => { window.__fleetRelease = r; }) : Promise.resolve();` });
    await open(P, site + "?fixtures=1#submit", `typeof window.__fleetRelease === "function"`);
    await P.ev(`(location.hash = "#hosts", true)`);
    await P.until(`/No hosts are paired/.test(document.querySelector("#fleet").innerText)`, 10000);
    await P.ev(`(window.__fleetRelease(), true)`);
    await new Promise((r) => setTimeout(r, 500));
    ok(await P.ev(`!document.querySelector("#entry-line") && /No hosts are paired/.test(document.querySelector("#fleet").innerText)`), "U-17: a held session answer, released after moving to Hosts, draws nothing");
    for (const [reauth, what] of [[null, "never re-authenticated"], [NOW - 280_000, "re-authenticated 4 min 40 s ago (inside the window, past the margin)"]]) {
      fixtures = { ...fixtures, session: { account: "acct-1", reauth_ms: reauth, now_ms: NOW, fresh_ms: 300_000 } };
      P = await fresh();
      await open(P, site + "?fixtures=1#submit", `!!document.querySelector("#session")`);
      c = await P.ev(`({ line: document.querySelector("#session-line")?.textContent ?? null, button: document.querySelector("#reauth")?.tagName ?? null })`);
      ok(c.line === null && c.button === "BUTTON", `U-13: ${what}: no session line, only "Confirm it's you"`, c);
    }
    // (that button asks in the sign-in dialog: the page and what was typed stay, and the login line follows the new login)
    for (const [who, what] of [["acct-1", "the same account"], ["acct-1", "the same account, then the new login can't be read"], ["acct-2", "another account"], [null, "cancelled"]]) {
      const unread = /can't be read/.test(what);
      fixtures = { aud: F.aud, now_ms: NOW, fleet: null, session: { account: "acct-1", reauth_ms: NOW - 280_000, now_ms: NOW, fresh_ms: 300_000 } };
      P = await fresh();
      await open(P, site + "?fixtures=1#submit", `!!document.querySelector("#reauth")`);
      // (an entry checked under the old login, for the same account's case: shown before, gone after)
      const typed = who === "acct-1" ? line((await genesis({ at: NOW - 280_000 })).g) : "typed";
      const before = who === "acct-1" ? (await paste(P, typed)).entry : null;
      await P.ev(`(document.querySelector("#entry-line").value = ${JSON.stringify(typed)}, document.querySelector("#reauth").click(), true)`);
      await P.until(`!!document.querySelector("dialog[open]")`, 10000);
      // (coming back with the old login, whose last half minute doesn't count: still asked)
      await P.ev(`(window.dispatchEvent(new Event("focus")), true)`);
      await new Promise((res) => setTimeout(res, 300));
      const still = await P.ev(`!!document.querySelector("dialog[open]") && !document.querySelector("#session-line")`);
      if (who) await P.ev(`(window.__fleetSession = { account: "${who}", reauth_ms: ${NOW}, now_ms: ${NOW}, fresh_ms: 300000 }, ${unread ? `Object.defineProperty(window, "__fleetSessionError", { configurable: true, get: ((n) => () => (n++ ? { status: 503, code: "unavailable" } : undefined))(0) }),` : ""} window.dispatchEvent(new Event("focus")), true)`);
      else await P.ev(`([...document.querySelectorAll("dialog button")].find((b) => b.textContent === "Cancel").click(), true)`);
      await P.until(`!document.querySelector("dialog") && ${unread ? `document.querySelector("#reauth")?.disabled === false` : who === "acct-1" ? `!!document.querySelector("#session-line")` : who ? `/another account/.test(document.querySelector("#entry-msg")?.textContent ?? "")` : `document.querySelector("#reauth")?.disabled === false`}`, 10000).catch(() => {});
      c = await P.ev(`({ dialog: !!document.querySelector("dialog"), line: document.querySelector("#session-line")?.textContent ?? null, typed: document.querySelector("#entry-line").value, entry: !!document.querySelector("#entry"), msg: document.querySelector("#entry-msg").textContent, t: document.querySelector("#session").innerText })`);
      if (unread) {
        // (the old entry is gone though the new login isn't known; the button then reads it, without asking again)
        ok(still && before && !c.dialog && !c.entry && c.line === null && c.typed === typed && /\S/.test(c.msg), `U-13b: ${what}: the entry checked before is gone, and it says why`, { still, before: !!before, c });
        await P.ev(`(delete window.__fleetSessionError, document.querySelector("#reauth").click(), true)`);
        await P.until(`!!document.querySelector("#session-line") || !!document.querySelector("dialog")`, 10000).catch(() => {});
        ok(await P.ev(`document.querySelector("#session-line")?.textContent === ${JSON.stringify(`sb-session v1 ${F.aud} ${NOW}`)} && !document.querySelector("dialog") && document.querySelector("#entry-msg").textContent === ""`), "U-13b: once it can be read, the button shows the new login line without another sign-in");
        continue;
      }
      ok(still && !c.dialog && (who === "acct-1" ? c.line === `sb-session v1 ${F.aud} ${NOW}` && c.typed === typed && before && !c.entry : who ? c.typed === "" && /another account/.test(c.msg) && /acct-2/.test(c.t) : c.line === null && c.typed === typed), `U-13a: "Confirm it's you" in the dialog, ${what}`, { still, before: !!before, c });
    }
    // (Check reads the login again: after a newer login, an entry signed for it previews)
    fixtures = { aud: F.aud, now_ms: NOW, fleet: null, session: { account: "acct-1", reauth_ms: NOW - 60_000, now_ms: NOW, fresh_ms: 300_000 } };
    P = await fresh();
    await open(P, site + "?fixtures=1#submit", `!!document.querySelector("#session")`);
    await P.ev(`(window.__fleetSession = { account: "acct-1", reauth_ms: ${NOW - 30_000}, now_ms: ${NOW}, fresh_ms: 300000 }, true)`);
    r = await paste(P, line((await genesis({ at: NOW - 30_000 })).g));
    ok(r.entry && !/another login/.test(r.msg), "U-18: Check reads the login again: an entry signed for a newer login previews", r);
    // (an edit while Check is pending: the old answer draws nothing)
    P = await fresh();
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__fleetRelease = null; window.__fleetHold = (what) => what === "check" ? new Promise((r) => { window.__fleetRelease = r; }) : Promise.resolve();` });
    await open(P, site + "?fixtures=1#submit", `!!document.querySelector("#entry-line")`);
    const gl = line((await genesis({ at: NOW - 60_000 })).g);
    await P.ev(`(() => { const b = document.querySelector("#entry-line"); b.value = ${JSON.stringify(gl)}; b.dispatchEvent(new Event("input")); document.querySelector("#entry-check").click(); return true; })()`);
    await P.until(`typeof window.__fleetRelease === "function"`, 10000);
    await P.ev(`(() => { const b = document.querySelector("#entry-line"); b.value = "something else"; b.dispatchEvent(new Event("input")); window.__fleetRelease(); return true; })()`);
    await new Promise((res) => setTimeout(res, 500));
    ok(await P.ev(`!document.querySelector("#entry") && !document.querySelector("#entry-send")`), "U-19: an edit while Check is pending: the earlier entry's preview and Submit are not drawn");
    // (an entry's age is judged on the service's clock, from the session read, not the browser's)
    fixtures = { aud: F.aud, now_ms: NOW + 16 * 60_000, fleet: null, session: { account: "acct-1", reauth_ms: NOW - 60_000, now_ms: NOW, fresh_ms: 300_000 } };
    P = await fresh();
    await open(P, site + "?fixtures=1#submit", `!!document.querySelector("#session")`);
    const g20 = (await genesis({ at: NOW - 60_000 })).g;
    r = await paste(P, line(g20));
    ok(r.entry && !/no longer counts as recent/.test(r.msg), "U-20: a page clock 16 minutes ahead: the entry's age is the service's, so a fresh entry previews", r);
    // (and Submit's recheck judges it on the same clock: it posts, not refused for its age)
    m = await send(P);
    ok(/Submitted: it is entry 0/.test(m) && (await posted(P)).join() === dec(g20), "U-20b: the same, at Submit: its recheck uses the service's clock too, and the entry is posted", { m, posted: await posted(P) });
    // (Check and Submit cost as few requests as the service's rate window allows: a genesis is one session read at Check,
    //  then the fleet read again and the post; the login isn't read again at Submit)
    fixtures = { aud: F.aud, now_ms: NOW, fleet: null, session: { account: "acct-1", reauth_ms: NOW - 60_000, now_ms: NOW, fresh_ms: 300_000 } };
    P = await fresh();
    await open(P, site + "?fixtures=1#submit", `!!document.querySelector("#session")`);
    await P.ev(`(window.__fleetReads = {}, true)`);
    const f22 = await genesis({ at: NOW - 60_000 });
    r = await paste(P, line(f22.g));
    m = await send(P);
    let r22 = await P.ev(`window.__fleetReads`);
    ok(/Submitted: it is entry 0/.test(m) && r22.session === 1 && r22.post === 1 && Object.values(r22).reduce((a, b) => a + b, 0) <= 3, "U-22: a genesis's Check and Submit make at most 3 requests: one session read, the fleet read again, the post", { m, reads: r22 });
    ok(await P.ev(`!document.querySelector("#entry-check").disabled`), "U-22b: after a Submit, Check works again for the next entry");
    // (the next entry is checked against the fleet as it is after that Submit, not as the view was loaded: the
    //  new fleet's lease key previews and posts as entry 1, and the genesis already sent doesn't preview again)
    {
      r = await paste(P, line(await lease(f22, { at: NOW - 60_000 })));
      ok(r.entry && !/no fleet yet/.test(r.msg) && /Entry\s*1\b/.test(r.entry), "U-22c: right after a genesis Submit, its fleet's lease key previews (Check reads the chain again)", r);
      m = await send(P);
      ok(/Submitted: it is entry 1/.test(m), "U-22c: and posts as entry 1", m);
      r = await paste(P, line(f22.g));
      ok(!r.entry && /already have a fleet/.test(r.msg), "U-22c: the genesis already sent doesn't preview again", r);
    }
    // (a session read the service refuses (its rate limit) is said as such, not as another login)
    await P.ev(`(window.__fleetSessionError = { status: 429, code: "rate" }, true)`);
    r = await paste(P, line((await genesis({ at: NOW - 60_000 })).g));
    ok(!r.entry && !/another login|login changed|Sign in/i.test(r.msg) && r.msg.length > 0, "U-23: Check's session read refused (429 rate): the service's answer is said, not a login change", r);
    await P.ev(`(window.__fleetSessionError = undefined, true)`);
    // (a session read slow before the service answers: the entry's age counts from the answer, as the service's own clock
    //  already includes the delay; a sign-in 898 s old at the service's now, read 3.4 s late, still previews)
    fixtures = { aud: F.aud, now_ms: NOW, fleet: null, session: { account: "acct-1", reauth_ms: NOW - 898_000, now_ms: NOW, fresh_ms: 900_000 } };
    P = await fresh();
    await open(P, site + "?fixtures=1#submit", `!!document.querySelector("#session")`);
    await P.ev(`(window.__fleetSessionDelay = 3400, true)`);
    r = await paste(P, line((await genesis({ at: NOW - 60_000, auth: NOW - 898_000 })).g));
    ok(r.entry && !/no longer counts as recent/.test(r.msg) && /may expire/.test(r.msg), "U-24: a session answer 3.4 s slow: an entry on an 898 s old sign-in still previews (the delay isn't counted twice), with a warning that it may expire first", r);
    // (the slow answer can't be placed before or after the service's sample: if the service then refuses the entry
    //  as stale, that is said)
    await P.ev(`(window.__fleetPostAnswer = { status: 401, body: { error: "stale_auth" } }, true)`);
    m = await send(P);
    ok(/no longer counts as recent/.test(m), "U-24: and if the service then finds it stale, that is said", m);
    await P.ev(`(window.__fleetPostAnswer = undefined, true)`);
    // (too old even on the lenient clock: refused at Check)
    fixtures = { aud: F.aud, now_ms: NOW, fleet: null, session: { account: "acct-1", reauth_ms: NOW - 902_000, now_ms: NOW, fresh_ms: 900_000 } };
    P = await fresh();
    await open(P, site + "?fixtures=1#submit", `!!document.querySelector("#session")`);
    await P.ev(`(window.__fleetSessionDelay = 3400, true)`);
    r = await paste(P, line((await genesis({ at: NOW - 60_000, auth: NOW - 902_000 })).g));
    ok(!r.entry && /no longer counts as recent/.test(r.msg), "U-24b: an entry on a 902 s old sign-in with a slow answer: refused at Check", r);
    // (the session's own grant decides, not a fixed 15 minutes: 8 hours chosen, a login 2 hours ago still previews; ended
    //  early (End now), a login 1 minute ago doesn't, and no age is claimed)
    //  (nor one whose time the page's clock hasn't reached: #23467)
    for (const [age, freshMs, shown] of [[7_200_000, 28_800_000, true], [28_801_000, 28_800_000, false], [60_000, 0, false], [-1000, 900_000, true], [-1000, 0, false]]) {
      fixtures = { aud: F.aud, now_ms: NOW, fleet: null, session: { account: "acct-1", reauth_ms: NOW - age, now_ms: NOW, fresh_ms: freshMs } };
      P = await fresh();
      await open(P, site + "?fixtures=1#submit", `!!document.querySelector("#session")`);
      r = await paste(P, line((await genesis({ at: NOW - 30_000, auth: NOW - age })).g));
      ok(shown ? r.entry && !/may expire/.test(r.msg) : !r.entry && /no longer counts as recent/.test(r.msg) && !/minute/.test(r.msg),
        `U-24e: a login ${age / 1000} s ago that counts for ${freshMs / 1000} s: ${shown ? "previews" : "refused at Check, no age claimed"}`, r);
      if (shown) { m = await send(P); ok(/Submitted/.test(m), "U-24e: and it is submitted, checked again at the click", m); }
    }
    // (the entry's own time has the service's tighter limit, 5 minutes (writers.ts ENTRY_SKEW_MS, bad_form there): made
    //  298 s ago, read 3.4 s late, it previews with the warning; made 302 s ago, it's refused at Check, never posted)
    for (const [age, shown] of [[298_000, true], [302_000, false]]) {
      fixtures = { aud: F.aud, now_ms: NOW, fleet: null, session: { account: "acct-1", reauth_ms: NOW - age, now_ms: NOW, fresh_ms: 900_000 } };
      P = await fresh();
      await open(P, site + "?fixtures=1#submit", `!!document.querySelector("#session")`);
      await P.ev(`(window.__fleetSessionDelay = 3400, true)`);
      r = await paste(P, line((await genesis({ at: NOW - age })).g));
      ok(shown ? r.entry && /may expire/.test(r.msg) : !r.entry && /made more than 5 minutes ago/.test(r.msg),
        `U-24c: an entry made ${age / 1000} s ago with a slow answer: ${shown ? "previews, with the warning" : "refused at Check"}`, r);
    }
    // (and ahead of the service's clock (Codex r2): with a slow answer, an entry made after the read started but before
    //  the answer arrived is judged against the latest the service's clock can be: 302 s ahead of the sample, read 3.4 s
    //  late, previews (the Worker takes it, 298.6 s ahead); 307 s ahead is refused at Check, never posted)
    for (const [ahead, shown] of [[302_000, true], [307_000, false]]) {
      fixtures = { aud: F.aud, now_ms: NOW, fleet: null, session: { account: "acct-1", reauth_ms: NOW - 60_000, now_ms: NOW, fresh_ms: 900_000 } };
      P = await fresh();
      await open(P, site + "?fixtures=1#submit", `!!document.querySelector("#session")`);
      await P.ev(`(window.__fleetSessionDelay = 3400, true)`);
      r = await paste(P, line((await genesis({ at: NOW + ahead, auth: NOW - 60_000 })).g));
      ok(shown ? !!r.entry : !r.entry && /ahead of the service's clock/.test(r.msg),
        `U-24d: an entry made ${ahead / 1000} s ahead of the session's sample, with a slow answer: ${shown ? "previews" : "refused at Check"}`, r);
    }
    // (another account since the view was read: its fleet isn't this view's, so the view is read again for it)
    fixtures = { fleet: f1.fleet, aud: F.aud, now_ms: NOW, chain: [dec(f1.g)], hosts: [], grants: {}, state: {}, ops: {}, session: { account: "acct-1", reauth_ms: NOW - 60_000, now_ms: NOW, fresh_ms: 300_000 } };
    P = await fresh();
    await open(P, site + "?fixtures=1#submit", `!!document.querySelector("#session")`);
    await P.ev(`(window.__fleetReads = {}, window.__fleetSession = { account: "acct-2", reauth_ms: ${NOW - 60_000}, now_ms: ${NOW}, fresh_ms: 300000 }, true)`);
    r = await paste(P, line((await genesis({ at: NOW - 60_000 })).g));
    await P.until(`/account acct-2/.test(document.querySelector("#session")?.innerText ?? "")`, 10000);
    const r25 = await P.ev(`window.__fleetReads`);
    const t25 = await P.ev(`document.querySelector("#entry-msg")?.textContent ?? ""`);
    ok(!/already have a fleet/.test(r.msg + t25) && /another account/.test(t25) && r25.fleet >= 1, "U-25: Check under another account than the view's: the view is read again for it (not checked against the old account's fleet)", { r, t25, reads: r25 });
    // (a session answer that arrives late: its age counts from when it was asked for, so a line about to expire isn't shown)
    fixtures = { aud: F.aud, now_ms: NOW, fleet: null, session: { account: "acct-1", reauth_ms: NOW - 268_000, now_ms: NOW, fresh_ms: 300_000 } };
    P = await fresh();
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.__fleetRelease = null; window.__fleetHold = (what) => what === "session" ? new Promise((r) => { window.__fleetRelease = r; }) : Promise.resolve();` });
    await open(P, site + "?fixtures=1#submit", `typeof window.__fleetRelease === "function"`);
    await new Promise((res) => setTimeout(res, 3000));
    await P.ev(`(window.__fleetRelease(), true)`);
    await P.until(`!!document.querySelector("#session")`, 10000);
    c = await P.ev(`({ line: document.querySelector("#session-line")?.textContent ?? null, reauth: !!document.querySelector("#reauth") })`);
    ok(c.line === null && c.reauth, "U-21: a session answer held 3 s with 2 s left when asked: shown as stale at once (Confirm it's you), no login line", c);
  }
  {
    // ---- "Allow this browser…" when the keys page's answer can't be trusted to mean "nothing changed" (#7870): the write
    //  may have reached the service although its window closed, or lost the answer. A stand-in keys page on another origin
    //  (this page's one address for it replaced, nothing else) and a real chain, bound by the service when a case says so
    const core = fleetCore(), D = await core.keyFromSeed(new Uint8Array(32).fill(21)), R = await core.keyFromSeed(new Uint8Array(32).fill(22));
    const dec = (b) => new TextDecoder().decode(b);
    let how = null, commit = null;
    const start = async () => {
      const fleet = core.newId(), dev = core.newId(), at = Date.now() - 60_000, signer = { kind: "device", id: dev, alg: "ed25519", key: D.key };
      const g = await core.seal("sb.device-chain.v1", signer, { fleet, aud: F.aud, seq: 0, prev: "", op: "genesis", at_ms: at, auth_time_ms: at, device: { id: dev, alg: "ed25519", key: core.b64(D.raw), name: "laptop", tier: "browser" }, recovery_key: { alg: "ed25519", key: core.b64(R.raw) } }, D);
      const st = (await core.applyChainEntry(null, g, { aud: F.aud, fleet })).state;
      const made = (service = { fleetBody: { fleet, aud: F.aud }, chain: [dec(g)], hostsBody: { hosts: [] } });
      // (a machine of this fleet, for the cases on its own page)
      const C = JSON.parse(F.objects.host_cert), raw = (k) => Uint8Array.from(Buffer.from(k, "base64url"));
      made.withHost = async () => { made.hostsBody = { hosts: [hostRow({ ack: null, grant_gen: null, cert: dec(await core.seal(C.type, signer, { ...C.body, fleet, chain_seq: 0, at_ms: at, fingerprint: core.b64(await core.hostFingerprint(HOST, raw(C.body.sign_key), raw(C.body.enc_key))) }, D)) })] }; };
      commit = async ({ key, request }) => {
        const t = Date.now() - 1000;
        made.chain.push(dec(await core.seal("sb.device-chain.v1", signer, { fleet, aud: F.aud, seq: 1, prev: st.head, op: "bind", at_ms: t, auth_time_ms: t, binding: core.newId(), device: dev, bound: [{ purpose: "channel-sign", alg: "ed25519", key }], not_after_ms: t + 7 * 86_400_000, request }, D)));
      };
    };
    // (a fleet of its own per case, so a key of its own. bind: ms until the service commits the write, null for never; then: the keys page's answer, "close" for none)
    const keysPage = `<!doctype html><script>
      addEventListener("message", async (ev) => {
        if (ev.source !== opener || ev.data?.type !== "sagebrush.bind.request") return;
        const then = await (await fetch("/asked", { method: "POST", body: JSON.stringify(ev.data) })).text();
        if (then === "close") close(); else opener.postMessage({ type: "sagebrush.bind.refused", reason: then }, ev.origin);
      });
      fetch("/how").then((r) => r.text()).then((h) => { if (h === "shut") close(); else opener.postMessage({ type: "sagebrush.bind.ready" }, "*"); });
    </script>`;
    const keys = Bun.serve({ port: 0, hostname: "localhost", fetch: async (r) => {
      const p = new URL(r.url).pathname;
      if (p === "/how") return new Response(how.then);
      if (p !== "/asked") return new Response(keysPage, { headers: { "content-type": "text/html" } });
      const asked = await r.json();
      if (how.asked) await how.asked(asked);
      if (how.down) service = { status: 503, error: "unavailable" };
      if (how.bind === 0) await commit(asked); else if (how.bind) setTimeout(() => void commit(asked), how.bind);
      return new Response(how.then);
    } });
    const real = '"https://dev.sagebrush.space": "https://keys-dev.sagebrush.space"';
    ok(js.split(real).length === 2, "A-0: the page has one address for the DEV keys page (replaced below by the stand-in's)");
    jsNow = js.replace(real, `${JSON.stringify(new URL(site).origin)}: "http://localhost:${keys.port}"`);
    // (a change of hash alone loads nothing, so open() would wait 10 s for a load)
    const go = async (P, hash) => { await P.ev(`(location.hash = ${JSON.stringify(hash)}, true)`); await P.until(`!!document.querySelector("#allow-btn")`, 20000); };
    const allow = async (h) => {
      how = h;
      await start();
      const P = await fresh();
      await go(P, "#hosts");
      // (this browser's key storage failing just as the refusal arrives, before the page checks the chain)
      if (h.noStorage) await P.ev(`(addEventListener("message", (e) => { if (e.data?.type !== "sagebrush.bind.refused") return; const t = IDBDatabase.prototype.transaction; IDBDatabase.prototype.transaction = function (...a) { if (this.name === "sagebrush-site-key-v1") throw new Error("storage"); return t.apply(this, a); }; window.__broke = true; }, true), true)`);
      await P.ev(`(window.__heard = [], new BroadcastChannel("sagebrush-site-bind").onmessage = (e) => __heard.push(e.data), window.__said = [], new MutationObserver(() => __said.push(document.querySelector("#allow")?.innerText ?? "")).observe(document.querySelector("#fleet"), { childList: true, subtree: true, characterData: true }), document.querySelector("#allow-btn").click(), true)`, { userGesture: true });
      await P.until(`(() => { const b = document.querySelector("#allow-btn"); return !document.querySelector("#allow") ? false : !b || (!b.disabled && !!document.querySelector("#allow-msg").textContent); })()`, 20000);
      return P.ev(`({ t: document.querySelector("#allow").innerText, btn: !!document.querySelector("#allow-btn"), heard: __heard.length, said: __said, broke: window.__broke === true })`);
    };
    const never = (r) => ![r.t, ...r.said].some((t) => /Nothing changed/.test(t));
    for (const [what, h] of [["the window closed during the write, which the service kept", { bind: 0, then: "close" }], ["the keys page lost the answer to a write the service kept", { bind: 0, then: "failed" }], ["a write the service keeps a second after the window closed", { bind: 1000, then: "close" }]]) {
      const r = await allow(h);
      ok(!r.btn && /can open your machines until/.test(r.t) && /didn't mean to/.test(r.t) && /signing out of Sagebrush in this browser/.test(r.t) && never(r) && r.heard === 1, `A-1: ${what}: the page finds it allowed, says how to take it back, and never that nothing changed`, r);
    }
    for (const [what, then] of [["closed", "close"], ["failed", "failed"]]) {
      const r = await allow({ bind: null, then });
      ok(r.btn && /^Not confirmed/m.test(r.t) && /doesn't show this browser/.test(r.t) && never(r) && r.heard === 0, `A-2: ${what} after the request went out, and no write seen: "Not confirmed", never that nothing changed`, r);
    }
    {
      const r = await allow({ bind: null, then: "failed", down: true });
      ok(r.btn && /^Not confirmed/m.test(r.t) && /couldn't be checked/.test(r.t) && never(r), "A-3: the device list can't be read again: \"Not confirmed\", and that it couldn't be checked", r);
      const k = await allow({ bind: 0, then: "failed", noStorage: true });
      ok(k.broke && k.btn && /^Not confirmed/m.test(k.t) && /couldn't be checked/.test(k.t) && never(k), "A-3: this browser's key can't be read during the check: the same, and the button works again (not stuck at checking)", k);
    }
    {
      const r = await allow({ bind: null, then: "declined" });
      ok(r.btn && /Not allowed \(declined\)\. Nothing changed\./.test(r.t), "A-4: Don't allow: certain, so \"Nothing changed\"", r);
      const c = await allow({ bind: null, then: "shut" });
      ok(c.btn && /closed before you allowed it/.test(c.t) && !/Not confirmed/.test(c.t), "A-5: the window closed before the request was sent: nothing could have been signed, said as before", c);
    }
    // ---- the same on a machine's own page, with parts of the fleet unread, the view drawn again, a retry, another account
    const click = `(window.__said = [], new MutationObserver(() => __said.push(document.querySelector("#allow")?.innerText ?? "")).observe(document.querySelector("#fleet"), { childList: true, subtree: true, characterData: true }), document.querySelector("#allow-btn").click(), true)`;
    const settled = `(() => { const b = document.querySelector("#allow-btn"); return !document.querySelector("#allow") ? false : !b || (!b.disabled && !!document.querySelector("#allow-msg").textContent); })()`;
    const seenNow = (P) => P.ev(`({ t: document.querySelector("#fleet").innerText, btn: !!document.querySelector("#allow-btn"), off: document.querySelector("#allow-btn")?.disabled ?? null, nb: !!document.querySelector("#open-notebook"), rows: document.querySelectorAll("li.host").length, said: window.__said ?? [] })`);
    const at = async (h, hash, set = async () => {}) => { how = h; await start(); await set(service); const P = await fresh(); await go(P, hash); return P; };
    const undo = /didn't mean to/;
    {
      const P = await at({ bind: 0, then: "failed" }, `#host/${HOST}`, (v) => v.withHost());
      await P.ev(click, { userGesture: true });
      await P.until(`!!document.querySelector("#open-notebook")`, 20000);
      const r = await seenNow(P);
      ok(r.nb && /can open your machines until/.test(r.t) && /Your keys page didn't confirm it/.test(r.t) && undo.test(r.t), "A-6: an unconfirmed Allow found on a machine's own page: Open notebook, and also until when, that it wasn't confirmed and how to undo it", r);
    }
    {
      const P = await at({ bind: 0, then: "failed", asked: () => { service.hostsStatus = 503; } }, "#hosts", (v) => v.withHost());
      await P.ev(`(window.__heard = [], new BroadcastChannel("sagebrush-site-bind").onmessage = (e) => __heard.push(e.data), true)`);
      await P.ev(click, { userGesture: true });
      await P.until(settled, 20000);
      const r = await seenNow(P), heard = await P.ev("__heard.length");
      ok(!r.btn && /can open your machines until/.test(r.t) && undo.test(r.t) && r.rows === 1 && heard === 1, "A-7: the machine list can't be read (503) after an unconfirmed Allow the device list shows: allowed, how to undo it, the machines as they were, and a waiting notebook is told", { r, heard });
    }
    {
      // (the report turns stale, and the view is drawn again by itself, before the second read: the page's timers for the
      //  two are kept and run here, each once what comes before it is seen, however long the keys page's window takes)
      const P = await at({ bind: null, then: "failed" }, "#hosts", async (v) => { await v.withHost(); v.stateBody = () => { const t = Date.now() - (v.old ?? 0); return { host: { reported_at_ms: t, last_seen_ms: t, health: "ok", health_reasons: [] }, agents: {} }; }; });
      await P.ev(`{ const set = window.setTimeout; window.setTimeout = (f, ms, ...a) => ms > 25_000 && ms <= 30_250 ? (window.__stale = f, 0) : ms === 3000 ? (window.__second = f, 0) : set(f, ms, ...a); location.hash = "#host/${HOST}"; true; }`);
      await P.until(`typeof window.__stale === "function"`, 20000);
      await P.ev(`(window.__card = document.querySelector("#allow"), true)`);
      await P.ev(click, { userGesture: true });
      await P.until(`typeof window.__second === "function"`, 20000);
      service.old = 31_000;
      await P.ev(`(window.__stale(), true)`);
      await P.until(`!!document.querySelector("#allow") && document.querySelector("#allow") !== window.__card`, 20000);
      const mid = await seenNow(P);
      await P.ev(`(window.__second(), true)`);
      await P.until(settled, 20000);
      const r = await seenNow(P);
      ok(mid.off === true && /\(stale\)/.test(mid.t) && /Checking your fleet's device list/.test(mid.t) && r.btn && !r.off && /Not confirmed: .*doesn't show this browser so far/.test(r.t) && /reload this page/.test(r.t), "A-8: the view drawn again by itself during the check: the button stays off and the check is still said, then \"Not confirmed\"", { mid, r });
    }
    {
      // (the first request's write lands only during the second one)
      let first = null;
      const P = await at({ bind: null, then: "failed", asked: (a) => { first = a; } }, "#hosts");
      await P.ev(click, { userGesture: true });
      await P.until(settled, 20000);
      const one = await seenNow(P);
      how = { bind: null, then: "failed", asked: () => commit(first) };
      await P.ev(click, { userGesture: true });
      await P.until(`!document.querySelector("#allow-btn") && !!document.querySelector("#allow")`, 20000);
      const r = await seenNow(P);
      ok(one.btn && /doesn't show this browser so far/.test(one.t) && !r.said.slice(-1).some((t) => /doesn't show this browser/.test(t)) && !/doesn't show this browser/.test(r.t) && /can open your machines until/.test(r.t) && undo.test(r.t) && /earlier request of this browser\. Your last one isn't confirmed/.test(r.t), "A-9: a retry during which only the first request's write lands: this browser is allowed, by the earlier request, and the last one isn't confirmed", { one: one.t, r });
    }
    {
      const P = await at({ bind: 0, then: "failed", asked: async (a) => { await commit(a); const A = service; how.bind = null; await start(); how.back = A; } }, "#hosts");
      await P.ev(click, { userGesture: true });
      await P.until(settled, 20000);
      const r = await seenNow(P);
      service = how.back;
      await P.ev(`(location.hash = "#device", true)`);
      await P.until(`!document.querySelector("#allow") && !/^Loading/.test(document.querySelector("#fleet").innerText)`, 20000);
      await P.ev(`(location.hash = "#hosts", true)`);
      await P.until(`!!document.querySelector("#allow")`, 20000);
      const back = await seenNow(P);
      ok(r.btn && /signed in to another account now, so the fleet you asked for couldn't be checked/.test(r.t) && !/doesn't show this browser/.test(r.t), "A-10: another account signed in before the check: the fleet asked for couldn't be checked, not \"doesn't show this browser\"", r);
      ok(!back.btn && /can open your machines until/.test(back.t) && undo.test(back.t), "A-10: back with the first account, no reload: allowed, unconfirmed by the keys page, how to undo it", back);
    }
    keys.stop(true);
    jsNow = js; service = null;
  }
  {
    // (a fork: this device pinned another hash at the head's seq; the page offers only Reset, which clears the pin)
    fixtures = base();
    const P = await fresh();
    await P.ev(`new Promise((ok, no) => { const r = indexedDB.open("sagebrush-fleet-v1", 1); r.onupgradeneeded = () => { for (const s of ["keys", "pins"]) r.result.createObjectStore(s); }; r.onsuccess = () => { const tx = r.result.transaction("pins", "readwrite"); tx.objectStore("pins").put({ seq: 5, hash: "${"A".repeat(43)}" }, ${JSON.stringify(F.ids.fleet)}); tx.oncomplete = () => { r.result.close(); ok(true); }; tx.onerror = () => no(tx.error); }; })`);
    await open(P, site + "?fixtures=1#device", notLoading);
    const f = await P.ev(`({ t: document.querySelector("#fleet").innerText, buttons: [...document.querySelectorAll("#fleet button")].map((b) => b.textContent), links: [...document.querySelectorAll("#fleet a")].map((a) => a.textContent) })`);
    ok(/two different device lists/.test(f.t) && f.buttons.join() === "Reset this device", "P-11: a fork: said, and Reset this device is the only action", f);
    ok(!(await P.ev(`!!document.querySelector("#fleet-fp")`)), "P-11: a forked device shows no fleet fingerprint");
    await P.ev(`(window.confirm = () => true, document.querySelector("#reset").click(), true)`);
    await P.until(`/This device was reset/.test(document.querySelector("#fleet").innerText)`, 10000);
    const pin = await P.ev(`new Promise((ok) => { const r = indexedDB.open("sagebrush-fleet-v1", 1); r.onsuccess = () => { const g = r.result.transaction("pins").objectStore("pins").get(${JSON.stringify(F.ids.fleet)}); g.onsuccess = () => { r.result.close(); ok(g.result ?? null); }; }; })`);
    ok(pin === null, "P-11: Reset this device deleted this device's pin (and its fork mark) for the fleet", pin);
    { const n = P.loads; await P.send("Page.reload", {}); for (const t = Date.now(); P.loads === n && Date.now() - t < 10000; ) await new Promise((r) => setTimeout(r, 50)); await P.until(notLoading, 20000); }
    ok(/Device list checked up to entry 5/.test(await text(P)), "P-11: reloaded after the reset, the device list verifies again from nothing", await text(P));
  }
} catch (e) {
  ok(false, "the case ran to its end: " + (e?.stack ?? e));
} finally {
  await B.close().catch(() => {});
  server.stop(true);
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
