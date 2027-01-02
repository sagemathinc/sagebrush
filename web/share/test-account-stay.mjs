// ci: web-sync.2 order=56 chrome -- notebook space shared agents board asleep again
// ci: web-sync.2 order=57 chrome -- late before leaving
// A page left open while who is signed in changes in another tab, through the real pages (the notebook page with its LaTeX
// editor, a space, a shared collection, the Agents page, a board) in headless Chromium, with the share API in Miniflare (web/share/serve-dev.mjs):
//   - with nothing unsaved it loads again, without the files of the account that left;
//   - with something unsaved the browser asks; told to stay, the page keeps its text, says why it can't save, and saves
//     nothing any more, also once that account is back;
//   - a page asleep all the while another account was in stays as it is, says so, and saves nothing any more;
//   - the same person signed out and in again has all they typed;
//   - a page loaded signed out stays as it is once somebody is in (the Agents page loads again), and one that opens the
//     files after all (a copy saved, Retry) follows from then on as any other does;
//   - what was typed while another account was in isn't saved to the files of the one that comes after;
//   - a shared notebook is left, by any way, only with what was typed saved, or once it was asked, also about what was
//     typed while the next one was on its way.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && node web/share/test-account-stay.mjs [notebook] [space] [shared] [agents] [board] [asleep] [again] [late] [before] [leaving]
import { createHash } from "node:crypto";
import { startDev } from "./serve-dev.mjs";
import { device } from "../workspace/cloud-devices.mjs";

const A = "a1a1a1a1-0001-4a1a-8a1a-a1a1a1a1a1a1", B = "b2b2b2b2-0002-4b2b-8b2b-b2b2b2b2b2b2";
const only = process.argv.slice(2), want = (x) => !only.length || only.includes(x);
const limits = { tier: "dev", storage_bytes: 1e8, max_file_bytes: 1e7, private_links: false };
const dev = await startDev({ sitePort: 0, filesPort: 0, limits: { [A]: limits, [B]: limits } });
const J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const quiet = (p) => p.then(() => true, () => false);
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail).slice(0, 900) : "")); if (!c) failures++; };
const D = await device();
// (every question of a page or the browser, by its tab: one of the kind `stay` is told to stay, any other one yes)
const asked = [], closing = new Set();
let stay = "beforeunload";
const tab = async (path, ready = "true", first) => {
  const P = await D.tab();
  D.handlers.add((m) => {
    if (m.sessionId !== P.sessionId || m.method !== "Page.javascriptDialogOpening") return;
    if (closing.has(P)) return void P.send("Page.handleJavaScriptDialog", { accept: true }).catch(() => {});
    asked.push({ P, type: m.params.type, says: m.params.message });
    void P.send("Page.handleJavaScriptDialog", { accept: m.params.type !== stay }).catch(() => {});
  });
  await P.send("Page.enable", {});
  // (every tab is one in front here, and draws; a space, drawn without a graphics card, takes a processor each: these draw
  //  twice a second, as nobody looks at them)
  await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (location.pathname.startsWith("/space/")) { const draw = requestAnimationFrame.bind(window); window.requestAnimationFrame = (f) => setTimeout(() => draw(f), 500); }` });
  // (told nothing by another tab while it is asleep)
  await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `addEventListener("storage", (e) => { if (window.__asleep) e.stopImmediatePropagation(); }, true);` });
  await first?.(P);
  await go(P, path, ready);
  return P;
};
const go = async (P, path, ready = "true") => {
  await P.send("Page.navigate", { url: new URL(path, dev.site).href });
  await P.until(`location.origin === ${J(new URL(dev.site).origin)} && document.readyState === "complete" && !!(${ready})`, 40000).catch(async (e) => {
    throw new Error(`${path}: ${e.message}: ${await P.ev(`document.visibilityState + " " + document.body.innerText.slice(0, 600)`).catch(String)}`);
  });
};
// (a .tex opens as the document alone: its source shown by the page's own button, as a person does to type in it)
const showSource = async (P, TA) => { await P.until(`!!document.querySelector('button[data-view="both"]')`, 20000); await P.ev(`(document.querySelector('button[data-view="both"]').click(), true)`); await P.until(`${TA}?.offsetParent != null`, 5000); };
// (what the field `TA` has once `text` is typed at its end, if the keys went there; else why not)
const typeIn = async (P, TA, text) => {
  const at = await P.ev(`(${TA}.focus(), ${TA}.setSelectionRange(1e6, 1e6), { focused: document.activeElement === ${TA}, shown: ${TA}.offsetParent !== null })`);
  await type(P, text);
  return { ...at, there: await P.ev(`${TA}.value.endsWith(${J(text)})`) };
};
const inField = (t) => t?.focused && t.shown && t.there;
const type = (P, text) => P.send("Input.insertText", { text });
const key = async (P, key, code, vk, modifiers = 0) => { for (const t of ["keyDown", "keyUp"]) await P.send("Input.dispatchKeyEvent", { type: t, key, code, windowsVirtualKeyCode: vk, modifiers }); };
const NOTICE = `(document.querySelector("#sagebrush-reload-notice span")?.textContent ?? "")`;
const OTHER = "nother account was signed in here since this page was opened", OUT = "ou're signed out, so this page can't save";

// ---- the other tab: who is signed in, and the first account's files as they are kept
const S = await tab("/", "window.sagebrush?.workspace");
const W = "window.__files";
/** That tab's own opening of this browser's files (the page's is an agent's, which hides whose they are). */
const files = () => S.ev(`import("/sagebrush-share-copy.js").then((m) => m.openWorkspace()).then((w) => { window.__files = w; return true; })`);
const signedIn = () => S.ev(`localStorage.getItem("sagebrush-signed-in") ?? ""`);
let was = null;
/** `who` signed in on the site from now (null: nobody), read by the other tab's page as it loads. */
const as = async (who) => {
  // (asked of the site by a page with nothing of ours in it: that tab's own may load again in the middle of it, as it hears
  //  of a change, and the sign-in with it)
  const post = (path, body) => L.ev(`fetch(${J(path)}, { method: "POST"${body ? `, headers: { "content-type": "application/json" }, body: ${J(J(body))}` : ""} }).then((r) => r.status)`);
  await post("/auth/logout");
  const got = who ? await post("/auth/dev", { token: "dev-token", account_id: who }) : 200;
  if (got !== 200) throw new Error(`the site didn't sign in: ${got}`);
  // (noted there is the account's hash. Read as a page loads, once: a page whose question to the site ran out of time on
  //  a busy machine is loaded again)
  const read = `(localStorage.getItem("sagebrush-signed-in") ?? "") === ${J(who ? createHash("sha256").update("sagebrush-account\n" + who).digest("hex") : "")}`;
  for (let i = 0; ; i++) {
    await go(S, "/", "document.querySelector('#acctslot')?.childElementCount");
    if (i === 4) await S.until(read, 20000);
    else if (!(await quiet(S.until(read, 20000)))) continue;
    break;
  }
  if (who === A) await files();
  was = who;
};
// (a notebook by its cells' text: an opening page may write its other fields anew)
const cellsOf = (t) => { try { return J(JSON.parse(t).cells?.map((c) => c.code ?? c.source) ?? t); } catch { return t; } };
const bytes = (path) => S.ev(`${W}.read(${J(path)}).then((r) => (r.content instanceof Uint8Array ? new TextDecoder().decode(r.content) : JSON.stringify(r.content)), (e) => "none: " + e.message)`).then(cellsOf);
// (every save waits while another tab changes the files: so it is with a large sync)
const L = await tab("/robots.txt");
const hold = () => L.ev(`new Promise((held) => { void navigator.locks.request("sagebrush-workspace", () => new Promise((free) => { window.__free = free; held(true); })); })`);
const free = () => L.ev(`(window.__free?.(), window.__free = null, true)`);
const stayed = (P) => asked.some((d) => d.P === P && d.type === stay);
// (what a tab being closed asks is told yes, and isn't one of the questions)
const shut = async (P) => { closing.add(P); await P.send("Page.close").catch(() => {}); };

const nbDoc = (code) => ({ nbformat: 4, nbformat_minor: 5, metadata: { kernelspec: { name: "python3", display_name: "Python 3", language: "python" } }, cells: [{ cell_type: "code", id: "c1", metadata: {}, execution_count: null, source: code, outputs: [] }] });
const SPACE = { format: "sagebrush-space", version: 1, title: "Sketch", nodes: [{ id: "a", title: "One", kind: "note", text: "Initial", position2d: [0, 0] }, { id: "b", title: "Two", kind: "note", text: "Other", position2d: [10, 0] }], edges: [] };

try {
  await as(A);
  const a = await signedIn();
  ok(/^[0-9a-f]{16,}$/.test(a), "the first account is signed in", a);
  // (this browser's files are that account's from now on)
  await S.ev(`new Promise((ok, no) => { const t = ${W}.ws.transaction("meta", "readwrite"); t.objectStore("meta").put({ account: ${J(a)}, vid: "v1", at: Date.now(), held: [], owners: {} }, "myfiles-keys"); t.oncomplete = () => ok(true); t.onerror = () => no(t.error); })`);
  await go(S, "/", "window.sagebrush?.workspace");
  await files();
  ok((await S.ev(`localStorage.getItem("sagebrush-myfiles-bound")`)) === a, "…and this browser's files are its own");

  /** The page `P` has something typed whose save waits; `who` comes in (null: signed out), the page is told to stay, the
   *  first account comes back. `text`: what is on the screen; `more`: types again and asks for a save; `kept`: the file. */
  const staying = async (name, P, who, { typing, text, more, kept }) => {
    const before = await kept();
    await P.send("Page.bringToFront");
    await P.ev("(window.__same = true)");
    await hold();
    await typing();
    const typed = await text();
    await sleep(700);
    await as(who);
    await quiet((async () => { for (let i = 0; i < 200 && !stayed(P); i++) await sleep(100); if (!stayed(P)) throw 0; })());
    await quiet(P.until(`${NOTICE} !== ""`, 6000));
    const now = await P.ev(`({ same: window.__same === true, says: ${NOTICE} })`).catch((e) => ({ error: String(e) }));
    ok(stayed(P) && now.same, `${name}: something isn't saved, so leaving is asked about first`, { asked: asked.map((d) => [d.type, d.says]), now });
    ok(now.says.includes(who ? OTHER : OUT), `${name}: told to stay, it says why it can't save`, now);
    ok((await text().catch(() => null)) === typed, `${name}: …and what was typed is still there to copy`, { typed, now: await text().catch(() => null) });
    await free();
    await as(A);
    await sleep(500);
    await P.send("Page.bringToFront");
    await quiet(more());
    await sleep(2500);
    const after = await kept();
    ok(!/^none/.test(before) && after === before, `${name}: that account back, still nothing of this page is saved`, { before, after });
  };

  if (want("notebook")) for (const [who, label] of [[B, "the notebook page, another account comes in"], [null, "the notebook page, signed out"]]) {
    asked.length = 0;
    const path = who ? "/Other.ipynb" : "/Out.ipynb";
    const ref = await S.ev(`${W}.create(${J(path)}, { content: ${J(nbDoc("print('as it was')"))} }).then((e) => e.ref)`);
    const P = await tab(`/?nb=${ref}`, `document.querySelector("#nb .cell textarea, .cell textarea")?.value.includes("as it was")`);
    const TA = `document.querySelector(".cell textarea")`;
    const write = (t) => async () => { await P.ev(`(${TA}.focus(), ${TA}.setSelectionRange(1e6, 1e6), true)`); await type(P, t); };
    await staying(label, P, who, { typing: write("  # typed here"), text: () => P.ev(`${TA}.value`), more: write(" and more"), kept: () => bytes(path) });
    await shut(P);
  }

  const el = (id) => `document.querySelector('[data-c="${id}"]')`;
  const space = async (path) => {
    await S.ev(`${W}.create(${J(path)}, { content: ${J(J(SPACE))} }).then(() => true)`);
    return tab(`/space/?file=${encodeURIComponent(path)}`, `globalThis.space3d?.space?.nodes.length === 2`);
  };
  // (a board moved a step by the arrow key, as a person does)
  const nudge = (P) => async () => {
    await P.ev(`(() => { if (${el("tools")}.hidden) ${el("edit")}.click(); const s = ${el("pick")}; s.value = "n0"; s.dispatchEvent(new Event("change")); document.activeElement?.blur(); return true; })()`);
    await key(P, "ArrowRight", "ArrowRight", 39);
    await sleep(200);
  };
  const place = (P) => P.ev(`JSON.stringify([space3d.unsaved, space3d.objects[0].position.x, space3d.space.nodes.length])`);
  if (want("space")) {
    const P0 = await space("/Plain.space.json");
    await P0.ev("(window.__same = true)");
    await as(B);
    await quiet(P0.until(`!window.__same && document.readyState === "complete" && !!globalThis.space3d`, 15000));
    await sleep(1500);
    const now = await P0.ev(`({ same: !!window.__same, shows: globalThis.space3d?.space?.nodes?.some((n) => n.text === "Initial") ?? false, says: document.body.innerText.match(/couldn't load[^\\n]*/)?.[0] ?? "" })`);
    ok(!now.same && !now.shows && /sign in as that account/.test(now.says), "a space with nothing unsaved, another account comes in: loaded again without the file, and it says why", now);
    await P0.send("Page.close").catch(() => {});
    await as(A);
    for (const [who, label] of [[B, "a space, another account comes in"], [null, "a space, signed out"]]) {
      asked.length = 0;
      const path = who ? "/Other.space.json" : "/Out.space.json", P = await space(path);
      await staying(label, P, who, { typing: nudge(P), text: () => place(P), more: async () => { await P.ev(`(${el("save")}.click(), true)`); }, kept: () => bytes(path) });
      const says = await P.ev(`${el("hint")}.textContent + " " + (${el("problem")}?.textContent ?? "")`);
      ok(says.includes(who ? OTHER : OUT), `${label}: …and Save says so`, says);
      await shut(P);
    }
  }

  const TALK = "\\documentclass{beamer}\n\\begin{document}\n\\begin{frame}{Hello}\nA talk\n\\end{frame}\n\\end{document}\n";
  // (a name with an ending of its own is a talk's)
  const shareOf = (title, names) => S.ev(`(async () => {
    const files = [];
    for (const [name, text] of ${J(names.map((n) => (/\.tex$/.test(n) ? [n, TALK] : [n + ".ipynb", J(nbDoc("print('the book')"))])))}) {
    const b = new TextEncoder().encode(text), sha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");
    await fetch("/api/share/blob/" + sha256, { method: "PUT", body: b });
    files.push({ path: name, sha256, size: b.length });
    }
    const attempt = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("");
    const r = await fetch("/api/share/first-upload", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: ${J(title)}, license: "MIT", files, attempt }) });
    return new URL((await r.json()).url, location.href).pathname; })()`);
  if (want("shared")) {
    const link = await shareOf("Book", ["ch1", "ch2", "ch3", "ch4", "ch5"]);
    const TA = `document.querySelector("#nb .cell textarea")`, LINE = `(document.querySelector("#copyline").hidden ? "" : document.querySelector("#copyline").textContent)`;
    const shared = async (n) => {
      const P = await tab(`${link}?f=${n}.ipynb`, TA);
      await P.send("Page.bringToFront");
      await P.ev(`(${TA}.focus(), ${TA}.setSelectionRange(1e6, 1e6), true)`);
      await type(P, "  # mine");
      await P.until(`/This is your copy/.test(${LINE})`, 20000);
      await sleep(1000);
      return P;
    };
    const P0 = await shared("ch1");
    await P0.ev("(window.__same = true)");
    await as(B);
    await quiet(P0.until(`!window.__same && ${TA}`, 15000));
    await sleep(1500);
    const now = await P0.ev(`({ same: !!window.__same, code: ${TA}?.value, line: ${LINE} })`);
    ok(!now.same && now.code === "print('the book')" && !/This is your copy/.test(now.line), "a shared collection with a reader's copy open, another account comes in: loaded again, the book's own version shown", now);
    await P0.send("Page.close").catch(() => {});
    await as(A);
    for (const [who, label, n] of [[B, "a shared collection, another account comes in", "ch2"], [null, "a shared collection, signed out", "ch3"]]) {
      asked.length = 0;
      const P = await shared(n);
      const write = (t) => async () => { await P.ev(`(${TA}.focus(), ${TA}.setSelectionRange(1e6, 1e6), true)`); await type(P, t); };
      await staying(label, P, who, { typing: write(", typed here"), text: () => P.ev(`${TA}.value`), more: write(" and more"), kept: () => bytes(`/Book/${n}.ipynb`) });
      await shut(P);
    }
    // (signed out with everything saved, and the same reader in again: their copy is found, and what they type meanwhile isn't lost)
    const STATUS = `document.querySelector("#status").textContent`, end = async (P, t) => { await P.send("Page.bringToFront"); await P.ev(`(${TA}.focus(), ${TA}.setSelectionRange(1e6, 1e6), true)`); await type(P, t); };
    const outAndIn = async (n, meanwhile) => {
      const P = await shared(n);
      await P.ev("(window.__same = true)");
      await as(null);
      await P.until(`!window.__same && ${TA} && /which can't be shown now/.test(${STATUS})`, 20000).catch(() => {});
      const says = await P.ev(STATUS);
      await meanwhile?.(P);
      await as(A);
      return { P, says };
    };
    {
      const { P, says } = await outAndIn("ch4");
      ok(/You have a copy of this notebook, which can't be shown now: .*sign in as that account/.test(says), "a shared collection with a reader's copy, signed out: it says that there is one, and how to see it", says);
      await go(P, `${link}?f=ch4.ipynb`, TA);
      await quiet(P.until(`/# mine/.test(${TA}?.value)`, 10000));
      const code = await P.ev(`${TA}.value`);
      ok(/# mine/.test(code) && /# mine/.test(await bytes("/Book/ch4.ipynb")), "…the same reader in again, the link opened again: their copy", code);
      await P.send("Page.close").catch(() => {});
    }
    {
      let said = "";
      const { P } = await outAndIn("ch5", async (P) => { await end(P, "  # out"); await quiet(P.until(`/couldn't be saved/.test(${STATUS})`, 15000)); said = await P.ev(STATUS); });
      ok(/couldn't be saved: .*sign in as that account/.test(said), "…typed in while signed out: it says that it isn't saved, and why", said);
      await end(P, " and in");
      await quiet(P.until(`/This is your copy/.test(${LINE})`, 15000));
      await sleep(1000);
      const all = await S.ev(`${W}.list("/Book").then((es) => es.map((e) => e.path).filter((p) => /ch5/.test(p)))`), text = await Promise.all(all.map(bytes));
      ok(text.some((t) => /# out and in/.test(t)) && /# mine/.test(await bytes("/Book/ch5.ipynb")), "…the same reader in again and typing on: all of it is in a copy, and the one from before is as it was", { all, text });
      const after = await P.ev(STATUS);
      ok(!/couldn't be saved/.test(after), "…and it no longer says that it couldn't be saved", after);
      await P.ev("(window.__same = true)");
      await as(null);
      await quiet(P.until(`!window.__same && ${TA}`, 15000));
      const stays = await P.ev("window.__same === true");
      if (stays) { await end(P, " signed out again"); await sleep(3000); }
      await as(A);
      await sleep(500);
      const later = await Promise.all((await S.ev(`${W}.list("/Book").then((es) => es.map((e) => e.path).filter((p) => /ch5/.test(p)))`)).map(bytes));
      ok(!stays && !later.some((t) => /signed out again/.test(t)), "…signed out once more: a page that was loaded signed out lets go of the copy too", { stays });
      await go(P, `${link}?f=ch5.ipynb`, TA);
      ok(await quiet(P.until(`/# out and in/.test(${TA}?.value)`, 10000)), "…and there after the page is loaded again", await P.ev(`${TA}.value`));
      await P.send("Page.close").catch(() => {});
    }
  }

  // ---- every way out of a shared notebook in which something typed isn't saved
  if (want("leaving")) {
    asked.length = 0;
    const link = await shareOf("Ways", ["one", "two"]), TA = `document.querySelector("#nb .cell textarea")`, STATUS = `document.querySelector("#status").textContent`, LINE = `document.querySelector("#copyline").textContent`;
    const end = async (P, t) => { await P.send("Page.bringToFront"); await P.ev(`(${TA}.focus(), ${TA}.setSelectionRange(1e6, 1e6), true)`); await type(P, t); };
    const press = (P, sel) => P.ev(`(document.querySelector(${J(sel)}).click(), true)`), list = (P, n) => P.ev(`([...document.querySelectorAll("button.link")].find((b) => b.textContent === ${J(n)}).click(), true)`);
    const here = (P) => P.ev(`({ same: window.__same === true, code: ${TA}?.value ?? "", says: ${STATUS}, name: document.querySelector("#nbname").textContent })`);
    const P = await tab(`${link}?f=one.ipynb`, TA);
    await end(P, "  # mine");
    await P.until(`/This is your copy/.test(${LINE})`, 20000);
    await sleep(1000);
    await as(null);
    await go(P, `${link}?f=one.ipynb`, TA);
    await P.ev("(window.__same = true)");
    await end(P, "  # meanwhile");
    await P.until(`/couldn't be saved/.test(${STATUS})`, 15000);
    await press(P, "#mine");
    await quiet(P.until(`!/couldn't be saved/.test(${STATUS})`, 10000));
    let now = await here(P);
    ok(now.same && /You have a copy of this notebook, which can't be shown now: .*sign in as that account/.test(now.says), "a shared notebook with a reader's copy, signed out: \"Open my copy\" says that there is one, and how to see it", now);
    stay = "confirm";
    await list(P, "two.ipynb");
    await quiet(P.until(`document.querySelector("#nbname").textContent === "two.ipynb"`, 4000));
    now = await here(P);
    ok(now.name === "one.ipynb" && /# meanwhile/.test(now.code) && asked.some((d) => d.type === "confirm" && /isn't saved/.test(d.says)), "…with something typed that isn't saved: another notebook of the collection is opened only once that was asked", { now, asked: asked.map((d) => d.says) });
    stay = "beforeunload"; asked.length = 0;
    await P.ev(`(setTimeout(() => { location.href = "/robots.txt"; }), true)`);
    await sleep(2500);
    now = await here(P);
    ok(now.same && asked.some((d) => d.type === "beforeunload"), "…and so are Back, a link, and closing the tab", { now, asked: asked.map((d) => d.type) });
    await as(A);
    await P.send("Page.bringToFront");
    await press(P, "#mine");
    await quiet(P.until(`/in a copy of its own/.test(${STATUS})`, 10000));
    now = await here(P);
    const all = await S.ev(`${W}.list("/Ways").then((es) => es.map((e) => e.path).filter((p) => /one/.test(p)))`), text = await Promise.all(all.map(bytes));
    ok(all.length === 2 && now.same && all.every((p) => now.says.includes(p)) && text.filter((t) => /# meanwhile/.test(t)).length === 1 && text.some((t) => /# mine/.test(t) && !/# meanwhile/.test(t)), "…the same reader in again, \"Open my copy\" pressed: what was typed is saved in a copy of its own first, and it says so, with where the one from before is", { now, all, text });
    await press(P, "#mine");
    ok(await quiet(P.until(`location.pathname === "/" && [...document.querySelectorAll(".cell textarea")].some((t) => /# meanwhile/.test(t.value))`, 20000)), "…pressed again: that copy opens", { at: await P.ev("location.href"), asked: asked.map((d) => [d.type, d.says]) });
    // (saving refused for good: the line over the notebook doesn't say otherwise, and the way to the book's version asks)
    const Q = await tab(`${link}?f=two.ipynb`, TA);
    await end(Q, "  # mine");
    await Q.until(`/Your changes are saved there/.test(${LINE})`, 20000);
    await sleep(1000);
    await S.send("Page.bringToFront");
    await Q.ev("(window.__asleep = true)");
    await as(B);
    await as(A);
    await Q.ev("(window.__asleep = false, window.__same = true)");
    await end(Q, " # later");
    await quiet(Q.until(`/couldn't be saved/.test(${STATUS})`, 10000));
    const line = await Q.ev(LINE);
    stay = "confirm"; asked.length = 0;
    await press(Q, "#copyline button");
    await sleep(2500);
    now = await here(Q);
    ok(/isn't saved in it/.test(line) && !/are saved/.test(line), "a reader's copy that nothing is saved to any more: the line over it says so", line);
    ok(asked.some((d) => d.type === "confirm") && /# later/.test(now.code), "…and the book's version is shown only once what isn't saved was asked about", { now, asked: asked.map((d) => d.says) });
    // (typed in while another notebook is on its way: the collection's files wait here until they are let through)
    for (const T of [P, Q]) await shut(T);
    const slow = await shareOf("Slow", ["one", "two", "three", "talk.tex"]);
    await as(null);
    const NAME = `document.querySelector("#nbname").textContent`;
    const R = await tab(`${slow}?f=one.ipynb`, TA, (P) => P.send("Page.addScriptToEvaluateOnNewDocument", { source: `{
      const real = window.fetch, waits = [];
      window.fetch = (u, ...a) => (window.__held && String(u?.url ?? u).startsWith(${J(new URL(dev.files).origin)}) ? new Promise((ok, no) => waits.push((lost) => (lost ? no(new Error("the connection was lost")) : ok(real(u, ...a))))) : real(u, ...a));
      window.__let = (lost) => { window.__held = false; const n = waits.length; for (const f of waits.splice(0)) f(lost); return n; };
    }` }));
    const on = async (n) => { await R.ev("(window.__held = true)"); await list(R, n); await R.until(`/^opening /.test(${STATUS})`, 10000); };
    const typed = async (t) => { await end(R, t); await quiet(R.until(`/couldn't be saved/.test(${STATUS})`, 15000)); };
    const asks = () => asked.filter((d) => d.P === R).map((d) => d.type);
    const through = async (name, lost = false) => { const n = await R.ev(`window.__let(${lost})`); await quiet(R.until(`${NAME} === ${J(name)} && !/^opening /.test(${STATUS})`, 6000)); await sleep(1000); return n; };
    await R.send("Page.bringToFront");
    await R.ev("(window.__same = true)");
    stay = "confirm"; asked.length = 0;
    await on("two.ipynb");
    await typed("  # while it came");
    let let1 = await through("one.ipynb");
    now = await here(R);
    ok(let1 === 1 && now.name === "one.ipynb" && /# while it came/.test(now.code) && J(asks()) === J(["confirm"]) && /couldn't be saved/.test(now.says), "a shared notebook typed in while the next one is on its way, which can't be saved: asked before that one takes its place; told to stay, it's all there", { let1, now, asks: asks() });
    ok(await R.ev(`[...document.querySelectorAll("button.link.on")].map((b) => b.textContent).join() === "one.ipynb"`), "…and the list still has it as the one that is open");
    stay = "beforeunload"; asked.length = 0;
    await on("two.ipynb");
    await R.ev("(window.__held = true)");
    await list(R, "three.ipynb");
    await R.until(`${STATUS} === "opening three.ipynb…"`, 10000);
    let1 = await through("three.ipynb");
    now = await here(R);
    ok(let1 === 2 && now.name === "three.ipynb" && !/# while/.test(now.code) && J(asks()) === J(["confirm"]), "…a third one pressed while the second is on its way, told yes: asked once, and the last one pressed is opened", { let1, now, asks: asks() });
    asked.length = 0;
    await typed("  # lost");
    await on("two.ipynb");
    let1 = await through("three.ipynb", true);
    stay = "confirm";
    await list(R, "two.ipynb");
    await sleep(2500);
    now = await here(R);
    ok(let1 === 1 && now.name === "three.ipynb" && /# lost/.test(now.code) && J(asks()) === J(["confirm", "confirm"]), "…one that couldn't be loaded after that was asked: the next time it is asked again", { let1, now, asks: asks() });
    asked.length = 0;
    await R.send("Page.bringToFront");
    await R.ev(`(${TA}.focus(), ${TA}.setSelectionRange(1e6, 1e6), true)`);
    for (let i = 0; i < "  # lost".length; i++) await key(R, "Backspace", "Backspace", 8);
    await quiet(R.until(`!/couldn't be saved/.test(${STATUS})`, 6000));
    now = await here(R);
    await list(R, "two.ipynb");
    await quiet(R.until(`${NAME} === "two.ipynb"`, 6000));
    ok(!/couldn't be saved/.test(now.says) && now.code === "print('the book')" && (await R.ev(NAME)) === "two.ipynb" && !asks().length, "…what couldn't be saved taken back by hand: nothing is asked about it any more", { now, asks: asks() });
    await as(A);
    stay = "beforeunload"; asked.length = 0;
    await R.send("Page.bringToFront");
    await on("one.ipynb");
    await end(R, "  # and kept");
    let1 = await through("one.ipynb");
    now = await here(R);
    ok(let1 === 1 && now.name === "one.ipynb" && !asks().length && /# and kept/.test(await bytes("/Slow/two.ipynb")), "…with somebody signed in: saved in their copy, and nothing is asked", { let1, now, asks: asks(), kept: await bytes("/Slow/two.ipynb") });
    // (a talk of the collection, opened right after something was typed)
    const TALKS = `!document.querySelector("#talkbar").hidden && document.querySelector("#talkname").textContent === "talk.tex" && document.querySelector("#nb").hidden`;
    await end(R, "  # before the talk");
    await list(R, "talk.tex");
    const shows = await quiet(R.until(TALKS, 15000));
    ok(shows && !asks().length && /# before the talk/.test(await bytes("/Slow/one.ipynb")), "…a talk opened right after typing: what was typed is saved first, and nothing is asked", { shows, asks: asks(), kept: await bytes("/Slow/one.ipynb") });
    await as(null);
    await go(R, `${slow}?f=three.ipynb`, TA);
    stay = "confirm"; asked.length = 0;
    await end(R, "  # and not saved");
    await list(R, "talk.tex");
    for (let i = 0; i < 150 && !asks().length; i++) await sleep(100);
    now = await here(R);
    ok(!(await R.ev(TALKS)) && now.name === "three.ipynb" && /# and not saved/.test(now.code) && J(asks()) === J(["confirm"]), "…signed out, where it can't be saved: asked first, and told to stay, it's all there", { now, asks: asks() });
    stay = "beforeunload";
    await shut(R);
    await as(A);
  }

  // (a text too long to be kept as a draft: the browser asks about it, once the page's own question is told yes)
  const LONG = "(() => { const t = document.querySelector('#editor textarea, #editor .mb'); t.focus(); return !!t; })()";
  if (want("agents")) for (const [who, label] of [[B, "the Agents page, another account comes in"], [null, "the Agents page, signed out"]]) {
    asked.length = 0;
    const name = who ? "other.txt" : "out.txt", TA = `[...document.querySelectorAll('#artifacts textarea.code-edit')].find((t) => t.offsetParent !== null)`;
    const ROW = `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.dataset.place === "browser" && r.querySelector('.ft-name')?.textContent === ${J(name)})`;
    await S.ev(`${W}.putFile(${J("/" + name)}, new TextEncoder().encode("as it was")).then(() => true)`);
    const P = await tab("/agents/?ui=next&chat&speed=20", "window.__pageFiles?.w");
    await P.send("Page.bringToFront");
    await P.until(`!!${ROW}`, 20000);
    await P.ev(`(${ROW}.click(), true)`);
    // (Edit pressed until the text can be typed in: one pressed while the file is still opening is lost)
    const edit = async () => { for (let i = 0; i < 40 && !(await P.ev(`!!${TA}`)); i++) { await P.ev(`([...document.querySelectorAll('#artifacts .mode-toggle')].find((x) => !x.hidden && x.offsetParent !== null && x.textContent !== "View")?.click(), true)`); await sleep(500); } };
    await edit();
    const write = (t) => async () => { await P.ev(`(${TA}.focus(), ${TA}.setSelectionRange(1e6, 1e6), true)`); await type(P, t); };
    await staying(label, P, who, { typing: async () => { await P.ev(LONG); await type(P, "x".repeat(600_000)); await sleep(1000); await edit(); await write(", typed here")(); }, text: () => P.ev(`${TA}.value`), more: write(" and more"), kept: () => bytes("/" + name) });
    const says = await P.ev(`[...document.querySelectorAll('#artifacts .saved, #artifacts .pane-bar, #toast')].filter((x) => !x.hidden).map((x) => x.textContent).join(" | ")`);
    ok(says.includes(who ? OTHER : OUT), `${label}: …and the file's own line says so`, says);
    await shut(P);
  }

  const BD = "window.sagebrush.board", boardOf = async (title) => {
    const id = await S.ev(`${W}.create(${J(`/${title}.board.json`)}, { content: ${J({ title, nodes: [{ id: "n", text: "as it was" }], edges: [] })} }).then((e) => e.ref)`);
    return tab(`/board/?doc=local:${id}`, `${BD}?.snapshot?.()?.doc?.title === ${J(title)}`);
  };
  const add = (P, text) => async () => { await P.ev(`(${BD}.editing(true), ${BD}.edit((d) => { d.nodes.push({ id: "n" + d.nodes.length, text: ${J(text)} }); }).then(() => 1))`); };
  const onBoard = (P) => P.ev(`JSON.stringify(${BD}.snapshot().doc.nodes.map((n) => n.text))`);
  if (want("board")) for (const [who, label, name] of [[B, "a board, another account comes in", "Other"], [null, "a board, signed out", "Out"]]) {
    asked.length = 0;
    const P = await boardOf(name);
    stay = "confirm";
    await staying(label, P, who, { typing: add(P, "typed here"), text: () => onBoard(P), more: add(P, "and more"), kept: () => bytes(`/${name}.board.json`) });
    await shut(P);
    stay = "beforeunload";
  }

  // ---- a page asleep while another account was in, and awake once the first one is back: it heard of it only then
  if (want("asleep")) {
    const asleep = async (name, P, { text, more, kept }) => {
      const isTex = name === "the LaTeX editor";
      const before = await kept(), shown = await text();
      asked.length = 0;
      await P.ev("(window.__same = true)");
      await S.send("Page.bringToFront");
      await P.ev("(window.__asleep = true)");
      await as(B);
      await as(A);
      await P.ev("(window.__asleep = false, true)");
      await P.send("Page.bringToFront");
      await quiet(P.until(`${NOTICE} !== ""`, 8000));
      const now = await P.ev(`({ same: window.__same === true, says: ${NOTICE} })`).catch((e) => ({ error: String(e) }));
      const typed = await more().catch((e) => ({ error: String(e) }));
      await sleep(2500);
      const after = await kept(), there = await text().catch(() => null);
      ok(now.same && now.says.includes(OTHER) && !asked.length && (!isTex || inField(typed)) && there?.length > shown.length && !/^none/.test(before) && after === before, `${name}, asleep while another account was in: it says it can't save any more, what is typed is still there, and nothing is saved`, { now, ...(isTex ? { typed } : {}), shown, there, before, after });
      await shut(P);
    };
    const end = (P, TA, t) => async () => { await P.ev(`(${TA}.focus(), ${TA}.setSelectionRange(1e6, 1e6), true)`); await type(P, t); };
    {
      const ref = await S.ev(`${W}.create("/Asleep.ipynb", { content: ${J(nbDoc("print('as it was')"))} }).then((e) => e.ref)`), TA = `document.querySelector(".cell textarea")`;
      const P = await tab(`/?nb=${ref}`, `${TA}?.value.includes("as it was")`);
      await asleep("the notebook page", P, { text: () => P.ev(`${TA}.value`), more: end(P, TA, " and more"), kept: () => bytes("/Asleep.ipynb") });
    }
    {
      const fid = await S.ev(`${W}.putFile("/asleep.tex", new TextEncoder().encode("as it was")).then(() => ${W}.stat("/asleep.tex")).then((e) => e.fid)`), TA = `[...document.querySelectorAll("textarea")].find((t) => t.value.startsWith("as it was"))`;
      const P = await tab(`/?tex=${fid}`, TA);
      await showSource(P, TA);
      await asleep("the LaTeX editor", P, { text: () => P.ev(`${TA}.value`), more: () => typeIn(P, TA, " and more"), kept: () => bytes("/asleep.tex") });
    }
    {
      const P = await space("/Asleep.space.json");
      await asleep("a space", P, { text: async () => ((await P.ev("space3d.unsaved")) ? "moved, not saved" : "as it was"), more: async () => { await nudge(P)(); await P.ev(`(${el("save")}.click(), true)`); }, kept: () => bytes("/Asleep.space.json") });
    }
    {
      const P = await boardOf("Asleep");
      await asleep("a board", P, { text: () => onBoard(P), more: add(P, "and more"), kept: () => bytes("/Asleep.board.json") });
    }
  }

  // ---- loaded signed out, and somebody signed in in another tab after
  const makes = async (P, name) => {
    await P.send("Page.bringToFront");
    await P.ev(`(() => { if (${el("tools")}.hidden) ${el("edit")}.click(); ${el("save")}.click(); const n = ${el("name")}; n.value = ${J(name)}; n.form.requestSubmit(); return true; })()`);
  };
  /** …and what the page itself says came of it: "" once it is saved, else why it isn't. (It says "Saving…" till then, however
   *  long that is on a busy machine: only a save that never ends runs into the end here.) */
  const outcome = async (P) => {
    const word = `(${el("problem")}.textContent || (/^✓ Saved/.test(${el("saved")}.textContent) ? "saved" : ""))`;
    await quiet(P.until(word, 120000));
    const why = await P.ev(word);
    return why === "saved" ? "" : why || `it says nothing but ${await P.ev(`${el("saved")}.textContent`)}`;
  };
  const LOADS = `performance.timeOrigin`, SKETCH = `!!${el("save")} && globalThis.space3d?.space?.nodes.length > 0 && !${el("edit")}.disabled`;
  const there = (path) => quiet((async () => { for (let i = 0; i < 100; i++) { if (!/^none/.test(await bytes(path))) return; await sleep(100); } throw 0; })());
  // (the site doesn't say who is signed in there, as on a bad connection: that page isn't loaded again by itself)
  const SHUT = `!!document.querySelector("#side-files-body .files-locked")`;
  const unanswered = () => tab("/agents/?ui=next&chat&speed=20", SHUT, async (P) => { await P.send("Network.enable", {}); await P.send("Network.setBlockedURLs", { urls: ["*/api/share/me*"] }); });
  const pressRetry = async (P) => { await P.send("Page.bringToFront"); await P.ev(`((document.querySelector("#side-files-body .files-locked button") ?? document.querySelector("#ws-retry")).click(), true)`); };
  const typing = async (P) => {
    await P.send("Page.bringToFront");
    await P.ev(`(() => { const t = [...document.querySelectorAll("textarea, .mb, [contenteditable=true]")].find((x) => x.offsetParent !== null && !x.readOnly); t?.focus(); return !!t; })()`);
    await type(P, " typed on");
  };
  if (want("late")) {
    asked.length = 0;
    const put = (path) => S.ev(`${W}.putFile(${J(path)}, new TextEncoder().encode("as it was")).then(() => ${W}.stat(${J(path)})).then((e) => e.fid)`);
    const nb = await S.ev(`${W}.create("/Late.ipynb", { content: ${J(nbDoc("print('as it was')"))} }).then((e) => e.ref)`), tex = await put("/late.tex"), code = await put("/late.py");
    const bd = await S.ev(`${W}.create("/Late.board.json", { content: ${J({ title: "Late", nodes: [{ id: "n", text: "as it was" }], edges: [] })} }).then((e) => e.ref)`);
    await S.ev(`${W}.create("/Late.space.json", { content: ${J(J(SPACE))} }).then(() => true)`);
    await S.ev(`${W}.putFile("/late.txt", new TextEncoder().encode("as it was")).then(() => true)`);
    // (each page is waited for until words can go in it. A board has no field until a note is opened: a note is added. The
    //  page of a space that isn't there has nothing to type in: what it says is all there is)
    const FIELDS = `[...document.querySelectorAll("textarea, .mb, [contenteditable=true]")]`;
    const field = { ready: `${FIELDS}.some((x) => x.offsetParent !== null && !x.readOnly)`, types: typing, holds: (P) => P.ev(`${FIELDS}.map((x) => x.value ?? x.textContent).join("\\n").split("typed on").length - 1`) };
    const board = { ready: `!!${BD}?.snapshot?.()?.doc`, types: (P) => add(P, "typed on")(), holds: async (P) => JSON.parse(await onBoard(P)).filter((t) => t === "typed on").length };
    const nothing = { ready: `/couldn't load/.test(document.body.innerText) && !globalThis.space3d?.space`, types: async () => {}, holds: null };
    const pages = [["the notebook page", `/?nb=${nb}`, "/Late.ipynb", field], ["the LaTeX editor", `/?tex=${tex}`, "/late.tex", field], ["the code editor", `/?code=${code}`, "/late.py", field], ["a board", `/board/?doc=local:${bd}`, "/Late.board.json", board], ["a space", "/space/?file=%2FLate.space.json", "/Late.space.json", nothing]];
    /** Types in each of them, and how often the words are in each then (null: a page with nothing to type in). */
    const typeAll = async () => { for (const [i, P] of tabs.entries()) await pages[i][3].types(P); };
    const held = () => Promise.all(tabs.map(async (P, i) => (pages[i][3].holds ? pages[i][3].holds(P) : (await P.ev(pages[i][3].ready)) ? null : "something is open there")));
    const before = await Promise.all(pages.map(([, , path]) => bytes(path)));
    await as(null);
    const tabs = [];
    for (const [, url, , { ready }] of pages) tabs.push(await tab(url, ready));
    const agents = await tab("/agents/?ui=next&chat&speed=20", SHUT);
    const retry = await unanswered(), slowRetry = await unanswered();
    const sketch = await tab("/space/", SKETCH), other = await tab("/space/", SKETCH), slow = await tab("/space/", SKETCH);
    const all = [...tabs, agents, retry, slowRetry, sketch, other, slow];
    for (const P of all) await P.ev("(window.__same = true)");
    // (Save tried there already)
    const refused = [];
    for (const P of [sketch, other]) { await makes(P, "Early"); refused.push(await outcome(P)); }
    ok(refused.every((t) => /sign in as that account/.test(t)), "a space loaded signed out: Save says to sign in as that account", refused);
    await as(A);
    await typeAll();
    const typed = await held();
    await sleep(2500);
    const seen = await Promise.all(tabs.map((P) => P.ev(`({ same: window.__same === true, shows: /as it was|Initial/.test(document.body.innerText + [...document.querySelectorAll("textarea")].map((t) => t.value).join(" ")), says: document.body.innerText.slice(0, 300) })`)));

    await agents.send("Page.bringToFront");
    ok(await quiet(agents.until("!window.__same && !!window.__pageFiles?.w && document.querySelector('#ws-error').hidden", 20000)), "the Agents page, loaded signed out: once somebody is signed in it loads again by itself, with the files");
    await pressRetry(retry);
    await retry.until("document.querySelector('#ws-error').hidden && !!window.__pageFiles?.w", 20000);
    ok(await retry.ev("window.__same === true"), "…and with Retry, where the site doesn't answer who it is: the files open in the page as it is");
    // (a sketch's copy saved; the files of two others are still opening as nobody is signed in any more)
    const saves = async (P, name) => { await makes(P, name); const why = await outcome(P); ok(!why && (await there(`/${name}.space.json`)), `a space loaded signed out, once somebody is signed in: a copy is saved (${name})`, why); await sleep(300); return bytes(`/${name}.space.json`); };
    /** (what is done in it now, where it stayed) */
    const lets = async (P) => { const went = await quiet(P.until("window.__same !== true", 10000)); if (!went) { await P.send("Page.bringToFront"); await nudge(P)(); await P.ev(`(${el("save")}.click(), true)`); await sleep(2000); } return went; };
    const one = await saves(sketch, "One");
    await hold();
    await makes(slow, "Slow");
    await pressRetry(slowRetry);
    await sleep(1500);
    let loads = 0;
    D.handlers.add((m) => { if (m.sessionId === slowRetry.sessionId && m.method === "Page.frameNavigated" && !m.params.frame.parentId) loads++; });
    await as(null);
    await free();
    const went = await lets(sketch), wentRetry = await quiet(retry.until("window.__same !== true", 10000));
    ok(wentRetry, "the Agents page after Retry: signed out again, it lets go of the files too");
    await quiet(slowRetry.until("window.__same !== true && " + SHUT, 10000));
    await sleep(3000);
    ok(loads === 1 && !asked.some((d) => d.P === slowRetry), "the Agents page whose files were still opening as their account was signed out: it loads again once, and asks nothing", { loads, asked: asked.map((d) => [d.type, d.says]) });
    const slowSays = { says: await outcome(slow), same: await slow.ev("window.__same === true") };
    ok(slowSays.same && /sign in as that account/.test(slowSays.says), "a space whose files were still opening then: Save says to sign in as that account", slowSays);
    const last = await Promise.all(tabs.map((P) => P.ev("window.__same === true")));
    const kept = await held();
    await typeAll();
    const typedAgain = await held();
    await sleep(1500);
    await as(A);
    await sleep(500);
    const after = await Promise.all(pages.map(([, , path]) => bytes(path)));
    pages.forEach(([name, , , { holds }], i) => ok(!holds ? typed[i] === null && kept[i] === null && typedAgain[i] === null : typed[i] === 1 && kept[i] === 1 && typedAgain[i] === 2, holds ? `${name}, loaded signed out: what is typed there is in it, and still is once somebody has signed in and out` : `${name}, loaded signed out: there is nothing to type in`, { typed: typed[i], kept: kept[i], typedAgain: typedAgain[i] }));
    pages.forEach(([name], i) => ok(seen[i].same && !seen[i].shows && last[i] && after[i] === before[i], `${name}, loaded signed out: it stays as it is, without the files, and what is typed there never goes in them`, { seen: seen[i], last: last[i], before: before[i], after: after[i] }));
    ok(went && (await bytes("/One.space.json")) === one, "a space loaded signed out, with a copy saved since: signed out again, it lets go of the files as any other page does", { went });
    const none = await bytes("/Slow.space.json");
    await makes(slow, "Slow");
    const again = await outcome(slow);
    ok(/^none/.test(none) && !again && (await there("/Slow.space.json")), "…and the one that was still opening: nothing of it was saved, and it is once that account is in again", { none, again });
    const two = await saves(other, "Two");
    await as(B);
    const wentTwo = await lets(other);
    await as(A);
    ok(wentTwo && (await bytes("/Two.space.json")) === two, "…and another account in: it lets go of the files too", { wentTwo });
    for (const P of all) await shut(P);
  }

  // ---- typed while another account was in, or nobody, and this browser's own account in after: whose words are they
  if (want("before")) {
    const link = await shareOf("Turns", ["ch6", "ch7"]);
    const TA = `document.querySelector("#nb .cell textarea")`, STATUS = `document.querySelector("#status").textContent`;
    const end = async (P, t) => { await P.send("Page.bringToFront"); await P.ev(`(${TA}.focus(), ${TA}.setSelectionRange(1e6, 1e6), true)`); await type(P, t); };
    for (const [who, n, label] of [[B, "ch6", "another account"], [null, "ch7", "nobody"]]) {
      await as(who);
      const P = await tab(`${link}?f=${n}.ipynb`, TA), Q = await tab("/space/", SKETCH);
      // (B's words in the pages that don't open the files later: nothing of them is that account's, loaded again either)
      const R = who && (await unanswered()), rest = [];
      // (each once it has what is typed in: a field to write in, the board's own document)
      if (who) for (const [url, ready] of [["/", `[...document.querySelectorAll("textarea, .mb, [contenteditable=true]")].some((x) => x.offsetParent !== null && !x.readOnly)`], ["/board/", "window.sagebrush?.board?.snapshot?.()?.doc"]]) rest.push(await tab(url, ready));
      if (who) { await typing(rest[0]); await add(rest[1], "typed on")(); await sleep(1500); }
      await end(P, "  # the first words");
      await P.until(`/couldn't be saved/.test(${STATUS})`, 15000);
      await Q.send("Page.bringToFront");
      await nudge(Q)();
      const moved = await place(Q);
      await as(A);
      await end(P, " and the next");
      await sleep(3000);
      const all = await S.ev(`${W}.list("/Turns").then((es) => es.map((e) => e.path).filter((p) => p.includes(${J(n)})), () => [])`), text = await Promise.all(all.map(bytes)), says = await P.ev(STATUS);
      await makes(Q, n);
      const why = await outcome(Q), made = who ? !/^none/.test(await bytes(`/${n}.space.json`)) : !why && (await there(`/${n}.space.json`));
      if (who) {
        ok(!text.length && says.includes(OTHER) && /first words and the next/.test(await P.ev(`${TA}.value`)), `a shared collection typed in while ${label} was signed in, then this browser's own account: nothing of it is saved to that one's files, it says why, and the text is still there to copy`, { all, text, says });
        await pressRetry(R);
        const line = "document.querySelector('#ws-error-text').textContent";
        await quiet(R.until(`${line}.includes(${J(OTHER)})`, 10000));
        ok((await R.ev(line)).includes(OTHER) && !(await R.ev("!!window.__pageFiles?.w")), "the Agents page loaded while another account was signed in, then this browser's own account: Retry says why it can't open the files", await R.ev(line));
        stay = "";
        for (const T of rest) { await T.send("Page.bringToFront"); await go(T, await T.ev("location.pathname"), "document.querySelector('.sbacct-btn')"); }
        stay = "beforeunload";
        await sleep(2500);
        const shown = await Promise.all(rest.map((T) => T.ev(`/typed on/.test(document.body.innerText + [...document.querySelectorAll("textarea")].map((t) => t.value).join(" "))`)));
        const everything = await S.ev(`(async () => { const l = [], walk = async (d) => { for (const e of await ${W}.list(d)) e.kind === "folder" ? await walk(e.path) : l.push(e.path); }; await walk("/"); return l; })()`), its = [];
        for (const f of everything) if (/typed on/.test(await bytes(f))) its.push(f);
        ok(everything.length > 0 && !its.length && !shown.some(Boolean), "the notebook page and a board typed in meanwhile, loaded again: nothing of it is in that account's files, or shown", { its, shown, everything });
        for (const T of [R, ...rest]) await shut(T);
        await end(P, " and more");
        await sleep(2500);
        ok(!(await S.ev(`${W}.list("/Turns").then((es) => es.length, () => 0)`)), "…nor at the next change");
        ok(!made && why.includes(OTHER) && (await place(Q)) === moved, `a space changed while ${label} was signed in, then this browser's own account: Save says why it can't, and the change is still there`, { made, why });
      } else {
        ok(text.some((t) => /first words and the next/.test(t)), `a shared collection typed in while ${label} was signed in, then this browser's own account: all of it is saved`, { all, text, says });
        ok(made, `a space changed while ${label} was signed in, then this browser's own account: it is saved`, { why });
      }
      await shut(P); await shut(Q);
    }
  }

  // ---- the same person, out and in again: what was typed is all there
  if (want("again")) {
    asked.length = 0;
    const ref = await S.ev(`${W}.create("/Again.ipynb", { content: ${J(nbDoc("print('as it was')"))} }).then((e) => e.ref)`), TA = `document.querySelector(".cell textarea")`;
    const P = await tab(`/?nb=${ref}`, `${TA}?.value.includes("as it was")`);
    await P.send("Page.bringToFront");
    await P.ev(`(window.__same = true, ${TA}.focus(), ${TA}.setSelectionRange(1e6, 1e6), true)`);
    await S.ev(`fetch("/auth/logout", { method: "POST" }).then((r) => r.status)`);
    await type(P, "  # the last words");
    await go(S, "/", "document.querySelector('#acctslot')?.childElementCount");
    await quiet(P.until("!window.__same", 15000));
    const out = await P.ev(`({ same: !!window.__same, code: ${TA}?.value ?? "" })`);
    was = null;
    await as(A);
    ok(!out.same && !/as it was/.test(out.code) && !asked.length && /the last words/.test(await bytes("/Again.ipynb")), "signed out in another tab right after typing: the page saves it, then loads again without the files, and asks nothing", { out, asked: asked.map((d) => d.says), kept: await bytes("/Again.ipynb") });
    await go(P, `/?nb=${ref}`, TA);
    ok(await quiet(P.until(`/the last words/.test(${TA}?.value)`, 15000)), "…and the same person in again has it all, and goes on");
    await P.ev(`(${TA}.focus(), ${TA}.setSelectionRange(1e6, 1e6), true)`);
    await type(P, " and new ones");
    await sleep(2500);
    ok(/the last words and new ones/.test(await bytes("/Again.ipynb")), "…with what they type next saved as before");
    // (the other editors of the notebook page and the board, each written a moment after the last key)
    const put = (path) => S.ev(`${W}.putFile(${J(path)}, new TextEncoder().encode("as it was")).then(() => ${W}.stat(${J(path)})).then((e) => e.fid)`);
    const IN = `[...document.querySelectorAll("textarea")].find((t) => t.value.startsWith("as it was"))`;
    const words = (P) => async () => { await P.ev(`(${IN}.focus(), ${IN}.setSelectionRange(1e6, 1e6), true)`); await type(P, ", the last words"); };
    for (const [name, path, open, write] of [
      ["a LaTeX file", "/again.tex", async () => { const P = await tab(`/?tex=${await put("/again.tex")}`, IN); await showSource(P, IN); return P; }, (P) => () => typeIn(P, IN, ", the last words")],
      ["a code file", "/again.py", async () => { const P = await tab(`/?code=${await put("/again.py")}`, `document.querySelector("button")`); for (let i = 0; i < 40 && !(await P.ev(`!!${IN} && ${IN}.offsetParent !== null`)); i++) { await P.ev(`(document.querySelector(".code-toggle:not([hidden])")?.click(), true)`); await sleep(500); } return P; }, words],
      ["a board", "/Again.board.json", () => boardOf("Again"), (P) => add(P, "the last words")],
    ]) {
      asked.length = 0;
      const P = await open();
      await P.send("Page.bringToFront");
      await sleep(1000);
      await P.ev("(window.__same = true)");
      const typed = await write(P)();
      // (at once: as the other tab's page says it, once it has read that nobody is signed in)
      await S.ev(`(localStorage.setItem("sagebrush-signed-in", ""), true)`);
      await quiet(P.until("!window.__same", 15000));
      const out = await P.ev("!window.__same");
      await as(A);
      await sleep(1000);
      const kept = await bytes(path);
      ok(out && !asked.length && (name !== "a LaTeX file" || inField(typed)) && /the last words/.test(kept), `${name}, signed out in another tab right after typing: saved first, nothing asked, and all there once the same person is in again`, { out, ...(typed ? { typed } : {}), asked: asked.map((d) => d.says), kept });
      await shut(P);
    }
  }
} catch (e) {
  failures++;
  console.log("FAIL", e?.stack ?? e);
} finally {
  await D.close?.().catch?.(() => {});
  await dev.close();
}
console.log(failures ? `${failures} of ${count} failed` : `all ${count} passed`);
process.exit(failures ? 1 : 0);
