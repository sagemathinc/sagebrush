// ci: web-artifacts.1 order=24 runner=bun chrome
// Whose hosts these are, on the built Agents page: the classic UI (the default) has no account control, and the next UI
// has one. In both, a host paired by one person isn't shown to the next one who signs in here, nor while the site hasn't
// said who that is, and it's forgotten (web/workspace/hostlink/sign-out.ts); the same person's stays. The site's answer
// about the account is this test's; everything else is web/dist as serve.py serves it.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-hosts-owner.mjs
import { spawn } from "node:child_process";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const { ok, done } = check("agents-hosts-owner");
let dist;
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
let who = "acct-1", held = null, asks = 0;
const site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (r) => {
  const u = new URL(r.url);
  if (u.pathname === "/api/share/me") {
    asks++;
    await held;
    return Response.json({ account_id: who, name: "Ada", email: "ada@example.com", usage: 0, limits: null });
  }
  const a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`);
  const headers = new Headers(a.headers);
  for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
  return new Response(a.body, { status: a.status, headers });
} });
const origin = `http://127.0.0.1:${site.port}`;
const HOST = { id: "abcdefghijklmnopqrstuvwxyz", name: "lab box", key: "A".repeat(43), port: 9, paired: 1 };
const DLG = `document.querySelector("dialog.sb-hosts-dlg[open]")`;
const seen = async (P, expr, ms = 10_000) => { try { await P.until(expr, ms); return true; } catch { return false; } };

const B = await browser();
try {
  for (const ui of ["classic", "next"]) {
    const P = await B.tab();
    const go = async (hash = "") => {
      const n = P.loads;
      await P.send("Page.navigate", { url: `${origin}/agents/?ui=${ui}&n=${Math.random()}${hash}` });
      for (const t = Date.now(); P.loads === n && Date.now() - t < 20_000; ) await new Promise((r) => setTimeout(r, 50));
      await P.until(`document.readyState === "complete" && !!document.querySelector("#editor .mb") && !!document.getElementById("sb-hosts-btn")`, 20_000).catch(() => {});
    };
    const list = () => P.ev(`(document.getElementById("sb-hosts-btn").click(), true)`);
    const kept = () => P.ev(`({ hosts: JSON.parse(localStorage.getItem("sb-hosts-v1") ?? "[]").length, owner: localStorage.getItem("sb-hosts-owner") })`);
    who = "acct-1"; held = null;
    await go();
    await P.ev(`(localStorage.setItem("sb-hosts-preview", "1"), localStorage.setItem("sb-hosts-v1", ${JSON.stringify(JSON.stringify([HOST]))}), localStorage.setItem("sb-hosts-owner", "acct-1"), true)`);
    // (the same person)
    asks = 0;
    await go();
    ok((await P.ev(`document.body.classList.contains("ui-next")`)) === (ui === "next"), `${ui}: the page's ${ui} UI`);
    await list();
    ok(await seen(P, `/lab box/.test(${DLG}?.textContent ?? "")`) && (await kept()).hosts === 1 && asks >= 1, `${ui}: the person who paired it: Hosts asks the site who is signed in, and shows the host`, { ...(await kept()), asks });
    // (somebody else, the site's answer on its way)
    who = "acct-2";
    let answer; held = new Promise((r) => { answer = r; });
    await go();
    await list();
    await new Promise((r) => setTimeout(r, 500));
    const wait = await P.ev(`${DLG}.textContent`);
    ok(/Looking/.test(wait) && !/lab box/.test(wait), `${ui}: somebody else signed in, the site's answer on its way: no host is shown`, wait);
    answer();
    ok(await seen(P, `/isn't paired with any host/.test(${DLG}?.textContent ?? "")`), `${ui}: …and none once it has come`, await P.ev(`${DLG}?.textContent`));
    const now = await kept();
    ok(now.hosts === 0 && await seen(P, `localStorage.getItem("sb-hosts-owner") === "acct-2"`), `${ui}: …the host forgotten, and the hosts here are theirs from now on`, await kept());
    // (their own pairing link, opened where the first person's host is still kept: Pair waits for the same answer)
    await P.ev(`(localStorage.setItem("sb-hosts-v1", ${JSON.stringify(JSON.stringify([HOST]))}), localStorage.setItem("sb-hosts-owner", "acct-1"), true)`);
    held = new Promise((r) => { answer = r; });
    await go(`#host=${"b".repeat(26)}&key=${"A".repeat(43)}&pair=${"C".repeat(26)}&port=9`);
    ok(await seen(P, `!!${DLG}?.querySelector(".sb-yes")`), `${ui}: a pairing link: asked first`, await P.ev(`${DLG}?.textContent`));
    await P.ev(`(${DLG}.querySelector(".sb-yes").click(), true)`);
    await new Promise((r) => setTimeout(r, 500));
    ok((await P.ev(`${DLG}?.querySelector(".sb-yes")?.textContent`)) === "Pairing…", `${ui}: …Pair waits until the site has said who is signed in`);
    answer();
    ok(await seen(P, `${DLG}?.querySelector(".sb-yes")?.textContent === "Try again" && localStorage.getItem("sb-hosts-owner") === "acct-2"`, 20_000) && (await kept()).hosts === 0, `${ui}: …then goes on (no host answers here), the first person's host forgotten`, await kept());
    ok(P.errors.length === 0, `${ui}: no exceptions on the page`, P.errors);
    await P.ev(`(localStorage.clear(), true)`);
  }
} finally {
  await B.close();
  site.stop(true);
  dist.kill();
}
done();
