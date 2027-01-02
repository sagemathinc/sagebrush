// ci: web-artifacts-hosts.1 order=14 runner=bun chrome
// Two independently paired browsers, a host, an agent's file tools and a program in the notebook's folder.
// Each edit leaves a distinct word. Once the writers stop, both editors and the file must agree, and no
// word may be lost unless someone deliberately gave up that edit after the page showed the conflict.
//   pnpm run build && node scripts/build-cli.mjs && SAGEBRUSH_AGENTS=1 bun web/build.ts
//   CHROME=google-chrome bun web/agents/test-agents-notebook-random.mjs    (SEED=... ROUNDS=...)
import { join, dirname } from "node:path";
import { readFileSync, writeFileSync } from "node:fs";
import { H, file, hostAgain, notebook, ok, openPage, sleep, suite } from "./notebook-behind-rig.mjs";

process.env.SB_SAGEBRUSH ??= JSON.stringify(["bun", new URL("../../build/cli/pyjs.cjs", import.meta.url).pathname]);
const seed = Number(process.env.SEED ?? 26198);
let state = seed;
const below = (n) => (state = (state * 48271) % 2147483647) % n;
const pick = (xs) => xs[below(xs.length)];
const order = (xs) => {
  for (let i = xs.length - 1; i > 0; i--) {
    const j = below(i + 1);
    [xs[i], xs[j]] = [xs[j], xs[i]];
  }
  return xs;
};
const J = JSON.stringify, read = () => JSON.parse(readFileSync(file, "utf8"));
const source = (c) => [].concat(c.source).join("");
const say = (what) => console.log("seed", seed, what);
const doc = JSON.parse(notebook);
const code = (tag) => `print('saw-${tag}')`;
doc.cells = ["a", "b", "c", "d", "slow"].map((id) => ({ ...doc.cells[0], id, source: id === "slow" ?
  "import time\nprint('saw-slow')\ntime.sleep(15)" : code(id) }));
// The file can already have a result for older code. Even the first
// paint, before the analyzer's reply, must say that it is stale.
doc.cells.push({ ...doc.cells[0], id: "older", source: code("new"),
  outputs: [{ output_type: "stream", name: "stdout", text: "saw-old\n" }], execution_count: 1 });
// Leave these cells out of the random edits. Running the writer twice
// has a visible side effect even when both runs give the same answer.
for (const [id, source] of Object.entries({
  writer: "with open('count.txt', 'a') as f:\n    f.write('x')\nx = 42\nprint('made')",
  reader: "print(x)", other: "print('first')", again: code("newer"),
  rich: `from IPython.display import display, HTML, SVG, Math
print('line one')
print('line two')
display(HTML('<table>\\n<tr><td>7</td></tr></table>'))
display(SVG('<svg xmlns="http://www.w3.org/2000/svg">\\n<circle r="3"/></svg>'))
display(Math('y^2'))
value = 73
value`,
  use: "print(value)", plain: "17",
})) doc.cells.push({ ...doc.cells[0], id, source });
doc.cells.push({ ...doc.cells[0], id: "failed", source: "raise ValueError('bad value')",
  outputs: [{ output_type: "error", ename: "ValueError", evalue: "bad value", traceback: ["ValueError: bad value"] }] });
writeFileSync(file, J(doc));

// Observe the code at the instant the page sends it, before a later edit can change the comparison.
// Count the first send only: the host knows a repeated sequence number after reconnect.
function observe() {
  const W = Worker, held = [];
  window.Worker = class extends W {
    postMessage(...args) {
      if (window.releaseAnalysis && this.analyzing) held.push(() => super.postMessage(...args));
      else super.postMessage(...args);
    }
    constructor(url, opts) { super(url, opts); this.analyzing = String(url).endsWith("/sagebrush-analyze.js"); }
  };
  window.releaseAnalysis = () => {
    delete window.releaseAnalysis;
    for (const send of held) send();
    return held.length;
  };
  const WS = WebSocket, open = new Set();
  let offline = false;
  window.WebSocket = class extends WS {
    constructor(url, p) {
      super(offline ? "ws://127.0.0.1:9/" : url, p);
      open.add(this);
      this.addEventListener("close", () => open.delete(this));
    }
  };
  window.cut = (on) => { offline = on; if (on) for (const s of open) s.close(); return true; };
  const stringify = JSON.stringify, seen = new Set(), sent = window.sent = [];
  JSON.stringify = function (v, ...args) {
    // (what kernel.send is asked with)
    if (v?.m?.code && v.id && v.seq !== undefined) {
      const { id, seq, m } = v, key = id + ":" + seq;
      if (!seen.has(key)) {
        seen.add(key);
        // The page records which cell each run belongs to just before sending it.
        const books = JSON.parse(localStorage.getItem("sb-host-kernels-v1") ?? "{}");
        const kernel = Object.values(books).flatMap((book) => book.kernels ?? []).find((k) => k.id === id);
        const cell = kernel?.runs?.find((r) => r.id === m.id)?.cell;
        const el = [...document.querySelectorAll("#artifacts .nb-root .cell")].find((e) => e.offsetParent && e.cell.id === cell);
        sent.push({ cell, code: m.code, shown: el?.cell.ta.value });
      }
    }
    return stringify.call(this, v, ...args);
  };
}

const online = '!!document.querySelector("#threads .thost .conn.on")';
const cells = (p) => `[...${p.nb}.querySelectorAll(".cell")]`;
const cell = (p, id) => `${cells(p)}.find(el => el.cell.id === ${J(id)})`;
const snapshot = (p) => p.ev(`${cells(p)}.map(el => ({id:el.cell.id, code:el.cell.ta.value, out:el.cell.out.innerText, state:el.className, excluded:el.cell.excluded}))`);
const conflict = '[...document.querySelectorAll("#artifacts button")].find(b => b.offsetParent && b.textContent === "Reload theirs")';
const at = (p, id, fn) => p.ev(`((el) => { ${fn}; return true; })(${cell(p, id)})`);
const show = async (p) => {
  await p.until(online, 30000);
  if (!await p.seen(`!!${p.nb}`, 700)) {
    await p.until(`!!${p.row("proj")}`);
    if (!await p.ev(`!!${p.row("run.ipynb")}`)) await p.press(p.row("proj"));
    await p.until(`!!${p.row("run.ipynb")}`);
    await p.press(p.row("run.ipynb"));
  }
  await p.until(`!!${p.nb} && !!${cell(p, "older")}`);
  const first = await snapshot(p), c = first.find((cell) => cell.id === "older");
  const held = await p.ev("releaseAnalysis()");
  ok("NR-opening", held > 0 && c.out.includes("saw-old") && /\bstale\b/.test(c.state),
    "a result from the file is stale before even the first analysis comes back", { held, c });
  return first;
};
const output = (p, id, text) => p.until(`${cell(p, id)}.cell.out.innerText.includes(${J(text)}) && !${cell(p, id)}.classList.contains("running")`, 45000);
const run = (p, id) => at(p, id, 'el.querySelector(".runb").click()');
const type = (p, id, tag) => replace(p, id, code(tag));
const replace = async (p, id, text) => {
  await at(p, id, "el.cell.ta.focus(); el.cell.ta.select()");
  await p.send("Input.insertText", { text });
  await p.until(`${cell(p, id)}?.cell.ta.value === ${J(text)}`, 3000);
};
const agent = async (old_string, tag) => {
  const path = "lab-box:~/proj/run.ipynb";
  const before = await H.tools.call("test", "read", { path });
  const expected_revision = before.text.match(/revision (sha256:[a-f0-9]+)/)?.[1];
  if (!expected_revision) throw Error(before.text.slice(0, 160));
  return H.tools.call("test", "edit", { path, expected_revision, old_string, new_string: code(tag) });
};

// All versions have different text, even edits of the same cell. A deliberate
// replacement excuses just the version it was based on, never a concurrent one.
const wanted = new Set();
let n = 0, runs = 0;
const add = (before, after) => { wanted.delete(before); wanted.add(after); };
const tag = (id) => id + ++n;
const changed = async (p, id) => {
  const before = await p.ev(`${cell(p, id)}.cell.ta.value`), t = tag(id);
  await type(p, id, t);
  add(before, code(t));
};
async function write(id, tool) {
  const t = tag(id);
  for (let i = 0; i < 8; i++) {
    const book = read(), c = book.cells.find((c) => c.id === id), before = source(c);
    if (tool) {
      const result = await agent(before, t);
      if (result.isError) {
        if (/changed|read it again/.test(result.text) || source(read().cells.find((c) => c.id === id)) !== before) continue;
        throw Error(result.text);
      }
    } else {
      c.source = code(t);
      c.outputs = [];
      c.execution_count = null;
      writeFileSync(file, J(book));
    }
    add(before, code(t));
    return;
  }
  throw Error("the agent couldn't get a current revision");
}
async function checkRuns(p) {
  for (const s of await p.ev("sent.splice(0)")) {
    runs++;
    ok("NR-run", s.shown === s.code, "the code sent to run matches that cell on screen", s);
  }
}
const marks = (s) => s.match(/saw-\w+/g) ?? [];
// If the code changed during execution, the initiating browser keeps a
// stale transcript just for this session. It must never reach the file.
// After reopening both pages even the visible transcripts must agree.
const view = (cells, reopened = false) => cells.map(({ id, code, out, state, excluded }) =>
  [id, code, !reopened && excluded && /\bstale\b/.test(state) ? [] : marks(out)]);
const disk = () => view(read().cells.map((c) => ({
  id: c.id, code: source(c), out: c.outputs.flatMap((o) => o.text ?? []).join("")
})));
const mismatch = (c) => !/stale|edited|running|queued/.test(c.state) && marks(c.out).some((m) => !marks(c.code).includes(m));
async function settle(pages, reopened = false) {
  let last = "", since = 0, seen, wrong;
  for (let start = Date.now(); Date.now() - start < 30000; await sleep(220)) {
    for (const p of pages) if (await p.ev(`!!${conflict}`)) {
      // This is an explicit choice to abandon just the edits on this page
      // which the file doesn't have. No other missing word is excused.
      const mine = await snapshot(p), there = disk();
      say("conflict, chose Reload theirs");
      await p.press(conflict);
      for (const c of mine) if (!there.some((v) => v[1] === c.code)) wanted.delete(c.code);
    }
    const screens = await Promise.all(pages.map(snapshot)), there = disk(), key = J(there);
    seen = { screens, there };
    wrong ??= screens.flat().find(mismatch);
    if (!screens.every((s) => !s.some((c) => /running|queued/.test(c.state)) && J(view(s, reopened)) === key)) { last = ""; continue; }
    if (key !== last) { last = key; since = Date.now(); continue; }
    if (Date.now() - since > 1000) break;
  }
  const { screens, there } = seen;
  const same = !!last && Date.now() - since > 1000;
  if (!same) {
    say("disk " + J(there));
    for (const [i, p] of pages.entries()) say(`browser ${i} ` + J([screens[i], await p.ev('document.querySelector(".hnb-saved")?.innerText')]));
  }
  ok("NR-same", same, "both browsers and the file agree on cell order, text and results");
  const lost = [...wanted].filter((text) => !there.some((c) => text === c[1]));
  ok("NR-kept", !lost.length, "every edit survived or was knowingly replaced", { lost, there });
  for (const p of pages) await checkRuns(p);
  ok("NR-out", !wrong, "outputs agree with the text above or are marked out of date", wrong);
}

async function reload(p) {
  await checkRuns(p);
  await p.ev("(window.oldPage = true)");
  await p.send("Page.reload");
  await p.until("!window.oldPage && !!window.sent", 30000);
  return show(p);
}

async function leave(a) {
  // Open from the file on return, without a cached copy arriving first.
  const url = await a.ev("location.href");
  await a.send("IndexedDB.deleteDatabase", { securityOrigin: new URL(url).origin, databaseName: "sagebrush-place-files-v1" });
  await a.send("Page.navigate", { url: "about:blank" });
  await a.until('location.href === "about:blank"');
  return url;
}

// Rewrite a real run as Jupyter does. No change to the table, plot, formula or
// last value. A separate value really is replaced, under unchanged code.
async function rewritten(a, b) {
  const rewrite = (tag) => {
    const book = read(), get = (id) => book.cells.find((c) => c.id === id);
    get("other").source = code(tag);
    const rich = get("rich");
    for (const mime of ["text/html", "image/svg+xml", "text/latex", "text/plain"]) {
      if (!rich.outputs.some((o) => o.data?.[mime])) throw Error("missing " + mime);
    }
    get("failed").outputs[0].id = tag;
    rich.outputs = rich.outputs.flatMap((o) => {
      if (o.output_type === "stream") return [].concat(o.text).map((text) => ({ ...o, text: [text] }));
      const data = Object.fromEntries(Object.entries(o.data).reverse().map(([k, v]) => {
        const text = [].concat(v).join("");
        return [k, tag === "away" ? [text] : text.split(/(?<=\n)/)];
      }));
      const written = { ...o, data };
      if (tag === "away") delete written.metadata;
      else written.metadata = {};
      if (o.output_type === "execute_result") written.execution_count = 42;
      return [written];
    });
    if (tag === "open") get("plain").outputs[0].data["text/plain"] = ["99"];
    writeFileSync(file, J(book));
  };
  const current = async (name, what, tag) => {
    await a.until(`${cell(a, "other")}.cell.ta.value === ${J(code(tag))} && ${cell(a, "older")}.cell.staleWhy === "loaded"`);
    const list = await snapshot(a), get = (id) => list.find((c) => c.id === id);
    const rich = get("rich"), plain = get("plain");
    ok(name, rich.out.includes("73") && !/stale/.test(rich.state) && get("failed").out.includes("bad value") &&
      (tag === "away" ? plain.out.includes("17") && !/stale/.test(plain.state) : plain.out.includes("99") && /stale/.test(plain.state)),
      what, { rich, plain });
  };
  await run(a, "plain");
  await output(b, "plain", "17");
  await run(a, "rich");
  await output(b, "rich", "73");
  await checkRuns(a);
  const url = await leave(a);
  rewrite("away");
  await a.go(url);
  await show(a);
  await current("NR-file", "a Jupyter save while away keeps the result current", "away");
  rewrite("open");
  await current("NR-live", "while open only the replaced value goes stale", "open");
  await type(a, "other", "saved");
  await b.until(`${cell(b, "other")}.cell.ta.value === ${J(code("saved"))}`);
  await reload(a);
  await current("NR-saved", "saving here and reloading keeps the same distinction", "saved");
  await run(a, "use");
  await a.until('sent.some(s => s.cell === "use")', 30000);
  await output(a, "use", "73");
  const sent = await a.ev("sent.map(s => s.cell)");
  ok("NR-value", sent.includes("use") && !sent.includes("rich"), "reading the value does not run its cell again", sent);
}

async function returningResults(a, b) {
  const shows = (p, id, text) => p.until(`${cell(p, id)}.cell.ta.value === ${J(text)}`, 30000);
  await run(a, "writer");
  await output(b, "writer", "made");
  await type(b, "other", "changed");
  await shows(a, "other", code("changed"));
  // Auto may have run the reader already. Wait for this Run.
  await checkRuns(a);
  await run(a, "reader");
  await a.until('sent.some(s => s.cell === "reader")', 30000);
  await output(a, "reader", "42");
  const count = readFileSync(join(dirname(file), "count.txt"), "utf8");
  ok("NR-once", count === "x", "an unrelated edit in the other browser does not run a dependency twice", count);

  await run(a, "again");
  await output(b, "again", "saw-newer");
  await type(b, "again", "other");
  await run(b, "again");
  await output(a, "again", "saw-other");
  await type(b, "again", "newer");
  await shows(a, "again", code("newer"));
  await reload(a);
  const again = (await snapshot(a)).find((c) => c.id === "again");
  ok("NR-replaced", again.out.includes("saw-other") && /stale/.test(again.state),
    "another browser's result stays stale across reload even when the code is back to what ran here", again);

  await run(a, "again");
  await output(b, "again", "saw-newer");
  await checkRuns(a);
  const url = await leave(a);
  await type(b, "again", "away");
  await run(b, "again");
  await output(b, "again", "saw-away");
  await type(b, "again", "newer");
  await settle([b]);
  await a.go(url);
  await show(a);
  await output(a, "again", "saw-away");
  await a.until(`${cell(a, "older")}.cell.staleWhy === "loaded"`);
  const back = (await snapshot(a)).find((c) => c.id === "again");
  ok("NR-away", back.out.includes("saw-away") && /stale/.test(back.state),
    "a result replaced while away stays stale even with the original code", back);

  const changed = "x = 2\nprint(x)";
  await replace(a, "writer", changed);
  await shows(b, "writer", changed);
  const first = (await reload(a)).find((c) => c.id === "reader");
  ok("NR-before", first.out.includes("42") && /stale/.test(first.state),
    "a possible reader is dimmed while analysis is still held", first);
  const stale = await a.seen(`${cell(a, "reader")}.cell.staleWhy === "ancestor"`);
  const reader = (await snapshot(a)).find((c) => c.id === "reader");
  ok("NR-reader", stale && reader.out.includes("42"), "a reader of an edited cell is stale after reloading", reader);
}

await suite(async (a) => {
  const b = await openPage(true, observe), pages = [a, b];
  for (const p of pages) await show(p);
  const ids = ["a", "b", "c", "d"];
  for (let round = 0; round < Number(process.env.ROUNDS ?? 1); round++) {
    for (const action of order(["run", "stop", "move", "delete", "offline", "reload", "restart", "both", "busy"])) {
      const [p, q] = order([...pages]), [i, j, k] = order([...ids]), delay = pick([0, 60, 420, 800]);
      say(`${round} ${p === a ? "A" : "B"} ${action} ${i} ${j} ${k} +${delay}ms`);
      switch (action) {
        case "both":
          // The three editors overlap. The file may have changed between
          // an agent reading it and trying to apply its edit.
          await Promise.all([changed(p, i), changed(q, i)]);
          await sleep(delay);
          await write(i, true);
          break;
        case "busy":
          await changed(p, i);
          await run(p, i);
          await sleep(delay);
          await changed(q, j);
          await write(k, true);
          await changed(p, i);
          break;
        case "run":
          await run(p, i);
          await p.until(`sent.length && ${cell(p, i)}.cell.out.innerText.includes("saw-") && !${cell(p, i)}.classList.contains("running")`, 40000);
          await sleep(delay);
          await changed(q, i);
          await write(j, true);
          break;
        case "stop":
          await run(p, "slow");
          await p.until(`${cell(p, "slow")}.classList.contains("running") && ${cell(p, "slow")}.cell.out.innerText.includes("saw-slow")`, 40000);
          await changed(q, j);
          await write(k, true);
          await sleep(1200 + delay);
          await run(p, "slow");
          ok("NR-stop", await p.seen(`/KeyboardInterrupt|Stopped/.test(${cell(p, "slow")}.cell.out.innerText)`, 20000), "Stop interrupted the long cell");
          break;
        case "move": {
          const before = (await snapshot(p)).map((c) => c.id), index = before.indexOf(i);
          const down = !index || (index < before.length - 1 && below(2));
          await at(p, i, "el.cell.ta.focus()");
          await p.key(down ? "ArrowDown" : "ArrowUp", down ? "ArrowDown" : "ArrowUp", down ? 40 : 38, 1);
          await p.until(`${cells(p)}[${index + (down ? 1 : -1)}]?.cell.id === ${J(i)}`);
          await sleep(delay);
          await write(j, false);
          break;
        }
        case "delete": {
          await at(p, i, "el.cell.ta.focus()");
          await p.key("Escape", "Escape", 27);
          await p.key("d", "KeyD", 68); await p.key("d", "KeyD", 68);
          await p.until(`!${cell(p, i)}`);
          await sleep(delay);
          await changed(q, j);
          await p.key("z", "KeyZ", 90);
          await p.until(`!!${cell(p, i)}`);
          break;
        }
        case "offline":
          await p.ev("cut(true)");
          await p.until(`!(${online})`);
          await changed(p, i);
          await sleep(delay);
          await write(j, true);
          await changed(q, k);
          await p.ev("cut(false)");
          await p.until(online, 40000);
          break;
        case "reload":
          await changed(p, i);
          await sleep(delay);
          await Promise.all([reload(p), write(j, false)]);
          break;
        case "restart":
          await changed(p, i);
          await sleep(delay);
          await hostAgain();
          await write(j, false);
          await Promise.all(pages.map((x) => x.until(online, 40000)));
          break;
      }
      await settle(pages);
    }
  }
  await Promise.all(pages.map(reload));
  await settle(pages, true);
  await returningResults(a, b);
  await rewritten(a, b);
  ok("NR-runs", runs > 0, "the page sent cell runs", runs);
  ok("NR-errors", pages.every((p) => !p.exceptions.length), "neither page threw", pages.map((p) => p.exceptions));
}, observe);
