// ci: web-hosts.1 order=63 runner=bun chrome
// A .tex of a computer, changed there while it is typed in on the Agents page, in headless Chrome on the built page with a
// real host (host/src/main.ts): "Keep mine (keep theirs as a copy)" writes the file's bytes, as they are at the version the
// bar asks about, into "NAME (theirs).tex" beside it, then the editor's text over that version, and says the copy's name.
// Without the copy nothing is written. "Use theirs" keeps the editor's text the same way. A .tex of this browser's own files
// has its earlier versions in TimeTravel, and no file is made for them. Signing out names what isn't saved of a computer's
// .tex, and it goes with the sign-out only once that's confirmed.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-tex-theirs.mjs [part of a case's name]
import { spawn } from "node:child_process";
import { existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { check } from "../../host/test/kit.mjs";
import { startHost } from "../../host/src/main.ts";
import { VerbTable } from "../../host/src/verbs.ts";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const { ok, done } = check("agents-tex-theirs"), J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let dist;
const port = await startServe(() => (dist = spawn("python3", [join(import.meta.dirname, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
const STUBS = new URL("../../host/test/stubs/", import.meta.url).pathname;
const KEEP = "Keep mine (keep theirs as a copy)", USE = "Use theirs (keep mine as a copy)";
/** What a computer is asked to write: `f` before it does, or after; what `f` says before it, the computer answers instead. */
const ears = new Set(), call0 = VerbTable.prototype.call;
VerbTable.prototype.call = async function (name, raw, ...a) {
  if (name !== "fs.write") return call0.call(this, name, raw, ...a);
  for (const f of ears) { const no = await f(raw ?? {}, false); if (no) return { error: { code: -32603, message: no } }; }
  const r = await call0.call(this, name, raw, ...a);
  for (const f of ears) await f(raw ?? {}, true);
  return r;
};
const TEX = "\\documentclass{article}\n\\begin{document}\nThe start.\n\\end{document}\n", MINE = TEX.replace("start.", "start. Mine."), THEIRS = "% theirs\n" + TEX;
const F = `[...document.querySelectorAll("#artifacts .tex-host iframe")].find((e) => e.getClientRects().length)`, D = `${F}?.contentDocument`, SRC = `${D}?.querySelector(".tex-src")`, SAYS = `(${D}?.body.innerText ?? "")`;
const button = (c) => `[...(${D}?.querySelectorAll("button") ?? [])].find((b) => b.className === ${J(c)} && b.getClientRects().length)`;

/** A browser, a site and a computer; `f` with what a case does there. `who`: signed in as. */
async function scene(name, f) {
  let who = null, cut = false;
  const site = Bun.serve({ port: 0, hostname: "127.0.0.1", idleTimeout: 60, fetch: async (r) => {
    const u = new URL(r.url);
    if (u.pathname === "/api/share/me") return cut ? new Response("away", { status: 503 }) : who === null ? Response.json({ error: "sign in first" }, { status: 401 }) : Response.json({ account_id: who, name: "Ada", email: "ada@example.com", usage: 0, limits: null });
    if (u.pathname === "/auth/logout") { who = null; return Response.json({ ok: true }); }
    const a = await fetch(`http://127.0.0.1:${port}${u.pathname}${u.search}`), headers = new Headers(a.headers);
    for (const h of ["content-encoding", "content-length", "transfer-encoding"]) headers.delete(h);
    return new Response(a.body, { status: a.status, headers });
  } });
  const origin = `http://127.0.0.1:${site.port}`, home = mkdtempSync(join(tmpdir(), "sb-textheirs-")), work = join(home, "work");
  mkdirSync(work);
  const start = (at) => startHost({ dir: join(home, ".sagebrush-host"), name: "lab box", home, work, origins: [origin], site: origin, given: { claude: join(STUBS, "claude"), codex: join(STUBS, "codex") }, log: () => {}, port: at });
  let H = start(0);
  const at = H.transport.loopbackPort, B = await browser({ plain: true }), P = await B.tab(), say = (good, what, got) => ok(good, `${name}: ${what}`, got);
  const heard = [];
  B.handlers.add((m) => { if (m.sessionId === P.sessionId && m.method === "Page.javascriptDialogOpening") void P.send("Page.handleJavaScriptDialog", { accept: true }); });
  const seen = (expr, ms = 20_000) => P.until(expr, ms).then(() => true, () => false), press = (e) => seen(`(() => { const e = ${e}; e?.click(); return !!e; })()`);
  const row = (n) => `[...document.querySelectorAll("#side-files-body .ft-row:not(.ft-place):not(.ft-trashrow)")].find((r) => r.dataset.place?.startsWith("machine:") && r.dataset.path.split("/").pop() === ${J(n)})`;
  const go = (q = "") => P.load(() => P.open(`${origin}/agents/?ui=next&speed=20${q}`));
  const x = { say, P, seen, press, work, on: (f) => { const g = (raw, after) => (String(raw.path).startsWith(work) ? f(raw, after) : undefined); ears.add(g); heard.push(g); return () => ears.delete(g); },
    site: (v) => { who = v; }, away: (v) => { cut = v; }, off: () => H.stop(), back: () => { H = start(at); }, go,
    names: () => readdirSync(work).sort(), bytes: (n) => readFileSync(join(work, n)), text: (n) => readFileSync(join(work, n), "utf8"), put: (n, b) => writeFileSync(join(work, n), b),
    pair: async () => {
      await go(`&n=${Math.random()}#${H.transport.pairing().query}`);
      await press(`document.querySelector("dialog[open] .sb-yes")`);
      return seen(`!!${row("work")}`);
    },
    signOut: async () => {
      await press(`document.querySelector("#acctslot .sbacct-btn")`);
      await press(`[...document.querySelectorAll("#acctslot [role=menuitem]")].find((b) => b.textContent === "Sign out")`);
      await seen(`!!document.querySelector("dialog.sbacct-ask .sbacct-foot button:not(.sbacct-plain)")`, 1500);
      await P.ev(`(document.querySelector("dialog.sbacct-ask .sbacct-foot button:not(.sbacct-plain)")?.click(), true)`);
      const out = await seen(`!localStorage.getItem("sb-hosts-v1") && !localStorage.getItem("sb-hosts-owner")`);
      await sleep(1500);
      return out;
    },
    /** `n` opened from Files, its source ready to be typed in. */
    open: async (n) => {
      await P.send("Emulation.setDeviceMetricsOverride", { width: 1500, height: 900, deviceScaleFactor: 1, mobile: false });
      if (!(await seen(`!!${row(n)}`, 1500))) await press(row("work"));
      await press(row(n)); await seen(`${SRC}?.value.includes("The start.")`);
      await press(`${D}.querySelector("[data-view=source]")`);
      return seen(`!!${SRC}?.offsetParent && !${SRC}.readOnly`);
    },
    /** Typed in, and changed there before that is written: `theirs` is the file's then. */
    both: async (n, theirs, add = " Mine.") => {
      await P.send("Page.bringToFront");
      await P.ev(`(() => { const f = ${F}, e = ${SRC}, at = e.value.lastIndexOf("\\n\\\\end{document}"); f.focus(); f.contentWindow.focus(); e.focus(); e.setSelectionRange(at, at); return true; })()`);
      writeFileSync(join(work, n), theirs);
      await P.send("Input.insertText", { text: add });
      const up = await seen(`!!${button("tex-mine")}`); await sleep(400);
      return up;
    },
    keep: () => press(button("tex-mine")), said: (re, ms) => seen(`${re}.test(${SAYS})`, ms), page: () => P.ev(SAYS) };
  /** The usual beginning: `n` there, open, changed on both sides, asked about. */
  x.asked = async (n = "a.tex", theirs = THEIRS, first = TEX) => {
    x.put(n, first); say(await x.pair() && await x.open(n), "(open in the editor)", await x.page());
    say(await x.both(n, theirs), "(changed there meanwhile: it asks)", await x.page());
  };
  try { await f(x); } catch (e) { say(false, "it ran to its end", String(e?.stack ?? e).slice(0, 900)); }
  say(!P.errors.length, "no page exceptions", P.errors.slice(0, 3));
  for (const g of heard) ears.delete(g);
  try { H.stop(); } catch {}
  await B.close(); site.stop(true); rmSync(home, { recursive: true, force: true });
}

const cases = {};
for (const how of ["signed in", "signed out", "never signed in", "no answer from the site", "no answer, an account known"]) cases[how] = async (x) => {
  const { P, say } = x; x.site(["signed in", "signed out", "no answer, an account known"].includes(how) ? "acct-1" : null);
  if (how === "signed out") { await x.go(); await x.pair(); say(await x.signOut(), "(signed out)"); }
  if (how === "no answer, an account known") { await x.go(); await x.pair(); say(await x.seen(`localStorage.getItem("sb-hosts-owner") === "acct-1"`), "(its account known)"); }
  if (how.startsWith("no answer")) x.away(true);
  await x.asked();
  say(await P.ev(`${button("tex-mine")}.textContent`) === KEEP && await P.ev(`${button("tex-theirs")}.textContent`) === USE, "the buttons say what is kept", await P.ev(`${button("tex-mine")}?.textContent`));
  await x.keep(); say(await x.said("/Saved: yours kept, theirs is in a \\(theirs\\)\\.tex/"), "it says where theirs is", await x.page());
  say(x.names().join() === "a (theirs).tex,a.tex" && x.text("a.tex") === MINE && x.text("a (theirs).tex") === THEIRS, "mine in the file, theirs beside it", [x.names(), x.names().map(x.text)]);
  say(!/TimeTravel/.test(await x.page()), "nothing speaks of TimeTravel");
  await x.both("a.tex", "% again\n" + MINE, " More."); await x.keep(); await x.said("/theirs is in a \\(theirs 2\\)\\.tex/");
  say(x.text("a (theirs).tex") === THEIRS && x.text("a (theirs 2).tex") === "% again\n" + MINE && x.text("a.tex") === MINE.replace("Mine.", "Mine. More."), "once more: a second copy, the first one as it was", x.names().map((n) => [n, x.text(n)]));
};
// (the bytes, whatever they are)
for (const [is, theirs] of [["other line ends", Buffer.from(THEIRS.replaceAll("\n", "\r\n"))], ["not UTF-8", Buffer.from("% caf\u00e9\n" + TEX, "latin1")], ["a mark at its start", Buffer.from("\ufeff" + THEIRS)], ["bytes that are no text", Buffer.concat([Buffer.from(TEX), Buffer.from([0, 1, 2, 255, 254, 0])])]]) cases[`theirs has ${is}`] = async (x) => {
  await x.asked("a.tex", theirs);
  await x.keep(); await x.said("/theirs is in a \\(theirs\\)\\.tex/");
  x.say(x.names().includes("a (theirs).tex") && x.bytes("a (theirs).tex").equals(theirs), "the copy has the same bytes", [x.names(), x.names().map((n) => x.bytes(n).toString("hex").slice(0, 80)), await x.page()]);
  x.say(x.text("a.tex").includes("Mine."), "and mine is in the file", x.text("a.tex"));
};
cases["changed again before the press"] = async (x) => {
  await x.asked(); const next = "% newer\n" + TEX;
  // (in the moment before the page hears of it)
  await x.P.ev(`(window.__b = ${button("tex-mine")}, true)`); x.put("a.tex", next); await x.P.ev(`(window.__b.click(), true)`);
  x.say(await x.said("/Not saved: it was changed again; choose again/"), "asked again", await x.page()); await sleep(1500);
  x.say(x.names().join() === "a.tex" && x.text("a.tex") === next, "nothing is written, no copy either", x.names().map((n) => [n, x.text(n)]));
  await x.keep(); await x.said("/theirs is in a \\(theirs\\)\\.tex/"); x.say(x.text("a (theirs).tex") === next && x.text("a.tex") === MINE, "then: that one is kept", x.names().map((n) => [n, x.text(n)]));
};
cases["changed again as mine is written"] = async (x) => {
  await x.asked(); const next = "% newer\n" + TEX; let once = false;
  const off = x.on((raw, after) => { if (after && raw.create && !once) { once = true; x.put("a.tex", next); } });
  await x.keep(); x.say(await x.said("/Not saved: it was changed again; choose again; their text up to then is in a \\(theirs\\)\\.tex/"), "asked again, and the copy that is there is named", await x.page()); off(); await sleep(1500);
  x.say(x.text("a.tex") === next && x.text("a (theirs).tex") === THEIRS, "the newer one isn't written over", x.names().map((n) => [n, x.text(n)]));
  await x.keep(); await x.said("/theirs is in a \\(theirs 2\\)\\.tex/"); x.say(x.text("a.tex") === MINE && x.text("a (theirs 2).tex") === next && x.text("a (theirs).tex") === THEIRS, "pressed again: the newer one is kept too", x.names().map((n) => [n, x.text(n)]));
};
cases["the copy is there and mine isn't written"] = async (x) => {
  await x.asked(); const off = x.on((raw, after) => { return !after && !raw.create ? "no room there" : null; });
  await x.keep(); x.say(await x.said("/Not saved: .*no room there.*; their text up to then is in a \\(theirs\\)\\.tex/"), "said, with the copy's name", await x.page());
  x.say(x.text("a.tex") === THEIRS && x.text("a (theirs).tex") === THEIRS, "theirs as it was, and the copy", x.names().map((n) => [n, x.text(n)])); off(); await sleep(500);
  await x.keep(); x.say(await x.said("/Saved: yours kept, theirs is in a \\(theirs\\)\\.tex/"), "pressed again: written", await x.page());
  x.say(x.names().join() === "a (theirs).tex,a.tex" && x.text("a.tex") === MINE, "with no second copy of the same", x.names());
};
cases["pressed twice at once"] = async (x) => {
  await x.asked(); await x.P.ev(`(() => { const b = ${button("tex-mine")}; b.click(); b.click(); return true; })()`); await x.said("/theirs is in a \\(theirs/"); await sleep(1500);
  x.say(x.names().join() === "a (theirs).tex,a.tex" && x.text("a.tex") === MINE && x.text("a (theirs).tex") === THEIRS, "one copy, and mine in the file", x.names().map((n) => [n, x.text(n)]));
};
cases["a name too long for a copy"] = async (x) => {
  const n = "a".repeat(245) + ".tex"; await x.asked(n);
  await x.keep(); x.say(await x.said("/Not saved: their text couldn't be kept as a copy/"), "said", await x.page()); await sleep(1500);
  x.say(x.names().length === 1 && x.text(n) === THEIRS && await x.P.ev(`${SRC}.value.includes("Mine.")`), "nothing is written, mine is in the editor", x.names().map((m) => [m, x.text(m)]));
};
cases["every name for a copy taken"] = async (x) => {
  x.put("a (theirs).tex", "another's\n"); for (let k = 2; k <= 20; k++) x.put(`a (theirs ${k}).tex`, "another's\n");
  await x.asked(); await x.keep(); x.say(await x.said("/Not saved: their text couldn't be kept as a copy: .*all taken/"), "said", await x.page()); await sleep(1500);
  x.say(x.names().length === 21 && x.text("a.tex") === THEIRS && x.names().every((n) => n === "a.tex" || x.text(n) === "another's\n"), "nothing is written", x.names().map((n) => [n, x.text(n)]));
};
cases["its computer is away"] = async (x) => {
  await x.asked(); x.off(); await sleep(500); await x.keep(); x.say(await x.said("/Not saved/"), "said", await x.page()); await sleep(1500);
  x.say(x.names().join() === "a.tex" && x.text("a.tex") === THEIRS && !(await x.said("/yours kept/", 300)) && await x.P.ev(`${SRC}.value.includes("Mine.")`), "nothing is written, mine is in the editor", x.names());
  x.back(); await sleep(6000); await x.keep(); x.say(await x.said("/Saved: yours kept, theirs is in a \\(theirs\\)\\.tex/", 30_000) && x.text("a.tex") === MINE && x.text("a (theirs).tex") === THEIRS, "back: both are there", [x.names(), await x.page()]);
};
cases["Use theirs, its computer away"] = async (x) => {
  await x.asked(); x.off(); await sleep(500); await x.press(button("tex-theirs")); x.say(await x.said("/Not /"), "said", await x.page()); await sleep(1500);
  x.say(x.names().join() === "a.tex" && x.text("a.tex") === THEIRS && await x.P.ev(`${SRC}.value.includes("Mine.")`), "nothing is written, mine is in the editor", [x.names(), await x.page()]);
  x.back(); await sleep(6000); await x.press(button("tex-theirs")); x.say(await x.said("/Your text is in a \\(mine\\)\\.tex/", 30_000) && x.text("a.tex") === THEIRS && x.text("a (mine).tex") === MINE, "back: both are there", [x.names(), await x.page()]);
};
cases["the copy was edited there, and theirs comes back"] = async (x) => {
  await x.asked(); await x.keep(); x.say(await x.said("/theirs is in a \\(theirs\\)\\.tex/"), "(a first copy)", x.names());
  x.put("a (theirs).tex", "edited there\n"); await sleep(1500); x.say(await x.both("a.tex", THEIRS, " More."), "(it asks again)", await x.page());
  await x.keep(); x.say(await x.said("/theirs is in a \\(theirs 2\\)\\.tex/"), "it says where theirs is", await x.page());
  x.say(x.text("a (theirs 2).tex") === THEIRS && x.text("a (theirs).tex") === "edited there\n" && x.text("a.tex").includes("More."), "theirs is in a new file, the edited one as it was", x.names().map((n) => [n, x.text(n)]));
};
cases["a link to the file has the copy's name"] = async (x) => {
  symlinkSync("a.tex", join(x.work, "a (theirs).tex")); await x.asked();
  await x.keep(); x.say(await x.said("/theirs is in a \\(theirs 2\\)\\.tex/"), "it says where theirs is", await x.page());
  x.say(existsSync(join(x.work, "a (theirs 2).tex")) && x.text("a (theirs 2).tex") === THEIRS && x.text("a.tex") === MINE && lstatSync(join(x.work, "a (theirs).tex")).isSymbolicLink(), "theirs is in a file of its own, the link as it was", x.names().map((n) => [n, x.text(n)]));
};
cases["the copy can't be made"] = async (x) => {
  await x.asked(); const off = x.on((raw, after) => (!after && raw.create ? "the folder does not exist" : null));
  await x.keep(); x.say(await x.said("/Not saved: their text couldn't be kept as a copy: .*does not exist/"), "said as it is", await x.page()); off(); await sleep(1000);
  x.say(x.names().join() === "a.tex" && x.text("a.tex") === THEIRS && await x.P.ev(`${SRC}.value.includes("Mine.")`), "nothing is written, mine is in the editor", x.names());
};
cases["typed on while the copy is written"] = async (x) => {
  await x.asked(); let held = false; const off = x.on((raw, after) => { if (after || !raw.create) return null; held = true; return sleep(1500).then(() => null); });
  await x.keep(); for (let i = 0; i < 100 && !held; i++) await sleep(50);
  await x.P.ev(`(() => { const e = ${SRC}, i = e.value.indexOf(" Mine.") + 6; e.focus(); e.setSelectionRange(i, i); ${D}.execCommand("insertText", false, " Later."); return true; })()`);
  x.say(held && await x.said("/theirs is in a \\(theirs\\)\\.tex/"), "both are kept", await x.page()); off(); for (let i = 0; i < 60 && !x.text("a.tex").includes("Later."); i++) await sleep(200);
  x.say(x.text("a.tex") === MINE.replace("Mine.", "Mine. Later.") && x.text("a (theirs).tex") === THEIRS && x.names().length === 2, "the later words are saved too", x.names().map((n) => [n, x.text(n)]));
};
cases["theirs is empty"] = async (x) => { await x.asked("a.tex", ""); await x.keep(); x.say(await x.said("/theirs is in a \\(theirs\\)\\.tex/") && x.text("a (theirs).tex") === "" && x.text("a.tex") === MINE, "both are there", x.names()); };
cases["Use theirs"] = async (x) => {
  x.put("a (mine).tex", "another's\n"); await x.asked(); await x.press(button("tex-theirs"));
  x.say(await x.said("/Your text is in a \\(mine 2\\)\\.tex/"), "it says where mine is", await x.page());
  x.say(x.text("a.tex") === THEIRS && x.text("a (mine 2).tex") === MINE && x.text("a (mine).tex") === "another's\n", "both are there", x.names().map((n) => [n, x.text(n)]));
};
cases["Use theirs, a copy from before edited there"] = async (x) => {
  await x.asked(); await x.press(button("tex-theirs")); x.say(await x.said("/Your text is in a \\(mine\\)\\.tex/") && x.text("a (mine).tex") === MINE, "(a first copy)", x.names());
  x.put("a (mine).tex", "edited there\n"); await sleep(1500); const next = "% again\n" + TEX;
  x.say(await x.both("a.tex", next), "(it asks again)", await x.page()); await x.press(button("tex-theirs"));
  x.say(await x.said("/Your text is in a \\(mine 2\\)\\.tex/"), "it says where mine is", await x.page());
  x.say(x.text("a (mine).tex") === "edited there\n" && x.text("a (mine 2).tex").includes("Mine.") && x.text("a.tex") === next, "the edited one is as it was, mine in another", x.names().map((n) => [n, x.text(n)]));
};
// (what the editor keeps of a computer's file till it's in it, at a sign-out that the person presses)
for (const how of ["asked about", "its computer away"]) cases[`signing out with text not saved, ${how}`] = async (x) => {
  const { P, say, seen, press } = x, LOST = `document.querySelector("dialog.sbacct-lost[open]")`, kept = (t = "Mine.") => P.ev(`Object.keys(localStorage).filter((k) => k.startsWith("sb-tex-draft:") && localStorage.getItem(k).includes(${J(t)})).length`);
  x.site("acct-1");
  if (how === "asked about") await x.asked();
  else {
    x.put("a.tex", TEX); say(await x.pair() && await x.open("a.tex"), "(open in the editor)", await x.page()); x.off(); await sleep(500);
    await P.send("Page.bringToFront"); await P.ev(`(() => { const t = ${SRC}, i = t.value.lastIndexOf("\\n\\\\end{document}"); ${F}.focus(); t.focus(); t.setSelectionRange(i, i); return true; })()`); await P.send("Input.insertText", { text: " Mine." }); await sleep(1500);
  }
  const file = x.text("a.tex"); say(await kept() === 1, "(the editor keeps it in this browser)", await kept());
  const out = async () => {
    await press(`document.querySelector("#acctslot .sbacct-btn")`); await press(`[...document.querySelectorAll("#acctslot [role=menuitem]")].find((b) => b.textContent === "Sign out")`);
    await press(`document.querySelector("dialog.sbacct-ask .sbacct-foot button:not(.sbacct-plain)")`);
    return await seen(`!!${LOST}`) ? P.ev(`${LOST}.querySelector("p").textContent`) : null;
  }, end = (t) => press(`[...(${LOST}?.querySelectorAll("button") ?? [])].find((b) => b.textContent === ${J(t)})`);
  const q = await out(); say(/isn't sent or saved yet: what you last typed in "a\.tex on lab box"\./.test(q ?? ""), "the question names the file and its computer", q);
  if (!q) return;
  await end("Stay"); await sleep(500); say(await kept() === 1 && await P.ev(`${SRC}?.value.includes("Mine.")`), "told to stay: it's kept, and in the editor", await kept());
  await out(); await end("Sign out anyway"); const gone = await seen(`!localStorage.getItem("sb-hosts-v1") && !localStorage.getItem("sb-hosts-owner")`); await sleep(1500);
  say(gone && await kept() === 0, "told to go on: it's gone from this browser as it's signed out", [gone, await kept()]);
  await x.go(); await sleep(1500); say(await kept() === 0 && !/Mine\./.test(await P.ev(`JSON.stringify({ ...localStorage, ...sessionStorage })`)), "and it isn't written again as the page goes", await kept());
  say(x.text("a.tex") === file && !file.includes("Mine."), "the computer's file is as it was", x.text("a.tex"));
};
cases["a file of this browser's own"] = async (x) => {
  const { P } = x, W = "window.__pageFiles.w", enc = (t) => `new TextEncoder().encode(${J(t)})`, row = `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.path === "/own.tex")`;
  await x.go("&home"); await x.seen(`!!${W}`); await P.ev(`${W}.create("/own.tex", { content: ${enc(TEX)} }).then(() => true)`); await x.press(row); await x.seen(`${SRC}?.value.includes("The start.") && !${SRC}.readOnly`); await sleep(800);
  await P.ev(`(async () => { const t = ${SRC}, i = t.value.lastIndexOf("\\n\\\\end{document}"); t.focus(); t.setSelectionRange(i, i); ${D}.execCommand("insertText", false, " Mine."); await ${W}.write("/own.tex", ${enc(THEIRS)}); return true; })()`);
  x.say(await x.seen(`${button("tex-mine")}?.textContent === "Keep mine (theirs stays in TimeTravel)"`), "the button speaks of TimeTravel", await x.page()); await sleep(500);
  await x.keep(); x.say(await x.said("/Saved: yours kept, theirs is in TimeTravel/"), "and so does the line after it", await x.page());
  const had = JSON.parse(await P.ev(`(async () => { const w = ${W}, h = await w.history("/own.tex"), t = (b) => new TextDecoder().decode(b), out = []; for (let i = 0; i < h.length; i++) out.push(t(await w.version("/own.tex", i))); return JSON.stringify([out, t((await w.read("/own.tex")).content), (await w.list("/")).map((e) => e.path)]); })()`));
  x.say(had[0].includes(THEIRS) && had[1] === MINE && !had[2].some((p) => /\(theirs/.test(p)), "theirs is there, mine in the file, and no file made beside it", had);
};
const names = process.argv.slice(2), todo = Object.entries(cases).filter(([k]) => !names.length || names.some((n) => k.includes(n)));
// (four at a time: each has a browser of its own)
await Promise.all(Array.from({ length: 4 }, async () => { for (let c; (c = todo.shift()); ) await scene(c[0], c[1]); }));
dist.kill();
done();
