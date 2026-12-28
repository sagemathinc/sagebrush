// ci: web-sync.10 order=58 chrome
// A second save asked for during the first writes the text as it is then: on the built Agents page (web/dist, next UI), a
// file of My files typed in, then changed elsewhere in another line, before what was typed is saved; and more than one
// save asked for at once (the page hidden and shown again, or about to be left). Both changes are in the file, and shown.
// And where they can't be put together for certain, both texts are there: what was typed is in a copy beside the file (the
// same lines or ones next to each other, one of several equal lines, data as JSON); so too where the file is gone, and
// another with the same text, made meanwhile, is left as it is. Nor is a copy written over that was written in elsewhere.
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
  // (`now`: the whole text as typed; `then`: what is done elsewhere before it is saved; `file`, `copy`: what each has in the end)
  for (const [f, what, was, now, then, file, copy, more] of [
    ["same.py", "one of several equal lines taken out here, one changed elsewhere", "0\n0\n0\n", "0\n0\n", put("/same.py", "1\n0\n0\n"), "1\n0\n0\n", "0\n0\n"],
    ["next.txt", "the line next to it changed elsewhere", "a\nb\nc\n", "a\nB\nc\n", put("/next.txt", "a\nb\nC\n"), "a\nb\nC\n", "a\nB\nc\n"],
    ["data.json", "a JSON file changed elsewhere, in another line", '{\n"a": 1,\n"b": 2,\n"c": 3\n}\n', '{\n"a": 10,\n"b": 2,\n"c": 3\n}\n', put("/data.json", '{\n"a": 1,\n"b": 2,\n"c": 30\n}\n'), '{\n"a": 1,\n"b": 2,\n"c": 30\n}\n', '{\n"a": 10,\n"b": 2,\n"c": 3\n}\n'],
    ["alike.txt", "the same change made elsewhere", "a\nb\n", "a\nB\n", put("/alike.txt", "a\nB\n"), "a\nB\n", null],
    ["gone.txt", "the file deleted elsewhere, another with its text made meanwhile", "one\ntwo\n", "one\ntwo!\n", `${put("/other.txt", "one\ntwo\n")}.then(() => ${W}.remove("/gone.txt"))`, null, "one\ntwo!\n", ["/other.txt", "one\ntwo\n"]],
    ["moved.txt", "the file given another name here", "one\ntwo\n", "one\ntwo!\n", `${W}.rename("/moved.txt", "/to.txt")`, null, null, ["/to.txt", "one\ntwo!\n"]],
  ]) {
    await open(f, was);
    await a.ev(`(() => { const t = ${TA}; t.focus(); t.value = ${J(now)}; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    await a.ev(`${then}.then(() => true)`);
    const beside = "/" + f.replace(".", " (copy).");
    await a.until(`${said} !== "Saving…"`, 8000).catch(() => {});
    await new Promise((r) => setTimeout(r, 1000)); // (what is typed is saved, and what its save asked for has had its turn)
    const has = { file: await get("/" + f), copy: await get(beside), more: more && (await get(more[0])), said: await a.ev(said) };
    ok(has.file === file && has.copy === copy && (!more || has.more === more[1]) && (copy === null ? /^Saved/.test(has.said) : has.said.startsWith(`Saved in ${beside.slice(1)}: `)), `typed in, and ${what}: ${copy === null ? "saved, with no copy" : "both are kept, what was typed in a copy beside it"}`, has);
  }
  // (the copy itself written in elsewhere the moment it is made: that isn't in what is typed here, which goes on in the copy)
  {
    await open("beside.txt", "a\nb\nc\n");
    const type = (t) => a.ev(`(() => { const t = ${TA}; t.focus(); t.value = ${J(t)}; t.dispatchEvent(new Event("input", { bubbles: true })); return true; })()`);
    await a.ev(`(() => { const w = ${W}, make = w.create; w.create = async (...x) => { w.create = make; const e = await make.apply(w, x); await ${put("/beside (copy).txt", "a\nB\nc\nfrom another tab\n")}; return e; }; return true; })()`);
    await type("a\nB\nc\n");
    await a.ev(`${put("/beside.txt", "a\nX\nc\n")}.then(() => true)`);
    await a.until(`${said}.startsWith("Saved in beside (copy).txt: ")`, 8000).catch(() => {});
    // (in the first line of what is shown: that may have the other tab's line by now)
    const before = await a.ev(`(() => { const t = ${TA}, was = t.value; t.focus(); t.value = was.replace(/^a/, "a, typed on"); t.dispatchEvent(new Event("input", { bubbles: true })); return was; })()`);
    const both = "a, typed on\nB\nc\nfrom another tab\n";
    await a.until(`${TA}.value === ${J(both)} && ${said} !== "Saving…"`, 5000).catch(() => {});
    const has = { file: await get("/beside.txt"), copy: await get("/beside (copy).txt"), shown: await a.ev(`${TA}.value`), said: await a.ev(said), before };
    ok(has.file === "a\nX\nc\n" && has.copy === both && has.shown === both, "typed on in a copy that another tab wrote in the moment it was made: both are in it, and shown", has);
    // (…and the copy given another name, then put in a folder, with nothing typed: what is said goes by it)
    const names = [];
    await a.ev(`${W}.mkdir("/box").then(() => true)`);
    for (const [from, to] of [["/beside (copy).txt", "/kept.txt"], ["/kept.txt", "/box/kept.txt"]]) {
      await a.ev(`${W}.rename(${J(from)}, ${J(to)}).then(() => true)`);
      await a.until(`${said}.startsWith(${J(`Saved in ${to.slice(1)}: `)})`, 5000).catch(() => {});
      names.push((await a.ev(said)).split(":")[0]);
    }
    ok(names.join() === "Saved in kept.txt,Saved in box/kept.txt", "the copy renamed, then moved, nothing typed: where it is now is said", names);
  }
} catch (e) {
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 300));
} finally { await r.close(); }
done();
