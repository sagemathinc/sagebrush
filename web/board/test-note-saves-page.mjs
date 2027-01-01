// ci: web-runner order=493 runner=bun chrome
// A note open on the whiteboard's own page, and the account signed out from another tab, in headless Chrome on the built
// pages (the site's answers on the account are given here): what was typed before the last pause (inplace.ts: PAUSE_MS) is in
// the whiteboard once the account is signed in again.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/board/test-note-saves-page.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "../agents/a14-cases.mjs";

const { ok, done } = check("note-saves-page", { limitMs: 240_000 }), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let dist, me = true, outs = 0;
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 120, fetch: async (r) => {
  const u = new URL(r.url);
  if (u.pathname === "/api/share/me") return me ? Response.json({ account_id: "ada0ada0-ada0-4ada-8ada-ada0ada0ada0", name: "Ada", email: "ada@example.org" }) : Response.json({ error: "sign in first" }, { status: 401 });
  if (u.pathname === "/api/sync/v1/status") return Response.json({ error: "sign in first" }, { status: 401 });
  if (u.pathname === "/auth/logout") { outs++; me = false; return Response.json({ ok: true }); }
  const a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), headers = new Headers(a.headers);
  for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
  headers.set("cache-control", "no-cache");
  return new Response(a.body, { status: a.status, headers });
} });
const origin = `http://127.0.0.1:${site.port}`, B = await browser(), S = "window.sagebrush?.board?.snapshot?.()";
B.handlers.add((m) => { if (m.method === "Page.javascriptDialogOpening") void B.send("Page.handleJavaScriptDialog", { accept: true }, m.sessionId); });
const seen = (P, e, ms = 15_000) => P.until(e, ms).then(() => true, () => false);
const SLOT = `[data-sbb="acct"]`, signedIn = `!!document.querySelector('${SLOT} .sbacct-btn')`;
try {
  let P = await B.tab(); const Q = await B.tab();
  await P.send("Page.navigate", { url: `${origin}/board/?new=python` });
  await P.until(`/doc=local:/.test(location.search) && !!${S}?.doc`, 60_000);
  const at = await P.ev("location.pathname + location.search");
  await P.ev(`window.sagebrush.board.edit((d) => { d.nodes = [{ id: "a", title: "Plan", text: "", x: 0, y: 0, w: 300 }]; })`);
  await P.ev(`(window.sagebrush.board.editing(true), window.board.setCamera({ x: -200, y: -200, z: 1 }), window.board.render(), 1)`);
  // (written in by a double-click; the caret at the end of its title)
  const write = async (id, field, text) => {
    await P.send("Page.bringToFront"); const r = await P.ev(`(() => { const r = window.board.clientRect("${id}"); return { x: r.left + 30, y: r.top + 14 }; })()`);
    for (const n of [1, 2]) for (const type of ["mousePressed", "mouseReleased"]) await P.send("Input.dispatchMouseEvent", { type, x: r.x, y: r.y, button: "left", buttons: type === "mousePressed" ? 1 : 0, clickCount: n });
    await P.until(`window.board.editing === "${id}"`, 10_000);
    await P.ev(`(() => { const t = document.querySelector(".board-editing ${field}"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return 1; })()`);
    await P.send("Input.insertText", { text });
  };
  const signOut = async (Q) => {
    const before = outs;
    // (the sign-out, from another tab's menu)
    await Q.send("Page.navigate", { url: `${origin}/board/?new=python` }); await Q.until(signedIn, 60_000); await Q.send("Page.bringToFront");
    await Q.ev(`(document.querySelector('${SLOT} .sbacct-btn').click(), [...document.querySelectorAll('${SLOT} .sbacct-menu button')].find((b) => b.textContent === "Sign out").click(), 1)`);
    // (each of its questions, as it comes: the last button goes on signing out)
    const asked = [], NEXT = `(() => { const d = [...document.querySelectorAll("dialog[open]")].at(-1), b = d && [...d.querySelectorAll("button")].at(-1); if (!b || d.dataset.answered) return ""; const t = d.innerText; d.dataset.answered = "1"; b.click(); return t; })()`;
    // (15 s for each question from the press before it, and for the sign-out from the last answer)
    for (let end = Date.now() + 15_000; outs === before && Date.now() < end; await sleep(50)) { const t = await Q.ev(NEXT).catch(() => ""); if (t) { asked.push(t); end = Date.now() + 15_000; } }
    ok(/"Untitled board" is still open/.test(asked[1]), "its second question names the whiteboard with the open note", asked);
    ok(outs === before + 1 && await seen(Q, `document.readyState === "complete" && !(${signedIn})`), "signed out from another tab", outs);
  };

  await write("a", ".be-title", " for Monday");
  ok(await seen(P, `${S}.doc.nodes[0].title === "Plan for Monday" && window.board.editing === "a"`), "typed, and the note still open: it's in the whiteboard");
  await signOut(Q);

  // (looked at in a tab of its own)
  me = true; P = await B.tab();
  await P.send("Page.navigate", { url: origin + at });
  ok(await seen(P, `${S}?.doc?.nodes?.[0]?.title === "Plan for Monday"`, 30_000), "signed in again: the whiteboard has what was typed in the note that was open", await P.ev(`${S}?.doc?.nodes ?? document.body.innerText.slice(0, 200)`).catch(String));
} catch (e) { ok(false, String(e?.stack ?? e).slice(0, 400)); }
await B.close(); site.stop(true); dist.kill();
done();
