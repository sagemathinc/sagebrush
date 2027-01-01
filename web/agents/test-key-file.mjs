// ci: web-hosts.1 order=95 chrome
// The steps for a key file that somebody else got (page/key-file.ts), in headless Chrome:
//   - each name in bold is a button or a menu entry of this page, letter by letter;
//   - the links go to the guide's parts, and nothing is left of the marks;
//   - nothing in it is a form, and nothing opens it yet; the keyboard closes it; a phone shows it whole.
//   CHROME=google-chrome node web/agents/test-key-file.mjs          (PICTURES=/dir: pictures)
import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify, PICTURES = process.env.PICTURES;
let failures = 0, count = 0;
const ok = (c, msg, detail) => { count++; console.log((c ? "ok   " : "FAIL ") + msg + (!c && detail !== undefined ? "  " + J(detail)?.slice(0, 600) : "")); if (!c) failures++; };
const dir = mkdtempSync(join(tmpdir(), "sb-key-file-"));
const js = execFileSync("bun", ["build", join(here, "page/key-file.ts"), "--target=browser"], { encoding: "utf8", maxBuffer: 64 << 20, cwd: here });
const styles = [...readFileSync(join(here, "index.html"), "utf8").matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[0]).join("\n");
writeFileSync(join(dir, "index.html"), `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">${styles}<body><script type="module">window.m = await import("/s.js"); window.ready = true;</script>`);
const html = readFileSync(join(dir, "index.html"), "utf8");
rmSync(dir, { recursive: true, force: true });

const B = await browser();
try {
  const P = await B.tab();
  B.handlers.add((m) => {
    if (m.sessionId !== P.sessionId || m.method !== "Fetch.requestPaused") return;
    const [type, body] = new URL(m.params.request.url).pathname === "/s.js" ? ["text/javascript", js] : ["text/html", html];
    void P.send("Fetch.fulfillRequest", { requestId: m.params.requestId, responseCode: 200, responseHeaders: [{ name: "content-type", value: type }], body: Buffer.from(body).toString("base64") });
  });
  await P.send("Fetch.enable", { patterns: [{ urlPattern: "*" }] });
  await P.send("Page.navigate", { url: "https://sagebrush.space/agents/" });
  await P.until("window.ready === true", 20000);
  await P.ev("(m.openKeyFile(), true)");
  const all = (s) => P.ev(`[...document.querySelectorAll("dialog[open].sb-key-file ${s}")].map((x) => x.textContent)`);
  const text = await P.ev(`document.querySelector("dialog[open].sb-key-file")?.innerText ?? ""`);
  ok(text.includes("If somebody else got your key file") && (await all("ol > li")).length === 5, "the five steps are shown", text);
  ok(!/\*\*|\]\(|undefined/.test(text), "nothing is left of the text's marks", text);
  // (this page's own buttons, as they are written in its modules)
  const page = ["host-drive.ts", "files.ts"].map((f) => readFileSync(join(here, "page", f), "utf8")).join("\n"), names = await all("b");
  ok(names.length === 4, "the names in bold", names);
  for (const n of names) ok(page.includes(J(n)), `"${n}" is a name on this page`);
  ok(J(await P.ev(`[...document.querySelectorAll("dialog[open].sb-key-file a")].map((a) => [a.getAttribute("href"), a.rel])`)) === J([["/docs/backups#check", "noopener"], ["/docs/backups#make", "noopener"]]), "the links go to the guide's parts");
  ok((await P.ev(`document.querySelectorAll("dialog.sb-key-file :is(input, textarea, form, select)").length`)) === 0 && (await P.ev(`document.querySelector(".sb-key-file-form").childNodes.length`)) === 0, "no field in it, and the form's place is empty");
  ok(!/for good|useless|gone from everywhere/i.test(text), "nothing is promised that isn't so");
  const picture = async (name) => { if (PICTURES) writeFileSync(join(PICTURES, `key-file-${name}.png`), Buffer.from((await P.send("Page.captureScreenshot", { format: "png" })).data, "base64")); };
  await picture("wide");
  await P.send("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 2, mobile: true });
  ok(await P.ev(`(() => { const d = document.querySelector("dialog[open].sb-key-file"), b = d.querySelector(".row button"); b.scrollIntoView(); const r = b.getBoundingClientRect(); return d.scrollWidth <= d.clientWidth && r.top >= 0 && r.bottom <= innerHeight; })()`), "on a phone it fits, and its button can be reached");
  await picture("phone");
  await P.send("Input.dispatchKeyEvent", { type: "keyDown", key: "Escape", code: "Escape", windowsVirtualKeyCode: 27 });
  ok(await P.until(`!document.querySelector(".sb-key-file")`, 3000).then(() => true, () => false), "Escape closes it, and nothing of it stays");
  ok(P.errors.length === 0, "no error on the page", P.errors);
} catch (e) { ok(false, "the test ran to its end", String(e?.stack ?? e)); } finally { await B.close(); }
console.log(`key-file: ${failures ? `${failures} of ${count} FAILED` : `all ${count} passed`}`);
process.exit(failures ? 1 : 0);
