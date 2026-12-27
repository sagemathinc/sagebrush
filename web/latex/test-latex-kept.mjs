// ci: web-runner-sync.1 order=57 runner=bun chrome
// Text typed in a .tex, and its page gone with no time to save it (a link, a reload, the tab closed or crashed, the whole
// browser ended, right after the last key), in headless Chrome on the built pages with a real host: the text is there again
// once the file is opened, and in the file, with nothing asked, for a file of a host, one of this browser beside a chat, and
// the editor's own page.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/latex/test-latex-kept.mjs
// And: a write that landed as the page went is no other's change; a file changed elsewhere meanwhile is asked about, also
// when loaded again before the answer; changes in other lines are put together while it's open; what is typed goes with its
// file, under a new name or in the editor's other page, and never into another file; a sign-out takes a host's; a full
// browser store is no loss; and texts typed with the page ended at random moments lose no more than their last half second.
// (ONLY=browser,host,page,rules,kills: some of it; REP=4: each that often; KILLS=40 random endings; SEED=)
import "../own-home.mjs";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startHost } from "../../host/src/main.ts";
import { descendants, devtoolsPort, devtoolsTargets, startServe } from "../test-port.mjs";
import { browser } from "../agents/a14-cases.mjs";

const { ok, done } = check("latex-kept"), sleep = (ms) => new Promise((r) => setTimeout(r, ms)), J = JSON.stringify;
let dist;
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const origin = `http://127.0.0.1:${port}`, REP = Number(process.env.REP ?? 1);
const home = mkdtempSync(join(tmpdir(), "sb-latex-kept-")), at = (f) => join(home, "proj", f);
mkdirSync(join(home, "proj"), { recursive: true });
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
process.env.STUB_LOG = join(home, "stub.log");
const H = startHost({ dir: join(home, ".sagebrush-host"), name: "lab box", home, work: join(home, "work"), origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, port: 0 });
const LOC = `machine:${H.transport.keys.id}`;
const tex = (words) => `\\documentclass{article}\n\\begin{document}\n${words}\n\\end{document}\n`;

const W = "window.__pageFiles.w", B = await browser(), asked = [];
B.handlers.add((m) => { if (m.method === "Page.javascriptDialogOpening") { asked.push(m.params.type); void B.send("Page.handleJavaScriptDialog", { accept: true }, m.sessionId).catch(() => {}); } });
const go = async (P, path, ready) => { await P.send("Page.navigate", { url: origin + path }); await P.until(`document.readyState === "complete" && location.pathname === ${J(path.split(/[?#]/)[0])} && ${ready}`, 30_000); };
const seen = (P, e, ms = 8000) => P.until(e, ms).then(() => true, () => false);
const until = async (f, ms = 8000) => { for (const end = Date.now() + ms; Date.now() < end; await sleep(50)) if (await f()) return true; return false; };
const A = await B.tab(); // (another tab, which looks at the files and writes in them)
await go(A, `/agents/?speed=20#${H.transport.pairing().query}`, `!!document.querySelector("dialog[open] .sb-yes")`);
await A.ev(`(localStorage.setItem("sb-ui", "next"), localStorage.setItem("sb-hosts-preview", "1"), document.querySelector("dialog[open] .sb-yes").click(), true)`);
const row = (place, name) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place)")].find((r) => r.dataset.place === ${J(place)} && r.dataset.path.split("/").pop() === ${J(name)})`;
await A.until(`!!${row(LOC, "proj")} && !!window.__pageFiles?.w`, 30_000);

const SHOWN = `[...document.querySelectorAll("#artifacts .pane-host")].find((h) => !h.hidden)`, FRAME = `${SHOWN}?.querySelector("iframe.tex-frame")?.contentWindow`;
const PLACES = {
  browser: { name: "one of this browser, beside a chat", place: "browser", win: FRAME },
  host: { name: "one of a host, beside a chat", place: LOC, win: FRAME },
  page: { name: "one of this browser, on the editor's own page", place: "browser", win: "window" },
};
const src = (p) => `${p.win}?.document.querySelector(".tex-page .tex-src")`, text = (p) => `(${src(p)}?.value ?? "")`;
const read = (p, f) => (p.place === LOC ? readFileSync(at(f), "utf8") : A.ev(`${W}.read(${J("/" + f)}).then((r) => new TextDecoder().decode(r.content), (e) => "ERR " + e.message)`));
const write = (p, f, t) => (p.place === LOC ? writeFileSync(at(f), t) : A.ev(`${W}.putFile(${J("/" + f)}, new TextEncoder().encode(${J(t)})).then(() => true)`));
const bar = (p) => `(${p.win}?.document.querySelector(".tex-conflict:not([hidden])")?.innerText ?? "")`;
// (every text of a .tex this browser still has outside the files: the storage's, and the databases')
const kept = (P) => P.ev(`(async () => {
  const out = Object.keys(localStorage).filter((k) => /^sb-(tex-draft|host-file-kept):/.test(k)).map((k) => JSON.parse(localStorage.getItem(k)).text);
  for (const { name } of await indexedDB.databases()) if (/^sagebrush-tex-/.test(name)) {
    const d = await new Promise((ok) => { const q = indexedDB.open(name); q.onsuccess = () => ok(q.result); });
    for (const s of d.objectStoreNames) out.push(...(await new Promise((ok) => { const q = d.transaction(s).objectStore(s).getAll(); q.onsuccess = () => ok(q.result); })).map((r) => r.text));
    d.close();
  }
  return out;
})()`);

// (the editor, ready to be typed in; a page that opens the file it showed last by itself may draw it anew at first)
const source = async (P, p, word = "") => {
  await P.until(`new RegExp(${J(word)}).test(${text(p)}) && !${src(p)}.readOnly && !!${p.win}.document.querySelector(".tex-page[data-view]")`, 30_000);
  // (it opens as the document alone: its source shown beside it)
  await P.until(`(() => { const d = ${p.win}.document; if (${src(p)}.getClientRects().length) return true; d.querySelector('.tex-view [data-view="both"]').click(); return false; })()`, 10_000);
};
const open = async (P, p, f, word = "first") => {
  await P.send("Page.bringToFront");
  if (p === PLACES.page) await go(P, `/?latex=1&tex=${await A.ev(`${W}.stat(${J("/" + f)}).then((e) => e.fid)`)}`, `!!${src(p)}`);
  else {
    await go(P, "/agents/?speed=20", `!!window.__pageFiles?.w`);
    if (p.place === LOC) { await P.until(`!!${row(LOC, "proj")}`, 20_000); for (let i = 0; i < 5 && !(await seen(P, `!!${row(LOC, f)}`, 3000)); i++) await P.ev(`(${row(LOC, "proj")}.click(), 1)`); }
    await P.until(`!!${row(p.place, f)}`, 20_000);
    await P.ev(`(${row(p.place, f)}.click(), 1)`);
  }
  await source(P, p, word);
};
const keys = async (P, s) => { for (const c of s) { const k = { key: c, windowsVirtualKeyCode: c.toUpperCase().charCodeAt(0) }; await P.send("Input.dispatchKeyEvent", { type: "keyDown", text: c, ...k }); await P.send("Input.dispatchKeyEvent", { type: "keyUp", ...k }); } };
const caret = async (P, p, after) => (await source(P, p), P.ev(`(() => { const t = ${src(p)}; t.focus(); const i = t.value.indexOf(${J(after)}) + ${after.length}; t.setSelectionRange(i, i); return true; })()`));
const typeIn = async (P, p, f, s = "zqzq") => {
  await open(P, p, f);
  await P.send("Page.bringToFront");
  await caret(P, p, "first");
  asked.length = 0;
  await keys(P, s);
  if (!(await P.ev(`${text(p)}.includes(${J(s)})`))) throw new Error(`not typed in ${f}: ` + (await P.ev(`document.activeElement?.tagName + " " + ${p.win}.document.activeElement?.className + " " + ${src(p)}?.getClientRects().length`)));
};
const HOW = {
  "a link": async (P) => { await P.send("Runtime.evaluate", { expression: `location.assign("/version.json")`, userGesture: true }); await P.until(`location.pathname === "/version.json" && document.readyState === "complete"`, 15_000); return P; },
  "a reload": async (P) => { await P.ev(`(window.__was = 1, 1)`); await P.send("Runtime.evaluate", { expression: "location.reload()", userGesture: true }); await P.until(`!window.__was && document.readyState === "complete"`, 30_000); return P; },
  "the tab closed": async (P) => { await P.send("Page.close").catch(() => {}); await sleep(300); return B.tab(); },
  "the tab crashed": async (P) => { void P.send("Page.crash", {}, 1000).catch(() => {}); await sleep(500); void B.send("Target.closeTarget", { targetId: P.targetId }).catch(() => {});
    // (a busy computer may take seconds over a crash, in which the tab still counts as open)
    await A.until(`navigator.locks.query().then((q) => !q.held.some((l) => l.name.startsWith("sb-file-kept-")))`, 15_000); return B.tab(); },
};
const only = process.env.ONLY?.split(",");
let n = 0;
try {
  for (const [id, p] of Object.entries(PLACES)) if (!only || only.includes(id)) {
    for (const [how, leave] of Object.entries(HOW)) {
      const got = [];
      for (let i = 0; i < REP; i++) {
        const f = `t${++n}.tex`;
        await write(p, f, tex("The first."));
        let P = await B.tab();
        try {
          await typeIn(P, p, f);
          P = await leave(P);
          const q = asked.join();
          await open(P, p, f);
          const shown = await seen(P, `/firstzqzq/.test(${text(p)})`), there = await until(async () => /firstzqzq/.test(await read(p, f))), left = await until(async () => !(await kept(A)).length);
          got.push(shown && there && left && !q ? "good" : { shown, there, left, q, file: await read(p, f), text: await P.ev(text(p)), bar: await P.ev(bar(p)) });
        } catch (e) { got.push(String(e.message).slice(0, 200)); }
        await P.send("Page.close").catch(() => {});
      }
      const good = got.filter((g) => g === "good").length;
      ok(good === REP, `${p.name}, ${how} at once after the last key: the text is back, and in the file, with nothing asked (${good} of ${REP})`, got.find((g) => g !== "good"));
    }
  }

  // ---- which text goes where
  const T = `the text`, fresh = async (p, words = "The first.") => { const f = `t${++n}.tex`; await write(p, f, tex(words)); return f; };
  /** the place takes no write from page P; or takes it and never answers; or has it on its way for good ("hangs") */
  const stopping = (p, how) => `(() => {
    const on = (o, name) => { if (!o || o[name].stopped) return; const was = o[name].bind(o); o[name] = (...a) => ${/^refuses/.test(how) ? `Promise.reject(new Error("not now"))` : how === "hangs" ? "new Promise(() => {})" : `(void was(...a).catch(() => {}), new Promise(() => {}))`}; o[name].stopped = true; };
    // (a host's place is made anew as its connection comes up)
    const now = () => ${p === PLACES.page ? `on(window.__pageFiles?.w ?? window.__sbTexWs, "write")` : `on(globalThis[Symbol.for("sagebrush.file-locations.v1")]?.registered.get(${J(p.place)}), "writeIfUnchanged")`};${how === "refuses all" ? `
    const all = () => on(globalThis[Symbol.for("sagebrush.file-locations.v1")]?.registered.get(${J(p.place)}), "create"); all(); setInterval(all, 5);` : ""}
    now(); setInterval(now, 5);
    return true;
  })()`;
  const stop = (P, p, how) => P.ev(stopping(p, how));
  // (from the page's start: it may open the file it showed last by itself)
  const stopNext = (P, p, how) => P.send("Page.addScriptToEvaluateOnNewDocument", { source: stopping(p, how) });
  const close = (P) => HOW["the tab closed"](P);
  const step = async (name, f) => { try { await f(); } catch (e) { ok(false, name + ": stopped", String(e?.message ?? e).slice(0, 400)); } };
  if (!only || only.includes("rules")) for (const p of [PLACES.browser, PLACES.host]) {
    await step(p.name, async () => {
      const f = await fresh(p);
      let P = await B.tab();
      await open(P, p, f); await stop(P, p, "never answers");
      await P.send("Page.bringToFront"); await caret(P, p, "first"); await keys(P, "abcd");
      await until(async () => /firstabcd/.test(await read(p, f)));
      await keys(P, "efgh");
      P = await close(P);
      await open(P, p, f);
      const shown = await seen(P, `/firstabcdefgh/.test(${text(p)})`), there = await until(async () => /firstabcdefgh/.test(await read(p, f)));
      ok(shown && there && !(await P.ev(bar(p))), `${p.name}: its own write landed as the page went, and more had been typed: ${T} is back and saved, with nothing asked`, { shown, there, bar: await P.ev(bar(p)), file: await read(p, f) });
      await P.send("Page.close");
    });
    await step(p.name, async () => {
      const f = await fresh(p), theirs = tex("The first.\n\nTheirs.");
      let P = await B.tab();
      await open(P, p, f); await stop(P, p, "refuses");
      await P.send("Page.bringToFront"); await caret(P, p, "first"); await keys(P, "mine");
      P = await close(P);
      await write(p, f, theirs);
      const look = async () => { await open(P, p, f); const asks = await seen(P, `/firstmine/.test(${text(p)}) && /changed/.test(${bar(p)})`); await sleep(1500); return asks && (await read(p, f)) === theirs; };
      const one = await look();
      ok(one, `${p.name}, its file changed before it's opened again: ${T} typed is shown, the file stays as it is, and the person is asked`, { file: await read(p, f), text: await P.ev(text(p)), bar: await P.ev(bar(p)) });
      P = await close(P);
      ok(await look(), `${p.name}: …the same when it's closed before the answer, and opened once more`, { file: await read(p, f), text: await P.ev(text(p)), bar: await P.ev(bar(p)) });
      await P.ev(`([...${p.win}.document.querySelectorAll(".tex-conflict button")].find((b) => !b.hidden && /^Keep mine/.test(b.textContent)).click(), 1)`);
      const saved = await until(async () => /firstmine/.test(await read(p, f))), none = await until(async () => !(await kept(A)).some((t) => /firstmine/.test(t)));
      ok(saved && none, `${p.name}: …and with Keep mine it's in the file, and nothing is left kept`, { saved, none });
      await P.send("Page.close");
    });
    await step(p.name, async () => {
      const f = await fresh(p, "The first.\n\nThe middle.\n\nThe last.");
      const P = await B.tab();
      await open(P, p, f); await P.send("Page.bringToFront"); await caret(P, p, "last"); await keys(P, "mi");
      await write(p, f, (await read(p, f)).replace("The first.", "Something longer put first."));
      await keys(P, "ne");
      const both = (t) => /Something longer put first\./.test(t) && /The lastmine\./.test(t);
      const there = await until(async () => both(await read(p, f)), 15_000), t = await P.ev(text(p));
      const at = await P.ev(`(() => { const t = ${src(p)}; return t.value.slice(0, t.selectionStart).split("\\n").pop(); })()`);
      ok(there && both(t) && at === "The lastmine" && !(await P.ev(bar(p))), `${p.name}, changed elsewhere in other lines while it's typed in: both are there, the caret where it was, nothing asked`, { there, t, at, bar: await P.ev(bar(p)) });
      await P.send("Page.close");
    });
    await step(p.name, async () => {
      const f = await fresh(p), full = `(() => { const S = ${p.win}.Storage.prototype, put = S.setItem; S.setItem = function (k, v) { if (/^sb-(tex-draft|host-file-kept):/.test(k) && v.length > (this.getItem(k)?.length ?? 0)) throw new DOMException("full", "QuotaExceededError"); return put.call(this, k, v); }; return true; })()`;
      let P = await B.tab();
      await open(P, p, f); await stop(P, p, "refuses");
      await P.send("Page.bringToFront"); await caret(P, p, "first"); await keys(P, "ab");
      await P.ev(full); await keys(P, "cdefgh"); await sleep(300);
      P = await close(P);
      await open(P, p, f);
      ok(await until(async () => /firstabcdefgh/.test(await read(p, f))), `${p.name}, the browser's small store full: the last of ${T} is back all the same, from its database`, { file: await read(p, f), text: await P.ev(text(p)), bar: await P.ev(bar(p)) });
      await P.send("Page.close");
    });
    await step(p.name, async () => {
      // (that write lands only after the next page has read the file and put the text back)
      const f = await fresh(p);
      let P = await B.tab();
      await stopNext(P, p, "hangs"); await open(P, p, f); await P.send("Page.bringToFront"); await caret(P, p, "first"); await keys(P, "abcd"); await sleep(1200); await keys(P, "ef");
      P = await close(P);
      await stopNext(P, p, "refuses"); await open(P, p, f, "firstabcdef");
      await write(p, f, tex("The firstabcd.")); await sleep(1500);
      const asks = await P.ev(bar(p)), t = await P.ev(text(p));
      ok(!asks && /firstabcdef/.test(t), `${p.name}: its last write lands only after ${T} was put back: it's no other's change, nothing is asked`, { asks, t });
      await P.send("Page.close");
    });
    await step(p.name, async () => {
      const f = await fresh(p), was = tex("The first.");
      let P = await B.tab();
      await open(P, p, f); await stop(P, p, "refuses");
      await P.send("Page.bringToFront"); await caret(P, p, "first"); await keys(P, "back");
      P = await close(P);
      // (put back, and taken out again before it's written)
      await stopNext(P, p, p === PLACES.host ? "refuses all" : "refuses"); await open(P, p, f, "firstback");
      await caret(P, p, "firstback"); await P.ev(`(() => { const t = ${src(p)}, i = t.value.indexOf("back"); t.setSelectionRange(i, i + 4); ${p.win}.document.execCommand("delete"); return true; })()`);
      // (kept beside the file; on a host that takes nothing just now, marked instead, and only asked about)
      const beside = f.replace(".tex", " (unsaved).tex"), there = p === PLACES.host || await until(async () => /firstback/.test(await Promise.resolve().then(() => read(p, beside)).catch(() => "")));
      if (p === PLACES.host) await sleep(1500);
      P = await close(P);
      await open(P, p, f); await sleep(2000);
      const t = await P.ev(text(p)), asks = await P.ev(bar(p)), file = await read(p, f);
      ok(there && file === was && (p === PLACES.host ? /firstback/.test(t) && /took it back/.test(asks) : !/firstback/.test(t)), `${p.name}: put back, and taken out again by the person: it isn't put in the file by itself, and ${p === PLACES.host ? "is still there to choose" : "is kept beside the file"}`, { there, t, asks, file });
      await P.send("Page.close");
    });
  }
  if (!only || only.includes("rules")) {
    const p = PLACES.browser, q = PLACES.page;
    const leaveTyped = async (at, f, s) => { const P = await B.tab(); await open(P, at, f); await stop(P, at, "refuses").catch(() => {}); await P.send("Page.bringToFront"); await caret(P, at, "first"); await keys(P, s); await P.send("Page.close").catch(() => {}); await sleep(300); };
    await step("the other page", async () => {
      const f = await fresh(p);
      await leaveTyped(p, f, "chat");
      const P = await B.tab();
      await open(P, q, f);
      ok(await until(async () => /firstchat/.test(await read(p, f))) && !(await P.ev(bar(q))), `typed beside a chat, then opened on the editor's own page: ${T} is there, and saved`, { file: await read(p, f), text: await P.ev(text(q)) });
      await P.send("Page.close");
    });
    await step("renamed", async () => {
      const f = await fresh(p), g = `r${n}.tex`;
      await leaveTyped(p, f, "name");
      await A.ev(`${W}.rename(${J("/" + f)}, ${J("/" + g)}).then(() => true)`);
      await write(p, f, tex("The first."));
      const P = await B.tab();
      await open(P, p, f); await sleep(2500);
      const other = await read(p, f), t = await P.ev(text(p));
      await open(P, p, g);
      ok(await until(async () => /firstname/.test(await read(p, g))) && other === tex("The first.") && !/firstname/.test(t), `the file renamed, and another made with its old name and the very same words: ${T} goes into the one it was typed in, never the other`, { g: await read(p, g), other, t });
      await P.send("Page.close");
    });
    await step("two tabs", async () => {
      const f = await fresh(p), P = await B.tab(), Q = await B.tab();
      await open(P, p, f); await stop(P, p, "refuses"); await P.send("Page.bringToFront"); await caret(P, p, "first"); await keys(P, "open");
      await open(Q, p, f); await sleep(2500);
      const shown = await Q.ev(text(p)), file = await read(p, f);
      ok(!/firstopen/.test(shown) && file === tex("The first.") && (await kept(A)).some((t) => /firstopen/.test(t)), `typed in a tab that is still open: ${T} stays that tab's, not taken by another that opens the file`, { shown, file });
      await P.send("Page.close").catch(() => {}); await Q.send("Page.close").catch(() => {});
      const R = await B.tab(); await sleep(300); await open(R, p, f);
      ok(await until(async () => /firstopen/.test(await read(p, f))), `…and once it's closed it's put back`, await read(p, f));
      await R.send("Page.close");
    });
    await step("another account", async () => {
      const f = await fresh(p), who = "a".repeat(64);
      // (typed as the files' own account's, and then the files are another's)
      await leaveTyped(p, f, "acct");
      const mark = (of) => A.ev(`(async () => {
        for (const k of Object.keys(localStorage)) if (k.startsWith("sb-host-file-kept:")) { const v = JSON.parse(localStorage.getItem(k)); if (/firstacct/.test(v.text)) localStorage.setItem(k, JSON.stringify({ ...v, of: ${J(of)} })); }
        for (const { name } of await indexedDB.databases()) if (/^sagebrush-tex-kept/.test(name)) { const d = await new Promise((ok) => { const q = indexedDB.open(name); q.onsuccess = () => ok(q.result); }); await new Promise((ok) => { const t = d.transaction("drafts", "readwrite"), q = t.objectStore("drafts").openCursor(); q.onsuccess = () => { const c = q.result; if (!c) return; if (/firstacct/.test(c.value.text)) c.update({ ...c.value, of: ${J(of)} }); c.continue(); }; t.oncomplete = ok; }); d.close(); }
        return true;
      })()`);
      await mark(who);
      const P = await B.tab();
      await open(P, p, f); await sleep(2500);
      const shown = await P.ev(text(p)), file = await read(p, f);
      ok(!/firstacct/.test(shown) && file === tex("The first.") && (await kept(A)).some((t) => /firstacct/.test(t)), "what another account typed isn't shown, isn't written, and stays kept for that account", { shown, file });
      await P.send("Page.close");
    });
  }

  // ---- ended at a random moment, again and again, while it's typed in: what comes back lacks the last half second at most
  if (!only || only.includes("kills")) {
    let seed = Number(process.env.SEED ?? 7);
    const rand = () => ((seed = (Math.imul(seed, 1103515245) + 12345) & 0x7fffffff) / 0x7fffffff), N = Number(process.env.KILLS ?? 9), bad = [];
    let lost = 0, most = 0;
    for (let i = 0; i < N; i++) {
      const p = Object.values(PLACES)[i % 3], f = await fresh(p), hows = Object.keys(HOW), how = hows[Math.floor(rand() * hows.length)];
      let P = await B.tab();
      try {
        await open(P, p, f); await P.send("Page.bringToFront"); await caret(P, p, "first");
        const typed = [], t0 = Date.now(), end = 200 + rand() * 3500;
        for (let c = 0; Date.now() - t0 < end; c++) { const ch = "abcdefghij"[c % 10]; await keys(P, ch); typed.push([ch, Date.now()]); await sleep(rand() * 120); }
        const gone = Date.now();
        P = await HOW[how](P);
        await open(P, p, f);
        const all = typed.map(([c]) => c).join(""), must = typed.filter(([, t]) => t < gone - 500).length, back = /The first([a-j]*)/.exec(await P.ev(text(p)))[1];
        await until(async () => (await read(p, f)).includes("The first" + back));
        const file = /The first([a-j]*)/.exec(await read(p, f))[1], asks = await P.ev(bar(p));
        most = Math.max(most, all.length - back.length); if (back !== all) lost++;
        if (!all.startsWith(back) || back.length < must || file !== back || asks) bad.push({ p: p.name, how, all, back, file, asks });
      } catch (e) { bad.push({ p: p.name, how, stopped: String(e.message).slice(0, 200) }); }
      await P.send("Page.close").catch(() => {});
    }
    ok(!bad.length, `${N} texts typed, each page ended at a random moment (a link, a reload, closed, crashed): back but for the last half second at most, and in the file, with nothing asked (${lost} lacked anything, ${most} keys at most)`, bad.slice(0, 3));
  }
  // ---- the whole browser ended (its small store loses its last seconds then), and started again with its profile
  if (!only || only.includes("kills")) await step("the browser ended", async () => {
    const dir = join(home, "profile");
    const start = async () => {
      rmSync(join(dir, "DevToolsActivePort"), { force: true });
      const c = spawn(process.env.CHROME ?? "chromium", ["--headless", "--no-sandbox", "--disable-gpu", "--password-store=basic", "--remote-debugging-port=0", `--user-data-dir=${dir}`, "about:blank"], { stdio: ["ignore", "ignore", "pipe"] });
      const port = await devtoolsPort(dir, undefined, { child: c }), t = (await devtoolsTargets(port)).find((x) => x.type === "page"), s = new WebSocket(t.webSocketDebuggerUrl), wait = new Map();
      await new Promise((r) => (s.onopen = r));
      s.onmessage = (e) => { const m = JSON.parse(e.data); wait.get(m.id)?.(m.result); };
      let i = 0;
      const P = { send: (method, params = {}) => new Promise((r) => { wait.set(++i, r); s.send(JSON.stringify({ id: i, method, params })); }) };
      P.ev = async (expression) => (await P.send("Runtime.evaluate", { expression, awaitPromise: true, returnByValue: true }))?.result?.value;
      P.until = async (e, ms = 30_000) => { if (!(await until(() => P.ev(`(() => { try { return !!(${e}); } catch { return false; } })()`), ms))) throw new Error("timeout: " + e.slice(0, 200)); };
      return { P, end: async () => { for (const x of [c.pid, ...descendants(c.pid)]) try { process.kill(x, "SIGKILL"); } catch {} await sleep(800); } };
    };
    const one = await start(), p = PLACES.page;
    await go(one.P, "/agents/?ui=next&home", `!!window.__pageFiles?.w`);
    const fid = await one.P.ev(`${W}.putFile("/k.tex", new TextEncoder().encode(${J(tex("The first."))})).then(() => ${W}.stat("/k.tex")).then((e) => e.fid)`), at = `/?latex=1&tex=${fid}`, ready = `/first/.test(${text(p)}) && !${src(p)}.readOnly && document.querySelector(".tex-page[data-view]")`;
    await sleep(8000); // (the file itself is on the disk by then)
    await go(one.P, at, ready); await one.P.ev(`(document.querySelector('.tex-view [data-view="both"]').click(), 1)`); await caret(one.P, p, "first"); await keys(one.P, "ended"); await sleep(300);
    await one.end();
    const two = await start();
    try {
      await go(two.P, at, ready);
      const back = await until(() => two.P.ev(`/firstended/.test(${text(p)})`)), asks = await two.P.ev(bar(p));
      ok(back && !asks, "the whole browser ended a third of a second after the last key: the text is back once it's started again", { text: await two.P.ev(text(p)), asks });
    } finally { await two.end(); }
  });
  // ---- a sign-out
  if (!only || only.includes("rules")) await step("a sign-out", async () => {
    const f = await fresh(PLACES.host);
    { const P = await B.tab(); await open(P, PLACES.host, f); await stop(P, PLACES.host, "refuses"); await P.send("Page.bringToFront"); await caret(P, PLACES.host, "first"); await keys(P, "gone"); await P.send("Page.close").catch(() => {}); await sleep(300); }
    const before = (await kept(A)).some((t) => /firstgone/.test(t));
    const entry = join(home, "sign-out.ts");
    writeFileSync(entry, `import { forgetHosts } from ${J(join(import.meta.dirname, "..", "workspace", "hostlink", "sign-out.ts"))}; (globalThis as any).__signOut = forgetHosts;`);
    const built = await Bun.build({ entrypoints: [entry], format: "iife", target: "browser" });
    await A.send("Runtime.evaluate", { expression: await built.outputs[0].text() });
    await A.ev(`window.__signOut().then(() => true)`);
    const after = (await kept(A)).filter((t) => /firstgone/.test(t));
    ok(before && !after.length, "a sign-out: what was typed on a host and isn't saved there goes from this browser, all of it", { before, after });
  });
} catch (e) {
  ok(false, "stopped", String(e?.stack ?? e).slice(0, 600));
} finally {
  await B.close().catch(() => {});
  try { H.stop(); } catch {}
  dist?.kill("SIGKILL");
  rmSync(home, { recursive: true, force: true });
}
done();
process.exit(process.exitCode ?? 0);
