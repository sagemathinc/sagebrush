// ci: web-sync.10 order=58 chrome
// A second save asked for during the first writes the text as it is then: on the built Agents page (web/dist, next UI), a
// file of My files typed in, then changed elsewhere in another line, before what was typed is saved; and more than one
// save asked for at once (the page hidden and shown again, or about to be left). Both changes are in the file, and shown.
// And where they can't be put together for certain (the same lines or ones next to each other, one of several equal lines,
// data as JSON), nothing is written: what was typed stays in the box, the other's in the file, and the pane's bar asks. Each
// answer does what it says, and nothing else is written. So too where the file is gone: another with the same text, made
// meanwhile, is left as it is.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=chromium node web/cloud/sync/test-my-files-save-queued.mjs
import { checks, PLACE, rig } from "./my-files-rig.mjs";

const { ok, done } = checks(), J = JSON.stringify, W = "window.__pageFiles.w", VIS = `(e) => e.checkVisibility()`;
const TA = `[...document.querySelectorAll("#artifacts textarea.code-edit")].find(${VIS})`;
const r = await rig({ account: "a9f1a9f1-0001-4a9f-8a9f-a9f1a9f1a958", n: 1, built: true });
try {
  const a = await r.tab(0);
  const put = (p, text) => `${W}.putFile(${J(p)}, new TextEncoder().encode(${J(text)}))`;
  const get = (p) => a.ev(`${W}.read(${J(p)}).then((r) => new TextDecoder().decode(r.content), () => null)`);
  const said = `[...document.querySelectorAll("#artifacts .saved")].filter(${VIS}).map((x) => x.textContent).join(" | ")`;
  await a.until(`/^saved/.test((${PLACE}).line)`, 30000);
  await a.ev(`(() => { let h = false; Object.defineProperty(document, "hidden", { get: () => h, configurable: true }); window.hide = (v) => { h = v; document.dispatchEvent(new Event("visibilitychange")); }; return true; })()`);
  const open = async (f, text) => {
    const row = `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.dataset.place === "browser" && x.querySelector(".ft-name")?.textContent === ${J(f)})`;
    await a.ev(`${put("/" + f, text)}.then(() => true)`);
    await a.until(`!!${row}`, 20000);
    await a.ev(`(${row}.click(), true)`);
    await a.until(`[...document.querySelectorAll("#artifacts .file-path")].filter(${VIS}).some((x) => x.textContent.startsWith(${J(f)})) && ${said} === "Saved"`, 20000);
    await a.ev(`(() => { if (!${TA}) [...document.querySelectorAll("#artifacts .mode-toggle")].find((x) => !x.hidden && x.checkVisibility()).click(); return true; })()`);
    await a.until(`!!${TA}`, 5000);
  };
  for (const [name, what, also] of [
    ["one", "one save", ""],
    ["hidden", "the page hidden", "hide(true); hide(false);"],
    ["twice", "hidden twice", "hide(true); hide(false); hide(true); hide(false);"],
    ["left", "about to be left, and hidden", "dispatchEvent(new Event('beforeunload', { cancelable: true })); hide(true); hide(false);"],
  ]) {
    const f = `${name}.py`;
    await open(f, "x = 1\ny = 2\nz = 3\n");
    await a.ev(`(() => { const t = ${TA}; t.focus(); t.setSelectionRange(17, 17); return true; })()`);
    for (const type of ["keyDown", "keyUp"]) await a.send("Input.dispatchKeyEvent", { type, key: "4", ...(type === "keyDown" ? { text: "4", unmodifiedText: "4" } : {}) });
    await a.ev(`${put("/" + f, "x = 100\ny = 2\nz = 3\n")}.then(() => { ${also} return true; })`);
    const both = "x = 100\ny = 2\nz = 34\n";
    await a.until(`${TA}.value === ${J(both)} && ${said} === "Saved"`, 5000).catch(() => {});
    await new Promise((r) => setTimeout(r, 300)); // (the last save asked for has had its turn too)
    const has = { file: await get("/" + f), shown: await a.ev(`${TA}.value`), said: await a.ev(said) };
    ok(has.file === both && has.shown === both && has.said === "Saved", `typed in as another line is changed elsewhere, ${what}: both changes are in the file, and shown`, has);
  }
  // (`now`: the whole text as typed; `then`: what is done elsewhere before it is saved; `file`: what the file has while it's
  //  asked; `asks`: the bar's words, none where there is nothing to ask; `answer`: the button, and what the file has after it)
  const BAR = `[...document.querySelectorAll("#artifacts .pane-bar")].find((x) => !x.hidden && x.checkVisibility())`;
  const CHANGED = /changed elsewhere since you opened it; your text here isn't saved there/, GONE = /was deleted or moved; your text here isn't saved/;
  for (const [f, what, was, now, then, file, asks, answer, after, more] of [
    ["same.py", "one of several equal lines taken out here, one changed elsewhere", "0\n0\n0\n", "0\n0\n", put("/same.py", "1\n0\n0\n"), "1\n0\n0\n", CHANGED, "Keep mine", "0\n0\n"],
    ["next.txt", "the line next to it changed elsewhere", "a\nb\nc\n", "a\nB\nc\n", put("/next.txt", "a\nb\nC\n"), "a\nb\nC\n", CHANGED, "Reload theirs", "a\nb\nC\n"],
    ["data.json", "a JSON file changed elsewhere, in another line", '{\n"a": 1,\n"b": 2,\n"c": 3\n}\n', '{\n"a": 10,\n"b": 2,\n"c": 3\n}\n', put("/data.json", '{\n"a": 1,\n"b": 2,\n"c": 30\n}\n'), '{\n"a": 1,\n"b": 2,\n"c": 30\n}\n', CHANGED, "Keep mine", '{\n"a": 10,\n"b": 2,\n"c": 3\n}\n'],
    ["alike.txt", "the same change made elsewhere", "a\nb\n", "a\nB\n", put("/alike.txt", "a\nB\n"), "a\nB\n", null, null, "a\nB\n"],
    ["gone.txt", "the file deleted elsewhere, another with its text made meanwhile", "one\ntwo\n", "one\ntwo!\n", `${put("/other.txt", "one\ntwo\n")}.then(() => ${W}.remove("/gone.txt"))`, null, GONE, "Save as new", "one\ntwo!\n", ["/other.txt", "one\ntwo\n"]],
    ["moved.txt", "the file given another name here", "one\ntwo\n", "one\ntwo!\n", `${W}.rename("/moved.txt", "/to.txt")`, null, GONE, "Save as new", "one\ntwo!\n", ["/to.txt", "one\ntwo\n"]],
  ]) {
    await open(f, was);
    await a.ev(`(() => { const t = ${TA}; t.focus(); t.value = ${J(now)}; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    await a.ev(`${then}.then(() => true)`);
    const beside = "/" + f.replace(".", " (copy)."), state = async () => ({ file: await get("/" + f), copy: await get(beside), more: more && (await get(more[0])), shown: await a.ev(`${TA}?.value ?? null`), bar: await a.ev(`${BAR}?.textContent ?? ""`), said: await a.ev(said) });
    await a.until(asks ? `!!${BAR}` : `${said} === "Saved"`, 8000).catch(() => {});
    await new Promise((r) => setTimeout(r, 1000)); // (what is typed is saved, and what its save asked for has had its turn; a click so soon after the question isn't an answer to it)
    const has = await state();
    ok(has.file === file && has.copy === null && has.shown === now && (!more || has.more === more[1]) && (asks ? asks.test(has.bar) && has.said === "Not saved" : has.bar === "" && has.said === "Saved"), `typed in, and ${what}: ${asks ? "what was typed stays here, the file as it is there, and it asks" : "saved, nothing asked"}`, has);
    if (!answer) continue;
    await a.ev(`([...(${BAR})?.querySelectorAll("button") ?? []].find((x) => x.textContent.startsWith(${J(answer)}))?.click(), true)`);
    await a.until(`!${BAR} && ${said} === "Saved"`, 8000).catch(() => {});
    const end = await state();
    ok(end.file === after && end.shown === after && end.copy === null && (!more || end.more === more[1]) && end.bar === "" && end.said === "Saved", `…${answer}: the file has ${answer === "Reload theirs" ? "the other's text" : "what was typed"}, shown and saved, nothing else written`, end);
  }
} catch (e) {
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 300));
} finally { await r.close(); }
done();
