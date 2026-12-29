// ci: web-browser/board-c order=162 runner=bun
// What is typed on a board is kept as it is typed (web/board/typing.ts, edit.ts keepTyped, inplace.ts, mount.ts,
// page.ts), in headless Chromium: a note, a group, an arrow's label, the board's title and a question's answer are in the
// file a moment after the last key, code beside it, and there again after the page is reloaded, closed, left by a link
// or its process ended, while the field, its caret, an input method's work, Undo and other tabs' changes go on as before.
// Then at random (SEED=n, ROUNDS=n): whatever was typed longer before an end than KEEP_AT_MOST_MS is in the file.
// Others who write the same text meanwhile: test-board-typing-others.mjs.
//   bun web/build.ts && CHROME=google-chrome bun web/board/test-board-typing.mjs   (SB_DIST: another built site)
import { typing, sleep, near, J, W, S, KEEP_AT_MOST_MS, SAVED_MS } from "./test-board-typing-lib.mjs";
import { activateExpr } from "./test-board-journal-lib.mjs";

async function kept({ A, B, id, origin, tab, errors, check, agent, file, boards, node, has, inFile, press, type, saved, opened, start, again, write, FIELD, mark, same, label, title, where }) {
  // ---- each kind of text, and each way a page ends with it still open
  const field = {
    "a note": { open: () => write("b"), of: (d) => node(d, "b").text, was: "a second note" },
    "a note's title and text": { open: () => write("a"), of: (d) => node(d, "a").text, was: "first line\n\nlast line" },
    "a code item": { open: () => write("k"), of: (d) => node(d, "k").code, was: "x = 40" },
    "a group": { open: () => write("g"), of: (d) => node(d, "g").text, was: "a group's text" },
    "an arrow's label": { open: label, of: (d) => d.edges[0].label, was: "then" },
    "a question's answer": { open: async () => { await A.ev(`document.querySelector(".board-ask-text").focus(), 1`); }, of: (d) => node(d, "q").answer ?? "", was: "" },
    "the board's title": { open: async () => { await title(); await press("End"); }, of: (d) => d.title, was: "Shared" },
  };
  const ends = {
    "the page reloaded": () => A.send("Page.reload"),
    "left by a link": () => A.ev(`(location.href = ${J(origin + "/")}, 1)`),
    "the tab closed": () => A.replace(),
  };
  for (const [what, f] of Object.entries(field)) for (const [how, end] of Object.entries(ends)) {
    if (what !== "a note" && how === "left by a link") continue;
    await start();
    await f.open();
    await type(" and 7");
    await end().catch(() => {});
    await sleep(300);
    const d = await again(), got = f.of(d);
    check(typeof got === "string" && got.trim() === (f.was + " and 7").trim(), `${what} typed in, ${how} at once: it is there at the next opening`, got);
    await saved();
    check(f.of(await file()) === got && got !== f.was, `${what}, ${how}: …and in the file`);
  }
  check(await near(async () => /and 7/.test(await where()), 5000), "a title typed as the page was closed: its file is named by it", await boards());
  // (no pagehide at all: only what was kept while typing)
  await start();
  await write("b");
  await type(" MINE");
  await sleep(KEEP_AT_MOST_MS + SAVED_MS);
  check(node(await file(), "b").text === "a second note MINE", "a note typed in is in the file a moment later, still open", node(await file(), "b").text);
  await A.replace("crash");
  check(node(await again(), "b").text === "a second note MINE", "…and the page's process ended then: it is there at the next opening");

  // ---- typing without a stop: kept every so often, not only at the end
  await start();
  await write("b");
  for (let i = 0; i < 18; i++) { await type("" + (i % 10)); await sleep(180); }
  check(/note\d{4,}/.test(node(await file(), "b").text), "typing without a stop: what was typed is in the file meanwhile", node(await file(), "b").text);
  await press("Escape");
  await saved();

  // ---- another tab, open on the board
  await start();
  const C = await tab();
  errors.push(C.errors);
  await C.go(`${origin}/board/?doc=local:${id}`);
  await opened(C);
  await A.front();
  await write("b");
  await mark();
  await type(" MINE");
  check(await C.until(has("b", 'n.text === "a second note MINE"'), 6000), "typed in a note: another tab shows it while it is still being written");
  check(await same(), "…the field is the same one, with the caret");
  await C.ev(`window.sagebrush.board.personEditForTests((d) => { d.nodes.find((n) => n.id === "c").text = "theirs"; }), 1`);
  await type(" MORE");
  const seen = await A.until(has("c", 'n.text === "theirs"'));
  await type(" LAST");
  check(seen && await same(), "another tab changes another item meanwhile: shown, and the note is still being written in, the caret in it");
  check(await inFile((d) => node(d, "b").text === "a second note MINE MORE LAST" && node(d, "c").text === "theirs"), "…no key lost, and both are in the file, the note still open", (await file()).nodes);
  await press("Escape");
  await saved();
  check(await C.until(has("b", 'n.text === "a second note MINE MORE LAST"')), "…and the note left: the same");
  check((await boards()).length === 1, "…one board", await boards());

  await C.close();

  // ---- Undo
  await start();
  await write("c");
  await type(" BEFORE");
  await press("Escape");
  await A.until("!document.querySelector('.board-editing')");
  await write("b");
  let each = true;
  for (const w of [" ONE", " TWO", " THREE"]) { await type(w); each = await inFile((d) => node(d, "b").text.endsWith(w.trim())) && each; await sleep(300); }
  check(each, "typed with pauses: in the file at each");
  await press("Escape");
  await A.until("!document.querySelector('.board-editing')");
  await A.ev(`document.activeElement?.blur(), 1`);
  await press("z", 2);
  check(await A.until(`${has("b", 'n.text === "a second note"')} && ${has("c", 'n.text === "a third note BEFORE"')}`, 4000), "…one Undo takes back that writing of the note, and no more", (await A.ev(S + ".doc")).nodes);
  await press("z", 10);
  check(await A.until(has("b", 'n.text === "a second note ONE TWO THREE"'), 4000), "…and Redo brings it all back");
  await press("z", 2); await press("z", 2);
  check(await A.until(has("c", 'n.text === "a third note"'), 4000), "…the next Undo takes the one before");
  check(await inFile((d) => node(d, "b").text === "a second note" && node(d, "c").text === "a third note"), "…in the file too");

  // ---- an input method at work
  await start();
  await write("b");
  await type(" MINE");
  await A.send("Input.imeSetComposition", { text: "にほん", selectionStart: 3, selectionEnd: 3 });
  await mark();
  await sleep(KEEP_AT_MOST_MS + SAVED_MS);
  check(node(await file(), "b").text === "a second note MINE", "an input method at work: what was typed before is in the file, what it is composing not yet", node(await file(), "b").text);
  check(await same() && /にほん/.test(await A.ev(FIELD)), "…and its work goes on, untouched", await A.ev(FIELD));
  await A.send("Input.imeSetComposition", { text: "にほんご", selectionStart: 4, selectionEnd: 4 });
  await A.send("Input.insertText", { text: "日本語" });
  check(await inFile((d) => node(d, "b").text === "a second note MINE日本語"), "…its word taken: in the file, once, the note still open", node(await file(), "b").text);
  check(await same(), "…the caret still in it");

  // ---- Escape
  await start();
  await write("b");
  await type(" MINE");
  await press("Escape");
  await saved();
  check(node(await file(), "b").text === "a second note MINE", "Escape in a note leaves it, with what was typed (as before)");
  for (const [what, open, of, was] of [["an arrow's label", label, (d) => d.edges[0].label, "then"], ["the board's title", title, (d) => d.title, "Shared"]]) {
    await start();
    await open();
    await press("End");
    await type(" NEW");
    const kept = await inFile((d) => /NEW$/.test(of(d)));
    await press("Escape");
    check(kept && await inFile((d) => of(d) === was), `Escape in ${what}, kept meanwhile: what it was is back, in the file too`, of(await file()));
    await saved();
    check(of(await again()) === was && !/NEW/.test(await where()), "…and at the next opening", await where());
  }

  // ---- code being written: beside the board, which has it when it is left (every tab runs what the board says)
  await start();
  await A.ev(`document.querySelector('[data-sbb="runpaused"]').click(), 1`);
  await write("k");
  const kept = () => A.ev(`Object.entries(localStorage).filter(([k]) => k.startsWith("sagebrush-board-typed:")).map(([, v]) => JSON.parse(v).item.code)`);
  await type("\nprint('ran', x + 2)");
  check(await near(async () => (await kept()).join() === "x = 40\nprint('ran', x + 2)"), "code being written is kept in this browser", await kept());
  const ran = `window.sagebrush.board.outputs().then((os) => (os.find((x) => x.id === "k")?.output ?? "").includes("ran 42"))`;
  await sleep(2500);
  check(node(await file(), "k").code === "x = 40" && !await A.ev(ran), "…not in the file, nor run", node(await file(), "k").code);
  const D = await tab();
  errors.push(D.errors);
  await D.go(`${origin}/board/?doc=local:${id}`);
  await opened(D);
  await sleep(1000);
  check(await D.ev(has("k", 'n.code === "x = 40"')) && (await kept()).length === 1, "…nor in a tab opened meanwhile, which leaves it alone");
  await D.close();
  await A.front();
  await press("Escape");
  check(await A.until(ran, 60000) && await inFile((d) => node(d, "k").code === "x = 40\nprint('ran', x + 2)"), "…left: run, and in the file", await A.ev("window.sagebrush.board.outputs()"));
  check(await near(async () => !(await kept()).length), "…and no copy is left over");
  // (a browser may let go of an ended page's lock a while after: until then it is as a page that is open. `slow`: held on to
  //  here, by another page, until the board is open again; `typed`: and its code is typed in there meanwhile)
  for (const [theirs, slow, typed] of [[false], [true], [false, true], [true, true], [false, true, true]]) {
    await start();
    await write("k");
    await type("\ny = 2");
    await sleep(KEEP_AT_MOST_MS);
    if (slow) await B.ev(`(() => { const s = Object.keys(localStorage).find((k) => k.startsWith("sagebrush-board-typed:")).split(":").pop(); navigator.locks.request("sagebrush-board-page:" + s, () => { window.__has = true; return new Promise((go) => { window.__let = go; }); }); return 1; })()`);
    await A.replace("crash");
    if (theirs) await agent(`(d) => { d.nodes.find((n) => n.id === "k").code = "w = 1\\nx = 40"; }`);
    if (slow) check(await B.until("window.__has"), "(the ended page's lock held on to)");
    const want = [...(theirs ? ["w = 1"] : []), "x = 40", ...(typed ? ["z = 3"] : []), "y = 2"], says = (d) => node(d, "k").code === want.join("\n");
    const what = `the page's process ended with code open${theirs ? ", which another changed since: both" : ": it"} ${theirs ? "are" : "is"} there at the next opening${slow ? `, its lock let go only then${typed ? ", with what was typed there meanwhile" : ""}` : ""}`;
    await again();
    if (slow) check(!/y = 2/.test(await A.ev(`${S}.doc.nodes.find((n) => n.id === "k").code`)) && (await kept()).length === 1, "(…its code left alone until then)");
    if (typed) { await write("k"); await type("\nz = 3"); await sleep(700); }
    if (slow) await B.ev("(window.__has = false, window.__let(), 1)");
    if (typed) { await A.until(has("k", "/y = 2/.test(n.code)")); await press("Escape"); }
    check(await near(async () => says(await A.ev(S + ".doc"))), what, await A.ev(`${S}.doc.nodes.find((n) => n.id === "k").code`));
    check(await inFile(says, 15000), "…in the file too", node(await file(), "k").code);
    check(await near(async () => !(await kept()).length), "…and no copy is left over", await kept());
    check(says(await again()), "…once, as it is opened again");
  }

  // ---- at random
  const seed = Number(process.env.SEED) || Math.floor(Math.random() * 1e9), rounds = Number(process.env.ROUNDS) || 12;
  let r32 = seed;
  const rnd = () => { r32 = (r32 + 0x6d2b79f5) | 0; let t = Math.imul(r32 ^ (r32 >>> 15), 1 | r32); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 2 ** 32; };
  console.log(`  at random: seed ${seed}, ${rounds} rounds`);
  await start();
  // (the notes alone: they grow, over what is under them)
  await agent(`(d) => { d.nodes = d.nodes.filter((n) => "abc".includes(n.id)); }`);
  await A.until(`${S}.items.length === 3`);
  const all = { b: "a second note", c: "a third note" };
  let words = 0, lostLate = [], lostSoon = [], wrong = [], theirs = 0, theirsLost = 0, inCopy = [];
  // (changes a page left as it ended, the file changed by another writer since the page last saw it: a board of their own)
  const copies = () => B.ev(`${W}.list("/").then(async (l) => { const out = []; for (const e of l) if (e.kind === "board" && /unsaved changes from a closed page/.test(e.path)) out.push([e.path, JSON.stringify((await ${W}.read(e.path)).content)]); return out; })`);
  const before = new Set((await copies()).map(([p]) => p));
  for (let round = 0; round < rounds; round++) {
    let k = rnd() < 0.5 ? "b" : "c";
    const log = [];
    await write(k);
    for (let n = 2 + Math.floor(rnd() * 9); n > 0; n--) {
      const w = ` w${words++}`;
      await type(w);
      log.push({ k, w, at: Date.now() });
      all[k] += w;
      if (rnd() < 0.25) { theirs++; await agent(`(d) => { d.nodes.find((n) => n.id === "a").text = "theirs ${theirs}"; }`); }
      if (rnd() < 0.12) { await press("Escape"); await A.until("!document.querySelector('.board-editing')"); k = k === "b" ? "c" : "b"; await write(k); }
      await sleep(rnd() < 0.3 ? 400 + rnd() * 2200 : rnd() * 250);
    }
    const how = ["reload", "close", "link", "crash"][Math.floor(rnd() * 4)], ended = Date.now();
    if (how === "reload") await A.send("Page.reload").catch(() => {});
    else if (how === "link") await A.ev(`(location.href = ${J(origin + "/")}, 1)`).catch(() => {});
    else await A.replace(how);
    await sleep(400);
    // (the file itself, no page having opened the board since)
    if (how !== "reload") { const f = await file(); for (const l of log) if (ended - l.at > KEEP_AT_MOST_MS + SAVED_MS && !(node(f, l.k).text + " ").includes(l.w + " ")) lostLate.push([round, how, l.w, ended - l.at]); }
    const d = await again();
    await saved();
    const f = await file(), kept = (await copies()).filter(([p]) => !before.has(p));
    for (const [p] of kept) before.add(p);
    for (const n of ["b", "c"]) {
      const got = node(f, n).text;
      if (node(d, n).text !== got) wrong.push([round, how, n, "the page and the file differ"]);
      if (got === all[n]) continue;
      if (!all[n].startsWith(got)) wrong.push([round, how, n, got.slice(-60), all[n].slice(-60)]);
      for (const l of log) if (l.k === n && !(got + " ").includes(l.w + " ")) (ended - l.at <= KEEP_AT_MOST_MS + SAVED_MS && kept.some(([, x]) => (new RegExp(l.w + "\\b")).test(x)) ? inCopy : how === "crash" && ended - l.at <= KEEP_AT_MOST_MS + SAVED_MS ? lostSoon : lostLate).push([round, how, l.w, ended - l.at]);
      all[n] = got;
    }
    if (theirs && node(f, "a").text !== `theirs ${theirs}`) theirsLost++;
  }
  check(!lostLate.length, `at random (seed ${seed}): of ${words} words, each typed over ${KEEP_AT_MOST_MS} ms before an end, or before any end but the process's, is there (${inCopy.length} in a board of their own, as another wrote at that moment)`, lostLate);
  check(!wrong.length, "…in order, none twice, nothing else changed", wrong);
  check(!theirsLost, `…and each of the other writer's ${theirs} changes`, theirsLost);
  console.log(`  (the process ended ${lostSoon.length ? "with" : "without"} words of its last moment lost: ${lostSoon.length})`);

  // ---- under the board journal, whose saves make no copy of their own
  await start();
  const H = await tab();
  await H.go(`${origin}/__bj/`);
  await H.until("window.ready === true");
  check(await H.ev(activateExpr), "(the journal is on)", await H.ev(activateExpr));
  // (each some times, opened twice right after: the page may end at any step of its save)
  for (let i = 0; i < 4; i++) for (const how of ["the page reloaded", "the tab closed"]) {
    await start();
    await write("b");
    await type(" MINE");
    await sleep(900);
    await type(" LAST");
    await ends[how]().catch(() => {});
    await sleep(300);
    check(node(await again(), "b").text === "a second note MINE LAST", `under the journal, ${how} with a note open: all of it is there at the next opening`, node(await again(), "b").text);
    await saved();
    check(node(await file(), "b").text === "a second note MINE LAST", "…and in the file");
    check(await A.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sagebrush-workspace-pending")).length`) === 0, "…and no copy is left over");
  }
}
// ==== code typed on a page that ended, and a browser that refuses to keep the board it is put into (its storage is full, say):
// it stays beside the board until that is written. A board of the files, and one of the site (kept in localStorage)
async function refused(x) {
  const { A, B, tab, errors, origin, check, file, node, has, press, type, start, again, write, opened, saved } = x;
  const TYPED = "sagebrush-board-typed:", SITE = "examples/sagebrush.board.json", KEPT = "sagebrush-board:examples/sagebrush.json", both = "x = 40\ny = 2";
  const copies = () => B.ev(`Object.entries(localStorage).filter(([k]) => k.startsWith(${J(TYPED)})).map(([, v]) => JSON.parse(v).item.code)`);
  // (nothing as large as a board is taken from here on, until `free`)
  const FULL = `(() => {
    window.__full = true;
    const set = Storage.prototype.setItem, put = IDBObjectStore.prototype.put, no = (what) => { window.__refused = (window.__refused ?? 0) + 1; throw new DOMException(what + " is full", "QuotaExceededError"); };
    Storage.prototype.setItem = function (k, v) { return window.__full && !k.startsWith(${J(TYPED)}) && String(v).includes('"nodes"') ? no("localStorage") : set.call(this, k, v); };
    IDBObjectStore.prototype.put = function (...a) { return window.__full && this.name === "boards" ? no("IndexedDB") : put.apply(this, a); };
    return 1; })()`, full = (t) => t.ev(FULL);
  const free = (t) => t.ev("(window.__full = false, 1)");
  const kinds = {
    "a board of the files": { begin: start, open: again, code: async () => node(await file(), "k").code },
    "a board of the site": {
      begin: async () => {
        await A.go(origin + "/");
        await A.until("!location.pathname.startsWith('/board')");
        await B.ev(`(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("sagebrush-board-left:") || k.startsWith(${J(TYPED)})) localStorage.removeItem(k); localStorage.setItem(${J(KEPT)}, ${J(J({ format: "sagebrush-board", version: 1, title: "Site", mode: "python", nodes: [{ id: "b", text: "a second note", x: 340, y: 0 }, { id: "k", code: "x = 40", x: 0, y: 220 }] }))}); return 1; })()`);
        await A.front();
        await A.go(`${origin}/board/?doc=${SITE}`);
        await opened(A);
      },
      open: async () => { await A.front(); await A.go(`${origin}/board/?doc=${SITE}`); await opened(A); },
      code: () => B.ev(`JSON.parse(localStorage.getItem(${J(KEPT)})).nodes.find((n) => n.id === "k").code`),
    },
  };
  const shows = (t, want = both) => t.until(has("k", `n.code === ${J(want)}`));
  const seen = (t) => t.ev(`window.sagebrush.board.snapshot().doc.nodes.find((n) => n.id === "k").code`);
  // (typed, the page's process ended, and its lock held on to by another until `letGo`)
  const ended = async (kind) => {
    await kind.begin();
    await write("k");
    await type("\ny = 2");
    check(await near(async () => (await copies()).join() === both), "(typed, and kept beside the board)", await copies());
    await B.ev(`(() => { window.__has = false; const s = Object.keys(localStorage).find((k) => k.startsWith(${J(TYPED)})).split(":").pop(); navigator.locks.request("sagebrush-board-page:" + s, () => { window.__has = true; return new Promise((go) => { window.__let = go; }); }); return 1; })()`);
    await A.replace("crash");
    check(await B.until("window.__has"), "(the ended page's lock held on to)");
  };
  const letGo = () => B.ev("(window.__let(), 1)");
  for (const [name, kind] of Object.entries(kinds)) {
    const there = async (what) => {
      check(await shows(A), `${what}: it is there at the next opening`, await seen(A));
      check(await near(async () => (await kind.code()) === both) && await near(async () => !(await copies()).length), "…and in the board, with no copy left over", [await kind.code(), await copies()]);
      await kind.open();
      check(await seen(A) === both, "…once, as it is opened again", await seen(A));
    };
    // ---- the page ends before the board is kept
    for (const late of [true, false]) {
      await ended(kind);
      if (late) { await kind.open(); await full(A); await letGo(); }
      else { await letGo(); await A.send("Page.addScriptToEvaluateOnNewDocument", { source: FULL }); await kind.open(); }
      check(await shows(A) && await A.until("window.__refused > 0"), `${name}, code typed on a page that ended, put into it ${late ? "once its lock is let go" : "as it is opened"}, and refused`, await seen(A));
      await sleep(700);
      check((await copies()).join() === both, "…it is still beside the board", await copies());
      await A.replace("crash");
      await kind.open();
      await there(`${name}, that page ended too`);
    }
    // ---- there is room again, with the page still open
    await ended(kind);
    await kind.open();
    await full(A);
    await letGo();
    check(await shows(A) && await A.until("window.__refused > 0"), `${name}, the same, refused at first`, await seen(A));
    await sleep(700);
    check((await copies()).join() === both, "…kept beside it", await copies());
    await free(A);
    await write("b");
    await type(" MORE");
    await press("Escape");
    await there(`${name}, then room for it, and the board written with the next change`);
    // ---- two pages wait for it, and the first ends without having kept it
    await ended(kind);
    await kind.open();
    const C = await tab();
    errors.push(C.errors);
    await C.go(await A.ev("location.href"));
    await opened(C);
    await A.front();
    for (const t of [A, C]) await full(t);
    await letGo();
    check(await near(async () => (await Promise.all([A, C].map(seen))).includes(both)), `${name}, two pages waiting: one has it`, await Promise.all([A, C].map(seen)));
    await sleep(700);
    const first = await seen(A) === both ? A : C, second = first === A ? C : A;
    check(await seen(second) !== both && (await copies()).join() === both, "…the other leaves it alone meanwhile, and the copy is there", [await seen(second), await copies()]);
    await free(second);
    if (first === A) await A.replace("crash"); else { C.send("Page.crash").catch(() => {}); await sleep(200); await C.close(); }
    const rest = first === A ? C : A;
    await rest.front();
    check(await shows(rest), "…the first ended: the other has it", await seen(rest));
    check(await near(async () => (await kind.code()) === both) && await near(async () => !(await copies()).length), "…and it is in the board, with no copy left over", [await kind.code(), await copies()]);
    await C.close();
    // ---- the save takes its time (another tab writes to the files), and the page ends before it is written
    if (name === "a board of the files") {
      await ended(kind);
      await kind.open();
      await B.ev(`new Promise((is) => navigator.locks.request("sagebrush-workspace", () => { is(1); return new Promise((go) => { window.__write = go; }); }))`);
      await letGo();
      check(await shows(A), `${name}, the save waiting for its turn: the code is shown`, await seen(A));
      await sleep(700);
      check((await copies()).join() === both, "…not written yet: it is still beside the board", await copies());
      await A.replace("crash");
      await B.ev("(window.__write(), 1)");
      await kind.open();
      await there(`${name}, the page ended before it was written`);
    }
    // ---- a page that has saved before, its files closed under it (reset, or upgraded by a newer page): it can't keep the code, and
    // leaves it as it is
    if (name === "a board of the files") {
      await ended(kind);
      await kind.open();
      await write("b");
      await type(" MORE");
      await press("Escape");
      await saved();
      const was = await B.ev(`Object.entries(localStorage).find(([k]) => k.startsWith(${J(TYPED)})).join()`);
      await B.ev(`(new BroadcastChannel("sagebrush-workspace").postMessage({ from: "x", reset: { workspace: "x", generation: 0 } }), 1)`);
      check(await A.until(`window.sagebrush.workspace.list("/").then(() => false, () => true)`), "(the files closed under the page)");
      await letGo();
      await sleep(1500);
      check(await B.ev(`Object.entries(localStorage).find(([k]) => k.startsWith(${J(TYPED)}))?.join()`) === was, `${name}, closed under a page that waits for the code: it is as it was, beside the board`, await copies());
      await A.replace("crash");
      await B.go(origin + "/");
      await B.until("!!window.sagebrush?.workspace", 60000);
      await kind.open();
      await there(`${name}, then the page ended`);
    }
    // ---- the item left, the board refused
    await kind.begin();
    await write("k");
    await full(A);
    await type("\ny = 2");
    await near(async () => (await copies()).length > 0);
    await press("Escape");
    check(await A.until("window.__refused > 0") && await A.until("!document.querySelector('.board-editing')"), `${name}, code typed and left, the board refused`);
    await sleep(700);
    check((await copies()).join() === both, "…the code still is, beside it", await copies());
    await A.replace("crash");
    await kind.open();
    await there(`${name}, that page ended`);
  }
}
await typing("what is typed on a board is kept as it is typed", kept, refused);
