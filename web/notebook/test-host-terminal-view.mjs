// ci: web-runner order=357 runner=bun chrome
// A terminal on an agent host (remote-terminal-view.ts's mountHostTerminal), in headless Chromium with its real xterm,
// against a fake host terminal in the page (the shape fleet-channel.ts's openHostTerminal gives; that module's own
// test, web/workspace/test-fleet-channel.mjs, drives the real channel): output drawn, each chunk only after the one
// before is drawn; typing sent; the size sent once open; an exit, an error end and a refused open in words, each with
// New terminal opening another; close() ending the shell and emptying the element.
// remote-terminal-view.ts is built alone, as the chunk sagebrush-remote-terminal.js is.
//   CHROME=chromium bun web/notebook/test-host-terminal-view.mjs
import { join } from "node:path";
import { browser } from "../agents/a14-cases.mjs";

const here = new URL(".", import.meta.url).pathname;
let failures = 0;
const ok = (c, msg, detail) => { console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + JSON.stringify(detail).slice(0, 600) : "")); if (!c) failures++; };

const built = await Bun.build({ entrypoints: [join(here, "remote-terminal-view.ts")], target: "browser", format: "esm", minify: true });
if (!built.success) throw new Error("remote-terminal-view.ts didn't build: " + built.logs.join("\n"));
const js = await built.outputs[0].text();
ok(!/fleet\/client|fleet-channel|noise/i.test(js), "V-0: the terminal chunk carries none of the host channel (the page hands it a terminal)");

const html = `<!doctype html><style>#t { width: 700px; height: 300px; }</style><div id="t"></div><script type="module">window.ready = true;</script>`;
const site = Bun.serve({ port: 0, hostname: "127.0.0.1", fetch: (r) => {
  const p = new URL(r.url).pathname;
  if (p === "/term.js") return new Response(js, { headers: { "content-type": "text/javascript" } });
  return new Response(html, { headers: { "content-type": "text/html" } });
} });
const origin = `http://127.0.0.1:${site.port}`;
const B = await browser();
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
// (the fake: each getTerminal() makes a terminal recorded in __h.terms; __h.next set to "limit" makes the next open
//  reject with that code; output resolves are counted to see the page wait for its draw)
const FAKE = `(async () => {
  const { mountHostTerminal } = await import("/term.js");
  const h = window.__h = { terms: [], opens: 0, next: null };
  h.get = () => {
    h.opens++;
    if (h.throwNext) { h.throwNext = false; throw new Error("channel unavailable"); }
    if (h.next) { const code = h.next; h.next = null; return Promise.reject(Object.assign(new Error(code), { code })); }
    // (h.hold: this open answers only when the test calls h.release())
    if (h.hold) { h.hold = false; return new Promise((r) => { h.release = () => r(h.make()); }); }
    return Promise.resolve(h.make());
  };
  h.make = () => {
    const t = { inputs: [], sizes: [], closed: 0, on: null, drawn: 0 };
    t.listen = (on) => { t.on = on; };
    t.input = (d) => t.inputs.push(typeof d === "string" ? d : "bytes:" + d.length);
    t.resize = (c, r) => t.sizes.push([c, r]);
    t.close = () => { t.closed++; };
    t.out = async (s) => { await t.on.output(new TextEncoder().encode(s)); t.drawn++; };
    h.terms.push(t);
    return t;
  };
  h.view = mountHostTerminal(document.querySelector("#t"), h.get);
  return true;
})()`;
const text = `(document.querySelector('#t .xterm-rows')?.textContent ?? '')`;
const status = `document.querySelector('#t .htstatus')?.textContent ?? null`;
const again = `document.querySelector('#t .hthead button')`;
try {
  const P = await B.tab();
  await P.send("Page.navigate", { url: origin + "/" });
  await P.until(`window.ready === true`);
  await P.ev(FAKE);
  await P.until(`__h.terms.length === 1 && !!__h.terms[0].on`);
  const t0 = await P.ev(`({ status: ${status}, sizes: __h.terms[0].sizes, again: ${again}.hidden })`);
  ok(t0.status === "" && t0.sizes.length === 1 && t0.sizes[0].every((n) => Number.isInteger(n) && n > 1) && t0.again === true,
    "V-1: mounted, it opens a terminal at once and sends its size; no status, no New terminal", t0);
  // (a character split across two chunks, as a host's output may be)
  await P.ev(`(async () => { const t = __h.terms[0]; await t.on.output(Uint8Array.of(0x68, 0x69, 0x20, 0xe2, 0x9c)); await t.on.output(Uint8Array.of(0x93, 0x0d, 0x0a)); return true; })()`);
  await P.until(`${text}.includes('hi ✓')`);
  ok(true, "V-2: output is drawn in xterm, a character split across two chunks whole");
  const waited = await P.ev(`(async () => { const p = __h.terms[0].on.output(new TextEncoder().encode("x")); const thenable = !!p && typeof p.then === "function"; await p; return thenable; })()`);
  ok(waited === true, "V-3: output hands back a promise settled once drawn (the next chunk is read from the host only then)", waited);
  await P.ev(`document.querySelector('#t .xterm-helper-textarea').focus(), true`);
  await P.send("Input.insertText", { text: "ls" });
  await P.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13, text: "\r" });
  await P.send("Input.dispatchKeyEvent", { type: "keyUp", key: "Enter", code: "Enter", windowsVirtualKeyCode: 13 });
  await P.until(`__h.terms[0].inputs.join('').includes('ls\\r')`);
  ok(true, "V-4: typing is sent to the host terminal");

  await P.ev(`__h.terms[0].on.exit({ code: 3, signal: null }), __h.terms[0].on.end({ reason: "done" }), true`);
  const e1 = await P.ev(`({ status: ${status}, again: ${again}.hidden, label: ${again}.textContent })`);
  ok(e1.status === "The shell ended (exit code 3)." && e1.again === false && e1.label === "New terminal", "V-5: the shell's exit is said, and New terminal is offered", e1);
  await P.ev(`${again}.click(), true`);
  await P.until(`__h.terms.length === 2 && !!__h.terms[1].on`);
  const e2 = await P.ev(`({ status: ${status}, again: ${again}.hidden, sizes: __h.terms[1].sizes.length })`);
  ok(e2.status === "" && e2.again === true && e2.sizes >= 1, "V-6: New terminal opens another and sends its size", e2);

  await P.ev(`__h.terms[1].on.end({ reason: "error", detail: "protocol" }), true`);
  const e3 = await P.ev(`({ status: ${status}, again: ${again}.hidden })`);
  ok(e3.status === "The terminal ended: that computer sent something unexpected." && e3.again === false, "V-7: an error end is said in words for its detail", e3);
  await P.ev(`__h.next = "limit", ${again}.click(), true`);
  await P.until(`${status}.startsWith('The terminal wasn')`);
  const e4 = await P.ev(`({ status: ${status}, again: ${again}.hidden, opens: __h.opens })`);
  ok(e4.status === "The terminal wasn't opened: that computer already runs as many terminals for this page as it allows. Close one." && e4.again === false && e4.opens === 3,
    "V-8: a refused open (the host's limit) is said in words, with New terminal to try again", e4);
  await P.ev(`${again}.click(), true`);
  await P.until(`__h.terms.length === 3 && !!__h.terms[2].on`);
  await P.ev(`__h.view.close(), true`);
  const e5 = await P.ev(`({ closed: __h.terms[2].closed, kids: document.querySelector('#t').children.length, cls: document.querySelector('#t').className })`);
  ok(e5.closed === 1 && e5.kids === 0 && e5.cls === "", "V-9: close() ends the open terminal and empties the element", e5);
  // (an end reported after close() is no news: nothing drawn into an element the page has emptied)
  await P.ev(`__h.terms[2].on.end({ reason: "cancel" }), true`);
  ok((await P.ev(`document.querySelector('#t').children.length`)) === 0, "V-9: an end after close() changes nothing");
  // (TESTS r1 on #6735: a fresh view for the rows below)
  await P.ev(FAKE);
  await P.until(`__h.terms.length === 1 && !!__h.terms[0].on`);
  await P.ev(`__h.terms[0].on.end({ reason: "cancel" }), true`);
  ok((await P.ev(status)) === "The terminal ended." && (await P.ev(`${again}.hidden`)) === false, "V-10: an end the page or host cancelled is said plainly, never as an error", await P.ev(status));
  await P.ev(`${again}.click(), true`);
  await P.until(`__h.terms.length === 2 && !!__h.terms[1].on`);
  await P.ev(`__h.terms[1].on.exit({ code: null, signal: "SIGKILL" }), __h.terms[1].on.end({ reason: "done" }), true`);
  ok((await P.ev(status)) === "The shell ended (SIGKILL).", "V-11: an exit by a signal is said with the signal", await P.ev(status));
  await P.ev(`${again}.click(), true`);
  await P.until(`__h.terms.length === 3 && !!__h.terms[2].on`);
  await P.ev(`__h.terms[2].out("OLDTEXT\\r\\n")`);
  await P.until(`${text}.includes('OLDTEXT')`);
  // (New terminal while one is open (the button is hidden then; a page could still call it): the old one is closed,
  //  the screen cleared, and the old one's late exit isn't news)
  await P.ev(`${again}.click(), true`);
  await P.until(`__h.terms.length === 4 && !!__h.terms[3].on`);
  // (xterm draws its cleared screen on the next frame)
  await P.until(`!${text}.includes('OLDTEXT')`, 5000);
  const cleared = !(await P.ev(`${text}.includes('OLDTEXT')`)), oldClosed = await P.ev(`__h.terms[2].closed`);
  ok(cleared && oldClosed === 1, "V-12: New terminal closes the old one and clears the screen", { cleared, oldClosed, text: await P.ev(text) });
  await P.ev(`__h.terms[2].on.exit({ code: 9, signal: null }), __h.terms[2].on.end({ reason: "done" }), true`);
  ok((await P.ev(status)) === "" && (await P.ev(`${again}.hidden`)) === true, "V-13: the old terminal's late exit and end change nothing", await P.ev(status));
  // (an open still pending when another starts: when it comes, it's closed and never listened to)
  await P.ev(`__h.hold = true, ${again}.click(), true`);
  await sleep(100);
  await P.ev(`${again}.click(), true`);
  await P.until(`__h.terms.length === 5 && !!__h.terms[4].on`);
  await P.ev(`__h.release(), true`);
  await P.until(`__h.terms.length === 6`);
  await sleep(100);
  const stale = await P.ev(`({ closed: __h.terms[5].closed, listened: !!__h.terms[5].on, current: __h.terms[4].closed })`);
  ok(stale.closed === 1 && stale.listened === false && stale.current === 0, "V-14: an open answered after a newer one began is closed at once, never listened to; the newer one stays", stale);
  // (Codex r2 on #6735: New terminal starts from a fresh xterm: an old shell's half-sent title or partial character
  //  doesn't carry over)
  await P.ev(`__h.terms[4].out("\\x1b]0;oldtitle")`);
  await P.ev(`(async () => { await __h.terms[4].on.output(Uint8Array.of(0xe2)); return true; })()`);
  await P.ev(`__h.terms[4].on.exit({ code: 0, signal: null }), __h.terms[4].on.end({ reason: "done" }), true`);
  await P.ev(`${again}.click(), true`);
  await P.until(`__h.terms.length === 7 && !!__h.terms[6].on`);
  await P.ev(`(async () => { await __h.terms[6].on.output(Uint8Array.of(0x9c, 0x93)); return true; })()`);
  await P.ev(`__h.terms[6].out("fresh$ ")`);
  await P.until(`${text}.includes('fresh$')`);
  const f = await P.ev(`({ text: ${text}, title: document.querySelector('#t .httitle').textContent })`);
  ok(!f.text.includes("✓") && f.title === "", "V-15: New terminal starts with a fresh xterm: no title or partial character from the last shell", f);
  // (Codex r2 on #6735: a getTerminal that throws at once is a refused open, with New terminal to try again)
  await P.ev(`__h.terms[6].on.exit({ code: 0, signal: null }), __h.terms[6].on.end({ reason: "done" }), true`);
  await P.ev(`__h.throwNext = true, ${again}.click(), true`);
  await P.until(`${status}.startsWith("The terminal couldn't open")`, 5000);
  const th = await P.ev(`({ status: ${status}, again: ${again}.hidden })`);
  ok(th.status === "The terminal couldn't open: channel unavailable" && th.again === false, "V-16: a getTerminal that throws is said, and New terminal is offered", th);
  // (TESTS on #6735: a stale shell's late output draws nothing in the new one, and the expired end is said in words)
  await P.ev(`${again}.click(), true`);
  await P.until(`__h.terms.length === 8 && !!__h.terms[7].on`);
  await P.ev(`${again}.click(), true`);
  await P.until(`__h.terms.length === 9 && !!__h.terms[8].on`);
  await P.ev(`(async () => { await __h.terms[7].on.output(new TextEncoder().encode("STALE-OUTPUT")); return true; })()`);
  await P.ev(`__h.terms[8].out("current$ ")`);
  await P.until(`${text}.includes('current$')`);
  ok(!(await P.ev(`${text}.includes('STALE')`)), "V-17: after New terminal, the old shell's late output draws nothing in the new one", await P.ev(text));
  await P.ev(`__h.terms[8].on.end({ reason: "error", detail: "expired" }), true`);
  ok((await P.ev(status)) === "The terminal ended: this page fell too far behind the shell's output.", "V-18: an expired end is said in words", await P.ev(status));
  await P.ev(`__h.view.close(), true`);

  // The terminal's own rules (web/term/xterm-view.ts), with a shell's bytes as the input: what it prints never becomes
  // markup, a clipboard write or a page opened by itself.
  await P.send("Page.enable");
  await P.send("Emulation.setFocusEmulationEnabled", { enabled: true });
  await P.send("Browser.grantPermissions", { permissions: ["clipboardReadWrite", "clipboardSanitizedWrite"], origin }).catch(() => {});
  await P.ev(`(() => { window.__opened = []; window.open = (...a) => { __opened.push(a); return null; }; window.__clip = 0;
    const w = navigator.clipboard?.writeText; if (w) navigator.clipboard.writeText = function (...a) { __clip++; return w.apply(this, a); }; return true; })()`);
  await P.ev(FAKE);
  await P.until(`__h.terms.length === 1 && !!__h.terms[0].on`);
  const out = (s) => P.ev(`__h.terms[0].out(${JSON.stringify(s)})`);
  const typed = () => P.ev(`__h.terms[0].inputs.join('')`);
  await out("\x1b]52;c;cHduZWQ=\x07after52\r\n");
  await P.until(`${text}.includes('after52')`);
  ok((await P.ev(`__clip`)) === 0, "V-19: OSC 52 doesn't write the clipboard");
  await out("\x1b]0;<img src=x onerror=window.__pwn=1>\x07");
  await P.until(`document.querySelector('#t .httitle').textContent.includes('<img')`);
  await sleep(100);
  ok(await P.ev(`!document.querySelector('#t img') && window.__pwn === undefined`), "V-20: a title is text in the header, never markup");
  await out("\x1b]8;;javascript:window.__pwn2=1\x1b\\JSLINK\x1b]8;;\x1b\\\r\n\x1b]8;;https://example.com/osc8\x1b\\WEBLINK\x1b]8;;\x1b\\\r\nsee https://example.org/plain.\r\n");
  await P.until(`${text}.includes('WEBLINK')`);
  const at = (what) => P.ev(`(() => {
    const it = document.createTreeWalker(document.querySelector('#t .xterm-rows'), NodeFilter.SHOW_TEXT);
    for (let t; (t = it.nextNode());) {
      const i = t.data.indexOf(${JSON.stringify(what)});
      if (i < 0) continue;
      const range = document.createRange(); range.setStart(t, i + 2); range.setEnd(t, i + 3);
      const b = range.getBoundingClientRect();
      return { x: b.left + b.width / 2, y: b.top + b.height / 2 };
    }
    return null;
  })()`);
  const press = async ({ x, y }, clickCount = 1) => {
    await P.send("Input.dispatchMouseEvent", { type: "mousePressed", x, y, button: "left", clickCount });
    await P.send("Input.dispatchMouseEvent", { type: "mouseReleased", x, y, button: "left", clickCount });
  };
  const clickText = async (what) => {
    const p = await at(what);
    // (xterm finds a link as the pointer comes over it)
    await P.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: p.x + 1, y: p.y });
    await P.send("Input.dispatchMouseEvent", { type: "mouseMoved", x: p.x, y: p.y });
    await sleep(250);
    await press(p);
    await sleep(250);
  };
  await clickText("JSLINK");
  ok(await P.ev(`__opened.length === 0 && window.__pwn2 === undefined`), "V-21: a javascript: link does nothing");
  await clickText("WEBLINK");
  await clickText("example.org");
  const opened = await P.ev(`__opened`);
  ok(JSON.stringify(opened) === JSON.stringify([["https://example.com/osc8", "_blank", "noopener,noreferrer"], ["https://example.org/plain", "_blank", "noopener,noreferrer"]]),
    "V-22: an https link and a plain web address open on a click, noopener, and nothing opens without one", opened);
  const hrefs = await P.ev(`(async () => { const m = await import("/term.js");
    return ["javascript:alert(1)", "JAVASCRIPT:alert(1)", "data:text/html,x", "file:///etc/passwd", "vbscript:x", "blob:https://a/b", "//example.com/x", "https://example.com/a b", "http://example.com/", "HTTPS://Example.com/x"].map((u) => m.webHref(u)); })()`);
  ok(JSON.stringify(hrefs) === JSON.stringify([null, null, null, null, null, null, null, "https://example.com/a%20b", "http://example.com/", "https://example.com/x"]), "V-22: webHref: http(s) only", hrefs);

  // a paste: its text alone, the mode off or left on by a program killed before it turned it off
  const area = `document.querySelector('#t .xterm-helper-textarea')`;
  await P.ev(`${area}.focus(), true`);
  for (const [what, mode] of [["off", "\x1b[?2004l"], ["left on", "\x1b[?2004h"]]) {
    await out(mode);
    const b = (await typed()).length;
    await P.ev(`(() => { const dt = new DataTransfer(); dt.setData('text/plain', 'GPU Memory'); ${area}.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true })); return true; })()`);
    await sleep(150);
    const got = (await typed()).slice(b);
    ok(got === "GPU Memory", `V-23: with bracketed paste ${what}, a paste sends its text alone`, got);
  }
  await out("\x1b[?2004l");
  const ctrl = async (key, code, windowsVirtualKeyCode) => {
    await P.send("Input.dispatchKeyEvent", { type: "keyDown", key, code, windowsVirtualKeyCode, modifiers: 2 });
    await P.send("Input.dispatchKeyEvent", { type: "keyUp", key, code, windowsVirtualKeyCode, modifiers: 2 });
    await sleep(300);
  };
  let b0 = (await typed()).length;
  await ctrl("c", "KeyC", 67);
  ok((await typed()).slice(b0) === "\x03", "V-24: Ctrl+C with nothing selected is an interrupt", (await typed()).slice(b0));
  await out("\x1b[2J\x1b[HSELECTME and more\r\n");
  await P.until(`${text}.includes('SELECTME')`);
  const word = await at("SELECTME");
  await press(word, 1);
  await press(word, 2);
  await sleep(200);
  ok(await P.ev(`document.querySelectorAll('#t .xterm-selection div').length > 0`), "V-24: a double-click selects a word");
  b0 = (await typed()).length;
  await ctrl("c", "KeyC", 67);
  ok((await typed()).slice(b0) === "", "V-24: Ctrl+C with text selected copies it and sends nothing", (await typed()).slice(b0));
  // (Caps Lock on: the key is "V"; still the browser's paste)
  for (const key of ["v", "V"]) {
    b0 = (await typed()).length;
    await ctrl(key, "KeyV", 86);
    ok((await typed()).slice(b0) === "SELECTME", `V-25: Ctrl+${key} is the browser's paste, never a ^V`, (await typed()).slice(b0));
  }
  const cols0 = await P.ev(`__h.terms[0].sizes.at(-1)[0]`);
  await P.ev(`document.querySelector('#t').style.width = "420px", true`);
  await P.until(`__h.terms[0].sizes.at(-1)[0] < ${cols0}`);
  ok(true, "V-26: a narrower box resizes the host's terminal");
  await P.ev(`__h.view.close(), true`);
} catch (e) {
  ok(false, "the test ran to its end: " + (e?.stack ?? e));
} finally {
  await B.close();
  site.stop(true);
}
console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);
