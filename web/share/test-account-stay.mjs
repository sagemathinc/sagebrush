// ci: web-sync.2 order=56 chrome
// A page left open while who is signed in changes in another tab, through the real pages (the notebook page with its LaTeX
// editor, a space, a shared collection, the Agents page, a board) in headless Chromium, with the share API in Miniflare (web/share/serve-dev.mjs):
//   - with nothing unsaved it loads again, without the files of the account that left;
//   - with something unsaved the browser asks; told to stay, the page keeps its text, says why it can't save, and saves
//     nothing any more, also once that account is back;
//   - a page asleep all the while another account was in stays as it is, says so, and saves nothing any more;
//   - the same person signed out and in again has all they typed.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && node web/share/test-account-stay.mjs [notebook] [space] [shared] [agents] [agents-space] [board] [asleep] [again]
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
const D = await device({ args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
// (every question of a page or the browser, by its tab: one of the kind `stay` is told to stay, any other one yes)
const asked = [];
let stay = "beforeunload";
const tab = async (path, ready = "true") => {
  const P = await D.tab();
  D.handlers.add((m) => {
    if (m.sessionId !== P.sessionId || m.method !== "Page.javascriptDialogOpening") return;
    asked.push({ P, type: m.params.type, says: m.params.message });
    void P.send("Page.handleJavaScriptDialog", { accept: m.params.type !== stay }).catch(() => {});
  });
  await P.send("Page.enable", {});
  // (told nothing by another tab while it is asleep)
  await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `addEventListener("storage", (e) => { if (window.__asleep) e.stopImmediatePropagation(); }, true);` });
  await go(P, path, ready);
  return P;
};
const go = async (P, path, ready = "true") => {
  await P.send("Page.navigate", { url: new URL(path, dev.site).href });
  await P.until(`location.origin === ${J(new URL(dev.site).origin)} && document.readyState === "complete" && !!(${ready})`, 40000).catch(async (e) => {
    throw new Error(`${path}: ${e.message}: ${await P.ev(`document.visibilityState + " " + document.body.innerText.slice(0, 600)`).catch(String)}`);
  });
};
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
  await S.ev(`fetch("/auth/logout", { method: "POST" }).then((r) => r.status)`);
  if (who) await S.ev(`fetch("/auth/dev", { method: "POST", headers: { "content-type": "application/json" }, body: ${J(J({ token: "dev-token", account_id: who }))} }).then((r) => r.status)`);
  const before = await signedIn();
  await go(S, "/", "document.querySelector('#acctslot')?.childElementCount");
  await S.until(who ? `(localStorage.getItem("sagebrush-signed-in") ?? "") !== "" && (${J(was === who)} || localStorage.getItem("sagebrush-signed-in") !== ${J(before)})` : `(localStorage.getItem("sagebrush-signed-in") ?? "") === ""`, 20000);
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
const shut = async (P) => { const was = stay; stay = ""; await P.send("Page.close").catch(() => {}); stay = was; };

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
  // (an object moved a step by the arrow key, on the space page or in a frame beside a chat)
  const nudge = (P, win = "window") => async () => {
    await P.ev(`(() => { const w = ${win}, c = (id) => w.document.querySelector('[data-c="' + id + '"]'); w.focus(); if (c("tools").hidden) c("edit").click(); const s = c("pick"); s.value = "n0"; s.dispatchEvent(new w.Event("change")); w.document.activeElement?.blur(); return true; })()`);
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

  if (want("shared")) {
    const link = await S.ev(`(async () => {
      const b = new TextEncoder().encode(${J(J(nbDoc("print('the book')")))}), sha256 = [...new Uint8Array(await crypto.subtle.digest("SHA-256", b))].map((x) => x.toString(16).padStart(2, "0")).join("");
      await fetch("/api/share/blob/" + sha256, { method: "PUT", body: b });
      const attempt = [...crypto.getRandomValues(new Uint8Array(16))].map((x) => x.toString(16).padStart(2, "0")).join("");
      const r = await fetch("/api/share/first-upload", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: "Book", license: "MIT", files: ["ch1", "ch2", "ch3", "ch4", "ch5"].map((n) => ({ path: n + ".ipynb", sha256, size: b.length })), attempt }) });
      return new URL((await r.json()).url, location.href).pathname; })()`);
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
      await go(P, `${link}?f=ch5.ipynb`, TA);
      ok(await quiet(P.until(`/# out and in/.test(${TA}?.value)`, 10000)), "…and there after the page is loaded again", await P.ev(`${TA}.value`));
      await P.send("Page.close").catch(() => {});
    }
  }

  const besideChat = async (name) => {
    const ROW = `[...document.querySelectorAll('#side-files-body .ft-row')].find((r) => r.dataset.place === "browser" && r.querySelector('.ft-name')?.textContent === ${J(name)})`;
    const P = await tab("/agents/?ui=next&chat&speed=20", "window.__pageFiles?.w");
    await P.send("Page.bringToFront");
    await P.until(`!!${ROW}`, 20000);
    await P.ev(`(${ROW}.click(), true)`);
    return P;
  };

  // (a text too long to be kept as a draft: the browser asks about it, once the page's own question is told yes)
  const LONG = "(() => { const t = document.querySelector('#editor textarea, #editor .mb'); t.focus(); return !!t; })()";
  if (want("agents")) for (const [who, label] of [[B, "the Agents page, another account comes in"], [null, "the Agents page, signed out"]]) {
    asked.length = 0;
    const name = who ? "other.txt" : "out.txt", TA = `[...document.querySelectorAll('#artifacts textarea.code-edit')].find((t) => t.offsetParent !== null)`;
    await S.ev(`${W}.putFile(${J("/" + name)}, new TextEncoder().encode("as it was")).then(() => true)`);
    const P = await besideChat(name);
    const edit = async () => {
      const button = `[...document.querySelectorAll('#artifacts .mode-toggle')].find((x) => x.offsetParent && /Edit/.test(x.textContent))`;
      await P.until(`!!${TA} || !!${button}`, 20000);
      await P.ev(`(${button}?.click(), true)`);
      await P.until(`!!${TA}`, 20000);
    };
    await edit();
    const write = (t) => async () => { await P.ev(`(${TA}.focus(), ${TA}.setSelectionRange(1e6, 1e6), true)`); await type(P, t); };
    await staying(label, P, who, { typing: async () => { await P.ev(LONG); await type(P, "x".repeat(600_000)); await sleep(1000); await edit(); await write(", typed here")(); }, text: () => P.ev(`${TA}.value`), more: write(" and more"), kept: () => bytes("/" + name) });
    const says = await P.ev(`[...document.querySelectorAll('#artifacts .saved, #artifacts .pane-bar, #toast')].filter((x) => !x.hidden).map((x) => x.textContent).join(" | ")`);
    ok(says.includes(who ? OTHER : OUT), `${label}: …and the file's own line says so`, says);
    await shut(P);
  }

  if (want("agents-space")) for (const leave of [true, false]) {
    const name = leave ? "Leave.space.json" : "Stay.space.json";
    await S.ev(`${W}.create(${J("/" + name)}, { content: ${J(J(SPACE))} }).then(() => true)`);
    const P = await besideChat(name);
    await P.ev("(window.__same = true)");
    const frame = "document.querySelector('#artifacts .space-frame')?.contentWindow", view = `${frame}?.space3d`;
    await P.until(`${view}?.space?.nodes.length === 2`, 30000);
    await nudge(P, frame)();
    await P.until(`${view}?.unsaved`, 5000);
    const x = await P.ev(`${view}.objects[0].position.x`);
    asked.length = 0;
    stay = leave ? "" : "beforeunload";
    await as(null);
    const done = await quiet(P.until(leave ? "!window.__same && document.readyState === 'complete'" : `${NOTICE}.includes(${J(OUT)})`, 15000));
    const dialogs = asked.filter((d) => d.P === P).map((d) => d.type);
    const kept = !leave && await P.ev(`!!window.__same && ${view}?.unsaved && ${view}.objects[0].position.x === ${x}`);
    ok(done && dialogs.length === 1 && (leave || kept), "a space beside the chat, signed out in another tab: asked once, " + (leave ? "Leave reloads" : "Stay keeps the edit"), { dialogs, done, kept });
    await shut(P);
    stay = "beforeunload";
    await as(A);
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
      await quiet(more());
      await sleep(2500);
      const after = await kept(), there = await text().catch(() => null);
      ok(now.same && now.says.includes(OTHER) && !asked.length && there?.length > shown.length && !/^none/.test(before) && after === before, `${name}, asleep while another account was in: it says it can't save any more, what is typed is still there, and nothing is saved`, { now, shown, there, before, after });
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
      await asleep("the LaTeX editor", P, { text: () => P.ev(`${TA}.value`), more: end(P, TA, " and more"), kept: () => bytes("/asleep.tex") });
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
      ["a LaTeX file", "/again.tex", async () => tab(`/?tex=${await put("/again.tex")}`, IN), words],
      ["a code file", "/again.py", async () => { const P = await tab(`/?code=${await put("/again.py")}`, `document.querySelector("button")`); for (let i = 0; i < 40 && !(await P.ev(`!!${IN} && ${IN}.offsetParent !== null`)); i++) { await P.ev(`(document.querySelector(".code-toggle:not([hidden])")?.click(), true)`); await sleep(500); } return P; }, words],
      ["a board", "/Again.board.json", () => boardOf("Again"), (P) => add(P, "the last words")],
    ]) {
      asked.length = 0;
      const P = await open();
      await P.send("Page.bringToFront");
      await sleep(1000);
      await P.ev("(window.__same = true)");
      await write(P)();
      // (at once: as the other tab's page says it, once it has read that nobody is signed in)
      await S.ev(`(localStorage.setItem("sagebrush-signed-in", ""), true)`);
      await quiet(P.until("!window.__same", 15000));
      const out = await P.ev("!window.__same");
      await as(A);
      await sleep(1000);
      const kept = await bytes(path);
      ok(out && !asked.length && /the last words/.test(kept), `${name}, signed out in another tab right after typing: saved first, nothing asked, and all there once the same person is in again`, { out, asked: asked.map((d) => d.says), kept });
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
