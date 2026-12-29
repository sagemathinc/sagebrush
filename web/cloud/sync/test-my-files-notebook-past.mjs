// ci: web-sync.10 order=52 chrome
// The TimeTravel of a notebook in My files, beside a chat on the built Agents page (web/agents/notebook-past.ts), against the
// real /api/cloud/v1 in Miniflare: the versions Cloud has and those made here in one list, by when they were saved, one that
// is the same as its neighbour once; a large one read when it's looked at, and the arrows go on from it; those made here in
// the order they were saved, also when TimeTravel is opened for the first time after; Cloud's made the notebook again; and
// without Cloud those made here all the same, and why the others aren't there. (Those of this browser alone:
// web/agents/test-agents-notebook-past.mjs.)
//   SAGEBRUSH_AGENTS=1 bun web/build.ts && CHROME=chromium node web/cloud/sync/test-my-files-notebook-past.mjs
import { checks, PLACE, rig } from "./my-files-rig.mjs";

const A = "a9f1a9f1-0004-4a9f-8a9f-a9f1a9f1b004", J = JSON.stringify;
const { ok, done } = checks();
const PANE = `document.querySelector("#artifacts .pane-host:not([hidden])")`, TT = `${PANE}?.querySelector(".hnb-tt:not([hidden])")`, CELLS = `${PANE}.querySelector(".file-body > .nb-artifact .nb-root")`;
const code = (root) => `(${root}.querySelector(".cell textarea")?.value ?? "")`, info = `(${TT}?.querySelector(".hnb-ttinfo").textContent ?? "")`, line = `(${TT}?.querySelector(".hnb-ttcloud").textContent ?? "")`;
const press = (t) => `([...${TT}.querySelectorAll("button")].find((b) => b.textContent === ${J(t)} || b.getAttribute("aria-label") === ${J(t)}).click(), true)`;
const toggle = `([...document.querySelectorAll('[data-nb="timetravel"]')].at(-1).click(), true)`;
const read = `(!/reading it/.test(${info}) && /^Version \\d/.test(${info}))`;
/** Every version, the oldest first: its first cell, and whether it's Cloud's. */
const all = async (P) => {
  const out = [];
  for (let i = 0; i < 30; i++) {
    await P.until(read, 10000);
    out.unshift([await P.ev(code(TT)), /from Cloud/.test(await P.ev(info))]);
    if (await P.ev(`${TT}.querySelector('[aria-label="Older version"]').disabled`)) return out;
    await P.ev(press("Older version"));
  }
  return out;
};
const looked = (P) => P.until(`${TT} && ${TT}.querySelector(".hnb-ttcloud").hidden && ${read}`, 20000);
try {
  const r = await rig({ account: A, n: 1, built: true });
  try {
    const a = await r.tab(0), W = "window.__pageFiles.w", saved = `(${PLACE}).line === "saved"`;
    const sent = async (make) => { await make(); await new Promise((f) => setTimeout(f, 300)); await a.until(`(${PLACE}).line !== "saved"`, 3000).catch(() => {}); await a.until(saved, 20000); };
    // (as another program or device leaves it: the file whole, with nothing in this browser's TimeTravel)
    const put = (t) => sent(() => a.ev(t));
    await put(`${W}.create("/n.ipynb", { content: { cells: [{ id: "c1", code: "x = 1", outputs: [] }] }, mode: "python" }).then(() => true)`);
    const over = (s, big = "", n = "/n.ipynb") => `(async () => { const e = await ${W}.stat(${J(n)}); const c = (await ${W}.read(${J(n)})).content; c.cells[0].code = ${J(s)}; ${big}; await ${W}.write(${J(n)}, c, { baseRev: c.rev, ref: e.ref }); return true; })()`;
    await put(over("x = 2", `c.cells[0].outputs = [{ output_type: "stream", name: "stdout", text: "many words ".repeat(250000) }]`));
    await put(over("x = 3", "c.cells[0].outputs = []"));
    const show = async (name) => {
      const ROW = `[...document.querySelectorAll("#side-files-body .ft-row")].find((x) => x.querySelector(".ft-name")?.textContent === ${J(name)})`;
      await a.until(`!!(${ROW})`, 10000);
      await a.ev(`(${ROW}.click(), true)`);
      await a.until(`!!${CELLS}?.querySelector(".cell textarea") && ${PANE}.querySelector(".hnb-saved")?.textContent === "Saved"`, 20000);
      await new Promise((f) => setTimeout(f, 600));
    };
    await show("n.ipynb");
    const type = (t) => sent(async () => { await a.ev(`(() => { const t = ${CELLS}.querySelector(".cell textarea"); t.focus(); t.setSelectionRange(t.value.length, t.value.length); return true; })()`); await a.send("Input.insertText", { text: t }); await a.ev(`(document.activeElement.blur(), true)`); });
    await type(" + 4");
    await type(" + 5");
    await a.ev(toggle);
    await looked(a);
    ok((await a.ev(code(TT))) === "x = 3 + 4 + 5" && !/from Cloud/.test(await a.ev(info)), "opened: the notebook as it is, whatever else comes", [await a.ev(info), await a.ev(code(TT))]);
    const l = await all(a), codes = l.map((x) => x[0]);
    ok(codes[0] === "x = 1" && l[0][1] && codes[1] === "x = 2" && l[1][1] && codes.at(-1) === "x = 3 + 4 + 5" && !l.at(-1)[1], "Cloud's and those made here are one list, a large one too", l);
    ok(codes.every((c, i) => !i || c !== codes[i - 1]), "…each once, though Cloud has those made here as well", l);
    ok(/^x = 1$/.test(await a.ev(code(TT))) && /^Version 1 of \d+ · .* · from Cloud$/.test(await a.ev(info)), "…one of Cloud's says so", await a.ev(info));
    await a.ev(press("Revert to this version"));
    await a.until(`!${TT} && ${code(CELLS)} === "x = 1"`, 10000);
    await new Promise((f) => setTimeout(f, 900));
    await a.until(saved, 20000);
    await a.ev(toggle);
    await looked(a);
    const l2 = await all(a);
    ok(l2.at(-1)[0] === "x = 1" && l2.at(-2)[0] === "x = 3 + 4 + 5" && l2.length === l.length + 1, "Cloud's made the notebook again: a new version, and every other one stays", [l, l2]);
    await a.ev(press("Close TimeTravel"));

    // ---- nothing made here yet, and the last two are the same but for a large output
    const first = (n) => put(`${W}.create(${J(n)}, { content: { cells: [{ id: "c1", code: "x = 1", outputs: [] }] }, mode: "python" }).then(() => true)`);
    await first("/m.ipynb");
    await put(over("x = 2", `c.cells[0].outputs = [{ output_type: "stream", name: "stdout", text: "many words ".repeat(250000) }]`, "/m.ipynb"));
    await show("m.ipynb");
    await a.ev(toggle);
    await looked(a);
    const from = await a.ev(info);
    await a.ev(press("Older version"));
    await a.until(read, 10000);
    const step = [from, await a.ev(info), await a.ev(code(TT))];
    if (step[2] !== "x = 1") { await a.ev(press("Older version")); await a.until(read, 10000); }
    ok(/^Version [12] of [23] /.test(step[1]) && (await a.ev(code(TT))) === "x = 1", "an older one that turns out to be the one after it: it stays while it's looked at, and the arrows go on from it", [step, await a.ev(info), await a.ev(code(TT))]);
    await a.ev(press("Close TimeTravel"));

    // ---- three languages, and Cloud away once the second is read: the first, a large one, can't be, and the menu says the
    // notebook's then
    await first("/l.ipynb");
    await put(over("x = 1", `c.mode = "magma"; c.cells[0].outputs = [{ output_type: "stream", name: "stdout", text: "many words ".repeat(250000) }]`, "/l.ipynb"));
    await put(over("x = 2", `c.mode = "sage"; c.cells[0].outputs = []`, "/l.ipynb"));
    await put(over("x = 3", `c.mode = "python"`, "/l.ipynb"));
    await show("l.ipynb");
    await a.ev(toggle);
    await looked(a);
    const lang = `${PANE}.querySelector('[data-nb="mode"]').value`, langs = [await a.ev(lang)];
    for (let i = 0; i < 5 && (await a.ev(code(TT))) !== "x = 2"; i++) { await a.ev(press("Older version")); await a.until(read, 10000); }
    langs.push(await a.ev(lang));
    await a.ev(`(window.__f1 = window.fetch, window.fetch = (u, i) => (/api\\/cloud\\/v1/.test(String(u?.url ?? u)) ? Promise.reject(new TypeError("Failed to fetch")) : window.__f1(u, i)), true)`);
    r.origins[0].rewrite((url) => (/api\/cloud\/v1/.test(url) ? 503 : null));
    await a.ev(press("Older version"));
    const unread = await a.until(`/couldn't be read/.test(${info})`, 30000).then(() => true, () => false);
    langs.push(await a.ev(lang));
    const unreadInfo = await a.ev(info);
    await a.ev(`(window.fetch = window.__f1, true)`);
    r.origins[0].rewrite(null);
    ok(unread && J(langs) === '["python","sage","python"]', "a version that can't be read: the menu says the notebook's language, not that of the version looked at before", [langs, unreadInfo]);
    await a.ev(press("Close TimeTravel"));

    // ---- typed here, and in Cloud after each: TimeTravel opened for the first time
    await first("/s.ipynb");
    await show("s.ipynb");
    await type(" + 4");
    await type(" + 5");
    await a.ev(toggle);
    await looked(a);
    const l3 = await all(a);
    ok(J(l3.map((x) => x[0])) === J(["x = 1", "x = 1 + 4", "x = 1 + 4 + 5"]), "opened first after three saves, each in Cloud too: three versions, in their order", l3);
    await a.ev(press("Close TimeTravel"));

    // ---- Cloud can't be reached
    await a.until(`(window.__f0 = window.fetch, window.fetch = (u, i) => (/api\\/cloud\\/v1/.test(String(u?.url ?? u)) ? Promise.reject(new TypeError("Failed to fetch")) : window.__f0(u, i)), true)`);
    r.origins[0].rewrite((url) => (/api\/cloud\/v1/.test(url) ? 503 : null));
    await a.ev(toggle);
    await a.until(`/couldn't be read|^$/.test(${line}) && ${read}`, 30000);
    ok((await a.ev(code(TT))) === "x = 1 + 4 + 5" && !(await a.ev(`${TT}.querySelector('[aria-label="Older version"]').disabled`)), "without Cloud: those made here", [await a.ev(info), await a.ev(line)]);
    ok(/^Its versions in Cloud couldn't be read: .+\.$/.test(await a.ev(line)), "…and why the others aren't there", await a.ev(line));
  } finally { await r.close(); }
} catch (e) {
  console.error(e);
  ok(false, "the run threw: " + String(e?.message ?? e).slice(0, 300));
}
done();
