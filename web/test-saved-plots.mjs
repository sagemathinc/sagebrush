// ci: web-runner order=415 chrome
// Saved 3D pages (Graphics3d's save, k3d's snapshots, a big figure's page next to a notebook) and animations saved as
// .html state their own page policy and do what they do: made by the command line, opened from a file, from a web server
// and inside other pages, turned, zoomed and played with the browser's own input.
//   node web/test-saved-plots.mjs        (after pnpm run build; CHROME=...)
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createServer } from "node:http";
import { mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { browser, sleep } from "./plotly/browser.mjs";

const root = fileURLToPath(new URL("..", import.meta.url));
const failures = [];
const check = (ok, name, detail) => {
  console.log(`${ok ? "ok" : "FAIL"} ${name}${ok || detail === undefined ? "" : ": " + JSON.stringify(detail)}`);
  if (!ok) failures.push(name);
};
const dir = mkdtempSync(join(tmpdir(), "sb-saved-plots-"));
const write = (name, text) => writeFileSync(join(dir, name), text);
const read = (name) => readFileSync(join(dir, name), "utf8");
let b, server;
try {
  execFileSync(process.execPath, [join(root, "dist", "src", "cli.js"), "-c", `
import builtins, k3d, numpy as np, sage_plot3d as p3
from sage_plot3d import sphere, text3d
(sphere((0, 0, 0), 1) + text3d("a </script><!--<script> b", (1, 1, 1))).save("sage.html")
v = np.array([[0, 0, 0], [1, 0, 0], [0, 1, 0], [0, 0, 1]], dtype=np.float32)
plot = k3d.plot(); plot += k3d.mesh(v, np.array([[0, 1, 2], [0, 1, 3], [0, 2, 3], [1, 2, 3]], dtype=np.uint32), color=0xff0000)
open("k3d.html", "w").write(plot.get_snapshot())
plot = k3d.plot(); plot += k3d.points(v, point_size=float("nan"))
open("nan.html", "w").write(plot.get_snapshot())
builtins.__sagebrush_jupyter__ = True
p3.JUPYTER_INLINE = 1000
open("link.html", "w").write(sphere()._repr_mimebundle_()["text/html"])
builtins.__sagebrush_jupyter__ = False
import matplotlib.pyplot as plt
from matplotlib.animation import FuncAnimation
fig, (ax, im) = plt.subplots(1, 2)
line, = ax.plot([0, 1], [0, 1])
picture = im.imshow(np.random.rand(200, 200))
def step(i):
    line.set_ydata([0, i])
    return line,
FuncAnimation(fig, step, frames=5, interval=200).save("animation.html")
`], { cwd: dir, stdio: ["ignore", "inherit", "inherit"] });
  const big = readdirSync(join(dir, ".sagebrush")).find((n) => /^plot3d-.*[.]html$/.test(n));
  write("big.html", readFileSync(join(dir, ".sagebrush", big), "utf8"));

  // ---- what the files say
  const policyOf = (html) => /<head><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="([^"]*)">|^<!doctype html><meta charset=utf-8><meta http-equiv="Content-Security-Policy" content="([^"]*)">/.exec(html)?.slice(1).find(Boolean);
  const hashes = new Set();
  for (const name of ["sage.html", "k3d.html", "big.html"]) {
    const html = read(name), scripts = [...html.matchAll(/<script>([^]*?)<\/script>/g)].map((m) => m[1]);
    const hash = "sha256-" + createHash("sha256").update(scripts[0] ?? "").digest("base64");
    hashes.add(hash);
    check(scripts.length === 1 && policyOf(html) === `default-src 'none'; script-src '${hash}'; style-src 'unsafe-inline'; img-src blob:; base-uri 'none'; form-action 'none'`,
      `${name} states its policy: its one script's hash, its styles, the viewer's pictures`, policyOf(html));
  }
  check(hashes.size === 1, "the script is the same in every 3D page");
  check(!/[^\S\n]$/m.test(/<script>([^]*?)<\/script>/.exec(read("sage.html"))[1]), "no line of it ends in white space, so that an editor that trims lines leaves it as it is");
  check(policyOf(read("animation.html")) === "default-src 'none'; style-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'"
    && !/<script/i.test(read("animation.html")), "animation.html states its policy: its styles and pictures, and it has no script", policyOf(read("animation.html")));
  check(/<image[^>]*href="data:image\/png/.test(read("animation.html")), "the animation has a picture in it");

  // ---- a web server, and pages that hold the files
  const noPolicy = (html) => html.replace(/<meta http-equiv="Content-Security-Policy"[^>]*>/, "");
  const attr = (s) => s.replaceAll("&", "&amp;").replaceAll('"', "&quot;");
  const frame = (at) => `<iframe id="f" ${at} style="width:760px;height:560px;border:0"></iframe>`;
  const outer = (body) => `<!DOCTYPE html><html><head><meta charset="utf-8"><title>outer</title></head><body style="margin:0">${body}<script>window.outer = 1;</script></body></html>`;
  const strict = "default-src 'none'; frame-src 'self'; style-src 'unsafe-inline'; script-src 'nonce-outer'";
  // (as Jupyter does with an output's HTML: put in the page, its scripts made anew so that they run)
  const inserted = (names) => outer(`<div id="out"></div><script>window.show = (texts) => {
    for (const text of texts) {
      const d = document.createElement("div"); document.getElementById("out").append(d); d.innerHTML = text;
      for (const old of d.querySelectorAll("script")) { const s = document.createElement("script"); for (const a of old.attributes) s.setAttribute(a.name, a.value); s.textContent = old.textContent; old.replaceWith(s); }
    }
  };
  Promise.all(${JSON.stringify(names)}.map((n) => fetch(n).then((r) => r.text()))).then(window.show).then(() => { const s = document.createElement("script"); s.textContent = "window.after = 1"; document.body.append(s); });</script>`);
  const probe = '<script>window.added = 1</script><img src="/hit.png" onerror="window.handler = 1"><img src="data:image/png;base64,x" onerror="window.handler = 1">';
  const hits = [];
  for (const name of ["sage.html", "k3d.html", "big.html", "animation.html"]) {
    write("frame-" + name, outer(frame(`src="${name}"`)));
    write("srcdoc-" + name, outer(frame(`srcdoc="${attr(read(name))}"`)));
    write("strict-" + name, outer(frame(`src="${name}"`)).replace("<script>", '<script nonce="outer">'));
    const more = (html) => name === "animation.html" ? html + probe : html.replace("</body>", probe + "</body>");
    write("more-" + name, more(read(name)));
    write("plain-" + name, more(noPolicy(read(name))));
    write("saved-" + name, "\ufeff" + read(name).replace(/[^\S\n]+$/gm, "").replace(/\r?\n/g, "\r\n") + "\r\n");
  }
  write("inserted.html", inserted(["sage.html", "k3d.html"]));
  server = createServer((q, r) => {
    const name = basename(new URL(q.url, "http://x").pathname);
    if (name === "hit.png") hits.push(q.headers.referer ?? "");
    let body;
    try { body = readFileSync(join(dir, name)); } catch { r.writeHead(404); return r.end(); }
    r.writeHead(200, { "content-type": "text/html", ...(name.startsWith("strict-") ? { "content-security-policy": strict } : {}),
      ...(/[?]sandbox$/.test(q.url) ? { "content-security-policy": "sandbox allow-scripts" } : {}) });
    r.end(body);
  });
  await new Promise((ok) => server.listen(0, "127.0.0.1", ok));
  const http = `http://127.0.0.1:${server.address().port}/`;

  b = await browser();
  await b.send("Page.enable");
  await b.send("Emulation.setDeviceMetricsOverride", { width: 800, height: 700, deviceScaleFactor: 1, mobile: false });
  // (in every page and frame: what its policy refused, and its errors)
  await b.send("Page.addScriptToEvaluateOnNewDocument", { source: `window.refused = []; window.errors = [];
    document.addEventListener("securitypolicyviolation", (e) => window.refused.push(e.effectiveDirective + " " + e.blockedURI));
    window.addEventListener("error", (e) => { if (e.message) window.errors.push(e.message); });` });
  const open = async (url) => {
    await b.send("Page.navigate", { url: "about:blank" });
    await b.until("location.href === 'about:blank'");
    await b.send("Page.navigate", { url });
    await b.until(`location.href === ${JSON.stringify(url)} && document.readyState === "complete"`);
  };
  const mouse = (type, x, y, more = {}) => b.send("Input.dispatchMouseEvent", { type, x, y, button: "left", buttons: type === "mouseReleased" ? 0 : 1, clickCount: 1, ...more });
  const click = async (x, y) => { await mouse("mousePressed", x, y); await mouse("mouseReleased", x, y); };

  // A 3D page's (or a frame's, W its window) view: seen, turned, zoomed, its buttons
  const works = async (what, W = "window") => {
    const canvas = `${W}.document.querySelector("canvas")`;
    try { await b.until(`!!(${W}.document && ${canvas}?.sagebrush)`, 30_000); } catch { return check(false, `${what}: the view is there`, await b.eval(`[${W}.refused, ${W}.errors]`)); }
    await sleep(200);
    const at = await b.eval(`(() => { const r = ${canvas}.getBoundingClientRect(), f = ${W}.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 }; return [f.left + r.left, f.top + r.top, r.width, r.height]; })()`);
    const x = at[0] + at[2] / 2, y = at[1] + Math.min(at[3], 500) / 2;
    const view = () => b.eval(`${canvas}.sagebrush.view`), drawn = () => b.eval(`${canvas}.toDataURL()`);
    // (what a press does is there with the next frames, late on a busy machine: looked at till it is, at most 10 s)
    const till = async (look, ok) => { for (const t = Date.now(); ; await sleep(50)) { const x = await look(); if (ok(x) || Date.now() - t > 10000) return x; } };
    const v0 = await view(), p0 = await drawn();
    await mouse("mousePressed", x, y); await mouse("mouseMoved", x + 60, y + 20); await sleep(100); await mouse("mouseMoved", x + 70, y + 20); await sleep(100); await mouse("mouseReleased", x + 70, y + 20);
    await sleep(200);
    const v1 = await till(view, (v) => v.az !== v0.az && v.el !== v0.el), p1 = await till(drawn, (p) => p !== p0);
    await b.send("Input.dispatchMouseEvent", { type: "mouseWheel", x, y, deltaX: 0, deltaY: -200 });
    const v2 = await till(view, (v) => v.zoom > v1.zoom), p2 = await till(drawn, (p) => p !== p1);
    check(v1.az !== v0.az && v1.el !== v0.el && p1 !== p0 && v2.zoom > v1.zoom && p2 !== p1, `${what}: a drag turns it, the wheel zooms`, [v0, v1, v2]);
    const button = async (text) => {
      const p = await b.eval(`(() => { const e = [...${W}.document.querySelectorAll(".sb3d-buttons button")].find((e) => e.textContent === ${JSON.stringify(text)}); if (!e) return null; const r = e.getBoundingClientRect(), f = ${W}.frameElement?.getBoundingClientRect() ?? { left: 0, top: 0 }; return [f.left + r.left + r.width / 2, f.top + r.top + r.height / 2]; })()`);
      if (!p) return false;
      await click(...p); await sleep(150);
      return true;
    };
    await button("Spin"); const s0 = await view(); const s1 = await till(view, (v) => v.az !== s0.az); await button("Spin");
    await button("Fly"); const fly = await b.eval(`${canvas}.sagebrush.fly`); await button("Fly");
    await button("?"); const help = await b.eval(`[...${W}.document.querySelectorAll("b")].some((e) => e.textContent === "Orbit" && e.offsetParent !== null)`); await button("?");
    await button("Home"); const h = await till(view, (v) => Math.abs(v.zoom - v0.zoom) < 1e-6);
    check(s1.az !== s0.az && fly === true && help && Math.abs(h.zoom - v0.zoom) < 1e-6, `${what}: Spin, Fly, ? and Home`, [s0.az, s1.az, fly, help, v0, h]);
    const said = await b.eval(`[${W}.refused, ${W}.errors]`);
    check(!said[0].length && !said[1].length, `${what}: nothing refused, no errors`, said);
  };
  // An animation: its frames follow one another; paused, it stays, and steps to a chosen time
  const plays = async (what, W = "window") => {
    const seen = `(() => { const c = ${W}.getComputedStyle; return [...${W}.document.querySelectorAll(".sb-frame")].map((e) => c(e).visibility + c(e).opacity + c(e).display).join(); })()`;
    try { await b.until(`!!${W}.document?.querySelector(".sb-frame")`, 30_000); } catch { return check(false, `${what}: the animation is there`); }
    const states = new Set();
    for (let i = 0; i < 25; i++) { states.add(await b.eval(seen)); await sleep(60); }
    check(states.size >= 5, `${what}: it plays its frames`, states.size);
    const all = `${W}.document.getAnimations()`;
    const paused = await b.eval(`(async () => { const all = ${all}; all.forEach((a) => a.pause()); await Promise.all(all.map((a) => a.ready)); const s = ${seen}; await new Promise((r) => setTimeout(r, 450)); return all.length > 0 && s === ${seen}; })()`);
    const steps = new Set();
    for (let i = 0; i < 5; i++) steps.add(await b.eval(`(() => { ${all}.forEach((a) => { a.currentTime = ${i * 200 + 100}; }); return ${seen}; })()`));
    const on = await b.eval(`(() => { ${all}.forEach((a) => a.play()); return ${all}.every((a) => a.playState === "running"); })()`);
    check(paused && steps.size === 5 && on, `${what}: it pauses, steps through its frames and plays on`, [paused, steps.size, on]);
    const said = await b.eval(`[${W}.refused, ${W}.errors]`);
    check(!said[0].length && !said[1].length, `${what}: nothing refused, no errors`, said);
  };
  const does = (name) => name === "animation.html" ? plays : works;

  for (const name of ["sage.html", "k3d.html", "big.html", "animation.html"]) {
    await open(pathToFileURL(join(dir, name)).href); await does(name)(`${name} from a file`);
    await open(http + name); await does(name)(`${name} from a web server`);
    await open(pathToFileURL(join(dir, "saved-" + name)).href); await does(name)(`${name} saved again by an editor (CRLF, lines trimmed, a byte order mark)`);
    await open(http + "frame-" + name); await does(name)(`${name} in another page's frame`, "window.f.contentWindow");
    await open(http + "strict-" + name); await does(name)(`${name} in the frame of a page with a policy of its own`, "window.f.contentWindow");
    await open(http + "srcdoc-" + name); await does(name)(`${name} as a frame's srcdoc`, "window.f.contentWindow");
    await open(http + name + "?sandbox"); await does(name)(`${name} served sandboxed`);
  }

  // ---- a page's text put in another page (as a notebook's HTML output)
  await open(http + "inserted.html");
  await b.until("window.after === 1", 30_000).catch(() => {});
  await b.until("document.querySelectorAll('canvas').length === 2", 30_000).catch(() => {});
  check(await b.eval("window.after === 1 && document.querySelectorAll('canvas').length === 2 && !document.querySelector('.sb3d-why') && !refused.length && !errors.length"),
    "two 3D pages' text in one page: each shown once, the page's own scripts as before", await b.eval("[window.after, document.querySelectorAll('canvas').length, refused, errors]"));
  await works("the first of them");

  // ---- the viewer's picture of the view, for printing; and the still picture, when the browser takes its graphics back
  await open(http + "sage.html");
  await b.until("!!document.querySelector('canvas')?.sagebrush");
  await b.until("document.querySelector('img.print3d').naturalWidth > 0", 10_000).catch(() => {});
  const still = await b.eval("[document.querySelector('img.print3d').src.slice(0, 5), document.querySelector('img.print3d').naturalWidth > 0, refused, errors]");
  check(still[0] === "blob:" && still[1] && !still[2].length && !still[3].length, "the viewer's picture of the view, for printing", still);
  const again = await b.eval(`(async () => { const c = document.querySelector("canvas"); (c.getContext("webgl2") ?? c.getContext("webgl")).getExtension("WEBGL_lose_context").loseContext();
    await new Promise((r) => setTimeout(r, 500)); const e = document.querySelector(".sb3d-again"), svg = document.querySelector(".sb3d svg").getBoundingClientRect().width > 0; e?.click(); return [!!e, svg]; })()`);
  await b.until("!!document.querySelector('canvas')?.sagebrush", 10_000).catch(() => {});
  check(again[0] && again[1] && await b.eval("!!document.querySelector('canvas')?.sagebrush && !refused.length && !errors.length"), "its graphics lost, the still picture and a button that shows it in 3D again", again);

  // ---- a scene with a number that isn't finite: the still picture, and why
  await open(pathToFileURL(join(dir, "nan.html")).href);
  const why = await b.eval("[document.querySelector('.sb3d-why')?.textContent, !!document.querySelector('.sb3d svg'), refused, errors]");
  check(/^This is a still picture/.test(why[0] ?? "") && why[1] && !why[2].length && !why[3].length, "a scene the viewer doesn't take: its still picture, saying why", why);

  // ---- what isn't the file's own, and the same file without its policy, so that the checks above are known to see
  // what they look for
  for (const name of ["sage.html", "k3d.html", "big.html", "animation.html"]) {
    const seen = "[window.added === 1, window.handler === 1, refused.length]";
    hits.length = 0;
    await open(http + "more-" + name); await sleep(400);
    const own = await b.eval(seen), asked = hits.length;
    check(!own[0] && !own[1] && own[2] >= 3 && asked === 0, `${name}: only its own script and pictures`, [own, asked]);
    await open(http + "plain-" + name); await sleep(400);
    const plain = await b.eval(seen);
    check(plain[0] && plain[1] && plain[2] === 0 && hits.length === 1, `${name}: the same file without its policy`, [plain, hits.length]);
  }
} finally {
  await b?.close();
  server?.close();
  server?.closeAllConnections?.();
  rmSync(dir, { recursive: true, force: true });
}
console.log(failures.length ? `${failures.length} failed:\n  ${failures.join("\n  ")}` : "all passed");
process.exit(failures.length ? 1 : 0);
