// ci: web-hosts.1 order=68 runner=bun chrome
// A very long text pasted into the message box and into the answer to an agent's question (attach.ts), in headless Chromium
// with a chat on a computer: 33,000 and 200,000 lines are saved as a file there, whole, with its link in the box, and the
// page answers a key meanwhile; a shorter one is text as ever; Ctrl+Shift+V pastes as text what a message can hold, and no
// more; with nowhere to save it, what a message can hold is text and the rest is said to be on the clipboard still.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-long-paste.mjs
import "../own-home.mjs";
import { readFileSync } from "node:fs";
import { hostPage } from "./host-page-kit.mjs";

await hostPage("agents-long-paste", { ms: 5 }, async (K) => {
  const { ok, ev, seen, until, sleep } = K, js = JSON.stringify;
  const H = K.host("lab box"); await K.pair(H); const id = await K.chat(H);
  // (a list of numbers: what the page once took a minute to guess a language for and to lay out)
  const make = (n) => Array.from({ length: n }, (_, i) => `${i} ${i * i}`).join("\n");
  /** The paste itself, then a key as soon as the page takes one: how long the page answered nothing at most, in ms. */
  const paste = async (box, lines, { plain = false, text } = {}) => {
    await ev(`(() => { const at = document.querySelector(${js(box)}), t = ${text === undefined ? `Array.from({ length: ${lines} }, (_, i) => i + " " + i * i).join("\\n")` : js(text)}; window.gap = 0; let was = performance.now(); clearInterval(window.beat); window.beat = setInterval(() => { const now = performance.now(); window.gap = Math.max(window.gap, now - was); was = now; }, 5);
      if (${plain}) at.dispatchEvent(new KeyboardEvent("keydown", { key: "V", code: "KeyV", ctrlKey: true, shiftKey: true, bubbles: true, cancelable: true }));
      const d = new DataTransfer(); d.setData("text/plain", t); at.dispatchEvent(new ClipboardEvent("paste", { clipboardData: d, bubbles: true, cancelable: true })); return true; })()`);
    await K.send("Input.insertText", { text: "k" }); await sleep(300);
    return ev(`Math.round(window.gap)`);
  };
  const toast = () => ev(`document.querySelector("#toast")?.textContent ?? ""`);
  const fileIn = (t) => /File: `([^`]*pasted[^`]*\.txt)`/.exec(t)?.[1];

  const [q] = (await H.tools.call(id, "ask_person", { questions: [{ question: "Which numbers?" }] })).text.match(/q\d+/g);
  await until(`!!document.querySelector("#ask-drawer .ask") || !!document.querySelector("#host-ask button")`);
  if (!(await ev(`!!document.querySelector("#ask-drawer .ask")?.checkVisibility()`))) await ev(`(document.querySelector("#host-ask button").click(), true)`);
  const ASK = `#ask-drawer .ask[data-q="${q}"]`;
  const boxes = [
    ["message box", "LP-box", "#editor", async () => { await ev(`(document.querySelector("#editor .mb-block")?.click(), true)`); await until(`!!document.querySelector("#editor textarea")`); await ev(`(document.querySelector("#editor textarea").focus(), true)`); }, "#editor textarea"],
    ["answer", "LP-answer", `${ASK} .ask-ed`, async () => { await ev(`(document.querySelector(${js(`${ASK} .ask-ed`)}).focus(), true)`); await until(`!!document.querySelector(${js(`${ASK} textarea`)})`); }, `${ASK} textarea`],
  ];
  for (const [name, row, el, into, field] of boxes) {
    // (the message box writes one paragraph at a time: all of it is what's kept of it)
    const VALUE = row === "LP-box" ? `(JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}")[${js(id)}] ?? "")` : `(document.querySelector(${js(field)})?.value ?? "")`;
    const value = async () => { await sleep(row === "LP-box" ? 450 : 0); return ev(VALUE); };
    const empty = async () => {
      await into();
      for (const [key, mods, vk] of [["a", 2, 65], ["a", 2, 65], ["Backspace", 0, 8]]) for (const type of ["keyDown", "keyUp"]) await K.send("Input.dispatchKeyEvent", { type, key, code: key === "a" ? "KeyA" : key, modifiers: mods, windowsVirtualKeyCode: vk, ...(key === "a" && type === "keyDown" ? { commands: ["selectAll"] } : {}) });
      if (!(await seen(`!${VALUE}`, 3000))) throw new Error("the box isn't empty: " + (await value()).slice(0, 200));
      await into();
    };
    for (const n of [33_000, 200_000]) {
      await empty();
      const gap = await paste(field, n), came = await seen(`/pasted[^\`]*\\.txt/.test(${VALUE})`, 20000), v = await value(), f = fileIn(v);
      let file = ""; try { file = readFileSync(f, "utf8"); } catch {}
      ok(`${row}-${n}`, came && v.length < 300 && v.includes("k") && file === make(n), `${name}, ${n.toLocaleString("en")} lines: saved whole as a file, its link in the box with the key pressed meanwhile`, { v: v.slice(0, 200), f, len: file.length, toast: await toast() });
      ok(`${row}-${n}-quick`, gap < 1000, "…and the page answered all the while", gap);
      if (n === 33_000) ok(`${row}-said`, /^Attached as a file: 33,000 lines\./.test(await toast()) && !/as text/.test(await toast()), "it says so", await toast());
    }
    await empty(); await paste(field, 0, { text: "one\ntwo\nthree" });
    ok(`${row}-short`, (await value()).startsWith("one\ntwo\nthree"), "a short text is text, as ever", await value());
    await empty(); await sleep(100); await paste(field, 2_000);
    ok(`${row}-2000`, await seen(`/pasted[^\`]*\\.txt/.test(${VALUE})`) && /Shift\+V pastes it as text\.$/.test(await toast()), "2,000 lines, which a message can hold: a file, and how to have it as text", await toast());
    await empty(); const g = await paste(field, 2_000, { plain: true });
    ok(`${row}-plain`, (await value()).startsWith(make(2_000).slice(0, 5_000)) && !fileIn(await value()) && g < 1000, "Ctrl+Shift+V: as text", { g, v: (await value()).slice(0, 60) });
    await empty(); await paste(field, 33_000, { plain: true });
    ok(`${row}-plain-long`, await seen(`/pasted[^\`]*\\.txt/.test(${VALUE})`), "…but not one longer than a message can be", (await value()).slice(0, 100));
    await empty();
  }

  // ---- an answer too long to be kept over a reload: what to do is said
  {
    const [, , , into, field] = boxes[1];
    await into(); await paste(field, 4_700, { plain: true }); await paste(field, 4_700, { plain: true });
    ok("LP-unkept", await seen(`/too long to be kept if you reload the page: send it, or attach its text as a file/.test(document.querySelector(${js(ASK)}).innerText)`, 3000), "an answer too long to be kept says so, and what to do", await ev(`document.querySelector(${js(ASK)} + " .ask-note").innerText`));
    // (short enough, but the browser's storage is full: that is said, not that it's too long)
    await into(); await ev(`(document.execCommand("selectAll"), document.execCommand("delete"), true)`); await until(`document.querySelector(${js(ASK)} + " .ask-note").hidden`, 5000); await sleep(500);
    await ev(`(() => { const s = localStorage; s.removeItem("sb-first-paint-v1"); let l = 0, h = 6 * 1024 * 1024; while (h - l > 1) { const m = (l + h) >> 1; try { s.setItem("x-fill", ".".repeat(m)); l = m; } catch { h = m; } } return true; })()`);
    await into(); await K.send("Input.insertText", { text: "a longish answer, one line of it after the other. ".repeat(700) });
    ok("LP-full", await seen(`/isn't kept if you reload the page: this browser's storage is full/.test(document.querySelector(${js(ASK)}).innerText)`, 5000), "one that would fit, and no room for it: that is said, not that it's too long", await ev(`document.querySelector(${js(ASK)} + " .ask-note").innerText`));
    await ev(`(localStorage.removeItem("x-fill"), true)`);
  }

  // ---- the Markdown editor, which takes the message box over once a person begins to write
  await K.go(`${K.origin}/agents/?speed=71&ui=next&editor=new&chat=${id}`);
  await ev(`(() => { const e = document.querySelector("#editor textarea, #editor .mb-block"); for (const t of ["pointerdown", "pointerup"]) e?.dispatchEvent(new PointerEvent(t, { bubbles: true })); return true; })()`);
  await until(`!!document.querySelector("#editor .me-c")`); await ev(`(document.querySelector("#editor .me-c").focus(), true)`);
  for (const n of [33_000, 200_000]) {
    const DRAFT = `(JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}")[${js(id)}] ?? "")`, files = () => ev(`(${DRAFT}.match(/pasted[^\`]*\\.txt/g) ?? []).length`), was = await files(), gap = await paste("#editor .me-c", n);
    ok(`LP-md-${n}`, (await seen(`(${DRAFT}.match(/pasted[^\`]*\\.txt/g) ?? []).length === ${was + 1}`, 20000)) && (await ev(`${DRAFT}.length`)) < 600 && gap < 1000, `the Markdown editor, ${n.toLocaleString("en")} lines: a file too, the page answering`, { gap, draft: await ev(`${DRAFT}.slice(0, 300)`) });
  }
  await K.go(`${K.origin}/agents/?speed=72&ui=next&editor=plain&chat=${id}`);

  // ---- its computer gone: nothing is lost in silence
  H.stop(); await until(`!document.querySelector("#threads .thost .conn.on")`); await sleep(500);
  const [, , , into, field] = boxes[0], DRAFT = `(JSON.parse(localStorage.getItem("sagebrush-agents-drafts-v1") ?? "{}")[${js(id)}] ?? "")`;
  await into(); await paste(field, 2_000);
  ok("LP-away", await seen(`${DRAFT}.includes("1999 3996001")`, 40000) && await seen(`/in the box as text\\.$/.test(document.querySelector("#toast").textContent)`, 3000), "its computer can't be reached: what a message can hold is in the box as text", await toast());
  await until(`!!document.querySelector(${js(field)})`);
  await paste(field, 33_000);
  ok("LP-away-long", await seen(`/still on your clipboard\\.$/.test(document.querySelector("#toast").textContent)`, 40000) && !(await ev(`${DRAFT}.includes("32999 ")`)), "…and a longer one is said to be on the clipboard still", await toast());
  ok("LP-errors", !K.exceptions.length, "nothing thrown", K.exceptions);
});
