// ci: web-runner order=491 runner=bun chrome
// Text typed in a file of this browser's that comes back, on the less even roads: the file renamed under the typing and
// another made with its name, a text that's asked about, a store that is full and has room again, a byte-order mark, line ends mixed by another program,
// a page on plain http, a notebook's cell undone or made Markdown while its save is on its way, an earlier text dropped or
// typed on from. In headless Chrome on the built pages, and the keeper itself with stores of its own.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/page/test-typed-back-more.mjs
// (ONLY=name,along,gone,asked,again,random,full,bom,ends,plain,cells,drop,away,old,units: some of them)
import { check } from "../../host/test/kit.mjs";
import { sleep, J, B, origin, plainOrigin, W, KEPT, seen, row, FIELD, TEXT, EDIT, PANE, A, read, write, kept, until, open, typeIn2, HOW, go, end } from "./typed-back-kit.mjs";
import { backIn, keepCells } from "./cells-kept.ts";

const { ok, done } = check("typed-back-more"), only = process.env.ONLY?.split(","), on = (id) => !only || only.includes(id);
let n = 0;
const make = async (ext, text = "first") => { const f = `/m${++n}${ext}`; await write(f, text); await A.until(`!!${row(f)}`, 15_000); return f; };
const raw = (f) => A.ev(`${W}.read(${J(f)}).then((r) => [...r.content], () => null)`), bytes = (t) => [...new TextEncoder().encode(t)];
const close = async (...l) => { for (const P of l) await P.send("Page.close").catch(() => {}); };
const edit = async (P, page) => {
  await P.send("Page.bringToFront");
  if (!(await P.ev(`!!(${FIELD(page)})`))) { await P.until(`!!(${EDIT(page)})`, 15_000); await P.ev(`(${EDIT(page)}.click(), 1)`); }
  await P.until(`!!(${FIELD(page)})`, 15_000);
};
/** all of the text there replaced by `t` (or, `more`, `t` typed at its end) */
const type = async (P, page, t, more = false) => {
  await P.send("Page.bringToFront");
  await P.ev(`(() => { const e = ${FIELD(page)}; e.focus(); if (e.setSelectionRange) e.setSelectionRange(${more} ? e.value.length : 0, e.value.length); else { const w = document.createTreeWalker(e, 4), l = []; while (w.nextNode()) l.push(w.currentNode); const s = getSelection(), z = l.at(-1); s.setBaseAndExtent(${more} ? z : l[0], ${more} ? z.length : 0, z, z.length); } return 1; })()`); // (in the letters, as a key or a click leaves it)
  if (t) await P.send("Input.insertText", { text: t });
};
const bar = (P, page) => P.ev(page ? `document.querySelector(".code-page .code-bar:not([hidden])")?.innerText ?? ""` : `document.querySelector("#artifacts").innerText`);
/** no write of a file gets through in this page, or they do again */
const refuse = (P, page, no) => P.ev(page
  ? `(() => { const w = window.__sbTestWs; window.__write ??= w.write.bind(w); w.write = ${no} ? async () => { throw new Error("disk full"); } : window.__write; return true; })()`
  : `(() => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser"); window.__write ??= l.writeIfUnchanged; window.__make ??= l.create; l.writeIfUnchanged = ${no} ? async () => { throw new Error("disk full"); } : window.__write; l.create = ${no} ? async () => { throw new Error("disk full"); } : window.__make; return true; })()`);
const inTab = (P, f) => P.ev(`Object.keys(sessionStorage).filter((k) => k.includes(${J(f)})).length`);

try {
  // ---- the file renamed elsewhere as something is being typed in it, and another made with its name and text: what's typed goes to its file
  if (on("name")) for (const ext of [".txt", ".md"]) for (const how of ["composed", "typed"]) for (const again of [true, false]) {
    const f = await make(ext, "abc"), to = f.replace("/m", "/moved"), P = await B.tab();
    await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000); await edit(P, false);
    const rename = async () => { await A.ev(`${W}.rename(${J(f)}, ${J(to)}).then(() => 1)`); if (again) await write(f, "abc"); };
    if (how === "composed") {
      await type(P, false, "");
      await P.send("Input.imeSetComposition", { text: "mine", selectionStart: 4, selectionEnd: 4 });
      await rename(); await sleep(900);
      await P.send("Input.insertText", { text: "mine" });
    } else { await type(P, false, "mine"); await rename(); }
    const its = await until(async () => (await read(to)).trim() === "mine");
    await sleep(900);
    const said = await seen(P, `/Saved in ${to.slice(1)}: ${f.slice(1)} was (moved${again ? "|changed elsewhere too" : ""})/.test(document.querySelector("#artifacts").innerText)`, 3000);
    await type(P, false, " too", true);
    const on = await until(async () => /^mine\s?too$/.test((await read(to)).trim())), other = await read(f), gone = await until(async () => !(await kept(f)).length);
    ok(its && said && on && (again ? other === "abc" : /^ERR/.test(other)) && gone, `a ${ext} beside a chat, renamed in another tab as something is ${how} in it${again ? ", and another made with its name and text" : ""}: what's typed is saved in the renamed file, and said so${again ? ", the other as it was" : ""}`, { its, said, on, to: await read(to), other, kept: await kept(f), bar: (await bar(P, false)).slice(0, 200) });
    await close(P);
  }
  // (…its own file deleted: what's typed is in a copy beside the one that has its name now, which stays as it is)
  if (on("name")) {
    const f = await make(".txt", "abc"), copy = f.replace(".", " (copy)."), P = await B.tab();
    await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000); await edit(P, false);
    await type(P, false, "mine");
    await A.ev(`${W}.remove(${J(f)}).then(() => 1)`); await write(f, "abc");
    const its = await until(async () => (await read(copy)) === "mine");
    const said = await seen(P, `document.querySelector("#artifacts").innerText.includes(${J(`Saved in ${copy.slice(1)}: `)})`);
    await type(P, false, " too", true);
    const on = await until(async () => (await read(copy)) === "mine too"), gone = await until(async () => !(await kept(f)).length);
    ok(its && said && on && gone && (await read(f)) === "abc", "a .txt beside a chat, deleted elsewhere and another made with its name and text: what's typed is in a copy beside that one at once, and typing on goes there", { its, said, on, gone, now: await read(f), copy: await read(copy), bar: (await bar(P, false)).slice(0, 300) });
    await close(P);
  }

  // ---- renamed, or moved to a folder, in another tab while the person is in it, all they typed saved: the view stays, and the next keys go to the file where it is now
  if (on("along")) for (const ext of [".txt", ".py", ".md"]) for (const how of ["renamed", "moved"]) for (const again of [true, false]) {
    const f = await make(ext, "abc"), to = how === "renamed" ? f.replace("/m", "/along") : f.replace("/m", "/a folder/m"), P = await B.tab();
    if (how === "moved") await A.ev(`${W}.mkdir("/a folder").then(() => 1, () => 1)`);
    await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000); await edit(P, false);
    await type(P, false, "mine");
    const saved = await until(async () => (await read(f)).trim() === "mine");
    await P.ev(`(window.field = ${FIELD(false)}, 1)`);
    await A.ev(`${W}.rename(${J(f)}, ${J(to)}).then(() => 1)`); if (again) await write(f, "abc");
    await sleep(1200);
    // (to whatever has the keyboard: nothing is clicked again)
    const stays = await P.ev(`window.field.isConnected && window.field.contains(document.activeElement)`);
    for (const k of " too") { await P.send("Input.insertText", { text: k }); await sleep(60); }
    const its = await until(async () => /^mine\s?too$/.test((await read(to)).trim())), other = await read(f);
    const head = (c) => `[...document.querySelectorAll("#artifacts ${c}")].find((x) => x.offsetParent)?.textContent`; // (the view shown: others wait behind it)
    const tab = await seen(P, `${head(".place-name")} === ${J(to.split("/").pop())} && ${head(".place-where")}.includes(${J(how === "moved" ? "/a folder" : " · /")})`);
    const only = !(await A.ev(`${W}.list("/", { recursive: true }).then((l) => l.map((e) => e.path))`)).some((x) => /\(copy/.test(x) && x.includes(f.slice(1, -ext.length)));
    ok(saved && stays && its && tab && only && (again ? other === "abc" : /^ERR/.test(other)), `a ${ext} beside a chat, ${how} in another tab, all typed in it saved${again ? ", and another made with its name" : ""}: the keyboard stays in it, the next keys go to the ${how} file, its tab goes along`, { saved, stays, its, tab, only, other, now: await read(to), bar: (await bar(P, false)).slice(0, 200) });
    await close(P);
  }

  // ---- what is typed went on elsewhere (in a copy; in the file under another name), and that is gone too: the file that has the first path is never written
  if (on("gone")) for (const how of ["copy", "copy renamed", "copy, the first file too", "copy, page loaded again", "file moved"]) {
    const f = await make(".txt", "total = 1"), copy = f.replace(".", " (copy)."), P = await B.tab(), first = how.includes("first") ? null : "total = 3";
    let at = how === "file moved" ? f.replace("/m", "/moved") : copy;
    const last = how === "file moved" ? at.replace(".", " (copy).") : copy; // (its tab went along: a copy is beside the file as it's called now)
    await open(P, f, false); await P.until(`/total = 1/.test(${TEXT(false)})`, 15_000); await edit(P, false);
    await type(P, false, "total = 2");
    if (how === "file moved") await A.ev(`${W}.rename(${J(f)}, ${J(at)}).then(() => 1)`);
    await write(f, "total = 3");
    const went = await until(async () => (await read(at)) === "total = 2") && await seen(P, `document.querySelector("#artifacts").innerText.includes(${J(`Saved in ${at.slice(1)}: `)})`);
    if (how === "copy renamed") { const to = f.replace("/m", "/kept"); await A.ev(`${W}.rename(${J(at)}, ${J(to)}).then(() => 1)`); at = to; await seen(P, `document.querySelector("#artifacts").innerText.includes(${J(`Saved in ${at.slice(1)}: `)})`); }
    const again = how.includes("again");
    if (again) { await refuse(P, false, true); await type(P, false, "4", true); await until(async () => (await kept(f)).length); }
    if (first === null) await A.ev(`${W}.remove(${J(f)}).then(() => 1)`);
    await A.ev(`${W}.remove(${J(at)}).then(() => 1)`);
    if (again) { await P.send("Page.reload"); await open(P, f, false); await sleep(1500); }
    const said = again ? /total = 24/.test(await P.ev(TEXT(false))) || (await kept(f)).length > 0 : await seen(P, `/deleted or moved/.test(document.querySelector("#artifacts").innerText)`);
    if (!again) { await P.send("Input.dispatchKeyEvent", { type: "keyDown", key: "End", code: "End", windowsVirtualKeyCode: 35 }); await P.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 }); await P.send("Input.insertText", { text: "4" }); }
    const on = again || await until(async () => (await read(last)) === "total = 4"), now = await read(f);
    ok(went && said && on && (first === null ? /^ERR/.test(now) : now === first), `typed in a .txt beside a chat, which went on in ${how === "file moved" ? "the file under its new name" : "a copy"}, and that deleted (${how}): what's typed is kept, and the file at the first path is as it was`, { went, said, on, now, copy: await read(last), kept: await kept(f), bar: (await bar(P, false)).slice(0, 300) });
    await close(P);
  }

  // ---- a text the person is asked about is asked about till they answer: also in the page after, and with the file as it was before
  if (on("asked")) {
    const press = (P, re) => P.ev(`(([...document.querySelectorAll("button")].find((b) => b.getClientRects().length && ${re}.test(b.textContent)))?.click(), 1)`);
    const f = await make(".txt", "abc"), P = await B.tab();
    await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000); await edit(P, false);
    await refuse(P, false, true); await type(P, false, "mine"); await until(async () => (await kept(f))[0] === "mine");
    await A.ev(`${W}.remove(${J(f)}).then(() => 1)`);
    const went = await seen(P, `/was deleted or moved/.test(document.querySelector("#artifacts").innerText)`);
    await write(f, "abc"); await refuse(P, false, false); await sleep(700);
    await press(P, "/^Save as new/");
    const asks = await seen(P, `/changed elsewhere/.test(document.querySelector("#artifacts").innerText)`);
    await sleep(900);
    await HOW["a reload"](P); await open(P, f, false);
    const still = await seen(P, `/changed elsewhere/.test(document.querySelector("#artifacts").innerText)`);
    await sleep(2000);
    const before = await read(f); await press(P, "/^Keep mine/");
    const mine = await until(async () => (await read(f)) === "mine", 6000);
    ok(went && asks && still && before === "abc" && mine, "a .txt beside a chat, deleted and another made with its name and text, and Save as new asking about that one: the page loaded again asks still, that one as it is till Keep mine", { went, asks, still, before, now: await read(f), bar: (await bar(P, false)).slice(0, 300) });
    await close(P);
  }
  if (on("asked")) for (const page of [true, false]) {
    const f = await make(".py", "abc"), P = await B.tab();
    await open(P, f, page); await P.until(`/abc/.test(${TEXT(page)})`, 15_000); await edit(P, page);
    await refuse(P, page, true); await type(P, page, "mine"); await until(async () => (await kept(f))[0] === "mine");
    await write(f, "theirs");
    const asks = await until(async () => /changed elsewhere/.test(await bar(P, page)));
    await write(f, "abc"); await sleep(900); await close(P);
    const Q = await B.tab(); await open(Q, f, page);
    const still = await until(async () => /changed elsewhere/.test(await bar(Q, page)));
    await sleep(2000);
    ok(asks && still && (await read(f)) === "abc" && J(await kept(f)) === J(["mine"]), `${page ? "on its own page" : "a .py beside a chat"}: a text asked about, and the file made what it was before by another: asked still when it's opened again, nothing written`, { asks, still, file: await read(f), kept: await kept(f), bar: (await bar(Q, page)).slice(0, 200) });
    await close(Q);
  }

  // (deleted elsewhere before it's saved, the page loaded again, and then a file of that name made again)
  if (on("again")) for (const ext of [".txt", ".py", ".md"]) {
    const f = await make(ext, "abc"), P = await B.tab(), says = (re) => seen(P, `${re}.test(document.querySelector("#artifacts").innerText)`);
    await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000); await edit(P, false);
    await refuse(P, false, true); await type(P, false, "mine"); await until(async () => (await kept(f))[0] === "mine");
    await A.ev(`${W}.remove(${J(f)}).then(() => 1)`);
    const went = await says("/was deleted or moved/");
    await HOW["a reload"](P); const still = await says("/was deleted or moved/");
    await write(f, "theirs"); await sleep(1500);
    const asks = await says("/was deleted or moved|changed elsewhere/"), there = /mine/.test(await P.ev(TEXT(false))), k = await kept(f), file = await read(f);
    await HOW["a reload"](P);
    const later = await says("/was deleted or moved|changed elsewhere/") && /mine/.test(await P.ev(TEXT(false)));
    ok(went && still && asks && there && J(k) === J(["mine"]) && file === "theirs" && later, `a ${ext} beside a chat, deleted elsewhere before it's saved, the page loaded again, and a file of that name made again: asked still, the words there and kept, that file as it is; and after one more reload`, { went, still, asks, there, k, file, later, bar: (await bar(P, false)).slice(0, 300) });
    await close(P);
  }
  // (…with nothing typed: the file is shown once it's there)
  if (on("again")) {
    const f = await make(".txt", "abc"), P = await B.tab();
    await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000);
    await A.ev(`${W}.remove(${J(f)}).then(() => 1)`); await HOW["a reload"](P); await P.until(`(${PANE})?.textContent.includes(${J(f.slice(1))})`, 15_000); await sleep(1000);
    const none = !/abc|theirs/.test(await P.ev(TEXT(false)));
    await write(f, "theirs");
    ok(none && await seen(P, `/theirs/.test(${TEXT(false)})`), "a .txt beside a chat that isn't there as the page is loaded: shown once it's made", { none, text: await P.ev(TEXT(false)) });
    await close(P);
  }
  // (…a notebook, and a LaTeX file, each known by its id: the new file is another one, and what was typed stays kept; the
  //  LaTeX file put back from Trash has it again)
  if (on("again")) for (const ext of [".ipynb", ".tex"]) {
    const f = `/m${++n}${ext}`, nb = ext === ".ipynb";
    const put = (t) => (nb ? A.ev(`${W}.create(${J(f)}, { content: { name: "n", mode: "python", cells: [{ id: "c1", code: ${J(t)} }] } }).then(() => 1)`) : write(f, `\\documentclass{article}\n\\begin{document}\n${t}\n\\end{document}\n`));
    const fields = `[document, ...[...document.querySelectorAll("#artifacts iframe")].map((x) => x.contentDocument)].flatMap((d) => [...(d?.querySelectorAll(d === document ? "#artifacts textarea" : "textarea") ?? [])])`, has = (t) => `${fields}.find((x) => x.value.includes(${J(t)}))`;
    const text = `[document.querySelector("#artifacts"), ...[...document.querySelectorAll("#artifacts iframe")].map((x) => x.contentDocument?.body)].map((x) => x?.innerText ?? "").join(" ")`;
    const store = () => A.ev(`Object.keys(localStorage).filter((k) => k.startsWith(${J(nb ? KEPT : "sb-tex-draft:")}) && /abcmine/.test(localStorage.getItem(k))).length`);
    await put("abc"); await A.until(`!!${row(f)}`, 15_000); const P = await B.tab();
    await open(P, f, false); await P.until(`!!${has("abc")}`, 20_000); await sleep(1200); await P.send("Page.bringToFront");
    await P.ev(`(() => { const t = ${has("abc")}; t.focus(); const i = t.value.indexOf("abc") + 3; t.setSelectionRange(i, i); return 1; })()`);
    await P.send("Input.insertText", { text: "mine" });
    const trashed = await A.ev(`${W}.remove(${J(f)}).then((e) => e.path)`);
    const went = await until(async () => (await store()) === 1), said = await seen(P, `/was moved or removed|was deleted elsewhere/.test(${text})`);
    await HOW["a reload"](P); const none = await seen(P, `/isn't in this browser's workspace|isn't here any more/.test(${text})`, 15_000);
    await put("theirs");
    const back = await seen(P, `!!${has("theirs")}`, 15_000), mixed = await P.ev(`!!${has("abcmine")}`);
    await sleep(1000);
    ok(went && said && none && back && !mixed && (await store()) === 1, `a ${nb ? "notebook" : ext} beside a chat, deleted elsewhere before ${nb ? "a cell is" : "it's"} saved, the page loaded again, and one of that name made: that one is shown, and what was typed is kept`, { went, said, none, back, mixed, store: await store(), text: (await P.ev(text)).slice(0, 300) });
    if (!nb) {
      const to = await A.ev(`${W}.restore(${J(trashed)}).then((e) => e.path)`);
      await P.until(`!!${row(to)}`, 15_000); await open(P, to, false);
      const again = await seen(P, `!!${has("abcmine")}`, 20_000), file = await until(async () => /abcmine/.test(await read(to)));
      ok(to !== f && again && file && /theirs/.test(await read(f)) && !/mine/.test(await read(f)), "…and that .tex put back from Trash, beside the new one: what was typed is in it again, and the new one is as it was", { to, again, file, text: (await P.ev(text)).slice(0, 300), store: await store() });
    }
    await close(P);
  }

  // ---- at random: typed in beside a chat (its saves getting through or not), deleted elsewhere, made again, renamed and
  //      another made with its name, written by another, the page loaded again, none of its questions answered: each word is
  //      in a file or kept, unless it was saved and then another deleted or replaced that file (SEED=, ROUNDS=)
  if (on("random")) {
    const seed = Number(process.env.SEED ?? Date.now() % 1e6), rounds = Number(process.env.ROUNDS ?? 6);
    let r = seed; const rnd = (k) => { r = (Math.imul(r, 1103515245) + 12345) >>> 0; return (r >>> 8) % k; };
    let words = 0, went = 0;
    for (let i = 0; i < rounds; i++) {
      const ext = [".txt", ".py", ".md"][rnd(3)], f = await make(ext, "abc"), P = await B.tab(), did = [], here = new Set();
      await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000);
      // (what this page's saves have put in a file, whoever replaced it in the same moment)
      const log = () => P.ev(`(() => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser"), f = l.writeIfUnchanged; if (l.__logged) return 1; l.__logged = true; l.writeIfUnchanged = async function (...a) { const x = await f.apply(this, a); if (!x?.ok) return x; const t = a.map((b) => (b instanceof Uint8Array ? new TextDecoder().decode(b) : "")).join(" "); sessionStorage.setItem("test-saved", (sessionStorage.getItem("test-saved") ?? "") + " " + (t.match(/w\\d+q/g) ?? []).join(" ")); return x; }; return 1; })()`);
      await log();
      // (saved there, and about to go with that file on purpose)
      const other = async (what, then) => { did.push(what); for (const w of (await A.ev(`(async () => { const w = ${W}, t = await w.read(${J(f)}).then((x) => new TextDecoder().decode(x.content), () => ""); await (${then}); return t; })()`)).match(/w\d+q/g) ?? []) here.delete(w); };
      const again = `w.putFile(${J(f)}, new TextEncoder().encode("theirs ${i}"))`, gone = `w.remove(${J(f)}).catch(() => {})`;
      const words1 = async () => {
        await P.send("Page.bringToFront");
        if (!(await P.ev(`!!(${FIELD(false)})`))) { if (!(await seen(P, `!!(${EDIT(false)})`, 1500))) return; await P.ev(`(${EDIT(false)}.click(), 1)`); }
        if (!(await seen(P, `!!(${FIELD(false)}) && !${FIELD(false)}.readOnly`, 2000))) return;
        const w = `w${++words}q`, no = rnd(2) === 1;
        await refuse(P, false, no); await type(P, false, " " + w, true);
        if (!(await P.ev(`${TEXT(false)}.includes(${J(w)})`))) return;
        here.add(w); did.push(`${no ? "typed, no save gets through" : "typed"} ${w}`);
        if (rnd(3)) await sleep(rnd(1200));
      };
      const load = async () => { did.push("reload"); await sleep(600); await HOW["a reload"](P); await seen(P, `!!(${PANE})`, 15_000); await log(); };
      const steps = [words1, words1, () => other("deleted", gone), () => other("made again", again), () => other("renamed, another made", `w.rename(${J(f)}, ${J(f.replace("/m", `/r${i}x${rnd(1000)}m`))}).catch(() => {}).then(() => ${again})`), load];
      await words1();
      // (the reported order in some, whole)
      if (rnd(3) === 0) { await other("deleted", gone); await load(); if (rnd(2)) await sleep(1500); await other("made again", again); }
      for (let k = 0; k < 7; k++) { await steps[rnd(steps.length)](); await sleep(rnd(900)); }
      const missing = async () => {
        const all = await A.ev(`(async () => { const w = ${W}, l = await w.list("/", { recursive: true }); return (await Promise.all(l.map((e) => w.read(e.path).then((x) => (x.content instanceof Uint8Array ? new TextDecoder().decode(x.content) : JSON.stringify(x.content)), () => "")))).join(" ") + Object.keys(localStorage).filter((k) => k.startsWith(${J(KEPT)})).map((k) => localStorage.getItem(k)).join(" "); })()`);
        const saved = await P.ev(`sessionStorage.getItem("test-saved") ?? ""`);
        return [...here].filter((w) => !all.includes(w) && !saved.split(" ").includes(w));
      };
      const all = await until(async () => !(await missing()).length, 5000), lost = await missing();
      went += here.size;
      if (!all) ok(false, `at random (SEED=${seed}, round ${i + 1}), a ${ext}: a word typed is nowhere`, { lost, did, bar: (await bar(P, false)).slice(0, 300) });
      await close(P);
    }
    ok(went > 0, `at random (SEED=${seed}): ${rounds} rounds, ${words} words typed, the ${went} not deleted by another once saved are each in a file or kept`);
  }

  // ---- beside a chat with the browser's store full, then on its own page in the same tab with room again: put back, undone and saved, it's over
  if (on("full")) {
    const f = await make(".py", "abc"), P = await B.tab(), long = "b".repeat(6000);
    await open(P, f, false); await P.until(`/abc/.test(${TEXT(false)})`, 15_000); await edit(P, false); await refuse(P, false, true);
    await type(P, false, "small"); await until(async () => (await kept(f))[0] === "small");
    await A.ev(`(() => { let i = 0; for (let size = 1 << 20; size >= 64; size >>= 1) try { for (;;) localStorage.setItem("fill" + i, "x".repeat(size)), i++; } catch {} return i; })()`);
    await type(P, false, long); await sleep(900);
    const had = [(await kept(f)).map((t) => t.length), await inTab(P, f)];
    await P.send("Page.navigate", { url: origin + "/version.json" }); await P.until(`location.pathname === "/version.json"`, 15_000);
    await A.ev(`(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("fill")) localStorage.removeItem(k); return 1; })()`);
    // (two scripts of that page keep texts: what the first has waiting, half a second, comes after the other has saved it,
    //  here always)
    const { identifier } = await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `{ const t = window.setTimeout; window.setTimeout = (f, ms, ...a) => t.call(window, f, ms === 500 ? 4000 : ms, ...a); }` });
    await open(P, f, true);
    const back = await until(async () => (await read(f)) === long);
    await sleep(4000);
    await P.send("Page.removeScriptToEvaluateOnNewDocument", { identifier });
    await edit(P, true); await type(P, true, "abc");
    const undone = await until(async () => (await read(f)) === "abc");
    await sleep(1500);
    const left = [await kept(f), await inTab(P, f)];
    await open(P, f, true); await sleep(2000);
    ok(J(had) === J([[5], 1]) && back && undone && J(left) === J([[], 0]) && (await read(f)) === "abc" && (await P.ev(TEXT(true))).trim() === "abc", "a text the browser's store had no room for, put back on the file's own page, undone and saved there: it's kept nowhere, and doesn't come back", { had, back, undone, left: [left[0].map((t) => t.slice(0, 20)), left[1]], file: (await read(f)).slice(0, 30) });
    await close(P);
  }

  // ---- a file with a byte-order mark, typed in in one editor and opened in the other: it keeps its one
  if (on("bom")) for (const page of [true, false]) {
    const f = await make(".py", "\uFEFFabc"), P = await B.tab();
    await open(P, f, page); await P.until(`/abc/.test(${TEXT(page)})`, 15_000); await edit(P, page); await refuse(P, page, true);
    await type(P, page, "d", true); const had = await until(async () => (await kept(f)).length === 1); await close(P);
    const Q = await B.tab(); await open(Q, f, !page);
    const good = await until(async () => J(await raw(f)) === J(bytes("\uFEFFabcd")));
    ok(had && good && (await until(async () => !(await kept(f)).length)), `a file with a byte-order mark, typed in ${page ? "on its own page, and opened beside a chat" : "beside a chat, and opened on its own page"}: the text is back, and the mark is there once`, { had, raw: await raw(f) });
    await close(Q);
  }

  // ---- a save that landed as its page went, undone in another tab: undone it stays, a byte-order mark in the file or none
  if (on("bom")) for (const page of [true, false]) for (const mark of ["\uFEFF", ""]) {
    const f = await make(".py", mark + "abc"), P = await B.tab(), Q = await B.tab();
    for (const T of [Q, P]) { await T.send("Page.bringToFront"); await open(T, f, page); await T.until(`/abc/.test(${TEXT(page)})`, 15_000); await edit(T, page); }
    await P.ev(page ? `(() => { const w = window.__sbTestWs, f = w.write.bind(w); w.write = async (...a) => { await f(...a); return new Promise(() => {}); }; return 1; })()`
      : `(() => { const l = globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser"), f = l.writeIfUnchanged; l.writeIfUnchanged = async function (...a) { await f.apply(this, a); return new Promise(() => {}); }; return 1; })()`);
    await type(P, page, "d", true);
    const landed = await until(async () => J(await raw(f)) === J(bytes(mark + "abcd"))), had = await until(async () => (await kept(f)).length === 1);
    await close(P);
    const shown = await seen(Q, `/abcd/.test(${TEXT(page)})`);
    await sleep(2500); // (its page's end is known)
    await Q.send("Page.bringToFront");
    await Q.ev(`(() => { const e = ${FIELD(page)}; e.focus(); e.setSelectionRange(e.value.length, e.value.length); return 1; })()`);
    for (const type of ["keyDown", "keyUp"]) await Q.send("Input.dispatchKeyEvent", { type, key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
    const undone = await until(async () => J(await raw(f)) === J(bytes(mark + "abc")));
    await sleep(900); await close(Q);
    const R = await B.tab(); await open(R, f, page); await R.until(`/abc/.test(${TEXT(page)})`, 15_000); await sleep(2500);
    ok(landed && had && shown && undone && J(await raw(f)) === J(bytes(mark + "abc")) && !/abcd/.test(await R.ev(TEXT(page))) && !(await kept(f)).length, `${page ? "on its own page" : "a .py beside a chat"}, ${mark ? "with" : "without"} a byte-order mark: a save that landed as its tab went, undone in another tab and saved: it doesn't come back`, { landed, had, shown, undone, raw: await raw(f), kept: await kept(f) });
    await close(R);
  }

  // ---- on its own page: the very text that isn't saved here, written elsewhere with its line ends mixed, which couldn't be written back so
  if (on("ends")) {
    const f = await make(".py", "abc"), P = await B.tab();
    await open(P, f, true); await edit(P, true); await refuse(P, true, true);
    await type(P, true, "a\nb\n"); await until(async () => (await kept(f)).length === 1);
    await write(f, "a\r\nb\n");
    const asks = await until(async () => /changed elsewhere/.test(await bar(P, true)));
    await refuse(P, true, false); await type(P, true, "c", true); await sleep(1500);
    ok(asks && J(await raw(f)) === J(bytes("a\r\nb\n")) && (await kept(f))[0] === "a\nb\nc", "on its own page: a text not saved here, that another program wrote with mixed line ends: asked, and its line ends stay as they are", { asks, raw: await raw(f), kept: await kept(f), bar: await bar(P, true) });
    await close(P);
  }

  // ---- at a plain http address (one's own server on the network), which has no crypto.subtle: read and written as ever
  if (on("plain")) {
    const P = await B.tab(), f = "/plain.txt", at = async (path, ready) => { await P.send("Page.navigate", { url: plainOrigin + path }); await P.until(`document.readyState === "complete" && location.pathname === ${J(path.split("?")[0])} && ${ready}`, 30_000); };
    // (`__pageFiles` is there at a local address only: here, the Files section's own location. A browser has no Web Locks
    //  there either, and without them reads no file on its own page and writes none (api.ts): a stand-in, so that what's
    //  tried here is the digest alone)
    await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `if (!navigator.locks) Object.defineProperty(navigator, "locks", { configurable: true, value: { request: async (n, o, g) => (g ?? o)({ name: n, mode: "exclusive" }), query: async () => ({ held: [], pending: [] }) } })` });
    const L = `globalThis[Symbol.for("sagebrush.file-locations.v1")]?.registered.get("browser")`;
    const its = () => P.ev(`${L}.read(${J(f)}).then((r) => new TextDecoder().decode(r.bytes), (e) => "ERR " + e.message)`);
    await at("/agents/?ui=next&home", `!!${L}`);
    const none = await P.ev(`!isSecureContext && !crypto.subtle`);
    const fid = await P.ev(`${L}.create(${J(f)}, new TextEncoder().encode("abc")).then((e) => JSON.parse(e.id)[2])`);
    await P.until(`!!${row(f)}`, 15_000); await P.ev(`(${row(f)}.click(), 1)`);
    const beside = await seen(P, `/abc/.test(${TEXT(false)})`);
    if (beside) { await edit(P, false); await type(P, false, " one", true); }
    const one = beside && await until(async () => (await its()) === "abc one");
    await at(`/?code=${fid}`, "true");
    const shown = await seen(P, `/abc one/.test(${TEXT(true)})`), said = shown ? "" : await P.ev(`document.querySelector(".code-page")?.innerText.slice(0, 300) ?? ""`);
    if (shown) { await edit(P, true); await type(P, true, " two", true); await sleep(1500); }
    await at("/agents/?ui=next&home", `!!${L}`);
    ok(none && beside && one && shown && (await its()) === "abc one two", "in a browser without crypto.subtle, as at a plain http address: a file of this browser's is shown, and saved as it's typed in, beside a chat and on its own page", { none, beside, one, shown, said, now: await its() });
    await close(P);
  }

  // ---- a notebook on its own page
  const CELLS = `[...document.querySelectorAll("#cells .cell textarea")].map((t) => t.value)`, NBK = "window.sagebrush.notebook";
  const cellsOf = (f) => A.ev(`${W}.read(${J(f)}).then((r) => (typeof r.content === "string" ? JSON.parse(r.content) : r.content).cells.map((c) => [c.type ?? c.cell_type ?? "code", c.code ?? [].concat(c.source).join("")]), (e) => ["ERR " + e.message])`);
  const keptNb = (ref) => A.ev(`Object.keys(localStorage).filter((k) => k.startsWith(${J(KEPT)}) && k.includes(${J(`notebook:${ref}`)})).map((k) => localStorage.getItem(k).length)`);
  const makeNb = async () => { const f = `/k${++n}.ipynb`, ref = await A.ev(`${W}.create(${J(f)}, { content: { name: "n", mode: "python", cells: [{ id: "c1", code: "abc" }, { id: "c2", code: "second" }] } }).then((e) => e.ref)`); return [f, ref]; };
  const show = async (P, ref) => { await go(P, "/?nb=" + encodeURIComponent(ref), `${CELLS}.length > 0`); await sleep(1500); };
  /** its saves held from here on: `land`, once they've landed */
  const hold = (P, land) => P.ev(`(() => { const s = ${NBK}.store, orig = s.save.bind(s); s.save = async (...a) => { if (${land}) { await orig(...a); window.__landed = (window.__landed ?? 0) + 1; } await new Promise(() => {}); }; return true; })()`);
  const cell = async (P, code, type) => P.ev(`${NBK}.applyEdits({ set: [{ id: "c1", code: ${J(code)}${type ? `, type: ${J(type)}` : ""} }] }, { run: false }).then(() => 1)`);
  // (the only cell deleted by D D, or cut by X: what comes next is a command still, not a letter in the empty cell there is then)
  if (on("cells")) for (const [how, ks, want] of [["deleted by D D, and Z", "ddz", ["abc"]], ["cut by X, and V", "xv", ["", "abc"]]]) {
    const f = `/k${++n}.ipynb`, ref = await A.ev(`${W}.create(${J(f)}, { content: { name: "n", mode: "python", cells: [{ id: "c1", code: "abc" }] } }).then((e) => e.ref)`), P = await B.tab();
    await show(P, ref); await P.send("Page.bringToFront");
    await P.ev(`(document.querySelector("#cells .cell textarea").focus(), 1)`);
    for (const k of ["Escape", ...ks]) { const e = { key: k, windowsVirtualKeyCode: k === "Escape" ? 27 : k.toUpperCase().charCodeAt(0) }; await P.send("Input.dispatchKeyEvent", { type: k === "Escape" ? "rawKeyDown" : "keyDown", ...(k === "Escape" ? {} : { text: k }), ...e }); await P.send("Input.dispatchKeyEvent", { type: "keyUp", ...e }); }
    const now = await P.ev(CELLS);
    await sleep(1200); const its = (await cellsOf(f)).map((c) => c[1]);
    ok(J([now, its]) === J([want, want]), `a notebook's only cell ${how}: it's back${want.length > 1 ? ", below the empty one" : ""}`, { now: await P.ev(CELLS), its: await cellsOf(f) });
    await close(P);
  }
  if (on("cells")) for (const wait of [100, 1200]) {
    const [f, ref] = await makeNb(); let P = await B.tab();
    await show(P, ref); await hold(P, true); await cell(P, "xyz");
    await P.until("!!window.__landed", 8000);
    const landed = J(await cellsOf(f));
    await cell(P, "abc"); await sleep(wait);
    P = await HOW["the tab closed"](P);
    await show(P, ref);
    const back = await until(async () => J(await cellsOf(f)) === J([["code", "abc"], ["code", "second"]]));
    ok(landed === J([["code", "xyz"], ["code", "second"]]) && back && J(await P.ev(CELLS)) === J(["abc", "second"]) && (await until(async () => !(await keptNb(ref)).length)), `a notebook's cell undone while its save is on its way (${wait} ms after), and the tab closed: it's as it was again`, { landed, now: await cellsOf(f), here: await P.ev(CELLS), kept: await keptNb(ref) });
    await close(P);
  }
  if (on("cells")) {
    const [f, ref] = await makeNb(); let P = await B.tab();
    await show(P, ref); await hold(P, false); await cell(P, "My notes", "markdown"); await until(async () => (await keptNb(ref)).length === 1);
    P = await HOW["the tab closed"](P);
    await show(P, ref);
    const back = await until(async () => J(await cellsOf(f)) === J([["markdown", "My notes"], ["code", "second"]]));
    ok(back, "a code cell made Markdown and written in, and the tab closed before it's saved: it's back as Markdown", { now: await cellsOf(f), here: await P.ev(CELLS) });
    await close(P);
  }
  // (by its keys: Shift+M joins a cell with the one below, D D deletes one)
  if (on("cells")) for (const [how, ks, end, picture] of [["merged with the one below", [["M", 8]], ["abc\nsecond"]], ["deleted", [["d"], ["d"]], ["second"]], ["merged with the one below, which has a picture,", [["M", 8]], null, true]]) {
    const [f, ref] = await makeNb(); let P = await B.tab();
    if (picture) await A.ev(`${W}.read(${J(f)}).then(async (r) => { await ${W}.write(${J(f)}, { ...r.content, cells: r.content.cells.map((c) => ({ ...c, type: "markdown", ...(c.id === "c2" ? { attachments: { "a.png": { "image/png": "iVBORw0KGgo=" } } } : {}) })) }, { base: r.rev }); return 1; })`);
    await show(P, ref); await P.send("Page.bringToFront"); await hold(P, false);
    await P.ev(`(() => { const c = document.querySelector("#cells .cell"); (c.classList.contains("rendered") ? c : c.querySelector("textarea")).focus(); return 1; })()`);
    if (!picture) { await P.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Escape", windowsVirtualKeyCode: 27 }); await P.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Escape", windowsVirtualKeyCode: 27 }); }
    for (const [k, modifiers = 0] of ks) { const e = { key: k, code: "Key" + k.toUpperCase(), windowsVirtualKeyCode: k.toUpperCase().charCodeAt(0), modifiers }; await P.send("Input.dispatchKeyEvent", { type: "keyDown", text: k, ...e }); await P.send("Input.dispatchKeyEvent", { type: "keyUp", ...e }); }
    const did = await P.ev(CELLS);
    P = await HOW["the tab closed"](P);
    await show(P, ref);
    const back = await until(async () => J((await cellsOf(f)).map((c) => c[1])) === J(end ?? [...did, "second"]));
    ok(back && did.length === 1 && (await until(async () => !(await keptNb(ref)).length)), `a notebook's cell ${how} by its keys, and the tab closed before that's saved: ${picture ? "its text is back, and the cell with the picture stays" : "it's so when it's opened again"}`, { did, now: await cellsOf(f), here: await P.ev(CELLS), kept: await keptNb(ref) });
    await close(P);
  }

  // (an earlier text, not the last one typed, with a deleted cell, of a page that ends only as this one waits for it: offered, and no cell goes by itself)
  if (on("cells")) for (const yes of [true, false]) {
    const [f, ref] = await makeNb(), P = await B.tab(), id = `late-${n}`, t = { cells: [{ id: "c1", code: "abc typed" }], was: [{ id: "c1", code: "abc" }, { id: "c2", code: "second" }], gone: ["c2"] };
    await A.ev(`(localStorage.setItem(${J(KEPT)} + JSON.stringify(["browser", ${J(`notebook:${ref}`)}, ${J(id)}]), JSON.stringify({ text: ${J(J(t))}, base: null, as: "notebook", old: 1, at: Date.now() - 1000 })), 1)`);
    // (its lock, seen as held for two seconds from the first look: longer than one wait for it, shorter than two)
    await P.send("Page.enable"); await P.send("Page.addScriptToEvaluateOnNewDocument", { source: `(() => { const l = navigator.locks, q = l?.query.bind(l); let since = 0; if (l) l.query = async () => { const r = await q(); since ||= performance.now(); return performance.now() - since < 2000 ? { ...r, held: [...(r.held ?? []), { name: "sb-file-kept-${id}", mode: "exclusive" }] } : r; }; })()` });
    await show(P, ref);
    const asked = await P.until(`document.querySelectorAll(".cells-kept button").length === 2`, 15_000).then(() => true, () => false), before = await P.ev(CELLS), stored = (await cellsOf(f)).map((c) => c[1]);
    if (asked) await P.ev(`(document.querySelectorAll(".cells-kept button")[${yes ? 0 : 1}].click(), 1)`);
    const want = J([yes ? "abc typed" : "abc", "second"]), done = await until(async () => J(await P.ev(CELLS)) === want && J((await cellsOf(f)).map((c) => c[1])) === want && !(await keptNb(ref)).length);
    ok(asked && J(before) === J(["abc", "second"]) && J(stored) === J(before) && done, `a notebook's earlier text, its page a while in ending: offered, not put in by itself; ${yes ? "put back" : "dropped"}, and the cell deleted then stays`, { asked, before, stored, now: await P.ev(CELLS), its: await cellsOf(f), kept: await keptNb(ref) });
    await close(P);
  }

  // ---- a notebook's earlier text, too long for the browser's store and so only in its tab, dropped: neither it nor an earlier one comes back
  if (on("drop")) for (const put of [false, true]) {
    const [f, ref] = await makeNb(), P = await B.tab(), long = "B".repeat(530_000), inTabNow = () => P.ev(`Object.keys(sessionStorage).filter((k) => k.includes(${J(`notebook:${ref}`)})).map((k) => sessionStorage.getItem(k).length)`);
    const button = (t) => `[...document.querySelectorAll(".cells-kept button")].find((b) => b.textContent === ${J(t)})`;
    await show(P, ref); await hold(P, false);
    await cell(P, "small"); await until(async () => (await keptNb(ref)).length === 1);
    await cell(P, long); await until(async () => (await inTabNow())[0] > 530_000);
    await P.ev(`(() => { let i = 0; for (let size = 1 << 20; size >= 1024; size >>= 1) try { for (;;) sessionStorage.setItem("fill" + i, "x".repeat(size)), i++; } catch {} return i; })()`);
    await cell(P, "C".repeat(710_000)); await sleep(1200);
    await show(P, ref);
    const offered = await seen(P, `!!${button("Drop it")}`), most = Math.max(0, ...(await keptNb(ref)));
    await P.ev(`(${button(put ? "Put it back" : "Drop it")}?.click(), 1)`); await sleep(1500);
    await show(P, ref); await sleep(2500);
    const again = await P.ev(`!!document.querySelector(".cells-kept")`), now = (await cellsOf(f)).map((c) => c[1].slice(0, 5));
    ok(offered && most <= 512 * 1024 && !again && J(now) === J([put ? "BBBBB" : "abc", "secon"]) && !(await keptNb(ref)).length && !(await inTabNow()).length, `a notebook's earlier text that only its tab has room for is offered, and ${put ? "put back" : "dropped"}: nothing of it is offered again, and the browser's store never got more than it takes`, { offered, most, again, now, kept: await keptNb(ref), tab: await inTabNow() });
    await close(P);
  }

  // ---- beside a chat: a notebook put away (here by another tab's word of a move it can't go along with) while it can be neither
  //      saved nor kept in a copy: what was typed in it is there when it's opened again
  if (on("away")) {
    const [f, ref] = await makeNb(), P = await B.tab(), T = `[...document.querySelectorAll("#artifacts .cell textarea")]`, HERE = `${T}.filter((t) => t.checkVisibility({ visibilityProperty: true })).map((t) => t.value)`;
    await P.send("Emulation.setFocusEmulationEnabled", { enabled: true }).catch(() => {});
    await open(P, f, false); await P.until(`${HERE}.join() === "abc,second"`, 40_000); await sleep(1500);
    // (the workspace held, as by a long write of another tab's: neither a save nor a copy gets through)
    await P.ev(`(navigator.locks.request("sagebrush-workspace", () => new Promise((r) => (window.__release = r))), 1)`); await P.until("!!window.__release", 10_000);
    await P.ev(`(() => { const t = ${T}.find((x) => x.value === "abc"); t.focus(); t.setRangeText(" typed", 3, 3, "end"); t.dispatchEvent(new InputEvent("input", { bubbles: true, data: "d", inputType: "insertText" })); return true; })()`);
    await sleep(700);
    await P.ev(`(() => { const c = new BroadcastChannel("sb-pane-files"); for (const owner of [null, "", undefined]) c.postMessage({ from: { place: "browser", path: ${J(f)} }, to: { place: "browser", path: ${J(f.replace(".ipynb", ".py"))} }, owner }); return true; })()`);
    const said = await seen(P, `/couldn't be saved or kept as a copy/.test(document.querySelector("#kept-said")?.innerText ?? "")`, 30_000), away = await seen(P, `!${T}.length`);
    await P.ev("(window.__release(), 1)"); await sleep(1000);
    const before = await cellsOf(f), copies = () => A.ev(`${W}.list("/", { recursive: true }).then((l) => l.filter((e) => e.path.startsWith(${J(f.replace(".ipynb", " ("))})).length)`);
    await open(P, f, false);
    const back = await seen(P, `${HERE}.join() === "abc typed,second"`, 20_000), saved = await until(async () => J(await cellsOf(f)) === J([["code", "abc typed"], ["code", "second"]]));
    ok(said && away && J(before) === J([["code", "abc"], ["code", "second"]]) && back && saved && (await copies()) === 0 && (await until(async () => !(await keptNb(ref)).length)), "a notebook put away that could be neither saved nor kept in a copy: it says so, and what was typed is in it again when it's opened, saved, and kept no longer", { said, away, before, back, saved, here: await P.ev(HERE), now: await cellsOf(f), copies: await copies(), kept: await keptNb(ref), notice: await P.ev(`document.querySelector("#kept-said")?.innerText ?? ""`) });
    await close(P);
  }

  // ---- on its own page: an earlier text typed on from is said to be that at once
  if (on("old")) {
    const f = await make(".py", "abc"), P = await B.tab();
    await A.ev(`(async () => { localStorage.setItem(${J(KEPT)} + JSON.stringify(["browser", ${J(f)}, "gone"]), JSON.stringify({ text: "short", base: null, old: 1, fid: (await ${W}.stat(${J(f)})).fid, at: Date.now() - 1000 })); return 1; })()`);
    await open(P, f, true);
    const first = await until(async () => /This is an earlier text of yours/.test(await bar(P, true)));
    await type(P, true, " plus edits", true); await sleep(100);
    const then = await bar(P, true);
    await type(P, true, "short"); await sleep(100);
    const undone = await bar(P, true);
    ok(first && /You typed on from an earlier text/.test(then) && /This is an earlier text/.test(undone) && (await read(f)) === "abc", "on its own page: an earlier text typed on from is said to be so at once, and what it was when that's undone", { first, then, undone });
    await close(P);
  }

  if (on("units")) {
    const c = (id, code, type) => ({ id, code, ...(type ? { type } : {}) }), was = [c("a", "1"), c("b", "2")];
    ok(J(backIn({ cells: was, was, sent: [c("a", "9")] }, [c("a", "9"), c("b", "2")])) === J({ set: [c("a", "1")], insert: [] }), "cells: a save that landed as the page went, and was undone before: undone again");
    ok(backIn({ cells: was, was, sent: [c("a", "9")] }, was) === null && backIn({ cells: was, was, sent: [c("a", "9")] }, [c("a", "8"), c("b", "2")]) === null, "cells: …nothing where it never landed, nor over a change of another's");
    ok(J(backIn({ cells: [c("a", "1", "markdown"), c("b", "2")], was }, was)) === J({ set: [c("a", "1", "markdown")], insert: [] }), "cells: a cell made Markdown is made so again");
    ok(J(backIn({ cells: was, was: [c("a", "x", "markdown"), c("b", "2")] }, [c("a", "x", "markdown"), c("b", "2")])) === J({ set: [c("a", "1", "code")], insert: [] }), "cells: …and one made code, code");
    ok(J(backIn({ cells: [c("a", "1\n2")], was, gone: ["b"] }, was)) === J({ set: [c("a", "1\n2")], insert: [], remove: ["b"] }), "cells: a cell merged into the one above goes, as its text comes back there");
    ok(J(backIn({ cells: [c("a", "1")], was, gone: ["b"] }, [c("a", "1"), c("b", "9")])) === "null" && backIn({ cells: [c("a", "1")], was, gone: ["b"] }, [c("a", "1")]) === null, "cells: …one deleted here and changed elsewhere since stays, and one gone already asks for nothing");
    // (a notebook component that shows one notebook after another)
    const hears = new Map(), nb = { cells: () => [], savedCells: null, on(e, f) { hears.set(e, (hears.get(e) ?? new Set()).add(f)); return () => hears.get(e).delete(f); }, applyEdits: async () => {} };
    const count = () => [...hears.values()].reduce((k, s) => k + s.size, 0), one = () => keepCells(nb, { ref: String(++n), name: () => "x", shown: () => true, back() {}, ask() {} });
    let k = one(); const first = count();
    for (let i = 0; i < 10; i++) { const next = one(); k.end(i % 2 === 0); k = next; }
    const last = count(); k.end(true);
    ok(first === 4 && last === 4 && count() === 0, "cells: a notebook left is listened to no more, however many are shown after another", [first, last, count()]);

    // (the keeper, in a page of its own: an account's file, its text too long for the browser's store)
    const store = () => Object.defineProperties({}, Object.fromEntries(Object.entries({ getItem(k) { return Object.hasOwn(this, k) ? this[k] : null; }, setItem(k, v) { this[k] = String(v); }, removeItem(k) { delete this[k]; } }).map(([k, value]) => [k, { value }])));
    Object.assign(globalThis, { localStorage: store(), sessionStorage: store(), document: { addEventListener() {}, hidden: false } });
    globalThis.window = globalThis; globalThis.parent = globalThis; globalThis.addEventListener ??= () => {};
    const S = await import("../workspace/hostlink/sign-out.ts");
    const m = await import("../agents/page/kept-files.ts?page");
    // (a cell typed in, typed on and undone, each with its save; the first is answered, and the second lands as the page goes)
    for (const last of ["A", "C"]) {
      let text = "abc";
      const on = {}, of = (code) => [c("a", code)], N = { cells: () => [{ id: "a", type: "code", ta: { value: text } }], savedCells: of(text), on(e, f) { on[e] = f; return () => delete on[e]; }, applyEdits: async () => {} };
      const ref = `aba${last}`, K = keepCells(N, { ref, name: () => "x", shown: () => true, back() {}, ask() {} }); await sleep(20);
      for (text of ["A", "B", last]) { on.change({ cells: of(text) }); m.flush(); }
      N.savedCells = of("A"); on.saved("saved", { more: true }); m.flush();
      const left = Object.keys(localStorage).filter((k) => k.startsWith(KEPT) && k.includes(ref)).map((k) => JSON.parse(JSON.parse(localStorage.getItem(k)).text));
      const all = () => Object.keys(localStorage).filter((k) => k.startsWith(KEPT) && k.includes(ref)).length;
      ok(left.length === 1 && J(backIn(left[0], of("B"))) === J({ set: of(last), insert: [] }), `cells: A, B and ${last} typed, each with its save, the first answered and the second landed as the page went: it's ${last}`, left);
      N.savedCells = of(last); on.saved("saved", {}); m.flush();
      ok(!all(), "cells: …and nothing is kept once the last is answered", all());
      K.end(true);
    }
    // (a cell deleted here goes again; one of another tab's that's saved and was never shown here isn't taken for such)
    for (const shown of [true, false, "later"]) {
      let cells = [c("a", "1"), ...(shown === true ? [c("b", "2")] : [])];
      const on = {}, N = { cells: () => cells.map((x) => ({ id: x.id, type: "code", ta: { value: x.code } })), savedCells: was, on(e, f) { on[e] = f; return () => delete on[e]; }, applyEdits: async () => {} };
      const ref = `gone${shown}`, K = keepCells(N, { ref, name: () => "x", shown: () => true, back() {}, ask() {} }); await sleep(20);
      if (shown === "later") { cells = [c("a", "1"), c("b", "2")]; on.remote?.({}); } // (another tab's, put in here)
      cells = [c("a", "1")]; on.dirty(); m.flush();
      const left = Object.keys(localStorage).filter((k) => k.startsWith(KEPT) && k.includes(ref)).map((k) => backIn(JSON.parse(JSON.parse(localStorage.getItem(k)).text), was));
      ok(J(left) === J(shown ? [{ set: [], insert: [], remove: ["b"] }] : []), shown ? `cells: a cell ${shown === true ? "" : "that came from another tab and is "}deleted here is kept as one that goes` : "cells: …and one never shown here, another tab's, isn't", left);
      K.end(true);
    }
    localStorage.setItem("sagebrush-myfiles-bound", "an account"); // (signed-in.ts)
    m.keepNow(S.UNSAVED_PREFIX + J(["browser", "/note.txt"]), { text: "n".repeat(530_000), base: null });
    m.keepNow(S.UNSAVED_PREFIX + J(["browser", "/short.txt"]), { text: "n", base: null });
    const inTabs = Object.keys(sessionStorage).length, said = m.filesUnsaved();
    S.forgetKept();
    ok(inTabs === 1 && J(said) === J(["note.txt", "short.txt"]) && !Object.keys(sessionStorage).length, "the keeper: an account's text that only the tab has room for is named before it's removed, as a short one is", { inTabs, said, left: Object.keys(sessionStorage) });
  }
} catch (e) { ok(false, "the run threw", String(e?.stack ?? e).slice(0, 900)); }
finally { await end(); }
done();
