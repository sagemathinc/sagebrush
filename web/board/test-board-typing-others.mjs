// ci: web-browser/board-c order=163 runner=bun
// Something is written on a board and others change the very same meanwhile (web/board/shared-text.ts, edit.ts joinOpen,
// mount.ts), in headless Chromium: another tab, an agent, before and after what is typed was kept, with the field still
// open. What one person typed in one visit is one change, however often it was kept: both texts are in the file at its end,
// each once, and nothing that was only looked at comes back. Then at random (SEED=n, ROUNDS=n), against a model that says
// which texts must be there, and how often.
//   bun web/build.ts && CHROME=google-chrome bun web/board/test-board-typing-others.mjs   (SB_DIST: another built site)
import { typing, sleep, near, J, S } from "./test-board-typing-lib.mjs";
import { align } from "./words3.ts";

// (what each of the runs has)
const tools = (x) => {
  const { A, id, check, agent, file, node, press, type, saved, opened, again } = x;
  const KEPT = 1200; // (kept by then, and shown elsewhere)
  const LATER = 1500; // (nothing just left is followed any more)
  const text = (d, k = "b") => (d.pages ?? [d]).map((p) => node(p, k)?.text);
  const left = async (t = A) => { await t.until("!document.querySelector('.board-editing, .board-edge-editor')"); await saved(t); await sleep(300); await saved(t); };
  const escape = async (t = A) => { await t.front(); await press("Escape", 0, t); await left(t); };
  const enter = async () => { await press("Enter"); await left(); };
  const view = async () => { await A.ev(`window.sagebrush.board.editing(false), 1`); await left(); };
  const is = async (of, want, what) => { let got; check(await near(async () => J((got = of(await file()))) === J(want), 3000), what, got); };
  const shown = (f) => A.until(`(${f})(${S}.doc)`, 5000);
  const M = "a second note MINE", T = "by the other writer";
  const all = async (text, t = A) => { await press("a", 2, t); await type(text, t); };
  const remove = `(d) => { d.nodes = d.nodes.filter((n) => n.id !== "b"); d.edges = []; }`;
  const reload = async () => { await A.send("Page.reload"); await sleep(300); await again(); await saved(); };
  const once = (t, words) => words.map((w) => t.split(w).length - 1).every((n) => n === 1);
  return { ...x, KEPT, LATER, text, left, escape, enter, view, is, shown, M, T, all, remove, reload, once };
};
// ==== what is written in replaced or taken away elsewhere, as it is written or left
async function replaced(x) {
  const { A, agent, press, type, start, write, label, title, KEPT, text, left, escape, enter, is, shown, M, T } = tools(x);
  for (const [when, wait] of [["not kept yet", 0], ["kept", KEPT]]) {
    // ---- the same text replaced
    await start();
    await write("b");
    await type(" MINE");
    await sleep(wait);
    await agent(`(d) => { d.nodes.find((n) => n.id === "b").text = ${J(T)}; }`);
    await shown(`(d) => JSON.stringify(d).includes(${J(T)})`);
    await escape();
    await is(text, [M + "\n\n" + T], `a note typed in, ${when}, replaced elsewhere: both texts, each once`);
    await start();
    await label();
    await type(" MINE");
    await sleep(wait);
    await agent(`(d) => { d.edges[0].label = "THEIRS"; }`);
    await shown(`(d) => JSON.stringify(d).includes("THEIRS")`);
    await enter();
    await is((d) => d.edges.map((e) => e.label), ["then MINE / THEIRS"], `an arrow's label, ${when}: the same`);
    // ---- the same as it is left, which it isn't known by here yet
    for (const [what, open, edit, of, leave, want] of [
      ["a note typed in", () => write("b"), `d.nodes.find((n) => n.id === "b").text = "THEIRS"`, text, escape, [M + "\n\nTHEIRS"]],
      ["an arrow's label", label, `d.edges[0].label = "THEIRS"`, (d) => d.edges.map((e) => e.label), enter, ["then MINE / THEIRS"]],
      ["the title", async () => { await title(); await press("End"); }, `d.title = "THEIRS"`, (d) => d.title, enter, "Shared MINE"],
    ]) {
      await start();
      await open();
      await type(" MINE");
      await sleep(wait);
      await agent(`(d) => { ${edit}; }`);
      await leave();
      await is(of, want, `${what}, ${when}, replaced elsewhere just as it is left: ${what === "the title" ? "it is the person's" : "both"}`);
    }
    // ---- what it is of taken away
    await start();
    await write("b");
    await type(" MINE");
    await sleep(wait);
    await agent(`(d) => { d.nodes = d.nodes.filter((n) => n.id !== "b"); d.edges = []; }`);
    await sleep(400);
    await escape();
    await is(text, [M], `a note typed in, ${when}, deleted elsewhere: it is there, with what was typed`);
    await start();
    await agent(`(d) => { d.pages = [{ id: "one", nodes: d.nodes, edges: d.edges }, { id: "two", nodes: [{ id: "b", text: "unrelated", x: 0, y: 0 }] }]; delete d.nodes; delete d.edges; }`);
    await A.until(`${S}.doc.pages?.length === 2`);
    await write("b");
    await type(" MINE");
    await sleep(wait);
    await agent(`(d) => { d.pages.shift(); }`);
    await sleep(400);
    if (await A.ev("!!document.querySelector('.board-editing')")) await press("Escape");
    await left();
    await is((d) => text(d).sort(), [M, "unrelated"], `a note typed in, ${when}, its page deleted elsewhere: that page is there with it, and the other as it was`);
    await start();
    await label();
    await type(" MINE");
    await sleep(wait);
    await agent(`(d) => { d.edges = []; }`);
    await sleep(400);
    await enter();
    await is((d) => d.edges.map((e) => e.label), ["then MINE"], `an arrow's label typed, ${when}, the arrow deleted elsewhere: it is there, once`);
  }
}
// ==== …or as its page goes; only looked at; texts that hold one another by chance
async function ended(x) {
  const { A, check, agent, node, press, type, saved, start, again, write, label, KEPT, LATER, text, left, escape, view, is, shown, M, all, remove, reload } = tools(x);
  // ---- only looked at
  for (const [what, open, gone, of, want] of [
    ["an arrow", label, `d.edges = []`, (d) => d.edges ?? [], []],
    ["a note", () => write("b"), `d.nodes = d.nodes.filter((n) => n.id !== "b"); d.edges = []`, text, [undefined]],
  ]) {
    await start();
    await open();
    await agent(`(d) => { ${gone}; }`);
    await sleep(500);
    await view();
    await is(of, want, `${what} opened, nothing typed, deleted elsewhere: it doesn't come back`);
  }
  // ---- a note typed in and kept, deleted elsewhere just as it is left, or as the page goes
  for (const ms of [0, 45, 400]) for (const [what, leave] of [["left", async (gone) => { if (gone) { await sleep(ms); await press("Escape"); } else { await press("Escape"); await sleep(ms); await agent(remove); } }], ["the page reloaded", async () => { await sleep(ms); await reload(); }]]) for (const gone of what === "left" ? [true, false] : [true]) {
    await start();
    await write("b");
    await type(" MINE");
    await sleep(KEPT);
    if (gone) await agent(remove);
    await leave(gone);
    if (what === "left") await left();
    await sleep(LATER);
    await saved();
    await is(text, [M], `a note typed in and kept, ${gone ? `deleted elsewhere, and ${what} ${ms} ms later` : `left, and deleted elsewhere ${ms} ms later`}: it is there`);
    await again();
    await is(text, [M], "…and at the next opening");
  }
  // ---- words the note has already typed once more, after something else was typed in it, as the page ends
  for (const [how, ends] of [["reloaded", () => A.send("Page.reload")], ["closed", () => A.replace()]]) for (const ms of [0, 200, 400]) {
    await start();
    await write("b");
    for (let i = 0; i < 13; i++) await press("ArrowLeft");
    await type("MY ");
    await sleep(KEPT);
    await press("End", 2);
    await type("\nnote");
    await sleep(ms);
    await ends();
    await sleep(300);
    const got = node(await again(), "b").text;
    await saved();
    check(got === "MY a second note\nnote", `a line of a word that is there already, the page ${how} ${ms} ms later: it is there`, got);
    await is(text, ["MY a second note\nnote"], "…and in the file");
  }
  // ---- texts that hold one another by chance: never one made of two
  for (const [mine, theirs, more, want] of [["10", "Budget 100 USD", "5", "105\n\nBudget 100 USD"], ["red", "credit card", " paint", "red paint\n\ncredit card"], ["10", "costs 10 USD", "5", "105\n\ncosts 10 USD"]]) {
    await start();
    await write("b");
    await all(mine);
    await sleep(KEPT);
    await agent(`(d) => { d.nodes.find((n) => n.id === "b").text = ${J(theirs)}; }`);
    await sleep(400);
    await type(more);
    await escape();
    await is(text, [want], `a note made ${J(mine)}, replaced by ${J(theirs)} elsewhere, typed on: both, whole`);
  }
  for (let i = 0; i < 2; i++) for (const ms of [0, 45, 400]) {
    await start();
    await agent(`(d) => { d.nodes.find((n) => n.id === "b").text = "Buy"; }`);
    await shown(`(d) => d.nodes.find((n) => n.id === "b").text === "Buy"`);
    await write("b");
    await type(" tea");
    await agent(`(d) => { d.nodes.find((n) => n.id === "b").text = "Buy steak"; }`);
    await sleep(ms);
    await reload();
    await is(text, ["Buy tea steak"], `a word added here, one that holds it elsewhere, the page reloaded ${ms} ms later: both`);
  }
  await start();
  await write("k");
  await all("rate = 2");
  await sleep(KEPT);
  await A.replace("crash");
  await agent(`(d) => { d.nodes.find((n) => n.id === "k").code = "tax_rate = 20"; }`);
  await again();
  await is((d) => node(d, "k").code, "rate = 2\n\ntax_rate = 20", "code typed on a page that ended, changed meanwhile: both");
}
// ==== taken back; typed on; the page reloaded
async function back(x) {
  const { A, check, agent, boards, node, press, type, saved, start, again, write, label, TITLE, title, KEPT, LATER, text, left, is, M } = tools(x);
  // ---- a title or a label typed in and taken back (Escape), replaced elsewhere just before or after: theirs
  for (const [ms, kept, first] of [[0, true, true], [45, true, true], [100, true, true], [400, true, true], [0, true, false], [45, true, false], [45, false, true]]) for (const [what, open, replace, of] of [
    ["the title", async () => { await title(); await press("End"); }, `(d) => { d.title = "THEIRS"; }`, (d) => d.title],
    ["an arrow's label", label, `(d) => { d.edges[0].label = "THEIRS"; }`, (d) => d.edges[0].label],
  ]) {
    await start();
    await open();
    await type(" MINE");
    if (kept) await sleep(KEPT);
    if (first) await agent(replace);
    else await press("Escape");
    await sleep(ms);
    if (first) await press("Escape");
    else await agent(replace);
    await left();
    await sleep(LATER);
    await saved();
    await is(of, "THEIRS", `${what} typed${kept ? ", kept" : ""} and taken back, replaced elsewhere ${ms} ms ${first ? "before" : "after"}: theirs`);
  }
  // ---- replaced, and typed on; the page reloaded with it open
  await start();
  await title();
  await press("End");
  await type(" Mine");
  await sleep(KEPT);
  await agent(`(d) => { d.title = "replacement"; }`);
  await sleep(400);
  await type(" MORE");
  await sleep(KEPT);
  await A.send("Page.reload");
  await sleep(300);
  await again();
  await is((d) => d.title, "Shared Mine MORE", "the title typed, replaced elsewhere, typed on: it is the person's");
  await start();
  await label();
  await type(" Mine");
  await sleep(KEPT);
  await agent(`(d) => { d.edges[0].label = "replacement"; }`);
  await sleep(400);
  await type(" MORE");
  await sleep(KEPT);
  await A.send("Page.reload");
  await sleep(300);
  await again();
  await is((d) => d.edges.map((e) => e.label), ["then Mine MORE / replacement"], "an arrow's label, the same: both, each once");
  // ---- another writes just as the page goes, which doesn't know of it yet
  for (const [what, edit, want] of [["another item", `d.nodes.find((n) => n.id === "c").text = "THEIRS"`, [M, "THEIRS"]], ["the same note", `d.nodes.find((n) => n.id === "b").text += " THEIRS"`, ["a second note MINE THEIRS", "a third note"]]]) for (let i = 0; i < 3; i++) {
    await start();
    const had = (await boards()).length;
    await write("b");
    await type(" MINE");
    await agent(`(d) => { ${edit}; }`);
    await A.send("Page.reload");
    await sleep(300);
    await again();
    await is((d) => [text(d)[0], text(d, "c")[0]], want, `${what} changed elsewhere just as the page is reloaded: both are there`);
    check((await boards()).length === had, "…in one board", await boards());
  }
  // ---- a title emptied
  await start();
  await title();
  await press("End");
  await type(" Name");
  await sleep(KEPT);
  await press("a", 2);
  await A.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
  await sleep(KEPT);
  check(await A.ev(`document.querySelector(${J(TITLE + " input")}).value === ""`), "(the title emptied)");
  await A.send("Page.reload");
  await sleep(300);
  await again();
  await is((d) => d.title ?? null, null, "a title emptied, and the page reloaded: the board has none, as Enter would have it");
  // ---- an answer still being composed as the page goes
  await start();
  await A.ev(`document.querySelector(".board-ask-text").focus(), 1`);
  await type("done");
  await A.send("Input.imeSetComposition", { text: "にほん", selectionStart: 3, selectionEnd: 3 });
  await A.send("Page.reload");
  await sleep(300);
  await again();
  await is((d) => node(d, "q").answer, "done", "a question's answer, with an input method at work as the page is reloaded: what was typed before");
}
// ==== two tabs, an agent who adds to what is typed, and code that isn't to run
async function tabs(x) {
  const { A, id, origin, tab, errors, check, agent, file, node, type, opened, start, write, text, escape, is, once } = tools(x);
  // ---- two tabs, in turn
  const C = await tab();
  errors.push(C.errors);
  const both = async () => { await C.go(`${origin}/board/?doc=local:${id}`); await opened(C); };
  await start();
  await both();
  await write("b");
  await write("b", C);
  for (const i of [0, 1]) for (const [t, w] of [[A, " A"], [C, " C"]]) { await t.front(); await type(w + i, t); await sleep(950); }
  await escape();
  await escape(C);
  // (a machine so busy that both are kept at one moment: one after the other, on the line)
  const turns = [["a second note A0 A1", "a second note C0 C1"], ["a second note A0 A1 C0 C1"], ["a second note C0 C1 A0 A1"]].map((l) => J(l));
  let said;
  check(await near(async () => turns.includes(J((said = text(await file())[0].split("\n\n").sort()))), 3000), "two tabs write in one note in turn: both texts, each once, and no draft of either", said);
  await start();
  await both();
  await write("k");
  await write("k", C);
  for (const i of [0, 1]) for (const [t, w] of [[A, "\n# A"], [C, "\n# C"]]) { await t.front(); await type(w + i, t); await sleep(950); }
  await escape();
  await escape(C);
  await is((d) => node(d, "k").code.split("\n").sort(), ["# A0", "# A1", "# C0", "# C1", "x = 40"], "…in one code item: each line once");
  await C.close();
  // ---- an agent who adds to what is being written
  for (const [k, sep] of [["b", "\n"], ["b", " "], ["k", "\n# "]]) {
    await start();
    await write(k);
    const words = [];
    for (let i = 0; i < 3; i++) {
      await type(`${k === "k" ? "\n# " : " "}A${i}z`);
      await sleep(i ? 900 : 200);
      await agent(`(d) => { const n = d.nodes.find((n) => n.id === ${J(k)}); n[${J(k === "k" ? "code" : "text")}] += ${J(sep + `G${i}z`)}; }`);
      await sleep(i ? 100 : 900);
      words.push(`A${i}z`, `G${i}z`);
    }
    await escape();
    let got;
    check(await near(async () => once((got = node(await file(), k)[k === "k" ? "code" : "text"]), [...words, k === "k" ? "x = 40" : "a second note"]), 3000), `an agent adds ${J(sep)}… to ${k === "k" ? "code" : "a note"} three times while it is typed in: each word once`, got);
  }

  // ---- a change made elsewhere to code that is open here waits for Run, where the page can't confine it
  const paused = `!document.querySelector('[data-sbb="runpaused"]').hidden`, out = `window.sagebrush.board.outputs().then((os) => os.find((x) => x.id === "k")?.output ?? "")`;
  for (const typed of [false, true]) for (const [how, edit] of [["by the page's own edit", (f) => A.ev(`window.sagebrush.board.edit(${f}).then(() => 1)`)], ["in the file", agent]]) {
    await start();
    await agent(`(d) => { d.nodes.find((n) => n.id === "k").code = "print('was', 1)"; }`);
    await A.go(`${origin}/board/?runner=0&doc=local:${id}`);
    await opened(A);
    if (await A.until(paused, 5000)) await A.ev(`document.querySelector('[data-sbb="runpaused"]').click(), 1`);
    check(await A.until(`${out}.then((o) => o.includes("was 1"))`, 60000), "(the board's code allowed, and run)");
    await write("k");
    if (typed) { await type("\nprint('mine', 2)"); await sleep(700); }
    await edit(`(d) => { d.nodes.find((n) => n.id === "k").code = "print('theirs', 3)"; }`);
    await sleep(700);
    await escape();
    await sleep(2500);
    const got = [await A.ev(out), await A.ev(paused)];
    check(!/theirs|mine/.test(got[0]) && got[1], `code open here${typed ? " and typed in" : ""}, changed ${how}: not run as it is left, and Run is offered`, got);
    const code = node(await file(), "k").code;
    check(once(code, ["theirs", ...(typed ? ["mine"] : [])]) && /mine/.test(code) === typed, "…with all of it there", code);
  }
}
// ==== corrected elsewhere again and again; kept, and nothing typed for a while: theirs stands, in the open field too; and what
// is typed corrected by the person, between what others put around it
async function after(x) {
  const { A, check, agent, node, press, type, saved, start, again, write, label, title, KEPT, LATER, text, left, escape, enter, is, all, remove } = tools(x);
  const QUIET = 4500; // (kept, and nothing typed for 3 s)
  const field = `(() => { const e = document.activeElement; return (e.value ?? e.innerText).replace(/\\u200b/g, ""); })()`;
  const fix = (of) => `(d) => { const n = ${of[0]}; n.${of[1]} = n.${of[1]}.replaceAll("shoud", "should"); }`, W0 = "We shoud meet at noon", W1 = "We should meet at noon";
  const items = {
    "a note": [() => write("b"), [`d.nodes.find((n) => n.id === "b")`, "text"], (d) => node(d, "b")?.text, escape],
    "an arrow's label": [label, ["d.edges[0]", "label"], (d) => d.edges[0]?.label, enter],
    "the title": [async () => { await title(); }, ["d", "title"], (d) => d.title, enter],
  };
  // ---- the same correction three times
  for (const [what, want] of [["a note", W0 + "\n\n" + W1], ["an arrow's label", W0 + " / " + W1], ["the title", W0]]) {
    const [open, of, says, leave] = items[what];
    await start();
    await open();
    await all(W0);
    await sleep(KEPT);
    for (let i = 0; i < 3; i++) { await agent(fix(of)); await sleep(100); }
    await leave();
    await is(says, want, `${what} just typed, corrected elsewhere three times, 100 ms apart: ${what === "the title" ? "it is the person's" : "both, each once"}`);
  }
  for (const what of ["a note", "an arrow's label", "the title"]) {
    const [open, of, says, leave] = items[what];
    await start();
    await open();
    await all(W0);
    for (let i = 0; i < 8; i++) await press("ArrowLeft");
    for (let i = 0; i < 3; i++) { await sleep(i ? 4000 : QUIET); await agent(fix(of)); }
    await is(says, W1, `${what} typed, corrected elsewhere three times, 4 s apart, the first after 4 s: as corrected`);
    check(await A.until(`(${field} ?? "").trim() === ${J(W1)}`, 3000), "…in the open field too", await A.ev(field));
    await type(" up");
    await leave();
    await is(says, "We should meet up at noon", "…its caret where it was: typed on there");
  }
  // ---- corrected elsewhere, then here to the very same words: once
  for (const what of ["a note", "an arrow's label"]) {
    const [open, of, says, leave] = items[what];
    await start();
    await open();
    await all(W0);
    await sleep(KEPT);
    await agent(fix(of));
    await sleep(300);
    await all(W1);
    await leave();
    await is(says, W1, `${what} corrected elsewhere, then here to the same words: once`);
  }
  // ---- the same, taken away
  const says = (t) => A.until(`document.body.innerText.includes(${J(t)})`, 3000), GONE = "What you had open was deleted elsewhere.";
  for (const [what, open, edit, of, want, closes] of [
    ["a note's text", () => write("b"), `delete d.nodes.find((n) => n.id === "b").text`, (d) => [!!node(d, "b"), node(d, "b")?.text], [true, undefined], false],
    ["a note", () => write("b"), remove.slice(remove.indexOf("{") + 1, -1), text, [undefined], true],
    ["an arrow", label, "d.edges = []", (d) => (d.edges ?? []).length, 0, true],
  ]) {
    await start();
    await open();
    await type(" MINE");
    await sleep(QUIET);
    await agent(`(d) => { ${edit}; }`);
    if (closes) check(await A.until("!document.querySelector('.board-editing, .board-edge-editor')", 3000), `${what} typed in and kept, deleted elsewhere 4 s later: it closes`);
    else check(await A.until(`(${field} ?? "").trim() === ""`, 3000), `${what} typed and kept, deleted elsewhere 4 s later: the open field is empty`, await A.ev(field));
    if (closes) check(await says(GONE), "…and that is said", await A.ev("document.body.innerText.slice(-300)"));
    if (closes) await left(); else await escape();
    await sleep(LATER);
    await saved();
    await is(of, want, "…and it doesn't come back");
  }
  await start();
  await agent(`(d) => { d.pages = [{ id: "one", nodes: d.nodes, edges: d.edges }, { id: "two", nodes: [{ id: "b", text: "unrelated", x: 0, y: 0 }] }]; delete d.nodes; delete d.edges; }`);
  await A.until(`${S}.doc.pages?.length === 2`);
  await write("b");
  await type(" MINE");
  await sleep(QUIET);
  await agent(`(d) => { d.pages.shift(); }`);
  await A.until("!document.querySelector('.board-editing')", 3000);
  await left();
  await is(text, ["unrelated"], "a note typed in and kept, its page deleted elsewhere 4 s later: it doesn't come back");
  // ---- another text typed over it, theirs put around it, and it is corrected: nothing of its earlier wording is left
  const nine = "Meeting at 9";
  for (const [what, was, edits, want] of [
    ["a paragraph after it", nine, [`+= "\\n\\nRoom A"`], (t) => t + "\n\nRoom A"],
    ["a paragraph before it", nine, [`= "Room A\\n\\n" + n.text`], (t) => "Room A\n\n" + t],
    ["another paragraph, changed after", nine, [`+= "\\n\\nRoom A"`, `= n.text.replace("Room A", "Room B")`], (t) => t + "\n\nRoom B"],
  ]) for (const times of [1, 3]) {
    await start();
    await write("b");
    await all(was);
    await sleep(KEPT);
    for (const e of edits) { await agent(`(d) => { const n = d.nodes.find((n) => n.id === "b"); n.text ${e}; }`); await sleep(300); }
    let t = was;
    for (const w of ["10", "11", "12"].slice(0, times)) {
      // (the word at its end, where the caret still is)
      await A.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
      if (t !== was) await A.send("Input.dispatchKeyEvent", { type: "rawKeyDown", key: "Backspace", code: "Backspace", windowsVirtualKeyCode: 8 });
      await type(w);
      t = "Meeting at " + w;
      await sleep(KEPT);
    }
    await escape();
    await is((d) => node(d, "b").text, want(t), `a note replaced here, ${what} elsewhere, corrected here ${times === 1 ? "once" : "three times"}: as corrected, with theirs`);
    const now = node(await again(), "b").text;
    check(now === want(t), "…and as it is opened again", now);
  }
}
// ==== typed as what others wrote waits for its pictures, or for KaTeX, to be drawn
async function meanwhile(x) {
  const { A, check, agent, node, held, press, type, start, write, label, title, KEPT, text, left, escape, enter, is, all } = tools(x);
  const QUIET = 4500; // (kept, and nothing typed for 3 s)
  const W0 = "We shoud meet", W1 = "We should meet", fix = (of) => `${of} = ${of}.replaceAll("shoud", "should");`;
  // (an agent's change, with another item that needs what is held back; `then` is done in the wait)
  const waiting = async (how, edit, then) => {
    const h = held[how];
    await h.hold();
    await agent(`(d) => { ${edit} { const n = (d.pages?.at(-1) ?? d).nodes.find((n) => n.id === "c"); ${h.put} } }`);
    check(await h.wait(), `(${how} is held back)`);
    await then();
    await h.go();
    await sleep(300);
  };
  const items = {
    "a note": [() => write("b"), `d.nodes.find((n) => n.id === "b").text`, (d) => node(d, "b")?.text, escape, W0 + " up\n\n" + W1],
    "an arrow's label": [label, "d.edges[0].label", (d) => d.edges[0]?.label, enter, W0 + " up / " + W1],
    "the title": [title, "d.title", (d) => d.title, enter, W0 + " up"],
  };
  for (const how of Object.keys(held)) for (const what of Object.keys(items)) {
    const [open, of, says, leave, want] = items[what];
    await start();
    await open();
    await all(W0);
    await sleep(QUIET);
    await waiting(how, fix(of), async () => { await type(" u"); await type("p"); });
    await leave();
    await is(says, want, `${what} kept, corrected elsewhere 4 s later, typed on while ${how} is waited for: nothing typed is lost`);
  }
  for (const what of Object.keys(items)) {
    const [open, of, says, leave, want] = items[what];
    await start();
    await open();
    await all(W0);
    await sleep(QUIET);
    await waiting("KaTeX", fix(of), () => A.send("Input.imeSetComposition", { text: " up", selectionStart: 3, selectionEnd: 3 }));
    await type(" up");
    await leave();
    await is(says, want, `…${what}, an input method at work in the wait`);
    await start();
    await open();
    await waiting("KaTeX", `${of} = "by the other writer";`, async () => { await all("MINE"); });
    await leave();
    await is(says, what === "the title" ? "MINE" : what === "a note" ? "MINE\n\nby the other writer" : "MINE / by the other writer", `…${what} only opened, typed in first in the wait`);
    await start();
    await open();
    await all(W0);
    await sleep(QUIET);
    await waiting("KaTeX", fix(of), async () => {});
    await leave();
    await is(says, W1, `…${what}, nothing typed in the wait: as corrected`);
  }
  for (const [what, open, edit, want, leave] of [
    ["a note", () => write("b"), `d.nodes = d.nodes.filter((n) => n.id !== "b"); d.edges = [];`, "a second note MINE up", escape],
    ["an arrow", label, "d.edges = [];", "then MINE up", enter],
  ]) for (const first of [" MINE", ""]) {
    await start();
    await open();
    if (first) { await type(first); await sleep(QUIET); }
    await waiting("KaTeX", edit, () => type(first ? " up" : " MINE up"));
    await leave();
    await is(what === "a note" ? text : (d) => [d.edges?.[0]?.label], [want], `${what} ${first ? "typed in and kept" : "only opened"}, deleted elsewhere${first ? " 4 s later" : ""}, typed in while KaTeX is waited for: it stays, with all of it`);
  }
  for (const [what, first, want] of [["nothing open", "", "a second note up"], ["a note typed in and kept", " MINE", "a second note MINE up"]]) {
    await start();
    await agent(`(d) => { d.pages = [{ id: "one", nodes: d.nodes, edges: d.edges }, { id: "two", nodes: [{ id: "c", text: "unrelated", x: 0, y: 0 }] }]; delete d.nodes; delete d.edges; }`);
    await A.until(`${S}.doc.pages?.length === 2`);
    if (first) { await write("b"); await type(first); await sleep(QUIET); }
    await waiting("KaTeX", `d.pages.shift();`, async () => { await A.until("!document.querySelector('.board-editing')", 3000); await write("b"); await type(" up"); });
    await escape();
    await is((d) => d.pages?.map((p) => node(p, "b")?.text ?? null), [want, null], `${what}, its page deleted elsewhere${first ? " 4 s later" : ""}, a note opened there and typed in while KaTeX is waited for: the page stays, with all of it`);
  }
}
// ==== at random
async function atRandom(x) {
  const { A, check, agent, file, boards, node, press, type, saved, opened, start, again, write, label, title, left, view, is, all } = tools(x);
  // ---- at random
  const seed = Number(process.env.SEED) || Math.floor(Math.random() * 1e9), rounds = Number(process.env.ROUNDS) || 10;
  let r32 = seed;
  const rnd = (n) => { r32 = (r32 + 0x6d2b79f5) | 0; let t = Math.imul(r32 ^ (r32 >>> 15), 1 | r32); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) % n; };
  console.log(`  at random: seed ${seed}, ${rounds} rounds`);
  const count = (t, w) => (t ?? "").split(/\s+|(?<=\S)\/(?=\s)/).filter((x) => x === w).length, wrong = [], had = (await boards()).length;
  let n = 0, words = 0, theirs = 0;
  for (let round = 0; round < rounds; round++) {
    const kind = ["note", "note", "label", "title"][rnd(4)], log = [kind], sep = kind === "note" ? "\n\n" : " / ";
    let was = { note: "a second note", label: "then", title: "Shared" }[kind];
    await start();
    await agent(`(d) => { d.pages = [{ id: "one", nodes: d.nodes.filter((n) => "abc".includes(n.id)), edges: d.edges }, { id: "two", nodes: [{ id: "b", text: "unrelated", x: 0, y: 0 }] }]; delete d.nodes; delete d.edges; }`);
    await A.until(`${S}.doc.pages?.length === 2`);
    await { note: () => write("b"), label, title: async () => { await title(); await press("End"); } }[kind]();
    // (the model: what is typed; what the others' text is, whole or added to it; whether what it is of was taken away)
    let mine = was, whole = null, added = [], gone = null, open = true, c = "a third note";
    const f = kind === "note" ? `d.pages[0].nodes.find((n) => n.id === "b")` : kind === "label" ? "d.pages[0].edges[0]" : "d", key = kind === "note" ? "text" : kind;
    let typedAt = Date.now(), own = false;
    for (let i = 1 + rnd(6); i > 0 && open; i--) {
      if (rnd(5) < 3) { const w = ` m${n++}`; words++; mine += w; if (own) await press("End", 2); await type(w); typedAt = Date.now(); log.push("types" + w); }
      else {
        // (nothing typed for a while: what is there is a text as any, and what they make of it is what it says)
        const quiet = Date.now() - typedAt > 2500;
        if (quiet) { await sleep(5000 - (Date.now() - typedAt)); log.push("quiet"); }
        const op = gone ? "other" : ["whole", "whole", "add", "add", "other", "item", "page"][rnd(kind === "title" ? 5 : 7)], w = `t${n++}`;
        theirs++;
        if (op === "whole") { whole = `${w} is theirs`; added = []; await agent(`(d) => { ${f}.${key} = ${J(whole)}; }`); }
        if (op === "add" && kind !== "title") { added.push(w); await agent(`(d) => { ${f}.${key} += ${J((kind === "note" && rnd(2) ? "\n" : " ") + w)}; }`); }
        if (op === "other") { c = w; await agent(`(d) => { for (const p of d.pages) for (const n of p.nodes) if (n.id === "c") n.text = ${J(w)}; }`); }
        if (op === "item") await agent(kind === "note" ? `(d) => { const p = d.pages[0]; p.nodes = p.nodes.filter((n) => n.id !== "b"); p.edges = []; }` : `(d) => { d.pages[0].edges = []; }`);
        if (op === "page") await agent(`(d) => { d.pages.shift(); }`);
        if (op === "item" || op === "page") { gone = op; await sleep(400); open = await A.ev(`!!document.querySelector(${J(kind === "note" ? ".board-editing" : ".board-edge-editor")})`); }
        log.push(op + " " + w);
        // (…once it is shown: what is typed before that is put beside it)
        if (quiet && op !== "other") { if (!gone) was = (await file().then((d) => (kind === "note" ? d.pages[0].nodes.find((n) => n.id === "b")?.text : kind === "label" ? d.pages[0].edges[0]?.label : d.title))); mine = was; whole = null; added = []; own = true; await sleep(400); }
      }
      const ms = rnd(2) ? rnd(200) : 600 + rnd(900);
      await sleep(ms); log.push(ms);
    }
    // (a title stays open in View, until it is left)
    let end = ["left", kind === "title" ? "left" : "view", "reload", "cancel"][rnd(kind === "note" ? 3 : 4)];
    if (end === "reload") { await sleep(900); await A.send("Page.reload"); await sleep(300); await opened(A); await saved(); }
    else if (open) { if (end === "view") await view(); else { await press(end === "cancel" || kind === "note" ? "Escape" : "Enter"); await left(); } }
    else if (end === "cancel") end = "left";
    log.push(end);
    await sleep(500);
    const d = await file(), typed = mine !== was && end !== "cancel", one = d.pages?.find((p) => p.id === "one"), of = kind === "note" ? one?.nodes.filter((n) => n.id === "b") : kind === "label" ? one?.edges : [d], bad = [];
    const is = (ok, what) => { if (!ok) bad.push(what); };
    if (gone && !typed) is(gone === "page" ? !one : !of?.length, "it came back");
    else if (!is(of?.length === 1, "it isn't there once") && of?.length) {
      const got = of[0][key], others = [...(whole ?? was).split(" "), ...added];
      if (typed && !added.length && !gone) is([mine + sep + whole, whole + sep + mine].includes(got) || (got === mine && (whole === null || kind === "title")), "not both texts");
      if (!typed && !added.length) is(got === (whole ?? was), "not theirs");
      for (const w of typed ? mine.slice(was.length + 1).split(" ") : []) is(count(got, w) === 1, `${w} ${count(got, w)} times`);
      if (kind !== "title" || !typed) for (const w of whole !== null ? others : added) is(count(got, w) === 1 || (gone && count(got, w) === 0), `${w} ${count(got, w)} times`);
      if (whole !== null || added.length) is(count(got, was.split(" ")[0]) <= 2, "copies of itself");
      if (!typed && !own) is(!/\bm\d/.test(got), "what was taken back");
      if (bad.length) bad.push(got);
    }
    const two = d.pages?.find((p) => p.id === "two") ?? d;
    is(two.nodes.length === 1 && two.nodes[0].text === "unrelated", "the other page");
    const beside = one?.nodes.find((n) => n.id === "c")?.text;
    // (a page that was deleted is there for what was typed on it)
    is(!one || beside === c || (gone === "page" && beside === undefined), "another note");
    is((await boards()).length === had, "a second board");
    is(J(await A.ev(`${S}.doc.pages ?? ${S}.doc.nodes`)) === J(d.pages ?? d.nodes), "the page and the file differ");
    if (process.env.TRACE) console.log(J([round, bad, log]), await A.ev(`JSON.stringify(window.sagebrush.saveLog().slice(-4))`));
    if (bad.length) wrong.push([round, bad, log]);
  }
  check(!wrong.length, `at random (seed ${seed}): ${words} words typed and ${theirs} changes by another writer with the field open, in ${rounds} rounds: every text there, as often as it must be`, wrong);

  // ---- at random, of few short words that hold one another: what is typed is there in one piece as typed (a stretch of it, if
  // the others added around it), and what the others wrote; no word is made of two; and a note, a label or code that something
  // was typed in is there, whenever another took it away
  const V = ["a", "aa", "ab", "1", "10", "100", "tea", "steak"], chance = Number(process.env.CHANCE) || rounds, bad2 = [];
  const split = (t) => (t ?? "").match(/\S+/g) ?? [], some = (k) => Array.from({ length: 1 + rnd(k) }, () => V[rnd(V.length)]).join(" ");
  const piece = (a, b) => (" " + split(a).join(" ") + " ").includes(" " + split(b).join(" ") + " ");
  for (let round = 0; round < chance; round++) {
    const kind = ["note", "note", "note", "label", "code"][rnd(5)], key = { note: "text", label: "label", code: "code" }[kind], log = [kind];
    let was = some(2), typedAt = Date.now();
    const at = kind === "label" ? "d.edges[0]" : `d.nodes.find((n) => n.id === ${J(kind === "note" ? "b" : "k")})`, got = (d) => (kind === "label" ? d.edges?.[0]?.label : node(d, kind === "note" ? "b" : "k")?.[key]);
    await start();
    await agent(`(d) => { d.edges = [{ from: "a", to: "c", label: ${J(was)} }]; d.nodes.find((n) => n.id === "b").text = ${J(was)}; d.nodes.find((n) => n.id === "k").code = ${J(was)}; }`);
    await A.until(`${S}.doc.edges[0].label === ${J(was)}`);
    await A.ev(`window.board.render(), 1`);
    await sleep(300);
    await (kind === "label" ? label() : write(kind === "note" ? "b" : "k"));
    await press("End");
    let mine = was, theirs = null, gone = false, more = false, open = true, known = new Set(split(was));
    const says = new Set([was]);
    const say = (t) => { for (const w of split(t)) known.add(w); log.push(t); return t; };
    for (let i = 1 + rnd(4); i > 0 && open; i--) {
      if (rnd(5) < 3 || gone) {
        if (rnd(2)) { const w = rnd(3) ? " " + V[rnd(V.length)] : "0a51"[rnd(4)]; mine += w; await type(w); } else { mine = some(2); await all(mine); }
        typedAt = Date.now();
        says.add(say(mine));
        more ||= gone; // (written on: there again, whatever it says in the end)
        await sleep(rnd(2) ? rnd(100) : 600 + rnd(600));
        // (the very text there was: nothing typed, and it closes)
        if (gone && mine === was) { await sleep(400); open = await A.ev(`!!document.querySelector(${J(kind === "label" ? ".board-edge-editor" : ".board-editing")})`); }
      } else {
        const quiet = Date.now() - typedAt > 2500;
        if (quiet) { await sleep(5000 - (Date.now() - typedAt)); log.push("quiet"); }
        const op = rnd(4), w = some(2);
        if (op === 0) { gone = true; theirs = null; log.push("gone"); await agent(kind === "label" ? `(d) => { d.edges = []; }` : `(d) => { d.nodes = d.nodes.filter((n) => n.id !== ${J(kind === "note" ? "b" : "k")}); }`); }
        // (the very text it says by then is no change of theirs)
        else { theirs = op !== 1 && got(await file()) === w ? null : w; say((op === 1 ? "+ " : "= ") + w); await agent(op === 1 ? `(d) => { const n = ${at}; if (n) n.${key} += ${J(" " + w)}; }` : `(d) => { const n = ${at}; if (n) n.${key} = ${J(w)}; }`); }
        // (a text as any by then: what they made of it is what it says)
        if (quiet) { if (!gone) was = got(await file()); mine = was; theirs = null; await sleep(500); await press("End", 2); }
        await sleep(rnd(3) ? rnd(100) : 500);
        open = await A.ev(`!!document.querySelector(${J(kind === "label" ? ".board-edge-editor" : ".board-editing")})`);
      }
    }
    const end = ["Escape", "Escape", "reload", "closed"][rnd(4)], late = !gone && rnd(3) === 0 && Date.now() - typedAt < 2000;
    log.push(end);
    if (open && end === "Escape") await press(kind === "label" ? "Enter" : "Escape");
    // (taken away just after: if it is known here by then what was typed is in it, and it stays a moment)
    if (late && end === "Escape" && open) { const ms = rnd(100); await sleep(ms); log.push("gone " + ms); gone = true; theirs = null; await agent(kind === "label" ? `(d) => { d.edges = []; }` : `(d) => { d.nodes = d.nodes.filter((n) => n.id !== ${J(kind === "note" ? "b" : "k")}); }`); }
    if (end === "closed") await A.replace();
    if (end === "Escape") { await left(); await sleep(1300); await saved(); } else { if (end === "reload") await A.send("Page.reload"); await sleep(300); await again(); await saved(); await sleep(300); }
    const d = await file(), now = got(d), typed = mine !== was, wrong = [];
    const ws = split(mine), old = new Set(align(split(was), ws)), runs = ws.map((w, i) => (old.has(i) ? "\n" : w)).join(" ").split("\n").filter((x) => x.trim());
    if (typed && now === undefined && mine) wrong.push("it isn't there");
    else if (typed && !piece(now, mine) && !runs.every((x) => piece(now, x))) wrong.push("not what is typed");
    if (gone && !typed && !more && now !== undefined) wrong.push("it came back");
    // (a text of theirs that begins or ends with what this person's text said: that with more put to it)
    const put = theirs === null ? [] : [...says].flatMap((m) => [theirs.startsWith(m + " ") ? theirs.slice(m.length + 1) : "", theirs.endsWith(" " + m) ? theirs.slice(0, -m.length - 1) : ""]).filter(Boolean);
    if (theirs !== null && theirs !== was && ![theirs, ...put].some((x) => piece(now, x))) wrong.push("not theirs");
    if (split(now).some((w) => w !== "/" && !known.has(w))) wrong.push("a word of two");
    if ((await boards()).length !== had) wrong.push("a second board");
    if (process.env.TRACE) console.log(J([round, wrong, was, log, now]));
    if (wrong.length) bad2.push([round, wrong, was, log, now]);
  }
  check(!bad2.length, `at random, words that hold one another (seed ${seed}), in ${chance} rounds: every text there, in one piece`, bad2);
}
await typing("what is typed on a board while others change it is there once, and so is theirs", replaced, ended, back, tabs, after, meanwhile, atRandom);
