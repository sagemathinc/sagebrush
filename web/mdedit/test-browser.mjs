// ci: none (imported by test-mdedit.mjs, not a suite itself)
// A page in Chrome over its DevTools protocol, with the few calls of Playwright's the editor's test uses; with BROWSER
// (webkit, firefox, chromium) and PLAYWRIGHT (a directory with node_modules/playwright), Playwright's own.
import { createRequire } from "node:module";
import { join } from "node:path";
import { devtoolsPort, devtoolsTargets, launchChrome } from "../test-port.mjs";

const VIEW = { width: 1100, height: 800 }, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const KEYS = { Enter: [13, "\r"], Tab: [9, ""], Backspace: [8, ""], Delete: [46, ""], Escape: [27, ""], ArrowLeft: [37, ""], ArrowUp: [38, ""], ArrowRight: [39, ""], ArrowDown: [40, ""], Home: [36, ""], End: [35, ""], PageUp: [33, ""], PageDown: [34, ""] };
const MODS = { Alt: 1, Control: 2, Meta: 4, Shift: 8 }, MODCODE = { Alt: 18, Control: 17, Meta: 91, Shift: 16 };

export async function openPage(url) {
  if (process.env.BROWSER) {
    const pw = createRequire(join(process.env.PLAYWRIGHT, "x.js"))("playwright"), b = await pw[process.env.BROWSER].launch();
    const pg = await (await b.newContext({ viewport: VIEW })).newPage(), errs = [];
    pg.on("pageerror", (e) => errs.push(String(e.stack ?? e)));
    await pg.goto(url);
    return { pg, errs, close: () => b.close() };
  }
  const { chrome, profile, close } = launchChrome("sb-mdedit-", ["--headless", "--no-sandbox", "--disable-gpu", "--remote-debugging-port=0", `--window-size=${VIEW.width},${VIEW.height}`, "about:blank"]);
  const port = await devtoolsPort(profile, undefined, { child: chrome }), targets = await devtoolsTargets(port);
  const ws = new WebSocket(targets.find((t) => t.type === "page").webSocketDebuggerUrl), waiting = new Map(), errs = [];
  await new Promise((r) => (ws.onopen = r));
  let n = 0;
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id) { waiting.get(m.id)?.(m); waiting.delete(m.id); }
    if (m.method === "Runtime.exceptionThrown") errs.push(m.params.exceptionDetails.exception?.description ?? m.params.exceptionDetails.text);
  };
  const send = (method, params = {}) => new Promise((ok, no) => {
    const id = ++n, t = setTimeout(() => { waiting.delete(id); no(new Error(`${method}: no answer within 30 s`)); }, 30_000);
    waiting.set(id, (m) => { clearTimeout(t); m.error ? no(new Error(`${method}: ${m.error.message}`)) : ok(m.result); });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const evaluate = async (f, arg) => {
    const r = await send("Runtime.evaluate", { expression: `(${f})(${JSON.stringify(arg) ?? ""})`, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description ?? r.exceptionDetails.text);
    return r.result.value;
  };
  const until = async (f, arg) => { for (const t = Date.now(); Date.now() - t < 10_000; await sleep(20)) { const v = await evaluate(f, arg).catch(() => null); if (v) return v; } throw new Error(`not within 10 s: ${f} ${JSON.stringify(arg) ?? ""} ${errs.join("\n")}`); };
  let mods = 0, at = [0, 0], held = false;
  const key = async (k, text) => {
    const [code, own] = KEYS[k] ?? [MODCODE[k] ?? (/^[a-z0-9 ]$/i.test(k) ? k.toUpperCase().charCodeAt(0) : 0), k.length === 1 ? k : ""], t = mods & 6 ? "" : text ?? own;
    const e = { key: k, code: /^[a-z]$/i.test(k) ? "Key" + k.toUpperCase() : k in KEYS ? k : "", windowsVirtualKeyCode: code, modifiers: mods };
    await send("Input.dispatchKeyEvent", { type: t ? "keyDown" : "rawKeyDown", ...e, ...(t ? { text: t, unmodifiedText: t } : {}) });
    await send("Input.dispatchKeyEvent", { type: "keyUp", ...e });
  };
  const mouse = {
    async move(x, y, { steps = 1 } = {}) { const [a, b] = at; for (let i = 1; i <= steps; i++) await send("Input.dispatchMouseEvent", { type: "mouseMoved", x: a + ((x - a) * i) / steps, y: b + ((y - b) * i) / steps, button: held ? "left" : "none", buttons: held ? 1 : 0, modifiers: mods }); at = [x, y]; },
    async down(c = 1) { held = true; await send("Input.dispatchMouseEvent", { type: "mousePressed", x: at[0], y: at[1], button: "left", buttons: 1, clickCount: c, modifiers: mods }); },
    async up(c = 1) { held = false; await send("Input.dispatchMouseEvent", { type: "mouseReleased", x: at[0], y: at[1], button: "left", clickCount: c, modifiers: mods }); },
    async click(x, y, { clickCount = 1 } = {}) { await mouse.move(x, y); for (let c = 1; c <= clickCount; c++) { await mouse.down(c); await mouse.up(c); } },
  };
  // (an element by a selector, `:has-text('…')` at its end as Playwright has it, once it is there and has a size)
  const boxOf = (sel) => until((s) => {
    const m = /^(.*):has-text\('(.*)'\)$/.exec(s), e = [...document.querySelectorAll(m ? m[1] : s)].find((x) => !m || x.textContent.includes(m[2]));
    e?.scrollIntoView({ block: "nearest" });
    const r = e?.getBoundingClientRect();
    return r?.width ? { x: r.x, y: r.y, width: r.width, height: r.height } : null;
  }, sel);
  const hover = async (sel) => { const b = await boxOf(sel); await mouse.move(b.x + b.width / 2, b.y + b.height / 2); };
  const pg = {
    cdp: send, evaluate, mouse, hover, waitForTimeout: sleep, waitForFunction: until,
    keyboard: {
      async press(combo) {
        const ks = combo.split(/\+(?=.)/), k = ks.pop();
        for (const m of ks) { mods |= MODS[m]; await key(m); }
        await key(k.length === 1 && mods & 8 ? k.toUpperCase() : k);
        for (const m of ks.reverse()) { mods &= ~MODS[m]; await send("Input.dispatchKeyEvent", { type: "keyUp", key: m, windowsVirtualKeyCode: MODCODE[m], modifiers: mods }); }
      },
      async type(text) { for (const c of text) await (c === "\n" ? key("Enter") : key(c, c)); },
    },
    async click(sel, o) { await hover(sel); await mouse.click(...at, o); },
    isVisible: (sel) => evaluate((s) => !!document.querySelector(s)?.getBoundingClientRect().width, sel),
    locator: (sel) => { const l = { first: () => l, boundingBox: () => boxOf(sel), innerText: () => evaluate((s) => document.querySelector(s).innerText, sel) }; return l; },
    async screenshot({ clip } = {}) { return Buffer.from((await send("Page.captureScreenshot", { format: "png", ...(clip ? { clip: { ...clip, scale: 1 } } : {}) })).data, "base64"); },
  };
  await send("Runtime.enable"); await send("Page.enable");
  await send("Emulation.setDeviceMetricsOverride", { ...VIEW, deviceScaleFactor: 1, mobile: false });
  await send("Emulation.setFocusEmulationEnabled", { enabled: true }); // (or the page has no focus events before a key)
  await send("Page.navigate", { url });
  return { pg, errs, close: async () => { ws.close(); await close(); } };
}
