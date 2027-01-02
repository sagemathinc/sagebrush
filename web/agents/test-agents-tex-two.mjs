// ci: web-artifacts-files.1 order=29 runner=bun chrome
// A .tex of this browser's own open in two tabs of the Agents page, in headless Chrome on the built page: what was typed and
// not saved is found by both as the browser starts again, and each writes it: it's in the file, both tabs say it's saved, and
// neither asks whose text to keep, as both are the same. So also when the text typed here is written elsewhere first, with other
// line ends or changed again right after, and when the file is again as it was before it was changed elsewhere. Another text is
// asked about, and so is a draft of an older text found on opening, till it's answered.
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=google-chrome bun web/agents/test-agents-tex-two.mjs
import { spawn } from "node:child_process";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { startServe } from "../test-port.mjs";
import { browser } from "./a14-cases.mjs";

const here = dirname(fileURLToPath(import.meta.url)), J = JSON.stringify, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let fails = 0, checks = 0;
const ok = (id, c, msg, detail) => { checks++; if (!c) fails++; console.log(`${c ? "ok  " : "FAIL"} ${id}: ${msg}${!c && detail !== undefined ? "  " + J(detail)?.slice(0, 900) : ""}`); };

let server, B;
try {
  const port = await startServe(() => (server = spawn("python3", [join(here, "..", "serve.py"), "0"], { stdio: ["ignore", "pipe", "pipe"] }))).port;
  B = await browser();
  B.handlers.add((m) => { if (m.method === "Page.javascriptDialogOpening") void B.send("Page.handleJavaScriptDialog", { accept: true }, m.sessionId).catch(() => {}); });
  const Q = await B.tab(), P = await B.tab(); // (Q: the tab behind)
  const go = async (T, path, ready) => { await T.ev("(window.__was = 1, true)"); await T.send("Page.navigate", { url: `http://127.0.0.1:${port}${path}` }); await T.until(`!window.__was && location.pathname === ${J(path.split("?")[0])} && document.readyState === "complete" && (${ready})`, 60_000); };
  const agents = (T) => go(T, "/agents/?home", "!!window.__pageFiles?.w"), away = (T) => go(T, "/agents/connect/", "true"); // (a page of this site that opens no files)
  const W = "window.__pageFiles.w";
  const text = (p) => P.ev(`${W}.read(${J(p)}).then((r) => new TextDecoder().decode(r.content), (e) => "(" + e.code + ")")`);
  // (the page of the .tex named `n`, in whichever tab; how it says the file is)
  const D = (n) => `[...document.querySelectorAll("#artifacts iframe.tex-frame")].find((f) => f.title === ${J(n)})?.contentDocument`, SRC = (n) => `${D(n)}?.querySelector(".tex-src")`;
  const state = (n) => `[/Saved ✓/.test(${D(n)}?.querySelector(".tex-page")?.innerText ?? ""), !!${D(n)}?.querySelector(".tex-mine")?.offsetParent, /Typed\\. /.test(${SRC(n)}?.value ?? "")]`;
  const saved = (T, n) => T.until(`JSON.stringify(${state(n)}) === "[true,false,true]"`, 10_000).then(() => true, () => false);
  const drafts = `Object.keys(localStorage).filter((k) => k.startsWith("sb-tex-draft:"))`;
  const type = (n, add, then = "") => P.ev(`(async () => { const t = ${SRC(n)}, i = t.value.indexOf("{document}\\n") + 11; t.focus(); t.setSelectionRange(i, i); ${D(n)}.execCommand("insertText", false, ${J(add)}); ${then} return true; })()`);

  await agents(P);
  // (each .tex with its source beside it, as if chosen: it is typed in)
  await P.ev(`(localStorage.setItem("sagebrush-tex-view", '{"last":"both"}'), true)`);
  for (const n of ["one.tex", "two.tex", "three.tex"]) {
    const p = "/" + n, row = `[...document.querySelectorAll("#side-files-body .ft-row")].find((r) => r.dataset.path === ${J(p)})`;
    await P.send("Page.bringToFront");
    await P.ev(`${W}.create(${J(p)}, { content: new TextEncoder().encode(${J("\\documentclass{article}\n\\begin{document}\nInitial.\n\\end{document}\n")}) }).then(() => true)`);
    await P.until(`!!${row}`, 20_000);
    await P.ev(`(${row}.click(), true)`);
    await P.until(`!!${D(n)}?.querySelector(".tex-page[data-view]") && !!${SRC(n)} && !${SRC(n)}.readOnly`, 60_000);
    // (typed, and every write refused till the page is closed)
    const refused = `(() => { const no = () => Promise.reject(new Error("not now")); ${W}.write = no; globalThis[Symbol.for("sagebrush.file-locations.v1")].registered.get("browser").writeIfUnchanged = no; return true; })()`;
    await P.ev(refused);
    await type(n, "Typed. ");
    await sleep(400);
    await away(P); await away(Q);
    await Promise.all([agents(Q), agents(P)]);
    const both = [await saved(P, n), await saved(Q, n)];
    ok("TT-both", both[0] && both[1] && (await text(p)).includes("Typed. Initial.") && (await P.until(`${drafts}.length === 0`, 10_000).then(() => true, () => false)), `typed and not saved, and found by two tabs at once (${n}): it's in the file, and saved in both, with nothing asked`, [await P.ev(state(n)), await Q.ev(state(n)), await text(p), await P.ev(drafts)]);
  }

  // ---- the very text typed here, written elsewhere before this page's own write of it
  await P.send("Page.bringToFront");
  await type("three.tex", "Same. ", `await ${W}.write("/three.tex", new TextEncoder().encode(t.value));`);
  const same = await P.until(`JSON.stringify(${state("three.tex")}) === "[true,false,true]" && ${drafts}.length === 0`, 10_000).then(() => true, () => false);
  ok("TT-same", same && (await text("/three.tex")).includes("Same. Typed. "), "typed here, and the same text saved elsewhere first: it's saved, and nothing is asked", [await P.ev(state("three.tex")), await text("/three.tex"), await P.ev(drafts)]);
  await type("three.tex", "More. ");
  const more = await P.until(`JSON.stringify(${state("three.tex")}) === "[true,false,true]" && ${drafts}.length === 0`, 10_000).then(() => true, () => false);
  ok("TT-more", more && (await text("/three.tex")).includes("More. Same. Typed. "), "…and what is typed next is saved over it", [await P.ev(state("three.tex")), await text("/three.tex")]);
  // (`words` as the document's own text; the file written with it as this page types)
  const doc = (words, eol = "\n") => `\\documentclass{article}\n\\begin{document}\n${words}\n\\end{document}\n`.replaceAll("\n", eol);
  const put = (t) => `await ${W}.write("/three.tex", new TextEncoder().encode(${J(t)}));`;
  const inside = (t) => t.replaceAll("\r", "").split("{document}\n")[1].split("\n\\end")[0].trim(), now = async () => inside(await text("/three.tex"));
  const settled = () => P.until(`JSON.stringify(${state("three.tex")}) === "[true,false,true]" && ${drafts}.length === 0`, 10_000).then(() => true, () => false);
  const words = async () => inside(await P.ev(`${SRC("three.tex")}.value`));

  // ---- …with other line ends: the file keeps those it has now, what is typed next too
  await type("three.tex", "Lines. ", put(doc("Lines. More. Same. Typed. Initial.", "\r\n")));
  const ends = [await settled(), await text("/three.tex") === doc("Lines. More. Same. Typed. Initial.", "\r\n")];
  await type("three.tex", "On. ");
  ends.push(await P.until(`${W}.read("/three.tex").then((r) => new TextDecoder().decode(r.content) === ${J(doc("On. Lines. More. Same. Typed. Initial.", "\r\n"))})`, 10_000).then(() => true, () => false), await settled());
  ok("TT-line-ends", ends.every(Boolean), "the same words saved elsewhere with CRLF: saved, nothing asked, the file keeps its line ends, also with what is typed next", [ends, await text("/three.tex")]);

  // ---- …and changed again right after: the later text is shown, or asked about, and what was typed isn't lost without a word
  await type("three.tex", "Mine. ", put(doc("Mine. On. Lines. More. Same. Typed. Initial.", "\r\n")) + put(doc("Theirs. Typed. ", "\r\n")));
  await sleep(2500);
  const st = JSON.parse(await P.ev(`JSON.stringify(${state("three.tex")})`)), kept = await P.ev(`Object.entries(localStorage).some(([k, v]) => k.startsWith("sb-tex-draft:") && v.includes("Mine. On."))`), its = await words();
  ok("TT-again", (await now()).startsWith("Theirs.") && (st[1] ? /^Mine\. On/.test(its) && kept : st[0] && its.startsWith("Theirs.")), "the same text saved elsewhere, and another right after: the later one stays in the file, and is shown here or asked about, the draft there till then", [await now(), st, its, kept]);
  if (st[1]) { await P.ev(`(${D("three.tex")}.querySelector(".tex-mine").click(), true)`); await settled(); }

  // ---- another text there: asked about, the draft there; then the file is as it was before: no question any more
  await P.ev(`${W}.write("/three.tex", new TextEncoder().encode(${J(doc("Typed. Base."))})).then(() => true)`);
  await P.until(`${SRC("three.tex")}.value.includes("Typed. Base.") && !${D("three.tex")}.querySelector(".tex-mine")?.offsetParent`, 10_000);
  await type("three.tex", "Here. ", put(doc("Typed. Other.")));
  const asks = await P.until(`JSON.stringify(${state("three.tex")}) === "[false,true,true]"`, 10_000).then(() => true, () => false);
  ok("TT-other", asks && (await now()) === "Typed. Other." && (await words()) === "Here. Typed. Base." && (await P.ev(`${drafts}.length`)) === 1, "another text saved elsewhere: asked about, nothing written, the draft there", [await P.ev(state("three.tex")), await now(), await words()]);
  await P.ev(`(async () => { ${put(doc("Typed. Base."))} return true; })()`);
  ok("TT-back", (await settled()) && (await now()) === "Here. Typed. Base.", "…and the file as it was before that: the question is gone, and what is typed here is saved", [await P.ev(state("three.tex")), await now(), await P.ev(drafts)]);
  // ---- a draft of an older text, found on opening and asked about: the file changed in the other tab's editor, and that
  // undone there, is no answer to it
  await P.ev(`(async () => { ${put(doc("Typed. Original."))} return true; })()`);
  await P.until(`${SRC("three.tex")}.value.includes("Typed. Original.")`, 10_000);
  await type("three.tex", "Recovered. ", put(doc("Typed. New version.")));
  await P.until(`JSON.stringify(${state("three.tex")}) === "[false,true,true]"`, 10_000);
  await away(P); await agents(P);
  const asked = () => P.until(`JSON.stringify(${state("three.tex")}) === "[false,true,true]" && /Recovered\\. Typed\\. Original/.test(${SRC("three.tex")}.value)`, 10_000).then(() => true, () => false);
  const first = await asked();
  await Q.send("Page.bringToFront");
  await Q.until(`${SRC("three.tex")}?.value.includes("Typed. New version.") && !${SRC("three.tex")}.readOnly`, 20_000);
  await Q.ev(`(() => { const t = ${SRC("three.tex")}, i = t.value.indexOf("New"); t.focus(); t.setSelectionRange(i, i); ${D("three.tex")}.execCommand("insertText", false, "Updated "); return true; })()`);
  const updated = await Q.until(`${W}.read("/three.tex").then((r) => new TextDecoder().decode(r.content).includes("Updated New version."))`, 10_000).then(() => true, () => false);
  await sleep(1000);
  await Q.ev(`(${SRC("three.tex")}.focus(), ${D("three.tex")}.execCommand("undo"), true)`);
  await Q.until(`${W}.read("/three.tex").then((r) => !new TextDecoder().decode(r.content).includes("Updated"))`, 10_000);
  await P.send("Page.bringToFront");
  await sleep(2500);
  ok("TT-asked", first && updated && (await asked()) && (await now()) === "Typed. New version." && (await P.ev(`Object.entries(localStorage).some(([k, v]) => k.startsWith("sb-tex-draft:") && v.includes("Recovered. "))`)), "a draft found on opening and asked about, the file changed in the other tab and that undone: still asked about, the draft there, the file as it is", [first, updated, await P.ev(state("three.tex")), await now(), await P.ev(drafts)]);
  ok("TT-errors", !P.errors.length && !Q.errors.length, "no error in either page", [...P.errors, ...Q.errors].slice(0, 3));
} catch (e) { fails++; console.log("FAIL TT: " + String(e?.stack ?? e).slice(0, 900)); } finally { await B?.close().catch(() => {}); server?.kill(); }
console.log(fails ? `FAIL: ${fails} of ${checks} checks` : `ok: all ${checks} checks`);
process.exit(fails ? 1 : 0);
