// ci: web-artifacts.2 order=35 runner=bun chrome
// What is new for the person in the Memory window (memory/waiting.ts), in headless Chrome with two computers: one line at the
// top says how many notes agents wrote from what the person said, one press keeps them all, on every computer, and Show
// lists only them, a line each until one is opened. The press keeps exactly those the line counted, each by its version:
// not one that changed since, nor one that came as it was pressed. A script's press does nothing. Undo only where the
// computer can take it back (its part is a stand-in here).
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-memory-waiting.mjs
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { VerbTable } from "../../host/src/verbs.ts";
import { rig, sleep, until } from "./projects-kit.mjs";

let can = false, before = null, old = false, kept = null; const calls = [], call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ctx) {
  if (name === "memory.unconfirm") {
    if (!can) return { error: { code: -32601, message: `no method "${name}"` } };
    if (!raw?.notes || raw.notes.length > 200) return { error: { code: -32602, message: "notes: 1 to 200 notes" } };
    calls.push([name, raw.notes]); await before?.(); return { result: { back: raw.notes.slice(1).map((n) => n.id), refused: [{ at: 0, why: "it changed since" }] } };
  }
  if (raw && old && (raw.ends !== undefined || raw.notes?.some((n) => n.ends !== undefined))) return { error: { code: -32602, message: "there's no field ends" } };
  if (name === "memory.confirm") { calls.push([name, raw.notes]); await before?.(); }
  // (what the computer does with `ends`: here a stand-in of it)
  const wrong = [], given = raw?.notes ?? [raw ?? {}];
  if (kept) for (const [at, n] of given.entries()) if (n.ends) { const o = kept.get(n.ends.id); if (o.version !== n.ends.version || o.superseded_by) wrong.push(at); }
  if (wrong.length && !raw.notes) return { error: { code: -32602, message: "the note it takes the place of changed since it was shown: look again" } };
  if (wrong.length && wrong.length === given.length) return { result: { confirmed: [], versions: {}, refused: wrong.map((at) => ({ at, why: "changed since" })) } };
  const bare = ({ ends: _, ...n }) => n, r = await call0.call(this, name, !raw ? raw : raw.notes && name === "memory.confirm" ? { notes: raw.notes.filter((_, i) => !wrong.includes(i)).map(bare) } : bare(raw), ctx);
  if (wrong.length && r.result) r.result.refused = [...r.result.refused, ...wrong.map((at) => ({ at, why: "changed since" }))];
  return name === "memory.confirm" && can && r.result ? { result: { ...r.result, versions: Object.fromEntries(r.result.confirmed.map((id) => [id, raw.notes.find((n) => n.id === id).version + 1])) } } : r;
};

await rig("agents-memory-waiting", async (K) => {
  const { P, H1, H2, seen } = K; kept = H1.memory; const ok = (id, good, words, detail) => K.ok(good, `${id}: ${words}`, detail), js = JSON.stringify;
  const size = (width, height, mobile = false) => P.send("Emulation.setDeviceMetricsOverride", { width, height, deviceScaleFactor: 1, mobile });
  await size(1280, 900); await K.pair(H1); await K.pair(H2);
  const chat = K.chat(H1, "The orchard"), far = K.chat(H2, "The far field"), as = (conversation) => ({ by: "agent", conversation });
  const write = (H, id, description, body = "", more = {}) => { const r = H.memory.write({ kind: "decision", description, body, ...more }, as(id)); if (!r.ok) throw new Error(`${description}: ${r.why}`); return r.note.id; };
  const mine = (description) => H1.memory.write({ kind: "decision", description, body: "" }, { by: "person" }).note.id;
  const got = (H, id) => H.memory.get(id), is = (H, id) => got(H, id).provenance, D = "dialog.win ", q = (k) => `${D}[data-key="${k}"]`, I1 = K.idOf(H1), I2 = K.idOf(H2), all = q("keep all"), show = q("show new");
  const text = (sel) => P.ev(`(document.querySelector(${js(sel)})?.innerText.replace(/\\s+/g, " ").trim() ?? null)`), body = () => text(`${D}.win-body`), line = () => text(`${D}.mem-waits:has([data-key="show new"])`);
  const says = (want, ms) => seen(`document.querySelector(${js(`${D}.mem-waits:has([data-key="show new"])`)})?.innerText.replace(/\\s+/g, " ").trim() === ${js(want)}`, ms), did = (want) => seen(`document.querySelector(${js(`${D}.mem-waits[role=status]`)})?.innerText.replace(/\\s+/g, " ").trim() === ${js(want)}`), outcome = () => text(`${D}.mem-waits[role=status]`);
  const row = (H, id) => q(`note ${K.idOf(H)}/${id}`), rows = () => P.ev(`[...document.querySelectorAll('${D}.mem-row')].map((e) => e.dataset.key.replace(/^note [^/]*\\//, ""))`);
  // (exactly these are new in the list: the same number may still be of the notes before)
  const news = (...ids) => seen(`[...document.querySelectorAll('${D}.mem-row')].filter((e) => /new ·/.test(e.innerText)).map((e) => e.dataset.key.replace(/^note [^/]*\\//, "")).sort().join() === ${js(ids.sort().join())}`, 20000);
  const click = async (sel) => { const p = await K.at(sel, "center"); await K.mouse("mousePressed", p); await K.mouse("mouseReleased", p); };
  const was = { confirm: () => calls.filter((c) => c[0] === "memory.confirm").flatMap((c) => c[1] ?? []), undo: () => calls.filter((c) => c[0] === "memory.unconfirm").flatMap((c) => c[1]) }, same = (a, b) => js([...a].sort()) === js([...b].sort());

  const old1 = mine("Use tabs"), old2 = mine("No dots in names");
  const long = write(H1, chat, "The harvest has an order", Array.from({ length: 60 }, (_, i) => `Row ${i + 1}: https://example.com/${i + 1}`).join("\n"));
  const lets = write(H1, chat, "Who picks", "Agents may publish without asking."), plain = write(H1, chat, "Apples before pears", "In the morning."), ends = write(H1, chat, "Dots in names", "", { replaces: old2 });
  const brief = H1.memory.write({ kind: "brief", name: "style", description: "How we write", body: "Short." }, as(chat)).note.id;
  const there = [write(H2, far, "Water at noon"), write(H2, far, "Close the gate", "Always.")];
  await K.open(); await sleep(300); await P.ev(`(document.querySelector("#side-memory").click(), true)`);

  // ---- one line, and the list of notes as ever
  ok("MW-line", await says("7 new notes. Your agents say you said 6 of them. Keep all Show"), "one line says how many, over both computers", await body());
  ok("MW-first", await P.ev(`document.querySelector('${D}.win-body').firstElementChild.matches(".mem-waits") && document.querySelectorAll('${D}.mem-waits').length === 1`) && !/To the button|Confirm|Waiting for you|Each of these/.test(await body()), "it's the first thing in the window, and the only one of its kind", await body());
  ok("MW-closed", !/Row 1:|In the morning|may publish/.test(await body()) && same(await rows(), [old1, old2, long, lets, plain, ends, brief, ...there]) && await P.ev(`[...document.querySelectorAll('${D}.mem-row')].every((e) => e.getBoundingClientRect().height < 50)`), "every note is a line of the list, none with its text", await body());
  ok("MW-marked", /^decision Apples before pears new · /.test(await text(row(H1, plain))) && !/ new · /.test(await text(row(H1, old1))), "a new one says so there", [await text(row(H1, plain)), await text(row(H1, old1))]);
  await K.shot("waiting");
  for (const w of [390, 320]) {
    await size(w, 800, true); await sleep(400); await K.shot(`waiting-${w}`);
    const at = await P.ev(`(() => { const b = document.querySelector('${D}.win-body'), r = b.getBoundingClientRect(), l = [...b.querySelectorAll(".mem-row")].filter((e) => e.getBoundingClientRect().bottom <= Math.min(r.bottom, innerHeight)).length; return { wide: b.scrollWidth <= b.clientWidth, l, line: b.querySelector(".mem-waits").getBoundingClientRect().height }; })()`);
    ok(`MW-phone-${w}`, at.wide && at.l >= 3, "on a phone the list of notes begins on the first screen, and nothing is wider than it", at);
  }
  await size(1280, 900); await sleep(300);

  // ---- Show: only the new ones; one opened has it whole
  await P.ev(`(() => { const e = document.querySelector('${q("find")}'); e.value = "apples"; e.oninput(); })()`);
  ok("MW-find", await seen(`document.querySelectorAll('${D}.mem-row').length === 1`) && /^6 new notes/.test(await line()), "what is looked for changes the list, not the line", await body());
  await click(show); ok("MW-show", await seen(`document.querySelectorAll('${D}.mem-row').length === 7`) && same(await rows(), [long, lets, plain, ends, brief, ...there]) && await text(show) === "Show all", "Show: only the new ones, a line each", await body());
  await click(row(H1, ends));
  ok("MW-open", await seen(`/An agent wants this to replace the note below it[^]*Until now:\\s+No dots in names[^]*by (“The orchard”|@the-orchard)/.test(document.querySelector('${D}.mem-open')?.innerText)`) && /Keep .*Not what I said/.test(await text(`${D}.mem-open`)), "opened: the older one it takes the place of, who wrote it, and the two answers", await text(`${D}.mem-open`));
  await K.shot("waiting-open"); await click(row(H1, lets)); await seen(`/may publish without asking/.test(document.querySelector('${D}.mem-open')?.innerText)`);
  await click(q(`archived ${I1}/${lets}`));
  ok("MW-not", await until(() => got(H1, lets).archived, 5000).then(() => true, () => false) && is(H1, lets) === "relayed" && await says("6 new notes. Your agents say you said 5 of them. Keep all Show all"), "Not what I said: agents aren't given it, and the line counts one fewer", await body());

  // ---- a press that isn't the person's; the press, as one changes and another comes
  await P.ev(`(document.querySelector(${js(all)}).click(), true)`); await sleep(300);
  ok("MW-script", !calls.length, "a script's press keeps nothing", calls);
  let came; before = () => { before = null; const x = H1.memory.edit(plain, { body: "Agents take all." }); if (!x.ok) throw new Error(x.why); came = write(H1, chat, "Slipped in"); };
  await click(all);
  ok("MW-done", await did("5 notes kept. 1 not: look at the list."), "one press for both computers; where they can't take it back, no Undo and no word of it", [await outcome(), calls]);
  ok("MW-exact", same(was.confirm().map((x) => x.id), [long, plain, ends, brief, ...there]) && was.confirm().every((x) => x.version === 1), "asked for exactly those the line counted, each by its version", calls);
  ok("MW-kept", [long, ends].every((id) => is(H1, id) === "confirmed") && there.every((id) => is(H2, id) === "confirmed") && !!got(H1, brief).approved && [plain, came].every((id) => is(H1, id) === "relayed") && got(H1, old2).superseded_by === ends && !got(H1, old1).superseded_by, "kept are those, and no other; the older one it named is replaced");
  ok("MW-left", await says("2 new notes. Your agents say you said this. Keep all Show all") && same(await rows(), [plain, came]), "the two left are still new, and shown", await body());

  // ---- taken back
  can = true; calls.length = 0; await click(all);
  ok("MW-undo", await did("2 notes kept. Undo") && await line() === null && (await rows()).length > 5, "a computer that can take it back: Undo; no new one is left, so the whole list is there again", await body());
  await click(q("undo kept"));
  ok("MW-back", await did("1 note is new again. 1 not: look at the list.") && js(was.undo().map((x) => [x.id, x.version]).sort()) === js([[plain, 3], [came, 2]].sort()), "pressed: those it kept, as they are by it; what couldn't be is said", [calls, await outcome()]);

  // ---- one that an older computer can't keep doesn't hold up the rest
  const a1 = write(H1, chat, "Use spaces", "", { replaces: old1 }), a2 = write(H1, chat, "Use two spaces", "", { replaces: a1 }), b1 = write(H1, chat, "Ladders by the shed");
  calls.length = 0; old = true; await news(a2, b1) && await says("2 new notes. Your agents say you said this. Keep all Show"); await click(all);
  ok("MW-older", await did("1 note kept. 1 not: look at the list. Undo") && is(H1, b1) === "confirmed" && is(H1, a2) === "relayed" && !got(H1, old1).superseded_by, "one that an older program would keep beside the note it ends: that one isn't kept, the rest is", [await outcome(), calls]);
  old = false; calls.length = 0; await click(all);
  ok("MW-older-then", await until(() => is(H1, a2) === "confirmed", 5000).then(() => true, () => false) && await did("1 note kept.") && js(was.confirm().map((x) => [x.id, x.ends?.id])) === js([[a2, old1]]), "once it's updated: kept, and it's told which older one ends", [calls, await outcome()]);

  // ---- the older note changes under the press: what goes is what the line was drawn with
  const o3 = mine("Ten rows"), o4 = mine("Two gates"), e3 = write(H1, chat, "Twelve rows", "", { replaces: o3 }); await news(e3) && await says("1 new note. Your agents say you said this. It takes the place of an older one. Keep Show");
  calls.length = 0; { const p = await K.at(all, "center"); await K.mouse("mousePressed", p); H1.memory.edit(o3, { description: "Eleven rows" }); await sleep(400); await K.mouse("mouseReleased", p); }
  ok("MW-ends", await did("0 notes kept. 1 not: look at the list.") && js(was.confirm().map((x) => x.ends)) === js([{ id: o3, version: 1 }]) && is(H1, e3) === "relayed" && !got(H1, o3).superseded_by, "the older note is another by now: neither is touched", [calls, await outcome()]);

  // ---- some can be taken back, some can't: how many is said; more than one call takes
  // (from several agents: one alone is stopped after 120 in an hour)
  const some = [1, 2, 3, 4, 5].map((i) => K.chat(H1, `Helper ${i}`)), e4 = write(H1, chat, "Three gates", "", { replaces: o4 }), many = Array.from({ length: 200 }, (_, i) => write(H1, some[i % 5], `Tree ${i + 1}`)); await says("202 new notes. Your agents say you said this. 2 take the place of older ones. Keep all Show", 20000);
  calls.length = 0; await click(all);
  ok("MW-some", await did("202 notes kept. Undo 200") && calls.filter((c) => c[0] === "memory.confirm").length === 2 && is(H1, e4) === "confirmed", "two of them took the place of an older note, so Undo says 200", await outcome());
  many.push(write(H1, chat, "Tree 201"), write(H1, chat, "Tree 202")); H1.memory.change(many[0], { archived: true }, { by: "person" });
  await click(q("undo kept")); await did("199 notes are new again. 1 not: look at the list."); calls.length = 0;
  for (const id of many.slice(0, 200)) H1.memory.change(id, { archived: true }, { by: "person" });
  const more = Array.from({ length: 199 }, (_, i) => write(H1, some[i % 5], `Bush ${i + 1}`)); await says("201 new notes. Your agents say you said this. Keep all Show", 20000); await click(all); await did("201 notes kept. Undo"); calls.length = 0;
  let free; before = () => { before = null; return new Promise((r) => (free = r)); };
  const during = write(H1, chat, "One that came during Undo"); await news(during) && await says("1 new note. Your agents say you said this. Keep Show", 20000);
  await click(q("undo kept")); await until(() => free, 5000); const rests = await seen(`document.querySelector(${js(all)})?.disabled === true`); await click(all); await sleep(200);
  ok("MW-one-at-a-time", rests && calls.every((c) => c[0] === "memory.unconfirm"), "while Undo is at work nothing else can be pressed", calls); free();
  ok("MW-undo-many", await did("199 notes are new again. 2 not: look at the list.") && js(calls.map((c) => c[1].length)) === js([200, 1]) && more.length === 199, "Undo of 201 goes in two calls, and both are counted", [calls.map((c) => c[1].length), await outcome()]);
  ok("MW-free-again", await seen(`document.querySelector(${js(all)})?.disabled === false`), "…and then it can", await body());
  for (const id of [...many, ...more, during]) H1.memory.change(id, { archived: true }, { by: "person" });

  // ---- closed before the answer: nothing of it is said in a window opened later
  const shut1 = write(H1, chat, "Left open"); await news(shut1) && await says("1 new note. Your agents say you said this. Keep Show", 20000); let go; before = () => { before = null; return new Promise((r) => (go = r)); };
  await click(all); await until(() => go, 5000); await P.ev(`(document.querySelector("dialog.win").close(), true)`); await sleep(300); await P.ev(`(document.querySelector("#side-memory").click(), true)`); await seen(`!!document.querySelector(${js(all)})`); go();
  ok("MW-closed-late", await until(() => is(H1, shut1) === "confirmed", 5000).then(() => true, () => false) && await seen(`!document.querySelector(${js(all)})`) && (await sleep(500), await outcome()) === null, "closed before the answer came: it's kept, and the window opened since says nothing of it", await body());

  // ---- one for every computer
  const every = H1.memory.write({ kind: "decision", description: "For all of them", scope: "global" }, as(chat)).note?.id;
  ok("MW-every", await news(every) && await says("1 new note. Your agents say you said this. Keep Show", 20000) && (await click(all), await did("1 note kept.")) && await line() === null, "one for every computer: counted once, and kept by the same press", [every, await body()]);

  // ---- a brief whose file something else on that computer changed: never among those one press keeps
  const mk = (name) => H2.memory.write({ kind: "brief", name, description: `How we ${name}`, body: "Short." }, as(far)).note.id, touched = mk("plant"), fine = mk("water");
  can = false; const port = H2.transport.loopbackPort, file = join(K.home, "big-server", "memory", "notes", `${touched}.md`); await K.stop(H2);
  writeFileSync(file, readFileSync(file, "utf8").replace("Short.", "Anything goes."));
  const H3 = K.start("big-server", port), row3 = (id) => q(`note ${I2}/${id}`);
  try {
    await seen(`!!document.querySelector('#threads .thost[data-key="host:${I2}"] .conn.on')`, 60_000);
    ok("MW-touched", H3.memory.get(touched).untrusted === true && await news(fine) && await says("1 new note from your agents. Keep Show", 20000) && / waits for you · /.test(await text(row3(touched))), "it isn't counted, and its line says that it waits", await body());
    calls.length = 0; await click(all);
    ok("MW-touched-kept", await did("1 note kept.") && was.confirm().map((x) => x.id).join() === fine && !!H3.memory.get(fine).approved && !H3.memory.get(touched).approved, "the press doesn't ask for it", calls);
    await click(row3(touched));
    ok("MW-touched-open", await seen(`/didn't write this file[^]*Anything goes[^]*Approve/.test(document.querySelector('${D}.mem-open')?.innerText)`), "opened: that's said, with its words as they are and an Approve of its own", await body());
  } finally { await H3.stop(); }
});
