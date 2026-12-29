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

await typing("what is typed on a board is kept as it is typed", async ({ A, B, id, origin, tab, errors, check, agent, file, boards, node, has, inFile, press, type, saved, opened, start, again, write, FIELD, mark, same, label, title, where }) => {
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
    const want = [...(theirs ? ["w = 1"] : []), "x = 40", "y = 2", ...(typed ? ["z = 3"] : [])], says = (d) => J(node(d, "k").code.split("\n").sort()) === J(want);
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
});
