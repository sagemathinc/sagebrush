// ci: web-runner-sync.1 order=41 runner=bun chrome
// "Sign in with OpenRouter" (or-signin.ts, web/agents/openrouter/) on the built Agents page, against a stand-in for
// OpenRouter on this computer: its page (/auth), which sends the person back with a code, and its exchange of the code for
// a key, which it makes only for the verifier whose hash it was given. No real key, no network.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/om/test-om-signin.mjs
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer } from "node:http";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browserCall, notYet, socketOpen } from "../../test-deadline.mjs";
import { devtoolsPort, startServe } from "../../test-port.mjs";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, cond, msg, detail) => { checks++; if (!cond) fails++; console.log(`${cond ? "ok  " : "FAIL"} ${id}: ${msg}${!cond && detail !== undefined ? "  " + J(detail).slice(0, 700) : ""}`); };

// ---- the stand-in. `mode`: what its page does; `slow`: the exchange waits for this
const CORS = { "access-control-allow-origin": "*", "access-control-allow-headers": "authorization, content-type", "access-control-allow-methods": "GET, POST, OPTIONS" };
const CATALOGUE = { data: [{ id: "tiny/agent-1b", name: "Tiny: Agent 1B", context_length: 32768, pricing: { prompt: "0.00000002", completion: "0.00000004" }, supported_parameters: ["tools"], is_open_weight: true, created: 1766000000 }] };
let mode = "allow", slow = null;
const asked = [], posts = [], codes = new Map(), referrers = [];
const stub = createServer((req, res) => {
  let body = "";
  req.on("data", (c) => (body += c));
  req.on("end", async () => {
    const u = new URL(req.url ?? "/", "http://x"), json = (s, b) => { res.writeHead(s, { ...CORS, "content-type": "application/json" }); res.end(J(b)); };
    if (req.method === "OPTIONS") { res.writeHead(204, CORS); return res.end(); }
    if (u.pathname === "/auth") {
      const q = Object.fromEntries(u.searchParams), code = `code-${asked.length}-made`;
      asked.push(q); referrers.push(req.headers.referer ?? "");
      codes.set(code, { hash: q.code_challenge, used: false });
      const back = new URL(q.callback_url);
      if (mode === "allow") { back.searchParams.set("code", code); back.searchParams.set("state", q.state); }
      if (mode === "hold") { res.writeHead(200, { "content-type": "text/html" }); return res.end("<h1>held</h1>"); }
      res.writeHead(302, { location: back.href }); return res.end();
    }
    if (u.pathname === "/api/v1/auth/keys" && req.method === "POST") {
      const b = JSON.parse(body), c = codes.get(b.code), good = c && !c.used && b.code_challenge_method === "S256" && createHash("sha256").update(b.code_verifier).digest("base64url") === c.hash;
      posts.push({ ...b, good, auth: req.headers.authorization ?? "", cookie: req.headers.cookie ?? "", referer: req.headers.referer ?? "" });
      if (slow) await slow;
      if (!good) return json(403, { error: { code: 403, message: "Invalid code or code_verifier" } });
      c.used = true;
      return json(200, { key: `sk-or-v1-fake-made-${posts.length}-0123456789`, user_id: "user_x" });
    }
    if (u.pathname === "/api/v1/models") return json(200, CATALOGUE);
    if (u.pathname === "/api/v1/key") return json(200, { data: { limit: 5, limit_remaining: 5, usage: 0, expires_at: "2027-03-29T00:00:00Z" } });
    json(404, {});
  });
});
await new Promise((r) => stub.listen(0, "127.0.0.1", r));
const STUB = `http://127.0.0.1:${stub.address().port}`;

let server;
const origin = `http://127.0.0.1:${await startServe(() => (server = spawn("python3", [join(here, "..", "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port}`;
const profile = mkdtempSync(join(tmpdir(), "sb-om-signin-"));
const chrome = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--user-data-dir=${profile}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
let code = 1;
try {
  const cdpPort = await devtoolsPort(profile, undefined, { child: chrome });
  const cdp = new WebSocket((await fetch(`http://127.0.0.1:${cdpPort}/json/version`).then((r) => r.json())).webSocketDebuggerUrl);
  await socketOpen(cdp);
  let n = 0;
  const waiting = new Map(), exceptions = [];
  cdp.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && waiting.has(m.id)) (waiting.get(m.id)(m.result ?? m.error), waiting.delete(m.id));
    else if (m.method === "Runtime.exceptionThrown") exceptions.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}, sessionId) => browserCall(method, params, (r) => { const id = ++n; waiting.set(id, r); cdp.send(J({ id, method, params, ...(sessionId ? { sessionId } : {}) })); return () => waiting.delete(id); });
  /** A page, by its target: what it does and says. */
  const page = async (targetId) => {
    const { sessionId } = await send("Target.attachToTarget", { targetId, flatten: true });
    const call = (m, p) => send(m, p, sessionId);
    await call("Runtime.enable"); await call("Page.enable");
    const ev = async (expression) => { const r = await call("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(J(r.exceptionDetails).slice(0, 300)); return r.result?.value; };
    const until = async (expr, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (await ev(expr).catch(notYet)) return true; await sleep(50); } throw new Error("timeout: " + expr); };
    const seen = (expr, ms = 8000) => until(expr, ms).then(() => true, () => false);
    // (a real press, once what is pressed stands still)
    const press = async (sel) => {
      const at = () => ev(`(() => { const e = document.querySelector(${J(sel)}); e.scrollIntoView({ block: "nearest" }); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`);
      let p = await at();
      for (let same = 0; same < 4; ) { await sleep(50); const q = await at(); same = q[0] === p[0] && q[1] === p[1] ? same + 1 : 0; p = q; }
      for (const type of ["mousePressed", "mouseReleased"]) await call("Input.dispatchMouseEvent", { type, x: p[0], y: p[1], button: "left", clickCount: 1 });
    };
    return { targetId, call, ev, until, seen, press, close: () => send("Target.closeTarget", { targetId }) };
  };
  const pages = async () => ((await send("Target.getTargets")).targetInfos ?? []).filter((t) => t.type === "page");
  /** `act`, and the tab it opens. */
  const opens = async (act, ms = 8000) => {
    const had = new Set((await pages()).map((t) => t.targetId));
    await act();
    for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) { const t = (await pages()).find((x) => !had.has(x.targetId)); if (t) return page(t.targetId); }
    return null;
  };
  const tab = async () => page((await send("Target.createTarget", { url: "about:blank" })).targetId);
  const SETUP = `localStorage.setItem("sb-open-model-openrouter", ${J(`${STUB}/api/v1`)})`;
  const go = async (P, setup) => {
    if (setup) { await P.call("Page.navigate", { url: `${origin}/agents/connect/` }); await P.until(`location.pathname === "/agents/connect/" && document.readyState === "complete"`); await P.ev(`(localStorage.clear(), sessionStorage.clear(), ${setup}, true)`); }
    await P.call("Page.navigate", { url: `${origin}/agents/?ui=next&chat&speed=20` });
    await P.until(`document.readyState === "complete" && !!document.querySelector("#editor .mb") && !/[?&]chat(&|$)/.test(location.search)`);
    await sleep(500);
  };
  const LINK = ".om-dlg .om-signin", SAYS = `(document.querySelector(".om-dlg .om-signin-says")?.textContent ?? "")`, SAVED = `(document.querySelector(".om-dlg .om-key-saved")?.getClientRects().length > 0)`;
  const pick = async (P, to, id) => { await P.ev(`(import("/agents/open-models.js").then((c) => { window.__picked = c.pickOpenModel(null${to ? `, { host: ${J(to)}, id: ${J(id ?? to)}, gone: new AbortController().signal }` : ""}); }), true)`); await P.until(`!!document.querySelector(${J(LINK)})?.href`); };
  const leave = (P) => P.ev(`([...document.querySelectorAll(".om-dlg .om-foot button")].find((b) => b.textContent === "Cancel").click(), true)`);
  const kept = (P) => P.ev(`JSON.stringify([{ ...localStorage }, { ...sessionStorage }])`);
  const keyThere = async (P) => /sk-or-v1-fake-made-/.test(await kept(P));

  // ---- the link, before it's pressed
  const A = await tab();
  await go(A, SETUP); await pick(A);
  const link = await A.ev(`(() => { const a = document.querySelector(${J(LINK)}); return { href: a.href, target: a.target, rel: a.rel, words: a.closest(".om-row").innerText }; })()`), q = Object.fromEntries(new URL(link.href).searchParams);
  ok("OS-link", link.href.startsWith(`${STUB}/auth?`) && q.callback_url === `${origin}/agents/openrouter/` && q.code_challenge_method === "S256" && /^[\w-]{43}$/.test(q.code_challenge) && /^[\w-]{43}$/.test(q.state) && q.limit === "5" && q.expiration === "90-days" && link.target === "_blank" && /noopener/.test(link.rel) && /\$5/.test(link.words) && /90 days/.test(link.words), "the link asks for a key of at most $5, for 90 days, and says so; its answer comes to this site", link);
  ok("OS-paste", await A.ev(`document.querySelector(".om-dlg .om-key").getClientRects().length > 0 && document.querySelector(".om-dlg .om-signin").compareDocumentPosition(document.querySelector(".om-dlg .om-key")) === 4`), "a key made by hand can be pasted still, below it");

  // ---- pressed, allowed there
  let C = await opens(() => A.press(LINK));
  const got = await A.seen(SAVED);
  ok("OS-key", got && posts.length === 1 && posts[0].good && await keyThere(A), "allowed at OpenRouter: the key is in this browser, saved as a typed one is", { got, posts, says: await A.ev(SAYS) });
  ok("OS-exchange", posts[0]?.auth === "" && posts[0]?.cookie === "" && posts[0]?.referer === "" && !link.href.includes(posts[0]?.code_verifier ?? "-") && !asked[0]?.code_verifier, "the verifier is given only with the code, never in an address, and nothing else goes with it", [posts[0], asked[0]]);
  ok("OS-referrer", referrers[0] === "", "OpenRouter's page isn't told where the person came from", referrers);
  await C.until(`document.readyState === "complete"`);
  const end = await C.ev(`({ href: location.href, back: history.length, words: document.body.innerText, title: document.title })`);
  ok("OS-address", end.href === `${origin}/agents/openrouter/` && !/code-/.test(J(await C.call("Page.getNavigationHistory"))) && /Back to Sagebrush/.test(end.words), "the code isn't in that tab's address, nor in its history", [end, await C.call("Page.getNavigationHistory")]);
  ok("OS-nothing-left", !/code-0-made|openrouter-(answer|mine)/.test(await kept(A)) && !(await kept(A)).includes(q.state), "neither the code nor the question is kept once the key is there", await kept(A));
  ok("OS-limit", await A.seen(`/\\$5\\.00 left of \\$5/.test(document.querySelector(".om-dlg .om-key-saved").textContent)`) && await A.ev(`document.querySelector(${J(LINK)}).getClientRects().length === 0`), "the row says what is left of it; the link is gone", await A.ev(`document.querySelector(".om-dlg .om-key-block").innerText`));
  await C.close(); await leave(A);

  // ---- an answer nobody asked for, and one refused there
  const B = await tab();
  await go(A, SETUP); await pick(A);
  await B.call("Page.navigate", { url: `${origin}/agents/openrouter/?code=stray-code&state=${"x".repeat(43)}` });
  const stray = await B.seen(`/No tab of Sagebrush asked/.test(document.body?.innerText ?? "")`); await sleep(400);
  ok("OS-stray", stray && !/stray-code/.test(await kept(B)) && !/stray-code/.test(await B.ev("location.href")) && posts.length === 1 && !(await keyThere(A)), "an answer nobody asked for: dropped, and said", [await kept(B), posts.length]);
  mode = "deny";
  C = await opens(() => A.press(LINK));
  ok("OS-denied", await C.seen(`/Nothing was allowed/.test(document.body?.innerText ?? "")`) && posts.length === 1 && !(await keyThere(A)) && /Waiting for OpenRouter/.test(await A.ev(SAYS)), "not allowed there: said, no key, and the link is there to press again", await A.ev(SAYS));
  await C.close();
  // (pressed again: a question of its own)
  mode = "allow"; const m0 = posts.length;
  C = await opens(() => A.press(LINK));
  const again = await A.seen(SAVED), [d1, d2] = asked.slice(-2);
  ok("OS-again", again && posts.length === m0 + 1 && posts.at(-1).good && d1.state !== d2.state && d1.code_challenge !== d2.code_challenge, "pressed again: another verifier and another state, and the key comes", [d1, d2, posts.at(-1)]);
  await C.close(); await leave(A);

  // ---- two tabs ask: each takes its own answer alone
  await go(A, SETUP); await go(B); await pick(A); await pick(B);
  mode = "hold";
  const H1 = await opens(() => A.press(LINK)); await H1.seen(`document.title !== undefined && /held/.test(document.body?.innerText ?? "")`); const s1 = asked.at(-1), c1 = `code-${asked.length - 1}-made`;
  const p0 = posts.length;
  await B.ev(`(sessionStorage.clear(), true)`);
  await H1.call("Page.navigate", { url: `${s1.callback_url}?code=${c1}&state=${s1.state}` });
  const own = await A.seen(SAVED);
  ok("OS-tabs", own && posts.length === p0 + 1 && posts.at(-1).good && posts.at(-1).code === c1, "another tab with the same window open leaves the answer to the tab that asked", [own, posts.slice(p0), await B.ev(SAYS)]);
  await H1.close(); await leave(B); await leave(A);

  // ---- the code is refused; and the window closed before the answer came
  await go(A, SETUP); await pick(A);
  mode = "hold"; let H = await opens(() => A.press(LINK)), s = asked.at(-1), c = `code-${asked.length - 1}-made`; codes.get(c).used = true;
  await H.call("Page.navigate", { url: `${s.callback_url}?code=${c}&state=${s.state}` });
  ok("OS-refused", await A.seen(`/no longer good\\. Sign in again/.test(${SAYS})`) && !(await keyThere(A)), "a code that is no longer good: said, and no key", await A.ev(SAYS));
  await H.close();
  H = await opens(() => A.press(LINK)); s = asked.at(-1); c = `code-${asked.length - 1}-made`; await leave(A);
  const p1 = posts.length;
  await H.call("Page.navigate", { url: `${s.callback_url}?code=${c}&state=${s.state}` }); await H.until(`/Back to Sagebrush/.test(document.body?.innerText ?? "")`); await sleep(500);
  const early = posts.length - p1;
  await pick(A);
  ok("OS-closed", early === 0 && await A.seen(SAVED) && posts.at(-1).good, "the window closed meanwhile: the answer waits, and is taken as it's opened again in that tab", [early, posts.at(-1)]);
  await H.close(); await leave(A);

  // ---- somebody else is in by the time the answer comes
  const me = (P, h) => P.ev(`(localStorage.setItem("sagebrush-signed-in", ${J(h)}), dispatchEvent(new StorageEvent("storage", { key: "sagebrush-signed-in" })), true)`);
  await go(A, SETUP); await pick(A);
  H = await opens(() => A.press(LINK)); s = asked.at(-1); c = `code-${asked.length - 1}-made`;
  const p2 = posts.length; await me(A, "b".repeat(64));
  await H.call("Page.navigate", { url: `${s.callback_url}?code=${c}&state=${s.state}` }); await H.until(`/Back to Sagebrush/.test(document.body?.innerText ?? "")`); await sleep(1000);
  ok("OS-other", !(await keyThere(A)) && posts.length === p2, "somebody else signed in meanwhile: no key is made for them", [posts.length - p2, await kept(A)]);
  await H.close();

  // ---- for a host of the person's: into the field, and kept nowhere here
  await go(A, SETUP); await pick(A, "lab box"); mode = "allow";
  const forHost = await A.ev(`document.querySelector(${J(LINK)}).closest(".om-row").innerText`);
  C = await opens(() => A.press(LINK));
  const field = await A.seen(`/^sk-or-v1-fake-made-/.test(document.querySelector(".om-dlg .om-key").value)`);
  ok("OS-host", field && /lab box/.test(forHost) && !(await keyThere(A)) && /goes to lab box as you add the model/.test(await A.ev(SAYS)), "for a host: the key goes with the model added there, and is kept nowhere in this browser", [forHost, await A.ev(SAYS)]);
  await C.close(); await leave(A);

  // ---- two hosts of one name: what was asked for one isn't given to the other
  const answers = (H, s, c) => H.call("Page.navigate", { url: `${s.callback_url}?code=${c}&state=${s.state}` }).then(() => H.until(`/Back to Sagebrush/.test(document.body?.innerText ?? "")`));
  const holds = async (P) => { mode = "hold"; const H = await opens(() => P.press(LINK)); return [H, asked.at(-1), `code-${asked.length - 1}-made`]; };
  const FIELD = `/^sk-or-v1-fake-made-/.test(document.querySelector(".om-dlg .om-key").value)`;
  await pick(A, "lab box", "id-1"); let [H2, s2, c2] = await holds(A); await leave(A);
  await pick(A, "lab box", "id-2"); await answers(H2, s2, c2); await sleep(700);
  const wrong = await A.ev(FIELD); await leave(A); await pick(A, "lab box", "id-1");
  ok("OS-same-name", !wrong && await A.seen(FIELD), "two hosts of one name: the key goes to the one it was asked for", [wrong, await A.ev(SAYS)]);
  await H2.close(); await leave(A);

  // ---- two tabs ask at once: neither answer takes the other's place
  await go(A, SETUP); await go(B); await pick(A); await pick(B, "lab box");
  const [Ha, sa, ca] = await holds(A), [Hb, sb, cb] = await holds(B), p3 = posts.length; await leave(A);
  await answers(Ha, sa, ca); await answers(Hb, sb, cb);
  const host2 = await B.seen(FIELD); await pick(A);
  ok("OS-both", host2 && await A.seen(SAVED) && posts.length === p3 + 2 && posts.slice(p3).every((x) => x.good) && !/openrouter-(answer|mine)/.test(await kept(A)), "two tabs ask, and both answers come before one is taken: each has its own", [host2, posts.slice(p3), await A.ev(SAYS)]);
  await Ha.close(); await Hb.close(); await leave(A); await leave(B);
  // (one nobody took in time goes)
  await A.ev(`(localStorage.setItem("sb-openrouter-answer-${"o".repeat(43)}", ${J(J({ code: "old-code", at: Date.now() - 11 * 60_000 }))}), true)`); await go(A); await A.ev(`(localStorage.removeItem("sb-open-model-keys-v2"), true)`); await pick(A);
  ok("OS-old", await A.seen(`!Object.values(localStorage).join().includes("old-code")`), "an answer nobody took in ten minutes isn't kept", await kept(A)); await leave(A);

  // ---- the window closed while the key is being made: said, for it's the person's at OpenRouter
  await go(A, SETUP); await A.ev(`(document.getElementById("who").click(), document.querySelector("#who-info .om-who-use").click(), true)`); await A.until(`!!document.querySelector(${J(LINK)})?.href`);
  mode = "allow"; let letGo; slow = new Promise((r) => (letGo = r)); const p4 = posts.length;
  C = await opens(() => A.press(LINK)); await A.until(`/Getting your key/.test(${SAYS})`); for (let i = 0; i < 100 && posts.length === p4; i++) await sleep(50);
  await leave(A); letGo(); slow = null;
  ok("OS-unused", await A.seen(`document.getElementById("toast").innerText.includes("OpenRouter made a key that wasn't used here; you can delete it there.")`) && posts.length === p4 + 1 && !(await keyThere(A)), "the window closed while the key is being made: not kept here, and the person is told there is one", await A.ev(`document.getElementById("toast").innerText`));
  await C.close();

  // ---- another key for a chat's own endpoint: where it goes, by its address
  await A.ev(`(import("/agents/open-models.js").then((c) => { c.pickOpenModel({ provider: "endpoint", base: "https://models.example.org/v1", model: "lab/tiny", name: "tiny" }, undefined, undefined, true); }), true)`); await A.until(`!!document.querySelector(".om-dlg .om-key")`);
  ok("OS-where", await A.ev(`document.querySelector(".om-dlg .om-pane").innerText.includes("The key goes only to https://models.example.org/v1.")`), "another key for one's own endpoint: its address is said", await A.ev(`document.querySelector(".om-dlg").innerText`));
  await leave(A);
  ok("OS-no-exceptions", !exceptions.length, "no script failed", exceptions);
  code = fails ? 1 : 0;
} catch (e) { console.log("FAIL run:", e?.stack ?? e); } finally {
  chrome.kill(); server?.kill(); stub.close(); stub.closeAllConnections?.();
  await sleep(300); try { rmSync(profile, { recursive: true, force: true, maxRetries: 5 }); } catch {}
}
console.log(code || fails ? `om-signin: ${fails} of ${checks} FAILED` : `om-signin: all ${checks} passed`);
process.exit(code);
